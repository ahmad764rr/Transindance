"""Custom module: find research that relies on an outdated source.

The citations table is a graph. Each revision is a point and each citation is
an arrow to the exact revision it used. If a source now has a newer revision,
every record that reaches the old one must be checked, directly or through
other records.
"""
from collections import deque

from flask import Blueprint
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from helpers import current_user, fail, json_body, require_role, save, text
from models import DependencyCheck, Handoff, Member, Record, Revision, db
from records import revision_json

routes = Blueprint("dependencies", __name__)


def find_outdated_sources(revisions):
    """Walk the arrows from each current revision with a breadth-first search."""
    by_key = {(item.record_id, item.number): item for item in revisions}
    latest = {item.record_id: item.record.current_revision for item in revisions}
    found = []
    for start in revisions:
        if start.number != latest[start.record_id]:
            continue                                        # Only current work needs checking
        queue = deque([(start, [])])                        # (revision, path used to reach it)
        seen = set()
        while queue:
            item, path = queue.popleft()
            for citation in item.citations:
                key = (citation.source_id, citation.source_revision)
                if key in seen:
                    continue
                seen.add(key)
                if key[1] != latest[key[0]] and key[0] != start.record_id:
                    found.append({"record": f"{start.record_id}@{start.number}",
                                  "source": f"{key[0]}@{key[1]}",
                                  "latest": f"{key[0]}@{latest[key[0]]}",
                                  "via": path})
                queue.append((by_key[key], path + [f"{key[0]}@{key[1]}"]))
    return found


def load_revisions(workspace_id):
    return db.session.scalars(
        select(Revision).join(Record, Record.id == Revision.record_id).where(Record.workspace_id == workspace_id)
        .options(selectinload(Revision.citations), selectinload(Revision.record), selectinload(Revision.editor))
        .order_by(Revision.record_id.desc(), Revision.number.desc())).all()


def outdated_with_checks(workspace_id, revisions):
    """Add the teammate's note to each outdated source that someone has already checked."""
    checks = {}
    for item in db.session.scalars(select(DependencyCheck).where(DependencyCheck.workspace_id == workspace_id)):
        key = (f"{item.record_id}@{item.revision}", f"{item.source_id}@{item.cited_revision}",
               f"{item.source_id}@{item.latest_revision}")
        checks[key] = {"note": item.note, "reviewer": item.reviewer.name}
    changes = find_outdated_sources(revisions)
    for change in changes:
        change["check"] = checks.get((change["record"], change["source"], change["latest"]))
    return changes


@routes.get("/api/workspaces/<int:workspace_id>/catalog")
def catalog(workspace_id):
    """Everything the library, mathematics and dependency views need."""
    require_role(workspace_id, "viewer")
    revisions = load_revisions(workspace_id)
    members = db.session.scalars(select(Member).where(Member.workspace_id == workspace_id))
    handoffs = db.session.scalars(select(Handoff).where(Handoff.workspace_id == workspace_id)
                                  .order_by(Handoff.id.desc()))
    return {
        "records": [{**revision_json(item), "id": item.record_id, "revision": item.number,
                     "current": item.record.current_revision, "author": item.editor.name} for item in revisions],
        "members": [{"id": item.user_id, "name": item.user.name} for item in members],
        "changes": outdated_with_checks(workspace_id, revisions),
        "handoffs": [{"id": item.id, "source": f"{item.record_id}@{item.revision}", "assignee": item.assignee_id,
                      "question": item.question,
                      "answer": f"{item.answer_id}@{item.answer_revision}" if item.answer_id else None}
                     for item in handoffs]}


@routes.post("/api/workspaces/<int:workspace_id>/dependency-checks")
def mark_checked(workspace_id):
    require_role(workspace_id, "editor")
    data = json_body()
    note = text(data, "note", 2000)
    wanted = tuple(data.get(key) for key in ("record", "source", "latest"))
    changes = find_outdated_sources(load_revisions(workspace_id))
    if wanted not in [(item["record"], item["source"], item["latest"]) for item in changes]:
        fail(409, "This source changed again. Reopen the list to see the latest revision.")
    (record_id, revision), (source_id, cited), (_, latest) = (map(int, item.split("@")) for item in wanted)
    db.session.add(DependencyCheck(workspace_id=workspace_id, reviewer_id=current_user().id, note=note,
                                   record_id=record_id, revision=revision, source_id=source_id,
                                   cited_revision=cited, latest_revision=latest))
    save(workspace_id, "Dependency checked", view="dependencies")
    return {"ok": True}, 201
