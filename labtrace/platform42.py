"""Flask application for LabTrace. The original record service also supports the local demo."""
import argparse
import hmac
import json
import os
import re
import secrets
import sqlite3
from collections import Counter
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from threading import BoundedSemaphore, Condition
from urllib.error import URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from flask import Flask, Response, redirect, request, session
from sqlalchemy import MetaData, URL, create_engine, delete, event, func, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import registry, sessionmaker
from waitress import create_server
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge

from server import (ApiError, Handler, MAX_BODY_BYTES, ROOT, STATIC, db_connection, fail, field,
                    initialize_database, iso_date, password_hash, token_hash)


class FlaskRecordService(Handler):
    """Keep the notebook, revision and comparison logic independent of HTTP transport."""

    def __init__(self):
        self.headers = request.headers
        self.cookie = None

    def body(self):
        return json_body()


def json_body():
    if not request.is_json:
        fail(415, "Send a JSON request.")
    value = request.get_json()
    if not isinstance(value, dict):
        fail(400, "Send a JSON object.")
    return value


class WorkspaceEvents:
    def __init__(self):
        self.condition = Condition()
        self.generations = Counter()
        self.connections = BoundedSemaphore(12)

    def publish(self, workspace):
        with self.condition:
            self.generations[workspace] += 1
            self.condition.notify_all()

    def stream(self, workspace, authorized):
        with self.condition:
            last = self.generations[workspace]
        yield "retry: 2000\nevent: ready\ndata: {}\n\n"
        while True:
            with self.condition:
                self.condition.wait_for(lambda: self.generations[workspace] != last, timeout=10)
                current = self.generations[workspace]
            if not authorized():
                yield "event: access-ended\ndata: {}\n\n"
                return
            yield "event: changed\ndata: {}\n\n" if current != last else ": heartbeat\n\n"
            last = current


