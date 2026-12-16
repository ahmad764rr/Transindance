"""Real-time updates with Server-Sent Events (SSE).

Each open browser keeps one request to /stream open. When data changes in a
workspace, publish() wakes the waiting requests and each sends a short
"changed" message. The browser then reloads what it is showing.
"""
from collections import Counter
from threading import Condition

from flask import Blueprint, Response, current_app, session

from models import Member, User, db

MAX_STREAMS = 80          # The server has 100 threads, so at least 20 stay free for normal requests
HEARTBEAT_SECONDS = 10

routes = Blueprint("live", __name__)
condition = Condition()
versions = Counter()      # workspace id -> number of changes so far
open_streams = 0


def publish(workspace_id):
    with condition:
        versions[workspace_id] += 1
        condition.notify_all()


def listen(app, workspace_id, user_id):
    """Yield a message each time the workspace changes, until access ends."""
    with condition:
        seen = versions[workspace_id]
    yield "retry: 3000\nevent: ready\ndata: {}\n\n"
    while True:
        with condition:
            condition.wait_for(lambda: versions[workspace_id] != seen, timeout=HEARTBEAT_SECONDS)
            latest = versions[workspace_id]
        with app.app_context():
            if not can_listen(workspace_id, user_id):
                yield "event: access-ended\ndata: {}\n\n"
                return
        if latest == seen:
            yield ": heartbeat\n\n"       # Also how the server notices that a browser has left
        else:
            seen = latest
            yield "event: changed\ndata: {}\n\n"


def can_listen(workspace_id, user_id):
    user = db.session.get(User, user_id)
    return bool(user and user.active and db.session.get(Member, (workspace_id, user_id)))


def close_stream():
    global open_streams
    with condition:
        open_streams -= 1


@routes.get("/api/workspaces/<int:workspace_id>/stream")
def stream(workspace_id):
    global open_streams
    user_id = session.get("user_id", 0)
    if not can_listen(workspace_id, user_id):
        return Response("event: access-ended\ndata: {}\n\n", mimetype="text/event-stream")
    with condition:
        if open_streams >= MAX_STREAMS:
            return Response("retry: 5000\n\n", mimetype="text/event-stream")   # The browser tries again later
        open_streams += 1
    response = Response(listen(current_app._get_current_object(), workspace_id, user_id),
                        mimetype="text/event-stream")
    response.call_on_close(close_stream)
    return response
