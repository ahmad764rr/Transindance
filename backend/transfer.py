"""Data export, import and bulk operations for one workspace.

Export
  GET  /api/workspaces/<id>/export.json   Everything: every revision, source, file, comment and the equipment log
  GET  /api/workspaces/<id>/export.csv    The current revision of each record, one row each, for spreadsheets
Import
  POST /api/workspaces/<id>/import?preview=1   Checks a JSON export and reports what it holds, saving nothing
  POST /api/workspaces/<id>/import             Adds it to the workspace as new records
Bulk operations
  POST /api/workspaces/<id>/records/bulk  {"action": "move", "ids": [...], "project": "..."}
                                          {"action": "delete", "ids": [...]}
"""
import base64
import csv
import io
import json
from datetime import datetime, timezone

from flask import Blueprint, Response, request
from sqlalchemy import delete, select

from files import read_uploads
from helpers import ApiError, choice, current_user, fail, iso_date, json_body, require_role, save, text
from models import Attachment, Citation, Comment, EquipmentEvent, Record, Revision, Workspace, db
from records import CONTENT, add_revision, claim_next_revision, read_form

routes = Blueprint("transfer", __name__)
FORMAT = "labtrace-workspace"
VERSION = 1
MAX_RECORDS = 500
MAX_REVISIONS = 100            # Per record
MAX_FILES = 30                 # Per record
MAX_COMMENTS = 500             # Per record
MAX_EQUIPMENT = 2000
MAX_BULK = 100
EQUIPMENT_EVENTS = ("Calibration", "Issue", "Maintenance", "Note")


def file_name(workspace, suffix):
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    safe = "".join(character if character.isascii() and character.isalnum() else " " for character in workspace.name)
    safe = "-".join(safe.split()) or "workspace"
    return f"labtrace-{safe[:40]}-{stamp}.{suffix}"


def as_download(body, content_type, name):
    return Response(body, content_type=content_type, headers={"Content-Disposition": f'attachment; filename="{name}"'})


def records_of(workspace_id):
    return db.session.scalars(select(Record).where(Record.workspace_id == workspace_id).order_by(Record.id)).all()


# ---------- Export ----------

@routes.get("/api/workspaces/<int:workspace_id>/export.json")
def export_json(workspace_id):
    require_role(workspace_id, "viewer")
    workspace = db.session.get(Workspace, workspace_id)
    data = {
        "format": FORMAT, "version": VERSION, "workspace": workspace.name,
        "exported_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "records": [{
            "key": record.id,
            "author": record.author.name,
            "revisions": [{
                "number": revision.number, "created_at": revision.created_at, "editor": revision.editor.name,
                **{key: getattr(revision, key) for key in CONTENT},
                "sources": [f"{item.source_id}@{item.source_revision}" for item in revision.citations],
            } for revision in reversed(record.revisions)],          # Oldest first
            "files": [{
                "name": file.name, "caption": file.caption, "added_revision": file.added_revision,
                "removed_revision": file.removed_revision, "data": base64.b64encode(file.content).decode(),
            } for file in record.attachments],
            "comments": [{"author": item.author.name, "created_at": item.created_at, "body": item.body}
                         for item in record.comments],
        } for record in records_of(workspace_id)],
        "equipment": [{"asset": item.asset, "event": item.event, "date": item.date, "note": item.note,
                       "author": item.author.name} for item in db.session.scalars(
            select(EquipmentEvent).where(EquipmentEvent.workspace_id == workspace_id).order_by(EquipmentEvent.id))],
    }
    return as_download(json.dumps(data, ensure_ascii=False, indent=1), "application/json",
                       file_name(workspace, "json"))


def spreadsheet_safe(value):
    """Stop a spreadsheet from running a cell that starts like a formula (CSV injection)."""
    value = str(value)
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


@routes.get("/api/workspaces/<int:workspace_id>/export.csv")
def export_csv(workspace_id):
    require_role(workspace_id, "viewer")
    columns = ("id", "revision", "kind", "project", "title", "performed_on", "author",
               "problem", "method", "results", "context", "assets", "quality", "sources")
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(columns)
    for record in records_of(workspace_id):
        latest = record.latest
        row = {"id": record.id, "revision": latest.number, "author": record.author.name,
               "sources": " ".join(f"{item.source_id}@{item.source_revision}" for item in latest.citations),
               **{key: getattr(latest, key) for key in CONTENT}}
        writer.writerow(spreadsheet_safe(row[column]) for column in columns)
    # The byte order mark lets Excel read accents and Arabic correctly
    return as_download("﻿" + output.getvalue(), "text/csv; charset=utf-8",
                       file_name(db.session.get(Workspace, workspace_id), "csv"))


