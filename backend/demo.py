"""Sample workspaces for a demonstration. All measurements are synthetic."""
import base64
import csv
import io
import math
import os
import secrets
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select

from accounts import create_user
from models import (Activity, Attachment, Comment, Comparison, EquipmentEvent, Handoff, MathResponse, MathReview,
                    Member, PhotoNote, User, Workspace, db)
from records import add_revision, claim_next_revision, save_new_record

ROOT = Path(__file__).resolve().parent
OWNER, TEAMMATE = "demo@labtrace.test", "omar@labtrace.test"

PAPER = r"""\documentclass{article}
\usepackage{amsmath,amssymb,amsthm}
\newtheorem{theorem}{Theorem}
\newtheorem{lemma}{Lemma}
\theoremstyle{definition}
\newtheorem{definition}{Definition}
\newtheorem{example}{Example}
\title{Finite arithmetic progressions}
\author{LabTrace Mathematics Demo}
\date{}
\begin{document}
\maketitle
\begin{abstract}
We derive the finite arithmetic-series identity by pairing terms. The argument works over the real numbers and explicitly covers both odd and even numbers of terms.
\end{abstract}

\section{Notation}
\begin{definition}[Arithmetic progression]
Let \(n\geq 1\) be an integer and \(a,d\in\mathbb R\).
The \(k\)-th term is \(a_k=a+(k-1)d\) for \(1\leq k\leq n\). Set \(S_n=\sum_{k=1}^n a_k\).
\end{definition}

\section{Pairing lemma}
\begin{lemma}
For every \(1\leq k\leq n\), the two terms \(a_k\) and \(a_{n+1-k}\) add to \(a_1+a_n\).
\end{lemma}
\begin{proof}
\begin{align*}
a_k+a_{n+1-k}
  &= a+(k-1)d+a+(n-k)d \\
  &= 2a+(n-1)d = a_1+a_n.
\end{align*}
\end{proof}

\section{Main result}
\begin{theorem}
The sum of the progression is
\[
S_n=\frac{n}{2}\bigl(2a+(n-1)d\bigr).
\]
\end{theorem}
\begin{proof}
Reversing the indices permutes the finite sum. Adding the two copies gives
\[
2S_n=\sum_{k=1}^n(a_k+a_{n+1-k})=n(a_1+a_n).
\]
The middle term when \(n\) is odd is counted once in each copy. Dividing by \(2\) and substituting the last term proves the formula.
\end{proof}

\section{Boundary and worked examples}
\begin{example}
At \(n=1\), the formula gives \(a\). If \(d=0\), it gives \(na\), as expected for a constant sequence.
For \(a=3\), \(d=2\), and \(n=5\), it gives \(\frac52(3+11)=35\).
\end{example}
\end{document}
"""

INDUCTION = r"""\section*{Claim}
For every positive integer \(n\),
\[
S_n=\sum_{k=1}^{n} k = \frac{n(n+1)}{2}.
\]

\section*{Base case}
For \(n=1\), both forms equal \(1\).

\section*{Induction step}
Assume the formula holds for \(n\). Then
\begin{align*}
S_{n+1} &= S_n + (n+1) \\
        &= \frac{n(n+1)}{2}+(n+1) \\
        &= \frac{(n+1)(n+2)}{2}.
\end{align*}
This is the required expression for \(n+1\).
"""

LEMMA = r"""\begin{lemma}[Pairing by reversal]
Given \(a_1,\ldots,a_n\), pair the terms at positions \(k\) and \(n+1-k\).
The two copies of the sum can be regrouped into these pairs.
\end{lemma}
"""

STRONGER_LEMMA = r"""\begin{lemma}[Pairing by reversal]
Let \(a_1,\ldots,a_n\) lie in a commutative additive group.
Reversal permutes the terms, and commutativity lets us interleave the two finite sums into pairs \(a_k+a_{n+1-k}\).
\end{lemma}
"""

PROOF = r"""\begin{proof}
Reverse one copy of \(S_n\) and apply the pairing lemma.
Then \(2S_n=\sum_{k=1}^n(a_k+a_{n+1-k})\).
\end{proof}
"""


def csv_file(name, header, rows):
    output = io.StringIO()
    csv.writer(output).writerows([header, *rows])
    return {"name": name, "data": base64.b64encode(output.getvalue().encode()).decode()}


def photo(name, caption):
    content = (ROOT / "demo_assets" / name).read_bytes()
    return {"name": name, "data": base64.b64encode(content).decode(), "caption": "AI-generated illustration · " + caption}


def days_ago(days):
    return str(date.today() - timedelta(days=days))


