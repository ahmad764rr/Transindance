"""Database tables. Each class is one table and each attribute is one column."""
from datetime import datetime, timezone

from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import ForeignKeyConstraint, event
from sqlalchemy.engine import Engine

db = SQLAlchemy()


@event.listens_for(Engine, "connect")
def configure_sqlite(connection, _):
    connection.execute("PRAGMA foreign_keys = ON")    # SQLite ignores foreign keys unless asked
    connection.execute("PRAGMA journal_mode = WAL")   # People can read while someone else is writing


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def link(target, **options):
    """A foreign key. Deleting the parent row also deletes this row."""
    return db.Column(db.Integer, db.ForeignKey(target, ondelete="CASCADE"), **options)


def revision_key(record, revision, **options):
    """A foreign key to one exact revision of one record."""
    return ForeignKeyConstraint([record, revision], ["revisions.record_id", "revisions.number"], **options)


# ---------- People and workspaces ----------

class User(db.Model):
    __tablename__ = "users"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(80), nullable=False)
    email = db.Column(db.String(254), nullable=False, unique=True)
    password_hash = db.Column(db.String(255))         # Empty for accounts that only use GitHub
    site_role = db.Column(db.String(10), nullable=False, default="member")   # member or admin
    active = db.Column(db.Boolean, nullable=False, default=True)


class OAuthAccount(db.Model):
    __tablename__ = "oauth_accounts"
    provider = db.Column(db.String(20), primary_key=True)
    subject = db.Column(db.String(40), primary_key=True)                     # The GitHub user number
    user_id = link("users.id", nullable=False)


class TwoFactor(db.Model):
    """The authenticator-app secret of one user. A separate table, so older databases gain it on start."""
    __tablename__ = "two_factor"
    user_id = link("users.id", primary_key=True)
    secret = db.Column(db.String(32), nullable=False)        # Base32, shared with the authenticator app
    enabled = db.Column(db.Boolean, nullable=False, default=False)   # False until the first code is confirmed
    last_step = db.Column(db.Integer, nullable=False, default=0)     # Stops the same code from working twice


class RecoveryCode(db.Model):
    """A one-time code for when the phone is lost. Only its SHA-256 hash is stored."""
    __tablename__ = "recovery_codes"
    id = db.Column(db.Integer, primary_key=True)
    user_id = link("users.id", nullable=False, index=True)
    code_hash = db.Column(db.String(64), nullable=False)
    used = db.Column(db.Boolean, nullable=False, default=False)


class Workspace(db.Model):
    __tablename__ = "workspaces"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    invite_code = db.Column(db.String(40), nullable=False, unique=True)
    members = db.relationship("Member", back_populates="workspace", passive_deletes=True)


class Member(db.Model):
    """Connects a user to a workspace and says what they may do there."""
    __tablename__ = "members"
    workspace_id = link("workspaces.id", primary_key=True)
    user_id = link("users.id", primary_key=True)
    role = db.Column(db.String(10), nullable=False)                          # owner, editor or viewer
    workspace = db.relationship("Workspace", back_populates="members")
    user = db.relationship("User")


class Activity(db.Model):
    """One line per change. The dashboard counts these."""
    __tablename__ = "activity"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    user_id = link("users.id", nullable=False)
    action = db.Column(db.String(60), nullable=False)
    created_at = db.Column(db.String(20), nullable=False, default=now)


class Notification(db.Model):
    """A message for one person. It stores finished text, so it stays readable after a deletion."""
    __tablename__ = "notifications"
    id = db.Column(db.Integer, primary_key=True)
    user_id = link("users.id", nullable=False, index=True)
    text = db.Column(db.String(500), nullable=False)
    address = db.Column(db.String(80), nullable=False, default="")           # The page to open, if any
    is_read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.String(20), nullable=False, default=now)


# ---------- Research records ----------

class Record(db.Model):
    """The identity of a piece of research. Its content lives in its revisions."""
    __tablename__ = "records"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    current_revision = db.Column(db.Integer, nullable=False, default=1)

    author = db.relationship("User")
    revisions = db.relationship("Revision", back_populates="record", passive_deletes=True,
                                order_by="Revision.number.desc()")
    latest = db.relationship("Revision", viewonly=True, uselist=False, primaryjoin=(
        "and_(Record.id == Revision.record_id, Record.current_revision == Revision.number)"))
    attachments = db.relationship("Attachment", passive_deletes=True, order_by="Attachment.id")
    comments = db.relationship("Comment", passive_deletes=True, order_by="Comment.id")


class Revision(db.Model):
    """One saved version of a record. Rows here are added and never edited."""
    __tablename__ = "revisions"
    record_id = link("records.id", primary_key=True)
    number = db.Column(db.Integer, primary_key=True)
    editor_id = link("users.id", nullable=False)
    created_at = db.Column(db.String(20), nullable=False, default=now)
    kind = db.Column(db.String(40), nullable=False, default="Experiment")
    project = db.Column(db.String(100), nullable=False)
    title = db.Column(db.String(160), nullable=False)
    performed_on = db.Column(db.String(10), nullable=False)                  # YYYY-MM-DD
    problem = db.Column(db.Text, nullable=False, default="")
    method = db.Column(db.Text, nullable=False, default="")
    results = db.Column(db.Text, nullable=False, default="")
    context = db.Column(db.Text, nullable=False, default="")
    assets = db.Column(db.Text, nullable=False, default="")
    quality = db.Column(db.Text, nullable=False, default="")
    latex = db.Column(db.Text, nullable=False, default="")

    record = db.relationship("Record", back_populates="revisions")
    editor = db.relationship("User")
    citations = db.relationship("Citation", foreign_keys="[Citation.record_id, Citation.revision]",
                                passive_deletes=True)