# ---------- Import ----------

def listed(data, key, limit, place):
    value = data.get(key, [])
    if not isinstance(value, list) or len(value) > limit:
        fail(400, f"{place}: \"{key}\" must be a list of at most {limit} items.")
    return value


def an_object(value, place):
    if not isinstance(value, dict):
        fail(400, f"{place} must be a JSON object.")
    return value


def at(place, check, *args):
    """Run one check and name the place in the file if it fails, for example "Record 3, revision 2"."""
    try:
        return check(*args)
    except ApiError as error:
        fail(error.status, f"{place}: {error.message}")


@routes.post("/api/workspaces/<int:workspace_id>/import")
def import_workspace(workspace_id):
    require_role(workspace_id, "editor")
    user = current_user()
    data = json_body()
    if data.get("format") != FORMAT or data.get("version") != VERSION:
        fail(400, "This is not a LabTrace workspace export (version 1).")
    items = listed(data, "records", MAX_RECORDS, "The file")
    equipment = listed(data, "equipment", MAX_EQUIPMENT, "The file")

    # Pass 1: records, revisions, files and comments. Sources wait, because they may point at later records.
    imported = {}          # key in the file -> (new Record, number of revisions)
    pending_sources = []   # (record, revision number, references, place)
    counts = {"records": 0, "revisions": 0, "files": 0, "comments": 0, "equipment": 0}
    for index, item in enumerate(items, start=1):
        item = an_object(item, f"Record {index}")
        key = str(item.get("key", ""))
        if not key or len(key) > 20 or key in imported:
            fail(400, f"Record {index}: each record needs its own short \"key\".")
        revisions = listed(item, "revisions", MAX_REVISIONS, f"Record {index}")
        if not revisions:
            fail(400, f"Record {index}: a record needs at least one revision.")
        record = Record(workspace_id=workspace_id, author_id=user.id, current_revision=len(revisions))
        db.session.add(record)
        db.session.flush()
        for number, revision in enumerate(revisions, start=1):
            place = f"Record {index}, revision {number}"
            revision = an_object(revision, place)
            if revision.get("number", number) != number:
                fail(400, f"{place}: revisions must be numbered 1, 2, 3... in order.")
            form = at(place, read_form, record, {**revision, "inputs": "", "attachments": []})
            add_revision(record, number, user, form)
            references = revision.get("sources", [])
            if not isinstance(references, list) or len(references) > 200:
                fail(400, f"{place}: \"sources\" must be a list.")
            pending_sources.append((record, number, references, place))
        for position, file in enumerate(listed(item, "files", MAX_FILES, f"Record {index}"), start=1):
            place = f"Record {index}, file {position}"
            file = an_object(file, place)
            upload = at(place, read_uploads_one, file)
            added, removed = file.get("added_revision", 1), file.get("removed_revision")
            if not isinstance(added, int) or not 1 <= added <= len(revisions) or not (
                    removed is None or (isinstance(removed, int) and added < removed <= len(revisions))):
                fail(400, f"{place}: its revision numbers do not match the record.")
            db.session.add(Attachment(record_id=record.id, added_revision=added, removed_revision=removed, **upload))
            counts["files"] += 1
        for position, comment in enumerate(listed(item, "comments", MAX_COMMENTS, f"Record {index}"), start=1):
            place = f"Record {index}, comment {position}"
            comment = an_object(comment, place)
            origin = ", ".join(filter(None, (at(place, text, comment, "author", 80, False),
                                             at(place, text, comment, "created_at", 20, False)[:10])))
            body = at(place, text, comment, "body", 3800)
            db.session.add(Comment(record_id=record.id, author_id=user.id,
                                   body=f"Imported · {origin}\n\n{body}" if origin else f"Imported\n\n{body}"))
            counts["comments"] += 1
        imported[key] = (record, len(revisions))
        counts["records"] += 1
        counts["revisions"] += len(revisions)

    # Pass 2: sources, now that every record of the file exists
    for record, number, references, place in pending_sources:
        for reference in set(references):
            source_key, _, source_number = str(reference).partition("@")
            target = imported.get(source_key)
            if not target or not source_number.isdecimal() or not 1 <= int(source_number) <= target[1]:
                fail(400, f"{place}: the source \"{reference}\" is not a revision in this file.")
            if target[0].id == record.id:
                fail(400, f"{place}: a record cannot cite itself.")
            db.session.add(Citation(record_id=record.id, revision=number,
                                    source_id=target[0].id, source_revision=int(source_number)))

    for position, event in enumerate(equipment, start=1):
        place = f"Equipment entry {position}"
        event = an_object(event, place)
        db.session.add(EquipmentEvent(
            workspace_id=workspace_id, author_id=user.id, asset=at(place, text, event, "asset", 120),
            date=at(place, iso_date, at(place, text, event, "date", 10)),
            event=at(place, choice, event, "event", EQUIPMENT_EVENTS), note=at(place, text, event, "note", 1000)))
        counts["equipment"] += 1
    db.session.flush()       # Lets the database check every foreign key before anything is kept

    summary = {**counts, "workspace": str(data.get("workspace", ""))[:100],
               "titles": [record.latest.title for record, _ in list(imported.values())[:8]]}
    if request.args.get("preview"):
        db.session.rollback()          # A preview checks everything and keeps nothing
        return {**summary, "preview": True}
    save(workspace_id, "Records imported", f"{counts['records']} records")
    return summary, 201