def step_response(damping, frequency, target=1000):
    """Textbook second-order step response, sampled every 40 ms."""
    damped = frequency * math.sqrt(1 - damping ** 2)
    rows = []
    for index in range(151):
        time = index * 0.04
        wave = math.cos(damped * time) + damping * frequency / damped * math.sin(damped * time)
        rows.append((round(time, 2), round(target * (1 - math.exp(-damping * frequency * time) * wave), 2), target))
    return rows


def seed(app):
    """Create the sample data once. Later starts find the demo account and stop."""
    password = os.getenv("LABTRACE_DEMO_PASSWORD")
    if not password:
        raise SystemExit("Set LABTRACE_DEMO_PASSWORD in .env to use the demo workspaces.")
    with app.app_context():
        if db.session.scalar(select(User).where(User.email == OWNER)):
            return
        maya = create_user({"name": "Maya Haddad", "email": OWNER, "password": password})
        omar = create_user({"name": "Omar Saleh", "email": TEAMMATE, "password": password})
        seed_motor(maya, omar)
        seed_mirror(maya, omar)
        seed_mathematics(maya, omar)
        db.session.commit()


def add_workspace(name, owner, teammate):
    workspace = Workspace(name=name, invite_code=secrets.token_urlsafe(15))
    workspace.members = [Member(user_id=owner.id, role="owner"), Member(user_id=teammate.id, role="editor")]
    db.session.add(workspace)
    db.session.flush()
    return workspace.id


def add_record(workspace_id, user, day, inputs=(), **fields):
    data = {"kind": "Experiment", "performed_on": days_ago(day),
            "inputs": " ".join(f"{record.id}@{record.current_revision}" for record in inputs), **fields}
    record = save_new_record(workspace_id, user, data)
    log(workspace_id, user, "Record created", day)
    return record


def log(workspace_id, user, action, day):
    moment = datetime.now(timezone.utc) - timedelta(days=day)
    db.session.add(Activity(workspace_id=workspace_id, user_id=user.id, action=action,
                            created_at=moment.strftime("%Y-%m-%dT%H:%M:%SZ")))


def compare(workspace_id, user, name, left, right, interpretation, question=""):
    db.session.add(Comparison(workspace_id=workspace_id, author_id=user.id, name=name, left_id=left.id,
                              left_revision=left.current_revision, right_id=right.id,
                              right_revision=right.current_revision,
                              interpretation=interpretation, question=question))


def seed_motor(maya, omar):
    workspace = add_workspace("Motor Controls Lab · Demo", maya, omar)
    shared = {"project": "Motor speed control", "assets": "MOTOR-07\nENC-02",
              "problem": "Can we reduce overshoot while keeping the response fast?",
              "method": "Apply a step from 0 to 1000 rpm. Sample the speed every 40 ms for 6 s.",
              "quality": "Synthetic measurements."}
    header = ("time_s", "speed_rpm", "setpoint_rpm")
    baseline = add_record(workspace, maya, 3, title="A · Baseline response", context="Controller A, no load",
                          results="Large overshoot and slow settling.", **shared,
                          attachments=[csv_file("step-response.csv", header, step_response(.35, 3.9)),
                                       photo("bench.jpg", "Motor and controller on the bench.")])
    tuned = add_record(workspace, omar, 2, [baseline], title="B · Tuned response", context="Controller B, no load",
                       results="Much smaller overshoot and faster settling.", **shared,
                       attachments=[csv_file("step-response.csv", header, step_response(.71, 4.4)),
                                    photo("encoder.jpg", "Encoder and secured cable on the fixture.")])
    loaded = add_record(workspace, maya, 1, [tuned], title="C · Tuned controller under load",
                        context="Controller B, simulated load", **shared,
                        results="Overshoot rises slightly under load.",
                        attachments=[csv_file("step-response.csv", header, step_response(.60, 3.6))])
    add_record(workspace, omar, 0, [tuned, loaded], title="Choose controller B", **{
        **shared, "kind": "Decision", "method": "Compare runs A, B and C.",
        "results": "Use controller B. It meets the overshoot target with and without load."})
    compare(workspace, maya, "Baseline vs tuned", baseline, tuned, "Controller B overshoots less and settles sooner.")
    picture = db.session.scalar(select(Attachment).where(
        Attachment.record_id == tuned.id, Attachment.name == "encoder.jpg"))
    pin = PhotoNote(attachment_id=picture.id, author_id=maya.id, x=81, y=44, note="This encoder measures the speed.")
    db.session.add(pin)
    db.session.flush()
    db.session.add_all([
        PhotoNote(attachment_id=picture.id, author_id=omar.id, parent_id=pin.id, note="Keep it here for the next run."),
        Comment(record_id=tuned.id, author_id=omar.id, body="Open the saved comparison to see the difference."),
        EquipmentEvent(workspace_id=workspace, author_id=maya.id, asset="ENC-02", event="Calibration",
                       date=days_ago(4), note="Encoder counts checked against the reference."),
        Handoff(workspace_id=workspace, record_id=loaded.id, revision=1, assignee_id=maya.id,
                question="Does a heavier load change the settling time?")])
    log(workspace, omar, "Comment posted", 1)


