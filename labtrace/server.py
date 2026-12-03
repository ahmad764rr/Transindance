import argparse
import base64
import binascii
import csv
import hashlib
import hmac
import io
import json
import re
import secrets
import socket
import sqlite3
import zipfile
from contextlib import closing
from datetime import date
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit


ROOT = Path(__file__).resolve().parent
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_BODY_BYTES = 24 * 1024 * 1024
FIELDS = ("project", "title", "performed_on", "problem", "method", "results")
STATIC = {
    "/platform-ui.js": ("platform-ui.js", "text/javascript; charset=utf-8"),
    "/privacy.html": ("privacy.html", "text/html; charset=utf-8"),
    "/terms.html": ("terms.html", "text/html; charset=utf-8"),
    "/vendor/react/react.min.js": ("vendor/react/react.min.js", "text/javascript; charset=utf-8"),
    "/vendor/react/react-dom.min.js": ("vendor/react/react-dom.min.js", "text/javascript; charset=utf-8"),
    "/math-notes.js": ("math-notes.js", "text/javascript; charset=utf-8"),
    "/vendor/katex/katex.min.js": ("vendor/katex/katex.min.js", "text/javascript; charset=utf-8"),
    "/vendor/katex/auto-render.min.js": ("vendor/katex/auto-render.min.js", "text/javascript; charset=utf-8"),
    "/vendor/katex/katex.min.css": ("vendor/katex/katex.min.css", "text/css; charset=utf-8"),
    "/review.js": ("review.js", "text/javascript; charset=utf-8"),
    "/research.js": ("research.js", "text/javascript; charset=utf-8"),
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}
STATIC.update({
    f"/vendor/katex/fonts/{font.name}": (f"vendor/katex/fonts/{font.name}", "font/woff2")
    for font in (ROOT / "vendor/katex/fonts").glob("*.woff2")
})

SCHEMA = """
CREATE TABLE IF NOT EXISTS review_entries (
    id INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    author_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL,
    payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS review_workspace ON review_entries(workspace_id, kind, id);
CREATE TABLE IF NOT EXISTS handoffs (
 id INTEGER PRIMARY KEY, workspace INTEGER NOT NULL, source INTEGER NOT NULL,
 source_revision INTEGER NOT NULL, assignee INTEGER NOT NULL, question TEXT NOT NULL,
 answer INTEGER, answer_revision INTEGER
);
CREATE TABLE IF NOT EXISTS collections (
 id INTEGER PRIMARY KEY, workspace INTEGER NOT NULL, name TEXT NOT NULL, records TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    salt BLOB NOT NULL, password_hash BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, invite_code TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS members (
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (workspace_id, user_id)
);
CREATE TABLE IF NOT EXISTS experiments (
    id INTEGER PRIMARY KEY, workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    author_id INTEGER NOT NULL REFERENCES users(id), project TEXT NOT NULL,
    title TEXT NOT NULL, performed_on TEXT NOT NULL, problem TEXT NOT NULL,
    method TEXT NOT NULL, results TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS experiment_timeline
    ON experiments(workspace_id, performed_on DESC, id DESC);
CREATE TABLE IF NOT EXISTS revisions (
    experiment_id INTEGER NOT NULL REFERENCES experiments(id), revision INTEGER NOT NULL,
    editor_id INTEGER NOT NULL REFERENCES users(id), snapshot TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (experiment_id, revision)
);
CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY, experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    revision INTEGER NOT NULL, name TEXT NOT NULL, content BLOB NOT NULL,
    caption TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY, experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    author_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS oauth_accounts (
    provider TEXT NOT NULL, subject TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(provider, subject)
);
CREATE TABLE IF NOT EXISTS workspace_activity (
    id INTEGER PRIMARY KEY, workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS workspace_activity_by_date ON workspace_activity(workspace_id,created_at);
"""


class ApiError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def fail(status, message):
    raise ApiError(status, message)


def field(data, key, limit, required=True, strip=True):
    value = data.get(key, "")
    if not isinstance(value, str):
        fail(400, f"{key} must be text.")
    if strip:
        value = value.strip()
    if len(value) > limit or (required and not value):
        fail(400, f"Enter a valid {key.replace('_', ' ')} of up to {limit} characters.")
    return value