def read_uploads_one(file):
    """The same checks as a file sent with a record: type, size and content."""
    return read_uploads([{"name": file.get("name"), "data": file.get("data"), "caption": file.get("caption")}])[0]


# ---------- Bulk operations ----------

def chosen_records(workspace_id, ids):
    if not isinstance(ids, list) or not ids or len(ids) > MAX_BULK or not all(isinstance(item, int) for item in ids):
        fail(400, f"Choose between 1 and {MAX_BULK} records.")
    records = db.session.scalars(select(Record).where(Record.id.in_(set(ids)), Record.workspace_id == workspace_id)).all()
    if len(records) != len(set(ids)):
        fail(404, "Some of the chosen records were not found.")
    return records


@routes.post("/api/workspaces/<int:workspace_id>/records/bulk")
def bulk(workspace_id):
    member = require_role(workspace_id, "editor")
    data = json_body()
    action = choice(data, "action", ("move", "delete"))
    records = chosen_records(workspace_id, data.get("ids"))
    if action == "move":
        return move_records(workspace_id, records, text(data, "project", 100))
    return delete_records(workspace_id, member, records)


def move_records(workspace_id, records, project):
    """Give each record a new revision with the new project. Its other fields and sources stay the same."""
    user, moved = current_user(), 0
    for record in records:
        before = record.latest
        if before.project == project:
            continue
        number = claim_next_revision(record, record.current_revision)
        add_revision(record, number, user, {
            "fields": {**{key: getattr(before, key) for key in CONTENT}, "project": project},
            "sources": {(item.source_id, item.source_revision) for item in before.citations}, "uploads": []})
        moved += 1
    if moved:
        save(workspace_id, "Records moved", f"{moved} to {project}")
    return {"moved": moved}


def delete_records(workspace_id, member, records):
    """Delete several records. A record that something outside the selection cites must stay."""
    user = current_user()
    if member.role != "owner" and any(record.author_id != user.id for record in records):
        fail(403, "Only the author or the workspace owner can delete these records.")
    chosen = {record.id for record in records}
    citing = db.session.execute(select(Citation.record_id, Citation.source_id).where(
        Citation.source_id.in_(chosen))).all()
    outside = {record_id for record_id, _ in citing if record_id not in chosen}
    if outside:
        titles = [db.session.get(Record, record_id).latest.title for record_id in list(outside)[:3]]
        fail(409, "Other research cites the chosen records: " + ", ".join(titles))
    # Delete records that nothing left cites first, so the sources go last
    remaining = {record.id: record for record in records}
    while remaining:
        cited = {source for record_id, source in citing if record_id in remaining and source != record_id}
        free = [record for record_id, record in remaining.items() if record_id not in cited]
        if not free:
            fail(409, "These records cite each other in a loop. Delete them one at a time.")
        for record in free:
            db.session.execute(delete(Record).where(Record.id == record.id))   # Cascades to revisions and files
            del remaining[record.id]
    save(workspace_id, "Records deleted", f"{len(records)} records")
    return {"deleted": len(records)}
