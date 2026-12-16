"""Numbers for the analytics dashboard. The browser draws them with Chart.js."""
from datetime import date, timedelta

from flask import Blueprint, request
from sqlalchemy import func, select

from dependencies import load_revisions, outdated_with_checks
from helpers import fail, iso_date, require_role
from models import Activity, Handoff, Member, Record, Revision, db

routes = Blueprint("dashboard", __name__)
MAX_DAYS = 366


def count_by(query):
    return [{"label": label, "count": count} for label, count in db.session.execute(query)]


@routes.get("/api/workspaces/<int:workspace_id>/dashboard")
def dashboard(workspace_id):
    require_role(workspace_id, "viewer")
    start = date.fromisoformat(iso_date(request.args.get("start") or str(date.today() - timedelta(days=29))))
    end = date.fromisoformat(iso_date(request.args.get("end") or str(date.today())))
    if not 0 <= (end - start).days < MAX_DAYS:
        fail(400, "Choose a range of up to one year, with the start before the end.")
    member = request.args.get("member", type=int)

    day = func.substr(Activity.created_at, 1, 10)
    actions = select(day, func.count()).where(Activity.workspace_id == workspace_id,
                                              day.between(str(start), str(end))).group_by(day)
    in_range = [Record.workspace_id == workspace_id, Record.current_revision == Revision.number,
                Revision.performed_on.between(str(start), str(end))]
    if member:
        actions = actions.where(Activity.user_id == member)
        in_range.append(Record.author_id == member)

    def records_by(column):
        return count_by(select(column, func.count()).join(Record, Record.id == Revision.record_id)
                        .where(*in_range).group_by(column).order_by(func.count().desc(), column))

    per_day = dict(db.session.execute(actions).all())
    days = [str(start + timedelta(days=number)) for number in range((end - start).days + 1)]
    open_questions = select(func.count()).select_from(Handoff).where(
        Handoff.workspace_id == workspace_id, Handoff.answer_id.is_(None))
    changes = outdated_with_checks(workspace_id, load_revisions(workspace_id))
    members = db.session.scalars(select(Member).where(Member.workspace_id == workspace_id))
    return {"start": str(start), "end": str(end),
            "members": [{"id": item.user_id, "name": item.user.name} for item in members],
            "activity": [{"label": label, "count": per_day.get(label, 0)} for label in days],
            "types": records_by(Revision.kind), "projects": records_by(Revision.project),
            "open": [{"label": "Open questions", "count": db.session.scalar(open_questions)},
                     {"label": "Sources to recheck", "count": sum(not item["check"] for item in changes)}]}