def iso_date(value):
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except ValueError:
        pass
    fail(400, "Use a valid date in YYYY-MM-DD format.")


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def db_connection(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def photo_type(content):
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def validate_attachment(name, content):
    extension = Path(name).suffix.lower()
    photos = {".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png",".webp":"image/webp"}
    if extension in photos:
        valid = photo_type(content) == photos[extension]
    elif extension == ".pdf":
        valid = content.startswith(b"%PDF-")
    elif extension in (".zip",".docx",".xlsx",".odt",".ods"):
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                entries = set(archive.namelist())
            required = {".docx":"word/document.xml",".xlsx":"xl/workbook.xml",".odt":"content.xml",".ods":"content.xml"}
            valid = extension == ".zip" or required[extension] in entries
        except (zipfile.BadZipFile,ValueError):
            valid = False
    elif extension in (".txt",".md",".tex",".bib",".csv",".tsv",".json",".py",".js",".css",".html",".c",".cpp",".h",".m",".log",".ipynb"):
        try:
            source = content.decode("utf-8-sig")
            valid = "\0" not in source
            if extension in (".json",".ipynb"):
                json.loads(source)
            elif extension in (".csv",".tsv"):
                rows = csv.reader(io.StringIO(source),delimiter="," if extension == ".csv" else "\t",strict=True)
                header = next(rows,[])
                valid = bool(header) and all(len(row) == len(header) for row in rows if row)
        except (UnicodeError, ValueError, csv.Error, RecursionError):
            valid = False
    else:
        fail(400,f"{name} is not a supported attachment type.")
    if not valid:
        fail(400,f"{name} does not match its file format.")


def initialize_database(database):
    with closing(db_connection(database)) as db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript(SCHEMA)
        with db:
            db.execute("BEGIN IMMEDIATE")
            additions = {
                "attachments": {"caption": "TEXT NOT NULL DEFAULT ''", "removed_revision": "INTEGER"},
                "users": {"site_role": "TEXT NOT NULL DEFAULT 'member'", "active": "INTEGER NOT NULL DEFAULT 1"},
                "members": {"role": "TEXT NOT NULL DEFAULT 'editor'"},
            }
            for table, fields in additions.items():
                columns = {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}
                for name, definition in fields.items():
                    if name not in columns:
                        db.execute(f"ALTER TABLE {table} ADD COLUMN {name} {definition}")
                if table == "members" and "role" not in columns:
                    db.execute("""UPDATE members SET role='owner' WHERE rowid IN
                                  (SELECT min(rowid) FROM members GROUP BY workspace_id)""")


class LabServer(ThreadingHTTPServer):
    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, address, database):
        self.database = database
        # Serve one consistent version of the browser app for this server process.
        self.static_assets = {
            path: ((ROOT / filename).read_bytes(), content_type)
            for path, (filename, content_type) in STATIC.items()
        }
        initialize_database(database)
        super().__init__(address, Handler)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PUT(self):
        self.dispatch("PUT")

    def dispatch(self, method):
        path = urlsplit(self.path)
        try:
            if method == "GET" and path.path in self.server.static_assets:
                body, content_type = self.server.static_assets[path.path]
                self.respond(200, body, content_type)
                return
            if method == "GET" and path.path == "/favicon.ico":
                self.respond(204, b"", "image/x-icon")
                return
            if not path.path.startswith("/api/"):
                fail(404, "Page not found.")
            if method != "GET":
                origin = self.headers.get("Origin")
                if origin and urlsplit(origin).netloc != self.headers.get("Host"):
                    fail(403, "This request came from a different site.")
            self.cookie = None
            with closing(db_connection(self.server.database)) as db, db:
                result = self.api(db, method, path.path, parse_qs(path.query))
            if isinstance(result, bytes):
                self.respond(200, result, self.file_type, self.download_header)
            else:
                self.json_response(200, result)
        except ApiError as error:
            self.json_response(error.status, {"error": error.message})
        except sqlite3.Error:
            self.log_error("Database operation failed")
            self.json_response(500, {"error": "The workspace could not save or load this request."})

    def json_response(self, status, data):
        self.respond(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def respond(self, status, body, content_type, disposition=None):
        self.send_response(HTTPStatus(status))
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'")
        if getattr(self, "cookie", None):
            self.send_header("Set-Cookie", self.cookie)
        if disposition:
            self.send_header("Content-Disposition", disposition)
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        if self.headers.get_content_type() != "application/json":
            fail(415, "Send a JSON request.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            fail(400, "Invalid request length.")
        if not 0 < length <= MAX_BODY_BYTES:
            fail(413, "The request is empty or too large.")
        try:
            data = json.loads(self.rfile.read(length))
        except (ValueError, UnicodeError):
            fail(400, "Invalid JSON request.")
        if not isinstance(data, dict):
            fail(400, "Expected a JSON object.")
        return data

    def session_token(self):
        cookies = SimpleCookie(self.headers.get("Cookie", ""))
        return cookies["labtrace_session"].value if "labtrace_session" in cookies else ""

    def current_user(self, db):
        return db.execute(
            """SELECT users.id, name, email, site_role FROM sessions JOIN users ON users.id = user_id
               WHERE token_hash = ? AND expires_at > datetime('now') AND users.active=1""",
            (token_hash(self.session_token()),),
        ).fetchone()

    def authenticate(self, db, path):
        data = self.body()
        email = field(data, "email", 254).lower()
        password = field(data, "password", 128, strip=False)
        if path == "/api/signup":
            name = field(data, "name", 80)
            if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or len(password) < 10:
                fail(400, "Use an email address and a password of at least 10 characters.")
            salt = secrets.token_bytes(16)
            try:
                user_id = db.execute(
                    "INSERT INTO users (name, email, salt, password_hash) VALUES (?, ?, ?, ?)",
                    (name, email, salt, password_hash(password, salt)),
                ).lastrowid
            except sqlite3.IntegrityError:
                fail(409, "An account already uses that email address.")
        else:
            account = db.execute("SELECT * FROM users WHERE email = ? AND active=1", (email,)).fetchone()
            salt = account["salt"] if account else bytes(16)
            candidate = password_hash(password, salt)
            if not account or not hmac.compare_digest(candidate, account["password_hash"]):
                fail(401, "Email or password is incorrect.")
            user_id = account["id"]
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM sessions WHERE token_hash = ? OR expires_at <= datetime('now')",
                   (token_hash(self.session_token()),))
        db.execute("INSERT INTO sessions VALUES (?, ?, datetime('now', '+7 days'))", (token_hash(token), user_id))
        self.cookie = f"labtrace_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800"
        return {"ok": True}

    def api(self, db, method, path, query):
        if method == "POST" and path in ("/api/signup", "/api/login"):
            return self.authenticate(db, path)
        user = self.current_user(db)
        if method == "GET" and path == "/api/session":
            return {"user": dict(user) if user else None}
        if not user:
            fail(401, "Sign in to open your workspace.")
        review = re.fullmatch(r"/api/workspaces/([0-9]{1,15})/review", path)
        if review:
            workspace = int(review[1])
            self.require_member(db, user["id"], workspace, write=method != "GET")
            return self.review(db, workspace, user["id"], method)
        research = re.fullmatch(r"/api/workspaces/([0-9]{1,15})/research", path)
        if research:
            workspace = int(research[1])
            self.require_member(db, user["id"], workspace, write=method != "GET")
            return self.research(db, workspace, user["id"], method)
        if method == "POST" and path == "/api/logout":
            db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(self.session_token()),))
            self.cookie = "labtrace_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
            return {"ok": True}
        if path == "/api/workspaces":
            if method == "GET":
                return [dict(row) for row in db.execute(
                    """SELECT w.*, m.role FROM workspaces w JOIN members m ON w.id = m.workspace_id
                       WHERE m.user_id = ? ORDER BY w.name, w.id""", (user["id"],)
                )]
            if method == "POST":
                name = field(self.body(), "name", 100)
                workspace_id = db.execute(
                    "INSERT INTO workspaces (name, invite_code) VALUES (?, ?)", (name, secrets.token_urlsafe(15))
                ).lastrowid
                db.execute("INSERT INTO members(workspace_id,user_id,role) VALUES (?, ?, 'owner')", (workspace_id, user["id"]))
                return {"id": workspace_id}
        if method == "POST" and path == "/api/join":
            invite = field(self.body(), "code", 50)
            workspace = db.execute("SELECT id FROM workspaces WHERE invite_code = ?", (invite,)).fetchone()
            if not workspace:
                fail(404, "That invite code was not found.")
            db.execute("INSERT OR IGNORE INTO members(workspace_id,user_id) VALUES (?, ?)", (workspace["id"], user["id"]))
            return {"id": workspace["id"]}
        route = re.fullmatch(r"/api/workspaces/([0-9]{1,15})/experiments", path)
        if route:
            workspace_id = int(route[1])
            self.require_member(db, user["id"], workspace_id, write=method != "GET")
            if method == "GET":
                return self.timeline(db, workspace_id, query)
            if method == "POST":
                return self.save_experiment(db, self.body(), user["id"], workspace_id)
        route = re.fullmatch(r"/api/experiments/([0-9]{1,15})(/comments)?", path)
        if route:
            experiment = self.experiment(db, int(route[1]), user["id"])
            if method != "GET":
                self.require_member(db, user["id"], experiment["workspace_id"], write=True)
            if not route[2]:
                if method == "GET":
                    return self.detail(db, experiment)
                if method == "PUT":
                    return self.save_experiment(db, self.body(), user["id"], experiment["workspace_id"], experiment)
            elif method == "POST":
                text = field(self.body(), "body", 4000)
                db.execute("INSERT INTO comments (experiment_id, author_id, body) VALUES (?, ?, ?)",
                           (experiment["id"], user["id"], text))
                return {"ok": True}
        route = re.fullmatch(r"/api/attachments/([0-9]{1,15})(/photo|/preview)?", path)
        if route and method == "GET":
            attachment = db.execute(
                """SELECT a.name, a.content, a.revision, a.removed_revision, e.revision AS current_revision FROM attachments a
                   JOIN experiments e ON e.id = a.experiment_id
                   JOIN members m ON m.workspace_id = e.workspace_id
                   WHERE a.id = ? AND m.user_id = ?""", (int(route[1]), user["id"])
            ).fetchone()
            if not attachment:
                fail(404, "Attachment not found.")
            revision = query.get("revision", [str(attachment["current_revision"])])[0]
            if not re.fullmatch(r"[0-9]{1,15}", revision):
                fail(400, "Invalid attachment revision.")
            revision = int(revision)
            if not attachment["revision"] <= revision <= attachment["current_revision"] or (
                attachment["removed_revision"] is not None and revision >= attachment["removed_revision"]
            ):
                fail(404, "Attachment was unavailable at this revision.")
            content = attachment["content"]
            self.file_type = "application/octet-stream"
            disposition = "attachment"
            if route[2] == "/photo":
                self.file_type = photo_type(content)
                if not self.file_type:
                    fail(404, "Photo not found.")
                disposition = "inline"
            elif route[2] == "/preview":
                suffix = Path(attachment["name"]).suffix.lower()
                if suffix == ".pdf" and content.startswith(b"%PDF-"):
                    self.file_type = "application/pdf"
                elif suffix in (".txt",".tex",".md",".json",".tsv",".log",".bib"):
                    self.file_type = "text/plain; charset=utf-8"
                else:
                    fail(404, "This file has no inline preview.")
                disposition = "inline"
            self.download_header = disposition + "; filename*=UTF-8''" + quote(attachment["name"], safe="")
            return content
        fail(404, "This resource was not found.")

    def require_member(self, db, user_id, workspace_id, write=False):
        member = db.execute("SELECT role FROM members WHERE workspace_id = ? AND user_id = ?",
                            (workspace_id, user_id)).fetchone()
        if not member:
            fail(404, "Workspace not found.")
        if write and member["role"] == "viewer":
            fail(403, "Viewers can read records. An editor or owner can change them.")
        return member["role"]

    def experiment(self, db, experiment_id, user_id):
        experiment = db.execute(
            """SELECT e.*, u.name AS author FROM experiments e JOIN users u ON u.id = e.author_id
               JOIN members m ON m.workspace_id = e.workspace_id
               WHERE e.id = ? AND m.user_id = ?""", (experiment_id, user_id)
        ).fetchone()
        if not experiment:
            fail(404, "Experiment not found.")
        return experiment

    def timeline(self, db, workspace_id, query):
        start = query.get("start", [""])[0]
        end = query.get("end", [""])[0]
        if start:
            iso_date(start)
        if end:
            iso_date(end)
        if start and end and start > end:
            fail(400, "The start date must come before the end date.")
        projects = [row["project"] for row in db.execute(
            "SELECT DISTINCT project FROM experiments WHERE workspace_id = ? ORDER BY project", (workspace_id,)
        )]
        search = query.get("q", [""])[0].strip()[:150].lower()
        project = query.get("project", [""])[0]
        per_page = 15
        requested = query.get("page", [""])[0]
        page = max(1,int(requested)) if re.fullmatch(r"[0-9]{1,7}", requested) else 1
        order = "ASC" if query.get("order", [""])[0] == "old" else "DESC"
        kind = query.get("kind", [""])[0][:40]
        author = query.get("author", [""])[0]
        author_id = int(author) if re.fullmatch(r"[0-9]{1,15}", author) else 0
        bookmarked = query.get("bookmarks", [])
        if len(bookmarked) > 300 or any(not re.fullmatch(r"[0-9]{1,15}", item) for item in bookmarked):
            fail(400, "Invalid bookmark filter.")
        scope = "AND id IN (" + ",".join("?" for _ in bookmarked) + ")" if bookmarked else ""
        base = """WITH matches AS (
                  SELECT e.id, e.author_id, title, project, performed_on, problem, results, u.name AS author,
                      COALESCE((SELECT NULLIF(json_extract(r.snapshot,'$.kind'),'') FROM revisions r
                        WHERE r.experiment_id=e.id AND r.revision=e.revision),'Experiment') AS kind,
                      (SELECT count(*) FROM comments c WHERE c.experiment_id = e.id) AS comment_count,
                      (SELECT count(*) FROM attachments a WHERE a.experiment_id = e.id AND removed_revision IS NULL) AS file_count
               FROM experiments e JOIN users u ON u.id = e.author_id
               WHERE workspace_id = ? AND (? = '' OR performed_on >= ?) AND (? = '' OR performed_on <= ?)
                 AND (? = '' OR project = ?)
                 AND instr(lower(title || ' ' || problem || ' ' || results || ' ' || project), ?) > 0
               ) SELECT * FROM matches WHERE (?='' OR kind=?) AND (?=0 OR author_id=?) """ + scope
        values = (workspace_id,start,start,end,end,project,project,search,kind,kind,author_id,author_id,*bookmarked)
        if requested:
            total = db.execute("SELECT count(*) FROM (" + base + ")",values).fetchone()[0]
            pages = max(1,(total+per_page-1)//per_page)
            page = min(page,pages)
            rows = db.execute(f"{base} ORDER BY performed_on {order}, id {order} LIMIT ? OFFSET ?",
                              (*values,per_page,(page-1)*per_page))
            return {"experiments":[dict(row) for row in rows],"projects":projects,"page":page,"pages":pages,"total":total}
        rows = db.execute(f"{base} ORDER BY performed_on {order}, id {order}",values)
        return {"experiments": [dict(row) for row in rows], "projects": projects}

    def detail(self, db, experiment):
        experiment_id = experiment["id"]
        attachments = db.execute(
            """SELECT id, name, revision, removed_revision, caption, length(content) AS size, substr(content,1,12) AS header
               FROM attachments WHERE experiment_id = ? ORDER BY id""",
            (experiment_id,),
        )
        comments = db.execute(
            """SELECT c.id, c.body, c.created_at, u.name AS author FROM comments c
               JOIN users u ON u.id = c.author_id WHERE experiment_id = ? ORDER BY c.id""", (experiment_id,)
        )
        revisions = db.execute(
            """SELECT revision, created_at, snapshot, u.name AS editor FROM revisions r
               JOIN users u ON u.id = r.editor_id WHERE experiment_id = ? ORDER BY revision DESC""", (experiment_id,)
        )
        related = db.execute(
            """SELECT id, title, performed_on FROM experiments
               WHERE workspace_id = ? AND project = ? AND lower(problem) = lower(?) AND id <> ?
               ORDER BY performed_on DESC, id DESC""",
            (experiment["workspace_id"], experiment["project"], experiment["problem"], experiment_id),
        )
        return {
            **dict(experiment),
            "attachments": [{**{key: row[key] for key in ("id", "name", "revision", "removed_revision", "caption", "size")},
                             "photo_type": photo_type(row["header"])} for row in attachments],
            "comments": [dict(row) for row in comments],
            "revisions": [{**dict(row), "snapshot": json.loads(row["snapshot"])} for row in revisions],
            "related": [dict(row) for row in related],
        }

    def save_experiment(self, db, data, user_id, workspace_id, existing=None):
        latex = field(data, "latex", 48000, required=False, strip=False) if "latex" in data else None
        math_note = data.get("kind") in ("Derivation", "Proof", "Math notes", "Math paper", "Theorem", "Lemma") and bool(latex and latex.strip())
        values = {
            "project": field(data, "project", 100),
            "title": field(data, "title", 160),
            "performed_on": iso_date(field(data, "performed_on", 10)),
            "problem": field(data, "problem", 500, required=not math_note),
            "method": field(data, "method", 12000, required=not math_note),
            "results": field(data, "results", 12000, required=not math_note),
        }
        files = self.parse_files(data.get("attachments", []))
        fields = tuple(values[key] for key in FIELDS)
        if existing:
            expected = data.get("revision")
            if type(expected) is not int or expected != existing["revision"]:
                fail(409, "A teammate saved a newer revision. Copy your changes and reopen the experiment.")
            updated = db.execute(
                """UPDATE experiments SET project = ?, title = ?, performed_on = ?, problem = ?,
                   method = ?, results = ?, revision = revision + 1 WHERE id = ? AND revision = ?""",
                (*fields, existing["id"], expected),
            )
            if updated.rowcount != 1:
                fail(409, "A teammate saved a newer revision. Copy your changes and reopen the experiment.")
            experiment_id, revision = existing["id"], expected + 1
        else:
            experiment_id = db.execute(
                """INSERT INTO experiments (workspace_id, author_id, project, title, performed_on, problem, method, results)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""", (workspace_id, user_id, *fields),
            ).lastrowid
            revision = 1
        prior = json.loads(db.execute("SELECT snapshot FROM revisions WHERE experiment_id=? AND revision=?",
                           (experiment_id,revision-1)).fetchone()[0]) if existing else {}
        for key in ("kind","context","assets","quality","inputs"):
            values[key] = field(data,key,12000,required=False) if key in data else prior.get(key,"")
        values["latex"] = latex if latex is not None else prior.get("latex", "")
        for ref in values["inputs"].split():
            parts = ref.split("@")
            if len(parts)!=2 or not all(re.fullmatch(r"[1-9][0-9]{0,14}", p) for p in parts) or not db.execute(
                """SELECT 1 FROM revisions r JOIN experiments e ON e.id=r.experiment_id
                   WHERE workspace_id=? AND e.id=? AND r.revision=? AND e.id<>?""",
                (workspace_id,*parts,experiment_id)).fetchone():
                fail(400,"Select an existing input revision from this workspace.")
        db.execute("INSERT INTO revisions (experiment_id, revision, editor_id, snapshot) VALUES (?, ?, ?, ?)",
                   (experiment_id, revision, user_id, json.dumps(values, ensure_ascii=False)))
        db.executemany("INSERT INTO attachments (experiment_id, revision, name, content, caption) VALUES (?, ?, ?, ?, ?)",
                       [(experiment_id, revision, name, content, caption) for name, content, caption in files])
        return {"id": experiment_id}

    def catalog(self, db, workspace):
        rows = db.execute("""SELECT e.id, r.revision, r.snapshot, e.revision AS current, u.name AS author FROM experiments e
            JOIN revisions r ON r.experiment_id=e.id JOIN users u ON u.id=r.editor_id
            WHERE e.workspace_id=? ORDER BY e.id DESC,r.revision DESC""", (workspace,))
        return [{**json.loads(row["snapshot"]), "id": row["id"], "revision": row["revision"],
                 "current": row["current"], "author":row["author"]} for row in rows]

    @staticmethod
    def dependency_changes(records):
        index = {f"{item['id']}@{item['revision']}": item for item in records}
        changes = []
        for dependent, record in index.items():
            if record["revision"] != record["current"]:
                continue
            paths = [[ref] for ref in record.get("inputs","").split()]
            seen = {dependent}
            for path in paths:
                ref = path[-1]
                source = index.get(ref)
                if ref in seen or not source:
                    continue
                seen.add(ref)
                latest = f"{source['id']}@{source['current']}"
                if ref != latest and source["id"] != record["id"]:
                    changes.append({"dependent":dependent, "source":ref, "latest":latest, "via":path[:-1]})
                paths.extend([*path, child] for child in source.get("inputs","").split() if child not in seen)
        return changes

    def research(self, db, workspace, user, method):
        records = self.catalog(db, workspace)
        members = [dict(r) for r in db.execute("SELECT u.id,u.name FROM users u JOIN members m ON m.user_id=u.id WHERE workspace_id=?", (workspace,))]
        if method == "GET":
            reviewed = {}
            for row in db.execute("""SELECT r.payload,u.name FROM review_entries r JOIN users u ON u.id=r.author_id
                                     WHERE r.workspace_id=? AND r.kind='dependency-review' ORDER BY r.id""", (workspace,)):
                item = json.loads(row["payload"])
                reviewed[(item["dependent"],item["source"],item["latest"])] = {"note":item["note"],"reviewer":row["name"]}
            changes = self.dependency_changes(records)
            for change in changes:
                change["review"] = reviewed.get((change["dependent"],change["source"],change["latest"]))
            return {"records": records, "members": members, "dependency_changes":changes,
                    "handoffs": [dict(r) for r in db.execute("SELECT * FROM handoffs WHERE workspace=? ORDER BY id DESC", (workspace,))],
                    "collections": [dict(r) for r in db.execute("SELECT * FROM collections WHERE workspace=? ORDER BY id DESC", (workspace,))]}
        if method != "POST":
            fail(405, "Unsupported method.")
        data = self.body()
        index = {f"{r['id']}@{r['revision']}": r for r in records}
        refs = data.get("refs")
        if not isinstance(refs, list) or not refs or len(refs) > 100 or any(not isinstance(k, str) or k not in index for k in refs):
            fail(400, "Select valid workspace records.")
        record = index[refs[0]]
        action = data.get("action")
        if action == "collection":
            db.execute("INSERT INTO collections(workspace,name,records) VALUES(?,?,?)",
                       (workspace, field(data,"name",120), json.dumps(list(dict.fromkeys(refs)))))
        elif action == "assign":
            if data.get("assignee") not in [m["id"] for m in members]:
                fail(400, "Choose a workspace member.")
            db.execute("INSERT INTO handoffs(workspace,source,source_revision,assignee,question) VALUES(?,?,?,?,?)",
                       (workspace, record["id"], record["revision"], data["assignee"], field(data,"question",1000)))
        elif action == "answer":
            result = db.execute("""UPDATE handoffs SET answer=?,answer_revision=? WHERE id=? AND workspace=? AND assignee=?
                                   AND answer IS NULL AND source<>?""",
                                (record["id"], record["revision"], field(data,"request",30), workspace,user,record["id"]))
            if not result.rowcount:
                fail(409,"Choose an open request assigned to you and a different output record.")
        else:
            fail(400,"Unknown action.")
        return {"ok": True}

    def review(self, db, workspace, user, method):
        if method == "GET":
            rows = db.execute("""SELECT e.id,e.kind,e.payload,e.author_id,u.name AS author FROM review_entries e
                                 JOIN users u ON u.id=e.author_id WHERE e.workspace_id=? ORDER BY e.id DESC""", (workspace,))
            return [{"id": row["id"], "kind": row["kind"], "author": row["author"], "author_id":row["author_id"],
                     **json.loads(row["payload"])} for row in rows]
        if method != "POST":
            fail(405, "Unsupported method.")
        data = self.body()
        kind = data.get("kind")
        if kind == "dependency-review":
            values = {key:field(data,key,31) for key in ("dependent","source","latest")}
            if not any(all(change[key] == ref for key,ref in values.items())
                       for change in self.dependency_changes(self.catalog(db,workspace))):
                fail(409,"This dependency changed again. Reopen the review to see the latest revisions.")
            values["note"] = field(data,"note",2000)
        elif kind in ("comparison","repeat-comparison"):
            values = {"name": field(data, "name", 120),
                      "interpretation": field(data, "interpretation", 2000, required=False),
                      "question": field(data, "question", 1000, required=False)}
            refs = [field(data,"left",31)]
            if kind == "comparison":
                refs.append(field(data,"right",31))
                tolerance = field(data,"tolerance",30,required=False)
                if tolerance and not re.fullmatch(r"[0-9]+(?:\.[0-9]+)?",tolerance):
                    fail(400,"Enter a nonnegative decimal tolerance.")
                values["tolerance"] = tolerance
            else:
                repeats = data.get("repeats")
                if not isinstance(repeats,list) or not 2 <= len(repeats) <= 8:
                    fail(400,"Choose two to eight repeats.")
                refs.extend(repeats)
            for ref in refs:
                if not isinstance(ref,str):
                    fail(400,"Choose valid record revisions.")
                match = re.fullmatch(r"([1-9][0-9]{0,14})@([1-9][0-9]{0,14})", ref)
                if not match or not db.execute("""SELECT 1 FROM experiments e JOIN revisions r
                        ON e.id=r.experiment_id WHERE e.workspace_id=? AND e.id=? AND r.revision=?""",
                        (workspace, *match.groups())).fetchone():
                    fail(400, "Choose two revisions from this workspace.")
            if len({ref.split("@")[0] for ref in refs}) != len(refs):
                fail(400, "Choose different records.")
            values["left"] = refs[0]
            if kind == "comparison":
                values["right"] = refs[1]
            else:
                values["repeats"] = refs[1:]
        elif kind == "math-review":
            reference = field(data, "record", 31)
            match = re.fullmatch(r"([1-9][0-9]{0,14})@([1-9][0-9]{0,14})", reference)
            row = db.execute("""SELECT r.snapshot FROM revisions r JOIN experiments e ON e.id=r.experiment_id
                                WHERE e.workspace_id=? AND e.id=? AND r.revision=?""",
                             (workspace,*match.groups())).fetchone() if match else None
            if not row:
                fail(404, "Record revision not found in this workspace.")
            source = json.loads(row["snapshot"]).get("latex", "")
            line = data.get("line")
            if type(line) is not int or not 0 <= line <= (len(source.split("\n")) if source else 0):
                fail(400, "Choose a source line, or use 0 for the whole revision.")
            assignee = data.get("assignee")
            if type(assignee) is not int or not 0 < assignee < 10**15 or not db.execute(
                "SELECT 1 FROM members WHERE workspace_id=? AND user_id=?", (workspace,assignee)
            ).fetchone():
                fail(400, "Choose a workspace reviewer.")
            values = {"record":reference, "assignee":assignee, "line":line, "note":field(data,"note",2000),
                      "anchor":field(data,"anchor",180,required=False)}
        elif kind == "math-response":
            request = data.get("request")
            row = db.execute("SELECT payload FROM review_entries WHERE id=? AND workspace_id=? AND kind='math-review'",
                             (request,workspace)).fetchone() if type(request) is int and 0 < request < 10**15 else None
            if not row:
                fail(404, "Review request not found in this workspace.")
            status = field(data,"status",30)
            if status not in ("Comment","Request changes","Approve"):
                fail(400, "Choose a review response.")
            if status != "Comment" and json.loads(row["payload"])["assignee"] != user:
                fail(403, "The assigned reviewer can approve or request changes.")
            evidence = field(data,"evidence",50,required=False)
            if evidence:
                ref = re.fullmatch(r"record:([1-9][0-9]{0,14})@([1-9][0-9]{0,14})",evidence)
                comparison = re.fullmatch(r"comparison:([1-9][0-9]{0,14})",evidence)
                found = db.execute("""SELECT 1 FROM revisions r JOIN experiments e ON e.id=r.experiment_id
                                      WHERE e.workspace_id=? AND e.id=? AND r.revision=?""",
                                   (workspace,*ref.groups())).fetchone() if ref else None
                if comparison:
                    found = db.execute("SELECT 1 FROM review_entries WHERE workspace_id=? AND kind='comparison' AND id=?",
                                       (workspace,comparison[1])).fetchone()
                if not found:
                    fail(400,"Choose evidence from this workspace.")
            values = {"request":request, "status":status, "note":field(data,"note",2000), "evidence":evidence}
        elif kind == "annotation":
            attachment = data.get("attachment")
            if type(attachment) is not int or not 0 < attachment < 10**15:
                fail(400, "Choose a photo.")
            row = db.execute("""SELECT substr(a.content,1,12) AS header FROM attachments a
                JOIN experiments e ON e.id=a.experiment_id WHERE a.id=? AND e.workspace_id=?""",
                (attachment, workspace)).fetchone()
            if not row or not photo_type(row["header"]):
                fail(404, "Photo not found in this workspace.")
            values = {"attachment": attachment, "note": field(data, "note", 1000)}
            for key in ("x", "y"):
                position = data.get(key)
                if type(position) not in (int, float) or not 0 <= position <= 100:
                    fail(400, "Choose a position between 0 and 100.")
                values[key] = position
        elif kind == "reply":
            annotation = data.get("annotation")
            if type(annotation) is not int or not 0 < annotation < 10**15 or not db.execute(
                "SELECT 1 FROM review_entries WHERE id=? AND workspace_id=? AND kind='annotation'",
                (annotation, workspace),
            ).fetchone():
                fail(404, "Annotation not found in this workspace.")
            values = {"annotation": annotation, "note": field(data, "note", 1000)}
        elif kind == "equipment":
            values = {"asset": field(data, "asset", 120), "date": iso_date(field(data, "date", 10)),
                      "event": field(data, "event", 80), "note": field(data, "note", 1000)}
            if values["event"] not in ("Calibration", "Issue", "Maintenance", "Note"):
                fail(400, "Choose an equipment event.")
        elif kind == "template":
            values = {"name": field(data, "name", 120),
                      "problem": field(data, "problem", 500, required=False),
                      **{key: field(data, key, 12000, required=False)
                         for key in ("method", "context", "assets", "requirements", "criteria")}}
        else:
            fail(400, "Unknown review entry.")
        created = db.execute("INSERT INTO review_entries(workspace_id,author_id,kind,payload) VALUES (?,?,?,?)",
                   (workspace, user, kind, json.dumps(values, ensure_ascii=False)))
        return {"ok": True, "id": created.lastrowid}

    def parse_files(self, files):
        if not isinstance(files, list) or len(files) > 3:
            fail(400, "Upload up to three files at a time.")
        parsed = []
        for file in files:
            if not isinstance(file, dict):
                fail(400, "Invalid attachment.")
            name = field(file, "name", 240)
            if any(char in name for char in "/\\\r\n\0"):
                fail(400, "Invalid attachment name.")
            encoded = field(file, "data", 4 * ((MAX_FILE_BYTES + 2) // 3), required=False)
            try:
                content = base64.b64decode(encoded, validate=True)
            except (ValueError, binascii.Error):
                fail(400, "Invalid attachment content.")
            if len(content) > MAX_FILE_BYTES:
                fail(413, "Each attachment must be at most 5 MiB.")
            validate_attachment(name,content)
            caption = field(file, "caption", 300, required=False)
            if (file.get("photo") is True or caption) and not photo_type(content):
                fail(400, f"{name} must be a JPEG, PNG or WebP image.")
            parsed.append((name, content, caption))
        return parsed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run the LabTrace development server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8000, type=int)
    parser.add_argument("--database", type=Path, default=ROOT / "labtrace.sqlite3")
    args = parser.parse_args()
    with LabServer((args.host, args.port), args.database) as server:
        print(f"LabTrace is ready at http://{args.host}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
