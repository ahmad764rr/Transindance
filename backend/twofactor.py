"""Two-factor authentication (2FA) with time-based one-time passwords (TOTP, RFC 6238).

How it works:
1. The server makes a random secret and shows it as a QR code.
2. An authenticator app (Google Authenticator, Microsoft Authenticator, 1Password...)
   stores the secret. Every 30 seconds both sides compute
   HMAC-SHA1(secret, number of 30-second steps since 1970) and keep 6 digits of it.
3. At sign-in, after the password, the user types the 6 digits from the app.
   The server computes the same number and compares.

Eight recovery codes are given once when 2FA is turned on, in case the phone is lost.
Each works one time. Only their SHA-256 hashes are stored.
"""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from flask import Blueprint, session
from sqlalchemy import delete, select
from werkzeug.security import check_password_hash

from helpers import current_user, fail, json_body, text
from models import RecoveryCode, TwoFactor, User, db

routes = Blueprint("twofactor", __name__)
STEP_SECONDS = 30
DIGITS = 6
RECOVERY_CODES = 8
PENDING_SECONDS = 300           # Time allowed between the password and the code
MAX_FAILURES = 5
ISSUER = "LabTrace"


# ---------- The TOTP algorithm ----------

def new_secret():
    """20 random bytes in base32, the format authenticator apps expect."""
    return base64.b32encode(secrets.token_bytes(20)).decode()


def code_at(secret, step):
    """The 6-digit code for one 30-second step (RFC 4226 section 5.3)."""
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10 ** DIGITS).zfill(DIGITS)


def matching_step(secret, code, now=None):
    """The step whose code matches, allowing one step of clock difference either way, else None."""
    step = int((now or time.time()) // STEP_SECONDS)
    for candidate in (step, step - 1, step + 1):
        if hmac.compare_digest(code_at(secret, candidate), code):
            return candidate
    return None


def setup_address(secret, email):
    """The otpauth:// address that the QR code contains."""
    label = quote(f"{ISSUER}:{email}")
    return f"otpauth://totp/{label}?secret={secret}&issuer={ISSUER}&digits={DIGITS}&period={STEP_SECONDS}"


# ---------- Checking a code ----------

def clean(code):
    return "".join(code.split()).replace("-", "").lower()


def hash_code(code):
    return hashlib.sha256(clean(code).encode()).hexdigest()


def accept_code(user, code):
    """True for a fresh app code or an unused recovery code. Each code works only once."""
    factor = db.session.get(TwoFactor, user.id)
    code = clean(code)
    if code.isdecimal() and len(code) == DIGITS:
        step = matching_step(factor.secret, code)
        if step is not None and step > factor.last_step:    # Refuse a code that was already used
            factor.last_step = step
            return True
        return False
    recovery = db.session.scalar(select(RecoveryCode).where(
        RecoveryCode.user_id == user.id, RecoveryCode.code_hash == hash_code(code), RecoveryCode.used.is_(False)))
    if recovery:
        recovery.used = True
        return True
    return False


def is_enabled(user):
    factor = db.session.get(TwoFactor, user.id)
    return bool(factor and factor.enabled)


def check_password(user, data):
    """Accounts that have a password must type it to change 2FA. GitHub-only accounts have none."""
    if user.password_hash and not check_password_hash(user.password_hash, text(data, "password", 128, strip=False)):
        fail(401, "The password is incorrect.")


def new_recovery_codes(user):
    db.session.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = [f"{secrets.token_hex(3)}-{secrets.token_hex(3)}" for _ in range(RECOVERY_CODES)]
    db.session.add_all(RecoveryCode(user_id=user.id, code_hash=hash_code(code)) for code in codes)
    return codes


def remove_for(user_id):
    """Called when an account is deleted."""
    db.session.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user_id))
    db.session.execute(delete(TwoFactor).where(TwoFactor.user_id == user_id))


# ---------- Sign-in step two ----------
# accounts.sign_in_or_ask_code() stores the user id here instead of signing in.

def ask_for_code(user):
    session.clear()
    session["pending_user"] = user.id
    session["pending_since"] = time.time()
    session["pending_failures"] = 0


def pending_user():
    user_id, since = session.get("pending_user"), session.get("pending_since", 0)
    if not user_id or time.time() - since > PENDING_SECONDS:
        return None
    user = db.session.get(User, user_id)
    return user if user and user.active else None


@routes.post("/api/login/code")
def finish_login():
    from accounts import sign_in            # Imported here because accounts imports this module
    user = pending_user()
    if not user:
        session.clear()
        fail(401, "The sign-in expired. Enter your email and password again.")
    if session.get("pending_failures", 0) >= MAX_FAILURES:
        session.clear()
        fail(429, "Too many wrong codes. Enter your email and password again.")
    if not accept_code(user, text(json_body(), "code", 20)):
        session["pending_failures"] = session.get("pending_failures", 0) + 1
        fail(401, "That code is not valid. Use the newest code from your app, or a recovery code.")
    db.session.commit()
    sign_in(user)
    return {"ok": True}


# ---------- Settings for the signed-in user ----------

@routes.get("/api/account/2fa")
def status():
    user = current_user()
    left = db.session.scalars(select(RecoveryCode).where(
        RecoveryCode.user_id == user.id, RecoveryCode.used.is_(False))).all()
    return {"enabled": is_enabled(user), "recovery_left": len(left) if is_enabled(user) else 0,
            "needs_password": bool(user.password_hash)}


@routes.post("/api/account/2fa/setup")
def start_setup():
    user = current_user()
    if is_enabled(user):
        fail(409, "Two-factor sign-in is already on.")
    check_password(user, json_body())
    factor = db.session.get(TwoFactor, user.id) or TwoFactor(user_id=user.id)
    factor.secret, factor.enabled, factor.last_step = new_secret(), False, 0
    db.session.add(factor)
    db.session.commit()
    return {"secret": factor.secret, "address": setup_address(factor.secret, user.email)}


@routes.post("/api/account/2fa/enable")
def enable():
    user = current_user()
    factor = db.session.get(TwoFactor, user.id)
    if not factor or factor.enabled:
        fail(409, "Start the setup first.")
    code = clean(text(json_body(), "code", 20))
    step = matching_step(factor.secret, code) if code.isdecimal() and len(code) == DIGITS else None
    if step is None:
        fail(400, "That code does not match. Check the time on your phone and try the newest code.")
    factor.enabled, factor.last_step = True, step
    codes = new_recovery_codes(user)
    db.session.commit()
    return {"recovery_codes": codes}


@routes.post("/api/account/2fa/recovery-codes")
def replace_recovery_codes():
    user = current_user()
    data = json_body()
    if not is_enabled(user):
        fail(409, "Two-factor sign-in is off.")
    check_password(user, data)
    if not accept_code(user, text(data, "code", 20)):
        fail(401, "That code is not valid.")
    codes = new_recovery_codes(user)
    db.session.commit()
    return {"recovery_codes": codes}


@routes.post("/api/account/2fa/disable")
def disable():
    user = current_user()
    data = json_body()
    if not is_enabled(user):
        fail(409, "Two-factor sign-in is already off.")
    check_password(user, data)
    if not accept_code(user, text(data, "code", 20)):
        fail(401, "That code is not valid.")
    remove_for(user.id)
    db.session.commit()
    return {"ok": True}
