"""Team review tools: handoffs, comparisons, math reviews, photo notes and the equipment log."""
from flask import Blueprint
from sqlalchemy import select

from helpers import choice, current_user, fail, find_revision, iso_date, json_body, require_role, save, text
from models import (Attachment, Comparison, EquipmentEvent, Handoff, MathResponse, MathReview, Member, PhotoNote,
                    Record, db)

routes = Blueprint("reviews", __name__)


def in_workspace(model, workspace_id):
    return db.session.scalars(select(model).where(model.workspace_id == workspace_id).order_by(model.id.desc()))


def find_assignee(workspace_id, user_id):
    if not isinstance(user_id, int) or not db.session.get(Member, (workspace_id, user_id)):
        fail(400, "Choose a workspace member.")
    return user_id


@routes.get("/api/workspaces/<int:workspace_id>/reviews")
def read_reviews(workspace_id):
    require_role(workspace_id, "viewer")
    notes = db.session.scalars(select(PhotoNote).join(Attachment).join(Record)
                               .where(Record.workspace_id == workspace_id).order_by(PhotoNote.id))
    return {
        "comparisons": [{"id": item.id, "name": item.name, "left": f"{item.left_id}@{item.left_revision}",
                         "right": f"{item.right_id}@{item.right_revision}", "question": item.question,
                         "interpretation": item.interpretation} for item in in_workspace(Comparison, workspace_id)],
        "equipment": [{"asset": item.asset, "event": item.event, "date": item.date, "note": item.note,
                       "author": item.author.name} for item in in_workspace(EquipmentEvent, workspace_id)],
        "math": [{"id": item.id, "record": f"{item.record_id}@{item.revision}", "line": item.line,
                  "note": item.note, "author": item.author.name, "author_id": item.author_id,
                  "assignee": item.assignee_id, "responses": [
                      {"status": reply.status, "note": reply.note, "author": reply.author.name}
                      for reply in item.responses]} for item in in_workspace(MathReview, workspace_id)],
        "photo_notes": [{"id": item.id, "attachment": item.attachment_id, "parent": item.parent_id, "x": item.x,
                         "y": item.y, "note": item.note, "author": item.author.name} for item in notes]}


@routes.post("/api/workspaces/<int:workspace_id>/handoffs")
def ask_teammate(workspace_id):
    require_role(workspace_id, "editor")
    data = json_body()
    source = find_revision(workspace_id, data.get("record"))
    db.session.add(Handoff(workspace_id=workspace_id, record_id=source.record_id, revision=source.number,
                           assignee_id=find_assignee(workspace_id, data.get("assignee")),
                           question=text(data, "question", 1000)))
    save(workspace_id, "Question assigned", data["question"][:100], "team")
    return {"ok": True}, 201


@routes.post("/api/handoffs/<int:handoff_id>/answer")
def answer_handoff(handoff_id):
    handoff = db.session.get(Handoff, handoff_id)
    if not handoff:
        fail(404, "Question not found.")
    require_role(handoff.workspace_id, "editor")
    if handoff.assignee_id != current_user().id or handoff.answer_id:
        fail(409, "Only the assigned teammate can answer, and only once.")
    answer = find_revision(handoff.workspace_id, json_body().get("record"))
    if answer.record_id == handoff.record_id:
        fail(400, "Answer with a different record.")
    handoff.answer_id, handoff.answer_revision = answer.record_id, answer.number
    save(handoff.workspace_id, "Question answered", handoff.question[:100], "team")
    return {"ok": True}


@routes.post("/api/workspaces/<int:workspace_id>/comparisons")
def save_comparison(workspace_id):
    require_role(workspace_id, "editor")
    data = json_body()
    left, right = (find_revision(workspace_id, data.get(side)) for side in ("left", "right"))
    if left.record_id == right.record_id:
        fail(400, "Choose two different records.")
    item = Comparison(workspace_id=workspace_id, author_id=current_user().id, name=text(data, "name", 120),
                      left_id=left.record_id, left_revision=left.number,
                      right_id=right.record_id, right_revision=right.number,
                      interpretation=text(data, "interpretation", 2000, False),
                      question=text(data, "question", 1000, False))
    db.session.add(item)
    db.session.flush()
    comparison_id = item.id
    save(workspace_id, "Comparison saved", data["name"], "compare")
    return {"id": comparison_id}, 201


@routes.post("/api/workspaces/<int:workspace_id>/math-reviews")
def request_math_review(workspace_id):
    require_role(workspace_id, "editor")
    data = json_body()
    target = find_revision(workspace_id, data.get("record"))
    line = data.get("line", 0)
    if not isinstance(line, int) or not 0 <= line <= len(target.latex.split("\n")):
        fail(400, "Choose a source line, or 0 for the whole text.")
    db.session.add(MathReview(workspace_id=workspace_id, author_id=current_user().id, line=line,
                              assignee_id=find_assignee(workspace_id, data.get("assignee")),
                              record_id=target.record_id, revision=target.number, note=text(data, "note", 2000)))
    save(workspace_id, "Review requested", target.title, "team")
    return {"ok": True}, 201


@routes.post("/api/math-reviews/<int:review_id>/responses")
def respond_to_review(review_id):
    review = db.session.get(MathReview, review_id)
    if not review:
        fail(404, "Review not found.")
    require_role(review.workspace_id, "editor")
    data = json_body()
    status = choice(data, "status", ("Comment", "Request changes", "Approve"))
    if status != "Comment" and review.assignee_id != current_user().id:
        fail(403, "Only the assigned reviewer can approve or request changes.")
    db.session.add(MathResponse(review_id=review.id, author_id=current_user().id, status=status,
                                note=text(data, "note", 2000)))
    save(review.workspace_id, "Review answered", status, "team")
    return {"ok": True}, 201


@routes.post("/api/attachments/<int:file_id>/notes")
def add_photo_note(file_id):
    photo = db.session.get(Attachment, file_id)
    if not photo or not photo.photo_type:
        fail(404, "Photo not found.")
    workspace_id = db.session.get(Record, photo.record_id).workspace_id
    require_role(workspace_id, "editor")
    data = json_body()
    note = PhotoNote(attachment_id=photo.id, author_id=current_user().id, note=text(data, "note", 1000))
    if data.get("parent"):
        parent = db.session.get(PhotoNote, data["parent"]) if isinstance(data["parent"], int) else None
        if not parent or parent.attachment_id != photo.id:
            fail(404, "Note not found on this photo.")
        note.parent_id = parent.id
    else:
        note.x, note.y = data.get("x"), data.get("y")
        if not all(isinstance(value, (int, float)) and 0 <= value <= 100 for value in (note.x, note.y)):
            fail(400, "Choose a position between 0 and 100.")
    db.session.add(note)
    save(workspace_id, "Photo note added", photo.name, f"notebook/{photo.record_id}")
    return {"ok": True}, 201


@routes.post("/api/workspaces/<int:workspace_id>/equipment")
def add_equipment_event(workspace_id):
    require_role(workspace_id, "editor")
    data = json_body()
    db.session.add(EquipmentEvent(workspace_id=workspace_id, author_id=current_user().id,
                                  asset=text(data, "asset", 120), date=iso_date(text(data, "date", 10)),
                                  event=choice(data, "event", ("Calibration", "Issue", "Maintenance", "Note")),
                                  note=text(data, "note", 1000)))
    save(workspace_id, "Equipment event added", data["asset"], "equipment")
    return {"ok": True}, 201
