"""Sign up, sign in, GitHub sign-in (OAuth 2.0) and site administration."""
import json
import os
import re
import secrets
import time
from collections import defaultdict
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from flask import Blueprint, current_app, redirect, request, session
from sqlalchemy import select
from werkzeug.security import check_password_hash, generate_password_hash

import live
import twofactor
from helpers import choice, current_user, fail, json_body, notify_members, text
from models import Member, Notification, OAuthAccount, User, db

routes = Blueprint("accounts", __name__)
SITE_ROLES = ("member", "admin")
MAX_FAILURES = 5
WAIT_SECONDS = 60
failed_logins = defaultdict(list)       # email -> times of recent failures
UNKNOWN_USER_HASH = generate_password_hash(secrets.token_hex())


def user_json(user):
    return {"id": user.id, "name": user.name, "email": user.email, "role": user.site_role}


def sign_in(user):
    """Store the user id in Flask's signed cookie. The signature stops anyone from editing it."""
    session.clear()
    session.permanent = True
    session["user_id"] = user.id


def create_user(data, role="member"):
    email = text(data, "email", 254).lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        fail(400, "Enter a valid email address.")
    password = text(data, "password", 128, strip=False)
    if len(password) < 10:
        fail(400, "Use a password of at least 10 characters.")
    if db.session.scalar(select(User).where(User.email == email)):
        fail(409, "An account already uses that email address.")
    # generate_password_hash adds a random salt and uses the slow scrypt algorithm
    user = User(name=text(data, "name", 80), email=email, site_role=role,
                password_hash=generate_password_hash(password))
    db.session.add(user)
    db.session.commit()
    return user


@routes.get("/api/session")
def current_session():
    user = db.session.get(User, session.get("user_id", 0))
    signed_in = user_json(user) if user and user.active else None
    return {"user": signed_in, "github": github_ready(),
            "code_needed": not signed_in and twofactor.pending_user() is not None}


@routes.post("/api/signup")
def signup():
    sign_in(create_user(json_body()))
    return {"ok": True}, 201


@routes.post("/api/login")
def login():
    data = json_body()
    email = text(data, "email", 254).lower()
    password = text(data, "password", 128, strip=False)
    recent = [moment for moment in failed_logins[email] if time.time() - moment < WAIT_SECONDS]
    if len(recent) >= MAX_FAILURES:
        fail(429, "Too many failed attempts. Wait one minute and try again.")
    user = db.session.scalar(select(User).where(User.email == email, User.active))
    # Unknown emails are checked against a fake hash so both cases take the same time
    stored = user.password_hash if user and user.password_hash else UNKNOWN_USER_HASH
    if not check_password_hash(stored, password) or not user:
        failed_logins[email] = recent + [time.time()]
        fail(401, "Email or password is incorrect.")
    failed_logins.pop(email, None)
    return sign_in_or_ask_code(user)


def sign_in_or_ask_code(user):
    """With 2FA on, the password alone is not enough: the next step asks for the app code."""
    if twofactor.is_enabled(user):
        twofactor.ask_for_code(user)
        return {"code_needed": True}
    sign_in(user)
    return {"ok": True}


@routes.post("/api/logout")
def logout():
    session.clear()
    return {"ok": True}


# ---------- Site administration ----------

def require_admin():
    user = current_user()
    if user.site_role != "admin":
        fail(403, "Site administrator access is required.")
    return user


def find_user(user_id):
    user = db.session.get(User, user_id)
    if not user or not user.active:
        fail(404, "User not found.")
    return user


@routes.get("/api/admin/users")
def list_users():
    require_admin()
    return [user_json(user) for user in db.session.scalars(select(User).where(User.active).order_by(User.name))]


@routes.post("/api/admin/users")
def add_user():
    require_admin()
    data = json_body()
    user = create_user(data, choice(data, "role", SITE_ROLES))
    db.session.add(Notification(user_id=user.id, text="An administrator created your account"))
    db.session.commit()
    return user_json(user), 201


@routes.put("/api/admin/users/<int:user_id>")
def edit_user(user_id):
    admin, user, data = require_admin(), find_user(user_id), json_body()
    role = choice(data, "role", SITE_ROLES)
    if user.id == admin.id and role != "admin":
        fail(409, "You cannot remove your own administrator access.")
    user.name, user.site_role = text(data, "name", 80), role
    if user.id != admin.id:
        db.session.add(Notification(user_id=user.id, text=f"An administrator changed your account: {user.name}, {role}"))
    db.session.commit()
    return {"ok": True}