def create_app(database, *, secure=False, public_url=None):
    database = Path(database).resolve()
    database.parent.mkdir(parents=True, exist_ok=True)
    initialize_database(database)
    engine = create_engine(URL.create("sqlite", database=str(database)), connect_args={"timeout":10})

    @event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    metadata = MetaData()
    metadata.reflect(bind=engine)
    mapper = registry(metadata=metadata)
    models = {}
    # Map the migrated SQLite schema in place so databases from the prototype remain usable.
    for name, table in metadata.tables.items():
        model = type("".join(part.title() for part in name.split("_")), (), {})
        mapper.map_imperatively(model, table)
        models[name] = model
    User, Login, Workspace, Member, Record, Revision, Attachment, Comment, Review, Handoff, Collection, OAuth, Activity = (
        models[name] for name in ("users","sessions","workspaces","members","experiments","revisions",
                                  "attachments","comments","review_entries","handoffs","collections",
                                  "oauth_accounts","workspace_activity")
    )
    Session = sessionmaker(engine)
    events = WorkspaceEvents()
    app = Flask(__name__, static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=MAX_BODY_BYTES,
                      SECRET_KEY=os.environ.get("LABTRACE_SECRET_KEY") or secrets.token_hex(32),
                      SESSION_COOKIE_SECURE=secure, SESSION_COOKIE_HTTPONLY=True,
                      SESSION_COOKIE_SAMESITE="Lax")
    github_id = os.environ.get("LABTRACE_GITHUB_CLIENT_ID")
    github_secret = os.environ.get("LABTRACE_GITHUB_CLIENT_SECRET")
    oauth_enabled = bool(github_id and github_secret and public_url)
    expected_origin = urlsplit(public_url) if public_url else None

    assets = {
        url: ((ROOT / filename).read_bytes(), content_type)
        for url, (filename, content_type) in STATIC.items()
    }
    for filename, mime in {"platform-ui.js":"text/javascript","vendor/react/react.min.js":"text/javascript",
                           "vendor/react/react-dom.min.js":"text/javascript"}.items():
        assets["/" + filename] = ((ROOT / filename).read_bytes(),mime)

    def get_identity(db, raw_token):
        return db.scalar(select(User).join(Login, Login.user_id == User.id).where(
            Login.token_hash == token_hash(raw_token), Login.expires_at > func.datetime("now"), User.active == 1))

    def identity(db):
        user = get_identity(db, request.cookies.get("labtrace_session",""))
        if not user:
            fail(401, "Sign in first.")
        return user

    def membership(db, workspace, user, role=None):
        member = db.get(Member,(workspace,user.id))
        if not member:
            fail(404,"Workspace not found.")
        if role == "owner" and member.role != "owner":
            fail(403,"Only the workspace owner can manage members and settings.")
        if role == "editor" and member.role == "viewer":
            fail(403,"An editor or owner must make this change.")
        return member

    def begin_write(db):
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")

    def audit(db, workspace, user, action):
        db.add(Activity(workspace_id=workspace,actor_id=user,action=action))

    def label_user(user):
        return {"id":user.id,"name":user.name,"email":user.email,"role":user.site_role}

    def validate_email(data):
        email = field(data,"email",254).lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
            fail(400,"Enter a valid email address.")
        return email

    def create_user(db, data, role="member"):
        email = validate_email(data)
        password = field(data,"password",128,strip=False)
        if len(password) < 10:
            fail(400,"Use a password of at least 10 characters.")
        salt = secrets.token_bytes(16)
        user = User(name=field(data,"name",80),email=email,salt=salt,password_hash=password_hash(password,salt),
                    site_role=role,active=1)
        db.add(user)
        db.flush()
        return user

    admin_email = os.environ.get("LABTRACE_ADMIN_EMAIL")
    admin_password = os.environ.get("LABTRACE_ADMIN_PASSWORD")
    if bool(admin_email) != bool(admin_password):
        raise ValueError("Set both LABTRACE_ADMIN_EMAIL and LABTRACE_ADMIN_PASSWORD, or omit both.")
    if admin_email:
        with Session.begin() as db:
            begin_write(db)
            if not db.scalar(select(User.id).where(User.active == 1, User.site_role == "admin").limit(1)):
                if db.scalar(select(User.id).where(User.email == admin_email.strip().lower())):
                    raise ValueError("Use an unused email for the first site administrator.")
                create_user(db,{"email":admin_email,"password":admin_password,"name":"LabTrace administrator"},"admin")

    @app.before_request
    def same_origin():
        if any(type(value) is int and not 0 < value < 10**15 for value in (request.view_args or {}).values()):
            fail(404,"Resource not found.")
        if request.method in ("GET","HEAD","OPTIONS"):
            return
        origin = request.headers.get("Origin")
        if not origin:
            return
        parsed = urlsplit(origin)
        host = expected_origin.netloc if expected_origin else request.host
        scheme = expected_origin.scheme if expected_origin else request.scheme
        if parsed.netloc != host or parsed.scheme != scheme:
            fail(403,"This request came from a different site.")

    @app.after_request
    def security_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        )
        if secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        return response

    @app.errorhandler(ApiError)
    def api_error(error):
        return {"error":error.message},error.status

    @app.errorhandler(BadRequest)
    def invalid_request(_):
        return {"error":"Invalid request."},400

    @app.errorhandler(RequestEntityTooLarge)
    def too_large(_):
        return {"error":"The request is too large."},413

    @app.errorhandler(IntegrityError)
    def conflict(_):
        return {"error":"That identifier is already in use or the record changed."},409

    @app.errorhandler(OperationalError)
    @app.errorhandler(sqlite3.OperationalError)
    def database_unavailable(_):
        return {"error":"The database is busy or unavailable. Try again."},503

    @app.get("/")
    @app.get("/<path:asset>")
    def static_asset(asset=""):
        file = assets.get("/" + asset)
        if asset == "favicon.ico":
            return "",204
        if not file:
            return {"error":"Page not found."},404
        if not asset:
            marker = b'<meta name="labtrace-platform" content="42">'
            return Response(file[0].replace(b"</head>",marker+b"</head>",1),content_type=file[1])
        return Response(file[0],content_type=file[1])

    @app.get("/api/capabilities")
    def capabilities():
        return {"platform":True,"github_oauth":oauth_enabled}

    @app.get("/api/session")
    def current_session():
        with Session() as db:
            user = get_identity(db,request.cookies.get("labtrace_session",""))
            return {"user":label_user(user) if user else None}

    @app.route("/api/workspaces",methods=["GET","POST"])
    def workspaces():
        with Session.begin() as db:
            if request.method == "POST":
                begin_write(db)
                user = identity(db)
                workspace = Workspace(name=field(json_body(),"name",100), invite_code=secrets.token_urlsafe(15))
                db.add(workspace)
                db.flush()
                db.add(Member(workspace_id=workspace.id,user_id=user.id,role="owner"))
                audit(db,workspace.id,user.id,"Workspace created")
                return {"id":workspace.id},201
            user = identity(db)
            rows = db.execute(select(Workspace,Member.role).join(Member,Workspace.id == Member.workspace_id)
                              .where(Member.user_id == user.id).order_by(Workspace.name,Workspace.id))
            return [{"id":workspace.id,"name":workspace.name,
                     "invite_code":workspace.invite_code if role == "owner" else None,"role":role} for workspace,role in rows]

    @app.post("/api/join")
    def join():
        code = field(json_body(),"code",50)
        with Session.begin() as db:
            begin_write(db)
            user = identity(db)
            workspace = db.scalar(select(Workspace).where(Workspace.invite_code == code))
            if not workspace:
                fail(404,"That invite code was not found.")
            workspace_id = workspace.id
            if not db.get(Member,(workspace_id,user.id)):
                db.add(Member(workspace_id=workspace_id,user_id=user.id,role="editor"))
                audit(db,workspace_id,user.id,"Member joined")
        events.publish(workspace_id)
        return {"id":workspace_id}

    @app.route("/api/workspaces/<int:workspace>/manage",methods=["GET","PUT","DELETE"])
    def manage_workspace(workspace):
        with Session.begin() as db:
            if request.method != "GET":
                begin_write(db)
            user = identity(db)
            membership(db,workspace,user,"owner")
            organization = db.get(Workspace,workspace)
            if request.method == "GET":
                rows = db.execute(select(User,Member.role).join(Member,Member.user_id == User.id)
                                  .where(Member.workspace_id == workspace,User.active == 1).order_by(User.name))
                return {"name":organization.name,"invite_code":organization.invite_code,
                        "members":[{"id":person.id,"name":person.name,"email":person.email,"role":role} for person,role in rows]}
            data = json_body()
            if request.method == "PUT":
                organization.name = field(data,"name",100)
                audit(db,workspace,user.id,"Workspace renamed")
            else:
                if field(data,"confirm",100) != organization.name:
                    fail(400,"Type the workspace name exactly to delete it.")
                records = select(Record.id).where(Record.workspace_id == workspace)
                for model in (Attachment,Comment,Revision):
                    db.execute(delete(model).where(model.experiment_id.in_(records)))
                for model,C in ((Review,Review.workspace_id),(Handoff,Handoff.workspace),(Collection,Collection.workspace),
                                (Activity,Activity.workspace_id),(Record,Record.workspace_id),(Member,Member.workspace_id)):
                    db.execute(delete(model).where(C == workspace))
                db.delete(organization)
        events.publish(workspace)
        return {"ok":True}

    def member_role(data):
        role = field(data,"role",20)
        if role not in ("editor","viewer"):
            fail(400,"Choose editor or viewer.")
        return role

    @app.post("/api/workspaces/<int:workspace>/members")
    def add_member(workspace):
        data = json_body()
        email = validate_email(data)
        role = member_role(data)
        with Session.begin() as db:
            begin_write(db)
            user = identity(db)
            membership(db,workspace,user,"owner")
            person = db.scalar(select(User).where(User.email == email,User.active == 1))
            if not person:
                fail(404,"No active account uses this email.")
            if db.get(Member,(workspace,person.id)):
                fail(409,"This person is already a workspace member.")
            db.add(Member(workspace_id=workspace,user_id=person.id,role=role))
            audit(db,workspace,user.id,"Member added")
        events.publish(workspace)
        return {"ok":True},201

    @app.route("/api/workspaces/<int:workspace>/members/<int:person>", methods=["PUT","DELETE"])
    def change_member(workspace,person):
        with Session.begin() as db:
            begin_write(db)
            user = identity(db)
            membership(db,workspace,user,"owner")
            member = db.get(Member,(workspace,person))
            if not member:
                fail(404,"Member not found.")
            if member.role == "owner":
                fail(409,"The owner cannot be removed or changed here.")
            if request.method == "DELETE":
                db.delete(member)
                db.get(Workspace,workspace).invite_code = secrets.token_urlsafe(15)
                audit(db,workspace,user.id,"Member removed")
            else:
                member.role = member_role(json_body())
                audit(db,workspace,user.id,"Member role changed")
        events.publish(workspace)
        return {"ok":True}

    @app.route("/api/admin/users",methods=["GET","POST"])
    @app.route("/api/admin/users/<int:person>",methods=["PUT","DELETE"])
    def admin_users(person=None):
        affected = []
        with Session.begin() as db:
            if request.method != "GET":
                begin_write(db)
            operator = identity(db)
            if operator.site_role != "admin":
                fail(403,"Site administrator access is required.")
            if request.method == "GET":
                return [label_user(user) for user in db.scalars(select(User).where(User.active == 1).order_by(User.name))]
            data = json_body()
            if request.method == "POST":
                role = field(data,"role",20)
                if role not in ("admin","member"):
                    fail(400,"Choose admin or member.")
                return label_user(create_user(db,data,role)),201
            user = db.get(User,person)
            if not user or not user.active:
                fail(404,"User not found.")
            if request.method == "DELETE":
                if operator.id == user.id:
                    fail(409,"You cannot delete your own account from this screen.")
                if field(data,"confirm",254).lower() != user.email:
                    fail(400,"Type the account email to confirm deletion.")
                memberships = db.scalars(select(Member).where(Member.user_id == person)).all()
                if any(item.role == "owner" for item in memberships):
                    fail(409,"This user owns a workspace. Its owner must delete it before the account can be removed.")
                affected = [item.workspace_id for item in memberships]
                for item in memberships:
                    db.delete(item)
                    db.get(Workspace,item.workspace_id).invite_code = secrets.token_urlsafe(15)
                db.execute(delete(Login).where(Login.user_id == person))
                db.execute(delete(OAuth).where(OAuth.user_id == person))
                user.active = 0
                user.name = "Former member"
                user.email = secrets.token_hex(16) + "@deleted.invalid"
                user.salt = secrets.token_bytes(16)
                user.password_hash = secrets.token_bytes(64)
            else:
                role = field(data,"role",20)
                if role not in ("admin","member") or (operator.id == user.id and role != "admin"):
                    fail(400,"Choose a valid role. You cannot remove your own administrator access.")
                user.name = field(data,"name",80)
                user.site_role = role
        for workspace in affected:
            events.publish(workspace)
        return {"ok":True}

    @app.get("/api/workspaces/<int:workspace>/stream")
    def stream(workspace):
        token = request.cookies.get("labtrace_session","")

        def authorized():
            with Session() as db:
                user = get_identity(db,token)
                return bool(user and db.get(Member,(workspace,user.id)))

        if not authorized():
            fail(404,"Workspace not found.")
        if not events.connections.acquire(blocking=False):
            fail(503,"Live connection limit reached. The browser will retry.")
        response = Response(events.stream(workspace,authorized), mimetype="text/event-stream")
        response.call_on_close(events.connections.release)
        response.headers["X-Accel-Buffering"] = "no"
        return response

    @app.delete("/api/attachments/<int:attachment>/remove")
    def remove_attachment(attachment):
        with Session.begin() as db:
            begin_write(db)
            user = identity(db)
            file = db.get(Attachment,attachment)
            if not file:
                fail(404,"Attachment not found.")
            record = db.get(Record,file.experiment_id)
            membership(db,record.workspace_id,user,"editor")
            data = json_body()
            if type(data.get("revision")) is not int or data["revision"] != record.revision or file.removed_revision:
                fail(409,"The attachment or record has changed. Reopen the record.")
            original = db.get(Revision,(record.id,record.revision))
            record.revision += 1
            file.removed_revision = record.revision
            db.add(Revision(experiment_id=record.id,revision=record.revision,editor_id=user.id,
                            snapshot=original.snapshot))
            audit(db,record.workspace_id,user.id,"Attachment removed")
            workspace = record.workspace_id
        events.publish(workspace)
        return {"ok":True}

    @app.get("/api/workspaces/<int:workspace>/analytics")
    def analytics(workspace):
        from_day = request.args.get("start") or (date.today() - timedelta(days=29)).isoformat()
        to_day = request.args.get("end") or date.today().isoformat()
        if iso_date(from_day) > iso_date(to_day):
            fail(400,"Choose a start date before the end date.")
        with Session() as db:
            user = identity(db)
            membership(db,workspace,user)
            revision_kind = func.coalesce(func.nullif(func.json_extract(Revision.snapshot,"$.kind"),""),"Experiment")
            types = db.execute(select(revision_kind,func.count(Record.id)).join(Revision,
                (Revision.experiment_id == Record.id) & (Revision.revision == Record.revision)).where(
                Record.workspace_id == workspace,Record.performed_on.between(from_day,to_day)).group_by(revision_kind))
            record_types = [{"label":label,"count":count} for label,count in types]
            day = func.substr(Activity.created_at,1,10)
            rows = db.execute(select(day,func.count(Activity.id)).where(Activity.workspace_id == workspace,
                day.between(from_day,to_day)).group_by(day).order_by(day))
            activity = [{"label":label,"count":count} for label,count in rows]
        with closing(db_connection(database)) as legacy:
            data = FlaskRecordService().research(legacy,workspace,user.id,"GET")
        states = [{"label":"Open handoffs","count":sum(not item["answer"] for item in data["handoffs"])},
                  {"label":"Open dependency checks","count":sum(not item["review"] for item in data["dependency_changes"])}]
        return {"start":from_day,"end":to_day,"records":record_types,"activity":activity,"open":states}

    def provider_request(url, *, token=None, data=None):
        headers = {"Accept":"application/json","User-Agent":"LabTrace"}
        if token:
            headers["Authorization"] = "Bearer " + token
        try:
            with urlopen(Request(url,headers=headers,data=urlencode(data).encode() if data else None),timeout=10) as result:
                return json.load(result)
        except (URLError,TimeoutError,ValueError):
            fail(502,"GitHub sign-in could not be completed. Try again.")

    @app.get("/auth/github")
    def github_login():
        if not oauth_enabled:
            fail(503,"GitHub sign-in is not configured on this installation.")
        state = secrets.token_urlsafe(32)
        session["github_state"] = state
        return redirect("https://github.com/login/oauth/authorize?" + urlencode({
            "client_id":github_id,"redirect_uri":public_url.rstrip("/")+"/auth/github/callback",
            "scope":"user:email","state":state,
        }))

    @app.get("/auth/github/callback")
    def github_callback():
        expected = session.pop("github_state",None)
        code = request.args.get("code")
        state = request.args.get("state","")
        if not oauth_enabled or not expected or not code or not secrets.compare_digest(expected,state):
            fail(400,"GitHub sign-in did not match the request. Start again from LabTrace.")
        credentials = provider_request("https://github.com/login/oauth/access_token",data={
            "client_id":github_id,"client_secret":github_secret,"code":code,
            "redirect_uri":public_url.rstrip("/")+"/auth/github/callback",
        })
        access = credentials.get("access_token")
        if not access:
            fail(400,"GitHub did not authorize sign-in.")
        profile = provider_request("https://api.github.com/user",token=access)
        emails = provider_request("https://api.github.com/user/emails",token=access)
        if not profile.get("id"):
            fail(400,"GitHub did not return an account.")
        subject = str(profile["id"])
        with Session.begin() as db:
            begin_write(db)
            linked = db.get(OAuth,("github",subject))
            user = db.get(User,linked.user_id) if linked else None
            if not user:
                email = next((item["email"].lower() for item in emails if item.get("primary") and item.get("verified")),None)
                if not email:
                    fail(400,"GitHub must have a verified primary email.")
                if db.scalar(select(User.id).where(User.email == email)):
                    fail(409,"There is already a LabTrace account for this email. Use its existing sign-in method.")
                salt = secrets.token_bytes(16)
                user = User(name=(profile.get("name") or profile["login"])[:80], email=email, salt=salt,
                            password_hash=secrets.token_bytes(64),site_role="member",active=1)
                db.add(user)
                db.flush()
                db.add(OAuth(provider="github",subject=subject,user_id=user.id))
            if not user.active:
                fail(403,"This account has been disabled.")
            token = secrets.token_urlsafe(32)
            db.add(Login(token_hash=token_hash(token),user_id=user.id,expires_at=func.datetime("now","+7 days")))
        response = redirect("/")
        response.set_cookie("labtrace_session", token, httponly=True, secure=secure, samesite="Lax", max_age=604800)
        return response

    @app.route("/api/<path:resource>",methods=["GET","POST","PUT"])
    def notebook(resource):
        service = FlaskRecordService()
        path = "/api/" + resource
        workspace = None
        with closing(db_connection(database)) as db, db:
            writing = request.method != "GET"
            if writing:
                db.execute("BEGIN IMMEDIATE")
            user = service.current_user(db) if writing else None
            result = service.api(db,request.method,path,request.args.to_dict(flat=False))
            if user:
                scope = re.fullmatch(r"workspaces/(\d{1,15})/(review|research|experiments)",resource)
                item = re.fullmatch(r"experiments/(\d{1,15})(/comments)?",resource)
                if scope:
                    workspace = int(scope[1])
                    action = {"experiments":"Record created","review":"Review updated","research":"Research updated"}[scope[2]]
                elif item:
                    workspace = service.experiment(db,int(item[1]),user["id"])["workspace_id"]
                    action = "Comment posted" if item[2] else "Record edited"
                if workspace:
                    db.execute("INSERT INTO workspace_activity(workspace_id,actor_id,action) VALUES (?,?,?)",
                               (workspace,user["id"],action))
        if workspace:
            events.publish(workspace)
        if isinstance(result,bytes):
            response = Response(result,content_type=service.file_type)
            response.headers["Content-Disposition"] = service.download_header
        else:
            response = app.json.response(result)
        if service.cookie:
            response.headers.add("Set-Cookie",service.cookie + ("; Secure" if secure else ""))
        return response

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database",type=Path,default=Path(os.getenv("LABTRACE_DATABASE",str(ROOT/"labtrace.sqlite3"))))
    parser.add_argument("--host",default=os.getenv("LABTRACE_HOST","127.0.0.1"))
    parser.add_argument("--port",type=int,default=int(os.getenv("LABTRACE_PORT","8000")))
    parser.add_argument("--demo",action="store_true")
    args = parser.parse_args()
    public_url = os.environ.get("LABTRACE_PUBLIC_URL")
    secure = bool(public_url and urlsplit(public_url).scheme == "https")
    if args.host != "127.0.0.1" and not secure:
        parser.error("Set an HTTPS LABTRACE_PUBLIC_URL before binding outside loopback.")
    app = create_app(args.database,secure=secure,public_url=public_url)
    if args.demo or os.getenv("LABTRACE_DEMO") == "1":
        from demo import expand_math_demo, seed, seed_dependency_review, seed_math, seed_math_paper, seed_math_repeatability
        for seed_function in (seed,seed_math,expand_math_demo,seed_math_repeatability,seed_math_paper,seed_dependency_review):
            seed_function(args.database)
    server = create_server(app,host=args.host,port=args.port,threads=24,ident="LabTrace")
    print(f"LabTrace ready on {args.host}:{server.effective_port}",flush=True)
    server.run()
