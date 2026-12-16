"""Research records: search, revisions, comments and files."""
from urllib.parse import quote

from flask import Blueprint, Response, request
from sqlalchemy import delete, or_, select, update

from files import PREVIEW_TYPES, extension, read_uploads
from helpers import choice, current_user, fail, find_revision, iso_date, json_body, require_role, save, text
from models import Attachment, Citation, Comment, Record, Revision, User, db

routes = Blueprint("records", __name__)
PER_PAGE = 15
MATH_KINDS = ("Math paper", "Proof", "Derivation", "Theorem", "Lemma", "Math notes")
KINDS = ("Experiment", "Dataset", "Analysis", "Simulation", "Simulation validation", "Baseline comparison",
         "Field observation", "Decision", "Workaround", *MATH_KINDS)
CONTENT = ("kind", "project", "title", "performed_on", "problem", "method", "results",
           "context", "assets", "quality", "latex")


def revision_json(revision):
    """One revision as the browser sees it. "inputs" lists cited revisions such as "4@1 7@2"."""
    return {**{key: getattr(revision, key) for key in CONTENT},
            "inputs": " ".join(f"{item.source_id}@{item.source_revision}" for item in revision.citations)}


def find_record(record_id, role):
    record = db.session.get(Record, record_id)
    if not record:
        fail(404, "Record not found.")
    require_role(record.workspace_id, role)
    return record


# ---------- Search ----------

@routes.get("/api/workspaces/<int:workspace_id>/records")
def search_records(workspace_id):
    require_role(workspace_id, "viewer")
    args = request.args
    query = select(Record).join(Record.latest).where(Record.workspace_id == workspace_id)
    if args.get("start"):
        query = query.where(Revision.performed_on >= iso_date(args["start"]))
    if args.get("end"):
        query = query.where(Revision.performed_on <= iso_date(args["end"]))
    if args.get("project"):
        query = query.where(Revision.project == args["project"])
    if args.get("kind"):
        query = query.where(Revision.kind == args["kind"])
    if args.get("author"):
        query = query.where(Record.author_id == args.get("author", type=int))
    if args.get("bookmarks"):
        query = query.where(Record.id.in_([int(item) for item in args["bookmarks"].split(",")[:300] if item.isdecimal()]))
    if args.get("q"):
        words = args["q"][:150]
        query = query.where(or_(*(column.contains(words, autoescape=True) for column in
                                  (Revision.title, Revision.problem, Revision.results, Revision.project))))
    if args.get("order") == "old":
        query = query.order_by(Revision.performed_on, Record.id)
    else:
        query = query.order_by(Revision.performed_on.desc(), Record.id.desc())
    page = db.paginate(query, page=max(1, args.get("page", 1, type=int)), per_page=PER_PAGE, error_out=False)
    if page.pages and page.page > page.pages:
        page = db.paginate(query, page=page.pages, per_page=PER_PAGE)
    projects = db.session.scalars(select(Revision.project).join(Record, Record.id == Revision.record_id).where(
        Record.workspace_id == workspace_id, Record.current_revision == Revision.number)
        .distinct().order_by(Revision.project)).all()
    return {"records": [summary_json(record) for record in page.items], "projects": projects,
            "page": page.page, "pages": max(1, page.pages), "total": page.total}


def summary_json(record):
    latest = record.latest
    return {"id": record.id, "author": record.author.name, "kind": latest.kind, "title": latest.title,
            "project": latest.project, "performed_on": latest.performed_on, "problem": latest.problem,
            "results": latest.results, "comment_count": len(record.comments),
            "file_count": sum(not file.removed_revision for file in record.attachments)}


# ---------- One record ----------

@routes.get("/api/records/<int:record_id>")
def read_record(record_id):
    record = find_record(record_id, "viewer")
    return {"id": record.id, "workspace_id": record.workspace_id, "author": record.author.name,
            "author_id": record.author_id, "revision": record.current_revision, **revision_json(record.latest),
            "attachments": [{key: getattr(file, key) for key in (
                "id", "name", "caption", "size", "photo_type", "added_revision", "removed_revision")}
                for file in record.attachments],
            "comments": [{"id": item.id, "body": item.body, "created_at": item.created_at,
                          "author": item.author.name} for item in record.comments],
            "revisions": [{"revision": item.number, "created_at": item.created_at, "editor": item.editor.name,
                           "snapshot": revision_json(item)} for item in record.revisions]}


@routes.post("/api/workspaces/<int:workspace_id>/records")
def create_record(workspace_id):
    require_role(workspace_id, "editor")
    record = save_new_record(workspace_id, current_user(), json_body())
    save(workspace_id, "Record created", record.latest.title, f"notebook/{record.id}")
    return {"id": record.id}, 201


def save_new_record(workspace_id, user, data):
    record = Record(workspace_id=workspace_id, author_id=user.id)
    db.session.add(record)
    db.session.flush()                  # Gives the record its id
    add_revision(record, 1, user, read_form(record, data))
    return record


@routes.put("/api/records/<int:record_id>")
def edit_record(record_id):
    record = find_record(record_id, "editor")
    data = json_body()
    expected = data.get("revision")
    if not isinstance(expected, int):
        fail(400, "Send the revision you are editing.")
    if expected != record.current_revision:
        fail(409, "A teammate saved a newer revision. Copy your changes and reopen the record.")
    form = read_form(record, data)
    if same_as_latest(record, form):
        # Nothing changed, so keep the history clean instead of adding an identical revision.
        return {"id": record.id, "revision": record.current_revision, "unchanged": True}
    number = claim_next_revision(record, expected)
    add_revision(record, number, current_user(), form)
    save(record.workspace_id, "Record edited", form["fields"]["title"], f"notebook/{record.id}")
    return {"id": record.id, "revision": number}


