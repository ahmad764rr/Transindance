"""Workspaces (the organization system) and their members."""
import secrets

from flask import Blueprint
from sqlalchemy import delete, select

import live
from helpers import choice, current_user, fail, json_body, notify_members, require_role, save, save_quietly, text
from models import Citation, Member, Record, User, Workspace, db

routes = Blueprint("workspaces", __name__)
MEMBER_ROLES = ("editor", "viewer")


@routes.get("/api/workspaces")
def list_workspaces():
    rows = db.session.scalars(select(Member).join(Workspace).where(Member.user_id == current_user().id)
                              .order_by(Workspace.name, Workspace.id))
    return [{"id": row.workspace.id, "name": row.workspace.name, "role": row.role,
             "invite_code": row.workspace.invite_code if row.role == "owner" else None} for row in rows]


@routes.post("/api/workspaces")
def create_workspace():
    user = current_user()
    workspace = Workspace(name=text(json_body(), "name", 100), invite_code=secrets.token_urlsafe(15))
    workspace.members.append(Member(user_id=user.id, role="owner"))
    db.session.add(workspace)
    db.session.flush()
    save(workspace.id, "Workspace created")
    return {"id": workspace.id}, 201


@routes.post("/api/join")
def join_workspace():
    user = current_user()
    workspace = db.session.scalar(select(Workspace).where(Workspace.invite_code == text(json_body(), "code", 50)))
    if not workspace:
        fail(404, "That invite code was not found.")
    if not db.session.get(Member, (workspace.id, user.id)):
        db.session.add(Member(workspace_id=workspace.id, user_id=user.id, role="editor"))
        save(workspace.id, "Member joined")
    return {"id": workspace.id}


@routes.get("/api/workspaces/<int:workspace_id>")
def workspace_settings(workspace_id):
    workspace = require_role(workspace_id, "owner").workspace
    members = sorted(workspace.members, key=lambda member: member.user.name)
    return {"name": workspace.name, "members": [
        {"id": member.user_id, "name": member.user.name, "email": member.user.email, "role": member.role}
        for member in members]}


@routes.put("/api/workspaces/<int:workspace_id>")
def rename_workspace(workspace_id):
    workspace = require_role(workspace_id, "owner").workspace
    workspace.name = text(json_body(), "name", 100)
    save(workspace_id, "Workspace renamed", workspace.name)
    return {"ok": True}


@routes.delete("/api/workspaces/<int:workspace_id>")
def delete_workspace(workspace_id):
    workspace = require_role(workspace_id, "owner").workspace
    if text(json_body(), "confirm", 100) != workspace.name:
        fail(400, "Type the workspace name exactly to delete it.")
    notify_members(workspace_id, "Workspace deleted")
    # Citations protect cited records, so remove them first. The database cascades the rest.
    records = select(Record.id).where(Record.workspace_id == workspace_id)
    db.session.execute(delete(Citation).where(Citation.record_id.in_(records)))
    db.session.execute(delete(Workspace).where(Workspace.id == workspace_id))
    db.session.commit()
    live.publish(workspace_id)
    return {"ok": True}


@routes.post("/api/workspaces/<int:workspace_id>/members")
def add_member(workspace_id):
    require_role(workspace_id, "owner")
    data = json_body()
    role = choice(data, "role", MEMBER_ROLES)
    email = text(data, "email", 254).lower()
    person = db.session.scalar(select(User).where(User.email == email, User.active))
    if not person:
        fail(404, "No active account uses this email.")
    if db.session.get(Member, (workspace_id, person.id)):
        fail(409, "This person is already a member.")
    db.session.add(Member(workspace_id=workspace_id, user_id=person.id, role=role))
    save(workspace_id, "Member added", person.name)
    return {"ok": True}, 201


def find_member(workspace_id, user_id):
    require_role(workspace_id, "owner")
    member = db.session.get(Member, (workspace_id, user_id))
    if not member:
        fail(404, "Member not found.")
    if member.role == "owner":
        fail(409, "The owner cannot be changed or removed.")
    return member


@routes.put("/api/workspaces/<int:workspace_id>/members/<int:user_id>")
def change_member(workspace_id, user_id):
    member = find_member(workspace_id, user_id)
    member.role = choice(json_body(), "role", MEMBER_ROLES)
    save(workspace_id, "Member role changed", f"{member.user.name} is now {member.role}")
    return {"ok": True}


@routes.delete("/api/workspaces/<int:workspace_id>/members/<int:user_id>")
def remove_member(workspace_id, user_id):
    member = find_member(workspace_id, user_id)
    member.workspace.invite_code = secrets.token_urlsafe(15)      # The old code must stop working
    name = member.user.name
    notify_members(workspace_id, "Member removed", name)           # Before the deletion, so they hear it too
    db.session.delete(member)
    save_quietly(workspace_id, "Member removed")
    return {"ok": True}
