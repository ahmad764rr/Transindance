"""Starts LabTrace. Run "python backend/app.py --dev" for local development."""
import argparse
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv
from flask import Flask, request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError
from waitress import serve
from werkzeug.exceptions import HTTPException

import accounts
import dashboard
import dependencies
import live
import notifications
import records
import reviews
import transfer
import twofactor
import workspaces
from helpers import ApiError, fail
from models import User, db

ROOT = Path(__file__).resolve().parent


def create_app(database, public_url="http://localhost:8000"):
    secure = public_url.startswith("https://")
    app = Flask(__name__, static_folder=str(ROOT / "static"), static_url_path="")
    app.config.update(
        SQLALCHEMY_DATABASE_URI=f"sqlite:///{Path(database).resolve().as_posix()}",
        PUBLIC_URL=public_url,
        MAX_CONTENT_LENGTH=24 * 1024 * 1024,
        SECRET_KEY=os.getenv("LABTRACE_SECRET_KEY") or secrets.token_hex(32),
        SESSION_COOKIE_SECURE=secure, SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
        PERMANENT_SESSION_LIFETIME=7 * 24 * 3600)
    db.init_app(app)
    for module in (accounts, twofactor, workspaces, records, dependencies, reviews, dashboard, notifications,
                   transfer, live):
        app.register_blueprint(module.routes)

    with app.app_context():
        db.create_all()
        create_first_admin()

    @app.get("/")
    @app.get("/privacy")
    @app.get("/terms")
    def home():
        return app.send_static_file("index.html")

    @app.before_request
    def same_site_only():
        """Refuse changes sent from another website (CSRF protection)."""
        origin = request.headers.get("Origin")
        if request.method not in ("GET", "HEAD", "OPTIONS") and origin:
            if urlsplit(origin).netloc not in (urlsplit(public_url).netloc, request.host):
                fail(403, "This request came from a different site.")

    @app.after_request
    def security_headers(response):
        response.headers["Cache-Control"] = "no-cache"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Content-Security-Policy"] = (       # Only our own scripts may run
            "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'")
        if secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        return response

    def error_reply(status, message):
        """Scripts get the real HTTP status.

        Chrome prints every 4xx reply in its console, even an expected one such as a wrong
        password. Our own page therefore asks for status 200 and reads the status from the body.
        """
        db.session.rollback()
        from_page = request.headers.get("X-LabTrace-Page") == "1"
        return {"error": message, "status": status}, 200 if from_page else status

    @app.errorhandler(ApiError)
    def api_error(error):
        return error_reply(error.status, error.message)

    @app.errorhandler(HTTPException)
    def http_error(error):
        return error_reply(error.code, error.description)

    @app.errorhandler(IntegrityError)
    def conflict(_):
        return error_reply(409, "Someone else changed this at the same time. Reload and try again.")

    @app.errorhandler(OperationalError)
    def database_busy(_):
        return error_reply(503, "The database is busy. Try again.")

    return app


def create_first_admin():
    email, password = os.getenv("LABTRACE_ADMIN_EMAIL"), os.getenv("LABTRACE_ADMIN_PASSWORD")
    if email and password and not db.session.scalar(select(User).where(User.email == email.lower())):
        accounts.create_user({"name": "Administrator", "email": email, "password": password}, "admin")


if __name__ == "__main__":
    load_dotenv(ROOT.parent / ".env")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dev", action="store_true", help="Plain HTTP on this computer only")
    parser.add_argument("--port", type=int, default=8000)
    options = parser.parse_args()
    if options.dev:
        host, url, database = "127.0.0.1", f"http://localhost:{options.port}", ROOT / "labtrace.db"
    else:                                                     # Inside Docker, behind the HTTPS proxy
        host, url, database = "0.0.0.0", os.environ["LABTRACE_PUBLIC_URL"], "/data/labtrace.db"
    application = create_app(database, url)
    if os.getenv("LABTRACE_DEMO") == "1":
        from demo import seed
        seed(application)
    print(f"LabTrace is ready at {url}", flush=True)
    serve(application, host=host, port=options.port, threads=100, connection_limit=400, ident=None)