class Citation(db.Model):
    """An arrow in the dependency graph: this revision used that exact source revision."""
    __tablename__ = "citations"
    record_id = db.Column(db.Integer, primary_key=True)
    revision = db.Column(db.Integer, primary_key=True)
    source_id = db.Column(db.Integer, primary_key=True)
    source_revision = db.Column(db.Integer, primary_key=True)
    __table_args__ = (
        revision_key("record_id", "revision", ondelete="CASCADE"),
        revision_key("source_id", "source_revision"),   # No cascade: a cited record cannot disappear
    )


class Attachment(db.Model):
    __tablename__ = "attachments"
    id = db.Column(db.Integer, primary_key=True)
    record_id = link("records.id", nullable=False, index=True)
    added_revision = db.Column(db.Integer, nullable=False)
    removed_revision = db.Column(db.Integer)            # Older revisions keep showing a removed file
    name = db.Column(db.String(240), nullable=False)
    caption = db.Column(db.String(300), nullable=False, default="")
    photo_type = db.Column(db.String(20))               # image/png and so on, empty for other files
    size = db.Column(db.Integer, nullable=False)
    content = db.deferred(db.Column(db.LargeBinary, nullable=False))         # Loaded only on download


class Comment(db.Model):
    __tablename__ = "comments"
    id = db.Column(db.Integer, primary_key=True)
    record_id = link("records.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    body = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.String(20), nullable=False, default=now)
    author = db.relationship("User")


# ---------- Team review ----------

class DependencyCheck(db.Model):
    """Someone confirmed that a record still holds after one of its sources changed."""
    __tablename__ = "dependency_checks"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    reviewer_id = link("users.id", nullable=False)
    record_id = db.Column(db.Integer, nullable=False)
    revision = db.Column(db.Integer, nullable=False)
    source_id = db.Column(db.Integer, nullable=False)
    cited_revision = db.Column(db.Integer, nullable=False)
    latest_revision = db.Column(db.Integer, nullable=False)
    note = db.Column(db.Text, nullable=False)
    reviewer = db.relationship("User")
    __table_args__ = (
        revision_key("record_id", "revision", ondelete="CASCADE"),
        revision_key("source_id", "cited_revision", ondelete="CASCADE"),
        revision_key("source_id", "latest_revision", ondelete="CASCADE"),
    )


class Handoff(db.Model):
    """A question for a teammate, answered with a record."""
    __tablename__ = "handoffs"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    record_id = db.Column(db.Integer, nullable=False)
    revision = db.Column(db.Integer, nullable=False)
    assignee_id = link("users.id", nullable=False)
    question = db.Column(db.Text, nullable=False)
    answer_id = db.Column(db.Integer)
    answer_revision = db.Column(db.Integer)
    __table_args__ = (
        revision_key("record_id", "revision", ondelete="CASCADE"),
        revision_key("answer_id", "answer_revision", ondelete="SET NULL"),
    )


class Comparison(db.Model):
    __tablename__ = "comparisons"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    name = db.Column(db.String(120), nullable=False)
    left_id = db.Column(db.Integer, nullable=False)
    left_revision = db.Column(db.Integer, nullable=False)
    right_id = db.Column(db.Integer, nullable=False)
    right_revision = db.Column(db.Integer, nullable=False)
    interpretation = db.Column(db.Text, nullable=False, default="")
    question = db.Column(db.Text, nullable=False, default="")
    author = db.relationship("User")
    __table_args__ = (
        revision_key("left_id", "left_revision", ondelete="CASCADE"),
        revision_key("right_id", "right_revision", ondelete="CASCADE"),
    )


class MathReview(db.Model):
    """A request to check one exact revision, or one line of its LaTeX."""
    __tablename__ = "math_reviews"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    assignee_id = link("users.id", nullable=False)
    record_id = db.Column(db.Integer, nullable=False)
    revision = db.Column(db.Integer, nullable=False)
    line = db.Column(db.Integer, nullable=False, default=0)                  # 0 means the whole text
    note = db.Column(db.Text, nullable=False)
    author = db.relationship("User", foreign_keys=[author_id])
    responses = db.relationship("MathResponse", passive_deletes=True, order_by="MathResponse.id")
    __table_args__ = (revision_key("record_id", "revision", ondelete="CASCADE"),)


class MathResponse(db.Model):
    __tablename__ = "math_responses"
    id = db.Column(db.Integer, primary_key=True)
    review_id = link("math_reviews.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    status = db.Column(db.String(20), nullable=False)                        # Comment, Request changes, Approve
    note = db.Column(db.Text, nullable=False)
    author = db.relationship("User")


class PhotoNote(db.Model):
    """A numbered pin on a photo. A reply has a parent and no position."""
    __tablename__ = "photo_notes"
    id = db.Column(db.Integer, primary_key=True)
    attachment_id = link("attachments.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    parent_id = link("photo_notes.id")
    x = db.Column(db.Float)                                                  # Percent across the photo
    y = db.Column(db.Float)                                                  # Percent down the photo
    note = db.Column(db.Text, nullable=False)
    author = db.relationship("User")


class EquipmentEvent(db.Model):
    __tablename__ = "equipment_events"
    id = db.Column(db.Integer, primary_key=True)
    workspace_id = link("workspaces.id", nullable=False, index=True)
    author_id = link("users.id", nullable=False)
    asset = db.Column(db.String(120), nullable=False)
    event = db.Column(db.String(20), nullable=False)
    date = db.Column(db.String(10), nullable=False)
    note = db.Column(db.Text, nullable=False)
    author = db.relationship("User")
