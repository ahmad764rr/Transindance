"""Each person's notifications. helpers.save() writes them whenever a teammate changes something."""
from flask import Blueprint
from sqlalchemy import func, select, update

from helpers import current_user
from models import Notification, db

routes = Blueprint("notifications", __name__)


@routes.get("/api/notifications")
def list_notifications():
    mine = Notification.user_id == current_user().id
    latest = db.session.scalars(select(Notification).where(mine).order_by(Notification.id.desc()).limit(30))
    unread = db.session.scalar(select(func.count()).select_from(Notification).where(mine, Notification.is_read.is_(False)))
    return {"unread": unread, "items": [
        {"id": item.id, "text": item.text, "address": item.address, "is_read": item.is_read,
         "created_at": item.created_at} for item in latest]}


@routes.post("/api/notifications/read")
def mark_all_read():
    db.session.execute(update(Notification).where(Notification.user_id == current_user().id).values(is_read=True))
    db.session.commit()
    return {"ok": True}
