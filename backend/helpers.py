"""Small tools shared by every route: errors, validation and permissions."""
from datetime import date

from flask import g, request, session
from sqlalchemy import select

import live
from models import Activity, Member, Notification, Revision, User, Workspace, db

ROLE_LEVEL = {"viewer": 1, "editor": 2, "owner": 3}


class ApiError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def fail(status, message):
    raise ApiError(status, message)


# ---------- Validation ----------

def json_body():
    data = request.get_json()
    if not isinstance(data, dict):
        fail(400, "Send a JSON object.")
    return data


def text(data, key, limit, required=True, strip=True):
    """Read one text field and check its type and length."""
    value = data.get(key) or ""
    if not isinstance(value, str):
        fail(400, f"{key} must be text.")
    if strip:
        value = value.strip()
    if len(value) > limit or (required and not value):
        fail(400, f"Enter a valid {key.replace('_', ' ')} of up to {limit} characters.")
    return value


def choice(data, key, options):
    value = data.get(key)
    if not isinstance(value, str) or value not in options:
        fail(400, f"Choose one of: {', '.join(options)}.")
    return value


def iso_date(value):
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except (TypeError, ValueError):
        pass
    fail(400, "Use a valid date in YYYY-MM-DD format.")


def find_revision(workspace_id, reference):
    """Turn a reference such as "12@3" (record 12, revision 3) into a Revision of this workspace."""
    record_id, _, number = str(reference).partition("@")
    revision = None
    if record_id.isdecimal() and number.isdecimal() and max(len(record_id), len(number)) <= 18:
        revision = db.session.get(Revision, (int(record_id), int(number)))
    if not revision or revision.record.workspace_id != workspace_id:
        fail(400, "Choose a record revision from this workspace.")
    return revision


# ---------- Permissions ----------

def current_user():
    """The signed-in user, or a 401 error. Looked up once per request."""
    if "user" not in g:
        g.user = db.session.get(User, session.get("user_id", 0))
    if not g.user or not g.user.active:
        fail(401, "Sign in first.")
    return g.user


def require_role(workspace_id, role):
    """Check that the signed-in user has at least this role in the workspace."""
    member = db.session.get(Member, (workspace_id, current_user().id))
    if not member:
        fail(404, "Workspace not found.")      # Do not reveal that it exists
    if ROLE_LEVEL[member.role] < ROLE_LEVEL[role]:
        fail(403, f"Only an {role} can do this." if role == "owner" else "Viewers can only read.")
    return member


# ---------- Saving ----------

def notify_members(workspace_id, action, about="", address=""):
    """Write one notification for every member except the person who acted."""
    actor = current_user()
    place = db.session.get(Workspace, workspace_id).name
    text = f"{actor.name} · {action}" + (f": {about}" if about else "") + f" ({place})"
    for member in db.session.scalars(select(Member).where(Member.workspace_id == workspace_id)):
        if member.user_id != actor.id:
            db.session.add(Notification(user_id=member.user_id, text=text, address=address))


def save(workspace_id, action, about="", view="notebook"):
    """Log the action, notify the team, commit everything, then tell every open browser."""
    notify_members(workspace_id, action, about, f"#/{workspace_id}/{view}")
    save_quietly(workspace_id, action)


def save_quietly(workspace_id, action):
    """The same without new notifications."""
    db.session.add(Activity(workspace_id=workspace_id, user_id=current_user().id, action=action))
    db.session.commit()
    live.publish(workspace_id)