def seed_mirror(maya, omar):
    workspace = add_workspace("Deformable Mirror Lab · Demo", maya, omar)
    shared = {"project": "Deformable mirror calibration", "assets": "DM-DEMO-01",
              "problem": "Can a simple linear model predict how far the mirror moves?",
              "quality": "Synthetic data and assumed equipment."}
    columns = ("command_offset_v", "surface_displacement_um")
    commands = list(range(-4, 5))
    forward = list(zip(commands, (-.79, -.58, -.39, -.19, .01, .21, .40, .59, .81)))
    reverse = list(zip(commands, (-.78, -.55, -.35, -.15, .05, .25, .44, .63, .83)))
    predicted = [(volt, round(.20 * volt + .01, 3)) for volt in commands]
    sweep = add_record(workspace, maya, 5, title="Forward sweep", **shared,
                       method="Raise the command from -4 V to +4 V and measure the surface at each step.",
                       results="The surface moved from -0.79 to +0.81 micrometres.",
                       attachments=[csv_file("forward-sweep.csv", columns, forward),
                                    photo("mirror-bench.jpg", "Example mirror and sensor.")])
    model = add_record(workspace, omar, 4, [sweep], title="Linear displacement model", **{**shared, "kind": "Derivation"},
                       context="Small commands only. Bias, position and waiting time stay fixed.",
                       method="Fit d = k x + b to the two ends of the sweep.",
                       results="d = 0.20 x + 0.01 micrometres.",
                       latex=r"Let \(x\) be the command in volts." "\n"
                             r"\[ k = \frac{0.81-(-0.79)}{4-(-4)} = 0.20,\qquad d(x) = 0.20\,x + 0.01 \]")
    prediction = add_record(workspace, omar, 3, [model], title="Predicted displacement", **{**shared, "kind": "Simulation"},
                            method="Evaluate the model at the nine commands.",
                            results="The prediction runs from -0.79 to +0.81 micrometres.",
                            attachments=[csv_file("predicted.csv", columns, predicted)])
    back = add_record(workspace, maya, 2, title="Reverse sweep", **shared,
                      method="Lower the command from +4 V to -4 V.",
                      results="The largest gap from the prediction is 0.04 micrometres.",
                      attachments=[csv_file("reverse-sweep.csv", columns, reverse)])
    add_record(workspace, maya, 1, [prediction, back], title="Use the linear model for first calibration", **{
        **shared, "kind": "Decision"}, method="Compare the prediction with the reverse sweep.",
        results="Good enough for a first calibration. Repeat with a longer waiting time.")
    compare(workspace, maya, "Predicted vs measured", prediction, back,
            "The model follows the trend. The largest difference is 0.04 micrometres.")


def seed_mathematics(maya, omar):
    """The main demo: a lemma changes, so the proof and then the paper need another look."""
    workspace = add_workspace("Mathematics Notebook · Demo", maya, omar)
    shared = {"project": "Finite series"}
    lemma_data = {"kind": "Lemma", "title": "Pairing lemma", "performed_on": days_ago(6), **shared}
    lemma = add_record(workspace, maya, 6, **{**lemma_data, "latex": LEMMA},
                       context="The terms lie in an additive group.")
    proof = add_record(workspace, omar, 5, [lemma], kind="Proof", title="Pairing proof", latex=PROOF, **shared)
    induction = add_record(workspace, maya, 4, kind="Proof", title="Proof by induction", latex=INDUCTION, **shared)
    add_record(workspace, maya, 2, [proof, induction], kind="Math paper", latex=PAPER, **shared,
               title="Finite arithmetic progressions")
    number = claim_next_revision(lemma, 1)
    add_revision(lemma, number, maya, {**lemma_data, "latex": STRONGER_LEMMA,
                                       "context": "The terms lie in a commutative additive group, and the sum is finite."})
    log(workspace, maya, "Record edited", 1)
    review = MathReview(workspace_id=workspace, author_id=omar.id, assignee_id=maya.id, record_id=induction.id,
                        revision=1, note="Is the induction step complete?")
    db.session.add(review)
    db.session.flush()
    db.session.add(MathResponse(review_id=review.id, author_id=maya.id, status="Approve",
                                note="Yes. The base case and the step are both explicit."))