def same_as_latest(record, form):
    """True when the form has no new files and every field and source equals the current revision."""
    latest = record.latest
    return (not form["uploads"]
            and form["fields"] == {key: getattr(latest, key) for key in CONTENT}
            and form["sources"] == {(item.source_id, item.source_revision) for item in latest.citations})


def claim_next_revision(record, expected):
    """Optimistic locking: the update only matches if nobody has saved since the user opened the record."""
    if not isinstance(expected, int):
        fail(400, "Send the revision you are editing.")
    result = db.session.execute(
        update(Record).where(Record.id == record.id, Record.current_revision == expected)
        .values(current_revision=Record.current_revision + 1))
    if result.rowcount != 1:
        fail(409, "A teammate saved a newer revision. Copy your changes and reopen the record.")
    return expected + 1


def read_form(record, data):
    """Check the form and return its fields, the source revisions it cites and its new files."""
    kind = choice(data, "kind", KINDS)
    latex = text(data, "latex", 48000, required=False)
    needs_summary = not (kind in MATH_KINDS and latex)      # LaTeX can replace the summary fields
    fields = {
        "kind": kind, "latex": latex,
        "project": text(data, "project", 100), "title": text(data, "title", 160),
        "performed_on": iso_date(text(data, "performed_on", 10)),
        "problem": text(data, "problem", 500, needs_summary),
        "method": text(data, "method", 12000, needs_summary),
        "results": text(data, "results", 12000, needs_summary),
        "context": text(data, "context", 12000, False), "assets": text(data, "assets", 12000, False),
        "quality": text(data, "quality", 12000, False)}
    sources = set()
    for reference in set(text(data, "inputs", 4000, False).split()):
        source = find_revision(record.workspace_id, reference)
        if source.record_id == record.id:
            fail(400, "A record cannot cite itself.")
        sources.add((source.record_id, source.number))
    return {"fields": fields, "sources": sources, "uploads": read_uploads(data.get("attachments", []))}


def add_revision(record, number, user, form):
    """Store a checked form (see read_form) as a new revision with its citations and files."""
    db.session.add(Revision(record_id=record.id, number=number, editor_id=user.id, **form["fields"]))
    db.session.flush()
    for source_id, source_revision in form["sources"]:
        db.session.add(Citation(record_id=record.id, revision=number,
                                source_id=source_id, source_revision=source_revision))
    for upload in form["uploads"]:
        db.session.add(Attachment(record_id=record.id, added_revision=number, **upload))


@routes.delete("/api/records/<int:record_id>")
def delete_record(record_id):
    record = find_record(record_id, "editor")
    user = current_user()
    if record.author_id != user.id and require_role(record.workspace_id, "editor").role != "owner":
        fail(403, "Only the author or the workspace owner can delete this record.")
    citing = db.session.scalars(select(Record).join(Citation, Citation.record_id == Record.id).where(
        Citation.source_id == record.id).distinct()).all()
    if citing:
        fail(409, "Other research cites this record: " + ", ".join(item.latest.title for item in citing[:3]))
    workspace_id, title = record.workspace_id, record.latest.title
    db.session.execute(delete(Record).where(Record.id == record_id))     # Cascades to its revisions and files
    save(workspace_id, "Record deleted", title)
    return {"ok": True}


@routes.post("/api/records/<int:record_id>/comments")
def add_comment(record_id):
    record = find_record(record_id, "editor")
    db.session.add(Comment(record_id=record.id, author_id=current_user().id, body=text(json_body(), "body", 4000)))
    save(record.workspace_id, "Comment posted", record.latest.title, f"notebook/{record.id}")
    return {"ok": True}, 201


# ---------- Files ----------

@routes.get("/api/attachments/<int:file_id>")
@routes.get("/api/attachments/<int:file_id>/<view>")
def read_file(file_id, view="download"):
    file = db.session.get(Attachment, file_id)
    if not file:
        fail(404, "File not found.")
    find_record(file.record_id, "viewer")
    if view == "photo" and file.photo_type:
        content_type = file.photo_type
    elif view == "preview" and extension(file.name) in PREVIEW_TYPES:
        content_type = PREVIEW_TYPES[extension(file.name)]
    elif view == "download":
        content_type = "application/octet-stream"
    else:
        fail(404, "This file has no preview.")
    disposition = "attachment" if view == "download" else "inline"
    return Response(file.content, content_type=content_type, headers={
        "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(file.name, safe='')}"})


@routes.delete("/api/attachments/<int:file_id>")
def remove_file(file_id):
    """Hide the file from the next revision on. Earlier revisions still show it."""
    file = db.session.get(Attachment, file_id)
    if not file or file.removed_revision:
        fail(404, "File not found.")
    record = find_record(file.record_id, "editor")
    before = record.latest
    number = claim_next_revision(record, json_body().get("revision"))
    db.session.add(Revision(record_id=record.id, number=number, editor_id=current_user().id,
                            **{key: getattr(before, key) for key in CONTENT}))
    db.session.flush()
    for item in before.citations:
        db.session.add(Citation(record_id=record.id, revision=number,
                                source_id=item.source_id, source_revision=item.source_revision))
    file.removed_revision = number
    save(record.workspace_id, "File removed", file.name, f"notebook/{record.id}")
    return {"ok": True}