@routes.delete("/api/admin/users/<int:user_id>")
def delete_user(user_id):
    """Erase the person's details but keep the row, so shared research still has an author."""
    admin, user = require_admin(), find_user(user_id)
    if user.id == admin.id:
        fail(409, "You cannot delete your own account.")
    if text(json_body(), "confirm", 254).lower() != user.email:
        fail(400, "Type the account email to confirm deletion.")
    memberships = db.session.scalars(select(Member).where(Member.user_id == user.id)).all()
    if any(member.role == "owner" for member in memberships):
        fail(409, "This user owns a workspace. Delete that workspace first.")
    workspaces = [member.workspace for member in memberships]
    for workspace in workspaces:
        notify_members(workspace.id, "Account deleted", user.name)
    for member in memberships:
        db.session.delete(member)
    for workspace in workspaces:
        workspace.invite_code = secrets.token_urlsafe(15)
    for account in db.session.scalars(select(OAuthAccount).where(OAuthAccount.user_id == user.id)):
        db.session.delete(account)
    twofactor.remove_for(user.id)
    user.active, user.name, user.password_hash = False, "Former member", None
    user.email = f"{secrets.token_hex(16)}@deleted.invalid"
    changed = [workspace.id for workspace in workspaces]
    db.session.commit()
    for workspace_id in changed:
        live.publish(workspace_id)
    return {"ok": True}


# ---------- GitHub sign-in ----------
# 1. Send the browser to GitHub with a random "state" value.
# 2. GitHub sends it back with a code and the same state.
# 3. The server exchanges the code for an access token and reads the user's verified email.

def github_ready():
    return bool(os.getenv("LABTRACE_GITHUB_CLIENT_ID") and os.getenv("LABTRACE_GITHUB_CLIENT_SECRET"))


def callback_url():
    return current_app.config["PUBLIC_URL"].rstrip("/") + "/auth/github/callback"


def ask_github(url, token=None, data=None):
    headers = {"Accept": "application/json", "User-Agent": "LabTrace"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = urlencode(data).encode() if data else None
    try:
        with urlopen(Request(url, headers=headers, data=body), timeout=10) as reply:
            return json.load(reply)
    except (URLError, TimeoutError, ValueError):
        fail(502, "GitHub sign-in could not be completed. Try again.")


@routes.get("/auth/github")
def github_login():
    if not github_ready():
        fail(503, "GitHub sign-in is not configured.")
    session["github_state"] = secrets.token_urlsafe(32)
    return redirect("https://github.com/login/oauth/authorize?" + urlencode({
        "client_id": os.getenv("LABTRACE_GITHUB_CLIENT_ID"), "redirect_uri": callback_url(),
        "scope": "user:email", "state": session["github_state"]}))


@routes.get("/auth/github/callback")
def github_callback():
    state = session.pop("github_state", None)
    code = request.args.get("code")
    if not github_ready() or not state or not code or state != request.args.get("state"):
        fail(400, "GitHub sign-in did not match the request. Start again from LabTrace.")
    token = ask_github("https://github.com/login/oauth/access_token", data={
        "client_id": os.getenv("LABTRACE_GITHUB_CLIENT_ID"),
        "client_secret": os.getenv("LABTRACE_GITHUB_CLIENT_SECRET"),
        "code": code, "redirect_uri": callback_url()}).get("access_token")
    if not token:
        fail(400, "GitHub did not authorize sign-in.")
    profile = ask_github("https://api.github.com/user", token)
    subject = str(profile["id"])
    account = db.session.get(OAuthAccount, ("github", subject))
    if account:
        user = db.session.get(User, account.user_id)
    else:
        emails = ask_github("https://api.github.com/user/emails", token)
        email = next((item["email"].lower() for item in emails if item["primary"] and item["verified"]), None)
        if not email:
            fail(400, "Your GitHub account needs a verified primary email.")
        if db.session.scalar(select(User).where(User.email == email)):
            fail(409, "This email already has a LabTrace account. Sign in with its password.")
        user = User(name=(profile.get("name") or profile["login"])[:80], email=email)
        db.session.add(user)
        db.session.flush()              # Gives the new user an id before it is committed
        db.session.add(OAuthAccount(provider="github", subject=subject, user_id=user.id))
        db.session.commit()
    sign_in_or_ask_code(user)          # GitHub proves the password step; 2FA still asks for the code
    return redirect("/")
