"""Create and launch a separate, local LabTrace demonstration workspace."""
import argparse
import base64
import csv
import io
import json
import math
import secrets
from contextlib import ExitStack, closing
from datetime import date, timedelta
from threading import Thread

from server import Handler, LabServer, ROOT, db_connection, password_hash


EMAIL = "demo@labtrace.test"
PASSWORD = "LabTraceDemo2026!"
WORKSPACE = "Motor Controls Lab · Demo"
MIRROR_WORKSPACE = "Deformable Mirror Lab · Demo"


def csv_bytes(header, rows):
    target = io.StringIO()
    writer = csv.writer(target)
    writer.writerow(header)
    writer.writerows(rows)
    return target.getvalue().encode("utf-8")


def attachment(name, content, caption=""):
    return {"name": name, "data": base64.b64encode(content).decode("ascii"), "caption": caption}


def measurements(damping, frequency, target):
    damped = frequency * math.sqrt(1 - damping**2)
    values = []
    for i in range(151):
        time = i * 0.04
        speed = target * (1 - math.exp(-damping*frequency*time) *
                          (math.cos(damped*time) + damping*frequency/damped*math.sin(damped*time)))
        values.append((round(time, 2), round(speed, 2), target))
    return values


def seed_motor(database):
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM users WHERE email=?", (EMAIL,)).fetchone():
            return
        people = []
        for name, email in [("Maya Haddad", EMAIL), ("Omar Saleh", "omar@labtrace.test")]:
            salt = secrets.token_bytes(16)
            people.append(db.execute("INSERT INTO users(name,email,salt,password_hash) VALUES(?,?,?,?)",
                                     (name,email,salt,password_hash(PASSWORD,salt))).lastrowid)
        maya, omar = people
        workspace = db.execute("INSERT INTO workspaces(name,invite_code) VALUES(?,?)",
                               (WORKSPACE,secrets.token_urlsafe(15))).lastrowid
        db.executemany("INSERT INTO members(workspace_id,user_id,role) VALUES (?,?,?)", [(workspace,maya,"owner"),(workspace,omar,"editor")])
        handler = object.__new__(Handler)
        day = date.today()
        ids = []
        runs = [
            ("A · Baseline response", .35, 3.9, 1000, "Controller A · no load", "bench.jpg"),
            ("B · Tuned response", .71, 4.4, 1000, "Controller B · no load", "encoder.jpg"),
            ("C · Tuned controller under load", .60, 3.6, 1000, "Controller B · simulated load", "bench.jpg"),
            ("D · Repeat at 800 rpm", .70, 4.1, 800, "Controller B · lower setpoint", "encoder.jpg"),
        ]
        for index, (title, damping, frequency, target, setup, photo) in enumerate(runs):
            rows = measurements(damping, frequency, target)
            peak = 100 * (max(speed for _,speed,_ in rows) / target - 1)
            last_outside = max(i for i, (_,speed,_) in enumerate(rows) if abs(speed-target) > .02*target)
            settling = rows[last_outside+1][0]
            files = [
                attachment("step-response.csv", csv_bytes(("time_s","speed_rpm","setpoint_rpm"), rows)),
                attachment("tracking-error.csv", csv_bytes(("time_s","error_rpm"),
                           ((time,round(setpoint-speed,2)) for time,speed,setpoint in rows))),
                attachment(photo, (ROOT/"demo_assets"/photo).read_bytes(),
                           ("AI-generated illustration · Motor, controller and oscilloscope on the bench."
                            if photo == "bench.jpg" else "AI-generated illustration · Encoder and secured cable on the fixture.")),
            ]
            record = {
                "project":"Motor speed control", "title":title, "kind":"Experiment",
                "performed_on":(day-timedelta(days=3-index)).isoformat(),
                "problem":"Can we reduce overshoot while keeping the response fast?",
                "method":f"Apply a 0 to {target} rpm step. Sample speed every 40 ms for 6 s. Compare peak overshoot and 2% settling time.",
                "context":f"{setup}\nSample interval: 40 ms\nTarget: {target} rpm\nSynthetic second-order response",
                "results":f"Peak overshoot: {peak:.1f}%\n2% settling time: {settling:.2f} s\n"
                          "Values calculated from the attached synthetic trace.",
                "quality":"Synthetic measurements. The photo illustrates the setup and does not document real hardware.",
                "assets":"MOTOR-07\nENC-02\nSCOPE-03",
                "inputs":f"{ids[0]}@1" if ids else "", "attachments":files,
            }
            ids.append(handler.save_experiment(db,record,maya if index % 2 == 0 else omar,workspace)["id"])
        baseline, tuned, loaded, repeat = ids
        tuned_photo = db.execute("SELECT id FROM attachments WHERE experiment_id=? AND name='encoder.jpg'", (tuned,)).fetchone()["id"]

        def review(kind, **payload):
            handler.body = lambda: {"kind":kind, **payload}
            handler.review(db,workspace,maya,"POST")

        review("comparison", name="Baseline vs tuned · 1,000 rpm", left=f"{baseline}@1", right=f"{tuned}@1")
        review("annotation", attachment=tuned_photo, x=81, y=44, note="Optical encoder used to derive the speed trace.")
        annotation = db.execute("SELECT last_insert_rowid() AS id").fetchone()["id"]
        review("reply",annotation=annotation,note="Use the same encoder and mounting position for the loaded run.")
        review("annotation",attachment=tuned_photo,x=48,y=77,note="Cable tie supports the encoder lead.")
        for asset,event,note in [
            ("ENC-02","Calibration","Demo calibration entry. Verified encoder counts against the reference fixture."),
            ("ENC-02","Maintenance","Secured cable to the fixture before the tuning comparison."),
            ("SCOPE-03","Note","Captured the controller input and encoder channels."),
        ]:
            review("equipment",asset=asset,event=event,date=day.isoformat(),note=note)
        review("template",name="Motor speed step test",
               problem="Does the controller meet overshoot and settling targets?",
               method="Apply a speed step and record the complete settling response.",
               context="Record controller, setpoint, load, and sampling interval.",
               assets="MOTOR-07\nENC-02\nSCOPE-03",
               requirements="time_s and speed_rpm in CSV; photo of encoder mount; load condition.",
               criteria="Peak overshoot under 8%; 2% settling time under 2 s.")
        db.execute("""INSERT INTO handoffs(workspace,source,source_revision,assignee,question)
                      VALUES(?,?,1,?,?)""", (workspace,loaded,maya,"Compare the loaded run with the tuned no-load response."))
        db.execute("""INSERT INTO handoffs(workspace,source,source_revision,assignee,question,answer,answer_revision)
                      VALUES(?,?,1,?,?,?,1)""", (workspace,baseline,maya,"Repeat the tuned test at 800 rpm.",repeat))
        db.execute("INSERT INTO comments(experiment_id,author_id,body) VALUES(?,?,?)",
                   (tuned,omar,"Open the saved comparison to see the change in overshoot and settling."))


def seed(database):
    seed_motor(database)
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        maya, omar = (db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()["id"]
                      for email in (EMAIL, "omar@labtrace.test"))
        if db.execute("""SELECT 1 FROM workspaces w JOIN members m ON m.workspace_id=w.id
                         WHERE w.name=? AND m.user_id=?""", (MIRROR_WORKSPACE,maya)).fetchone():
            return
        workspace = db.execute("INSERT INTO workspaces(name,invite_code) VALUES(?,?)",
                               (MIRROR_WORKSPACE,secrets.token_urlsafe(15))).lastrowid
        db.executemany("INSERT INTO members(workspace_id,user_id,role) VALUES (?,?,?)", [(workspace,maya,"owner"),(workspace,omar,"editor")])
        handler = object.__new__(Handler)
        day = date.today()
        problem = "Can a local command-to-displacement model predict the mirror response in both sweep directions?"
        columns = ("command_offset_v", "surface_displacement_um")
        commands = list(range(-4, 5))
        forward = list(zip(commands, [-.79,-.58,-.39,-.19,.01,.21,.40,.59,.81]))
        reverse = list(zip(commands[::-1], [.83,.63,.44,.25,.05,-.15,-.35,-.55,-.78]))
        predicted = [(command, round(.20*command + .01, 3)) for command in commands]

        def csv_file(name, rows):
            return attachment(name, csv_bytes(columns, rows))

        def photo(name, caption):
            return attachment(name, (ROOT/"demo_assets"/name).read_bytes(), "AI-generated illustration · " + caption)

        def record(title, kind, offset, method, results, context, refs=(), files=(), who=maya):
            return handler.save_experiment(db, {
                "project":"Deformable mirror calibration", "title":title, "kind":kind, "problem":problem,
                "performed_on":(day-timedelta(days=offset)).isoformat(), "method":method, "results":results,
                "context":context, "quality":"Illustrative workflow with synthetic data and assumed equipment.",
                "assets":"DM-DEMO-01\nDISP-DEMO-01", "inputs":" ".join(f"{item}@1" for item in refs),
                "attachments":list(files),
            },who,workspace)["id"]

        up = record("Forward sweep · actuator A1", "Experiment", 3,
                    "Step the command offset from −4 V to +4 V relative to the example bias. Record the zero-referenced surface displacement at the same sampled point.",
                    "Displacement increased from −0.79 µm to +0.81 µm. Use the endpoints to estimate local gain.",
                    "Single sampled point, fixed mount, fixed dwell between commands.",
                    files=(csv_file("forward-sweep.csv",forward),photo("mirror-bench.jpg","Example mirror and sensor arrangement.")))
        model = record("Derive a local displacement model", "Derivation", 2,
                       "1. Let x be the command offset in V and d the surface displacement in µm.\n"
                       "2. Assume d ≈ kx + b over this small command range.\n"
                       "3. Estimate k = (0.81 − (−0.79)) / (4 − (−4)) = 0.20 µm/V.\n"
                       "4. Use d(0) = 0.01 µm as the intercept and check the units of kx.",
                       "d(x) ≈ (0.20 µm/V)x + 0.01 µm. Validity still needs an independent check.",
                       "Use the forward sweep only. Treat bias, position, and dwell as fixed. The model ignores sweep direction and actuator coupling.",
                       refs=(up,),who=omar)
        prediction = record("Predicted displacement · local model", "Simulation", 1,
                            "Evaluate the linked model at the nine command offsets used during calibration.",
                            "The predicted response runs from −0.79 to +0.81 µm.",
                            "Same command units and zero reference as the measured sweeps.",
                            refs=(model,),files=(csv_file("predicted-displacement.csv",predicted),),who=omar)
        down = record("Reverse sweep · actuator A1", "Experiment", 1,
                      "Start at +4 V and traverse the same offsets in reverse order using the same sample position and dwell.",
                      "Largest absolute gap from the linear prediction is 0.04 µm in this synthetic trace.",
                      "The CSV follows acquisition order. Offsets decrease from +4 V to −4 V.",
                      refs=(up,),files=(csv_file("reverse-sweep.csv",reverse),photo("mirror-closeup.jpg","Example reflective surface and mount.")))
        decision = record("Use the local model for initial calibration only", "Decision", 0,
                          "Compare the predicted displacement with the reverse sweep. Review the assumptions and whether the measured discrepancy could vary with dwell or sweep direction.",
                          "Use the model for initial calibration over the demo range. Repeat with a second dwell time before treating the direction-dependent difference as repeatable.",
                          "The synthetic example supports a provisional choice only. The physical operating range and limits must come from the actual project.",
                          refs=(model,prediction,down))

        def review(kind, **payload):
            handler.body = lambda: {"kind":kind, **payload}
            handler.review(db,workspace,maya,"POST")

        review("comparison",name="Forward vs reverse sweep",left=f"{up}@1",right=f"{down}@1",
               interpretation="The two directions show a small displacement offset at several matched commands.",
               question="Does that offset persist if the dwell time is increased?")
        review("comparison",name="Predicted vs measured reverse sweep",left=f"{prediction}@1",right=f"{down}@1",
               interpretation="The local model follows the overall trend. The maximum absolute reverse-sweep residual is 0.04 µm.",
               question="Can a second reverse sweep separate drift from a direction-dependent effect?")
        photo_id = db.execute("SELECT id FROM attachments WHERE experiment_id=? AND name='mirror-closeup.jpg'", (down,)).fetchone()["id"]
        review("annotation",attachment=photo_id,x=49,y=48,note="Illustrated reflective surface. Document the actual sample position when installing the real setup.")
        annotation = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        review("reply",annotation=annotation,note="Keep the sample position fixed across the two sweeps.")
        review("equipment",asset="DM-DEMO-01",date=day.isoformat(),event="Note",note="Example mirror assembly used to demonstrate the linked equipment log.")
        review("equipment",asset="DISP-DEMO-01",date=day.isoformat(),event="Calibration",note="Demo zero-reference check before the forward sweep.")
        review("template",name="Deformable mirror voltage sweep",problem=problem,
               method="Record the command and displacement for each step. Run both sweep directions.",
               context="Record the bias, measured point, dwell, and sensor zero reference.",
               assets="DM-DEMO-01\nDISP-DEMO-01",
               requirements="command_offset_v and surface_displacement_um in CSV; captioned setup photo.",
               criteria="Record the largest prediction residual and flag any repeatable direction dependence.")
        db.execute("""INSERT INTO handoffs(workspace,source,source_revision,assignee,question)
                      VALUES(?,?,1,?,?)""",(workspace,decision,maya,"Repeat the reverse sweep at a second dwell time and compare its residual to the saved overlay."))
        db.execute("""INSERT INTO handoffs(workspace,source,source_revision,assignee,question,answer,answer_revision)
                      VALUES(?,?,1,?,?,?,1)""",(workspace,model,omar,"Review the unit check and test the local model against an independent sweep.",down))
        db.execute("INSERT INTO collections(workspace,name,records) VALUES(?,?,?)",
                   (workspace,"Calibration evidence · first review",f'["{up}@1","{model}@1","{prediction}@1","{down}@1","{decision}@1"]'))


def seed_math(database):
    workspace_name = "Mathematics Notebook · Demo"
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        maya, omar = (db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()["id"]
                      for email in (EMAIL, "omar@labtrace.test"))
        if db.execute("""SELECT 1 FROM workspaces w JOIN members m ON m.workspace_id=w.id
                         WHERE w.name=? AND m.user_id=?""", (workspace_name,maya)).fetchone():
            return
        workspace = db.execute("INSERT INTO workspaces(name,invite_code) VALUES(?,?)",
                               (workspace_name,secrets.token_urlsafe(15))).lastrowid
        db.executemany("INSERT INTO members(workspace_id,user_id,role) VALUES (?,?,?)", [(workspace,maya,"owner"),(workspace,omar,"editor")])
        handler = object.__new__(Handler)
        common = {"project":"Finite series", "performed_on":date.today().isoformat(),
                  "problem":"How can we derive the sum of the first n positive integers?",
                  "method":"","results":""}
        induction = handler.save_experiment(db, {
            **common, "title":"Arithmetic series · proof by induction", "kind":"Proof",
            "context":"Assume n is a positive integer. Write S_n for the partial sum.",
            "latex":r"""\section*{Claim}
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
""",
        },maya,workspace)["id"]
        pairing = handler.save_experiment(db, {
            **common, "title":"Arithmetic series · derivation by pairing", "kind":"Derivation",
            "context":"Write the same finite sum in forward and reverse order.",
            "inputs":f"{induction}@1",
            "latex":r"""\section*{Pair the terms}
Write \(S_n=1+2+\cdots+n\). Reversing the order gives the same sum.
\begin{align*}
2S_n &= (1+n)+(2+(n-1))+\cdots+(n+1) \\
     &= n(n+1).
\end{align*}
\section*{Result}
Each of the \(n\) pairs contributes \(n+1\), so \(\displaystyle S_n=\frac{n(n+1)}{2}\).
""",
        },omar,workspace)["id"]

        def review(kind, **payload):
            handler.body = lambda: {"kind":kind, **payload}
            handler.review(db,workspace,maya,"POST")

        review("comparison",name="Proof by induction vs pairing",left=f"{induction}@1",right=f"{pairing}@1",
               interpretation="Both establish the same identity. Induction extends an assumed partial sum; pairing uses symmetry of a finite sum.",
               question="Which proof generalizes more directly to an arithmetic progression?")
        review("math-review",record=f"{pairing}@1",assignee=maya,line=4,
               note="Check why the forward and reverse terms can be paired for both odd and even n.")


def expand_math_demo(database):
    """Add the research and review trail to existing demo databases once."""
    bundle = "Finite series · reviewed evidence"
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        maya, omar = (db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()["id"]
                      for email in (EMAIL,"omar@labtrace.test"))
        workspace = db.execute("""SELECT w.id FROM workspaces w JOIN members m ON m.workspace_id=w.id
            WHERE w.name='Mathematics Notebook · Demo' AND m.user_id=? ORDER BY w.id LIMIT 1""", (maya,)).fetchone()["id"]
        if db.execute("SELECT 1 FROM collections WHERE workspace=? AND name=?", (workspace,bundle)).fetchone():
            return
        handler = object.__new__(Handler)
        initial_proofs = db.execute("""SELECT e.id,e.revision,r.snapshot FROM experiments e JOIN revisions r
            ON r.experiment_id=e.id AND r.revision=1 WHERE e.workspace_id=? AND e.project='Finite series'
            ORDER BY e.id LIMIT 2""", (workspace,)).fetchall()
        if len(initial_proofs) != 2:
            return
        induction, pairing = initial_proofs
        source = json.loads(pairing["snapshot"])
        pairing_id, induction_id = pairing["id"], induction["id"]
        pairing_revision = pairing["revision"]
        if pairing_revision == 1:
            source["latex"] += r"""
\section*{Odd and even cases}
Index the two copies of the sum by \(k=1,\ldots,n\).
The term \(k\) in the first copy pairs with \(n+1-k\) in the second, so each pair sums to \(n+1\).
When \(n\) is odd the middle index pairs with its counterpart in the other copy; it is counted twice in \(2S_n\).
\[
n=5:\quad 2S_5 = 5\cdot6 = 30.
\]
"""
            document = "\\documentclass{article}\n\\usepackage{amsmath,amssymb}\n\\begin{document}\n" + source["latex"] + "\\end{document}\n"
            source.update(revision=1, attachments=[attachment("arithmetic-series-pairing.tex",document.encode("utf-8"))])
            handler.save_experiment(db,source,omar,workspace,handler.experiment(db,pairing_id,omar))
            pairing_revision = 2

        common = {"project":"Finite series", "performed_on":date.today().isoformat(),
                  "problem":"Which proof should the group include in the finite-series note?",
                  "method":"","results":""}

        def record(title, kind, latex, refs="", files=(), **fields):
            return handler.save_experiment(db,{
                **common, "title":title, "kind":kind, "latex":latex,
                "inputs":refs,"attachments":list(files),**fields,
            },maya,workspace)["id"]

        equation = record("Closed-form predictions", "Simulation",
            r"""\section*{Predicted values}
Evaluate \(n(n+1)/2\) at the positive integers \(1,\ldots,20\).
The CSV records the closed-form result for each input.
""", f"{pairing_id}@{pairing_revision}",
            (attachment("closed-form.csv",csv_bytes(("n","sum"),((n,n*(n+1)//2) for n in range(1,21)))),),
            method="Evaluate the closed-form expression for n = 1 through 20.",
            results="The predicted values range from 1 to 210.")
        check = record("Independent finite-sum check", "Dataset",
            r"""\section*{Numerical check}
Evaluate \(S_n=\sum_{k=1}^{n} k\) directly for \(n=1,\ldots,20\).
The check covers both parities and the boundary \(n=1\). The proof establishes the identity for all positive integers.
""", f"{induction_id}@1",
            (attachment("direct-sums.csv",csv_bytes(("n","sum"),((n,sum(range(1,n+1))) for n in range(1,21)))),),
            method="Sum the integers directly with Python integer arithmetic.",
            results="The 20 direct sums agree with the closed form. The CSV contains exact integers.")
        decision = record("Select the pairing proof for the group note","Decision",
            r"""\section*{Decision}
Use pairing as the main proof and include induction as an alternative.
The pairing argument extends directly to an arithmetic progression by replacing \(n+1\) with the sum of its first and last terms.

\section*{Open question}
Draft the generalization and state where finiteness is used.
""",f"{pairing_id}@{pairing_revision} {induction_id}@1 {check}@1 {equation}@1",
            method="Review both proofs and compare the numerical values with direct summation.",
            results="Use the pairing proof as the main explanation. Keep induction as an alternative and assign the generalization.")

        def review(kind, who=maya, **data):
            handler.body = lambda: {"kind":kind,**data}
            handler.review(db,workspace,who,"POST")
            return db.execute("SELECT last_insert_rowid()").fetchone()[0]

        comparison_id = review("comparison",name="Closed form vs direct sum",left=f"{equation}@1",right=f"{check}@1",
            interpretation="All 20 values agree exactly. This verifies the examples from n = 1 through 20.",
            question="Write the generalization for a finite arithmetic progression.")
        review("comparison",name="Induction vs pairing · reviewed revision",left=f"{induction_id}@1",right=f"{pairing_id}@{pairing_revision}",
            interpretation="Induction extends the partial sum. Pairing relies on reversal and extends directly to a finite arithmetic progression.")
        original = db.execute("""SELECT id FROM review_entries WHERE workspace_id=? AND kind='math-review'
                                  AND json_extract(payload,'$.record')=? ORDER BY id LIMIT 1""",(workspace,f"{pairing_id}@1")).fetchone()
        if original and pairing_revision != 1:
            review("math-response",request=original["id"],status="Comment",note="The next revision now explains the middle term for odd n.",
                   evidence=f"record:{pairing_id}@{pairing_revision}")
        request = review("math-review",who=omar,record=f"{pairing_id}@{pairing_revision}",assignee=maya,line=0,
                         anchor="Odd and even cases",note="Check the middle-term argument and the finite-sum examples.")
        review("math-response",request=request,status="Approve",note="The odd case is explicit, and the direct sums agree with the closed form.",
               evidence=f"comparison:{comparison_id}")
        db.execute("""INSERT INTO handoffs(workspace,source,source_revision,assignee,question)
                      VALUES(?,?,1,?,?)""",(workspace,decision,maya,"Derive the formula for a general finite arithmetic progression. State the role of finiteness."))
        db.execute("INSERT INTO collections(workspace,name,records) VALUES(?,?,?)",
                   (workspace,bundle,json.dumps([f"{induction_id}@1",f"{pairing_id}@{pairing_revision}",f"{equation}@1",f"{check}@1",f"{decision}@1"])))


def seed_math_repeatability(database):
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        records = db.execute("""SELECT e.* FROM experiments e JOIN workspaces w ON w.id=e.workspace_id
            WHERE w.name='Mathematics Notebook · Demo' AND e.title IN ('Closed-form predictions','Independent finite-sum check')
            ORDER BY e.id""").fetchall()
        if len(records) != 2:
            return
        model, direct = records
        workspace, author = model["workspace_id"], model["author_id"]
        if db.execute("SELECT 1 FROM review_entries WHERE workspace_id=? AND kind='repeat-comparison' AND json_extract(payload,'$.name')=?",
                      (workspace,"Exact arithmetic cross-check")).fetchone():
            return
        handler = object.__new__(Handler)
        running = 0
        rows = []
        for n in range(1,21):
            running += n
            rows.append((n,running))
        repeat = handler.save_experiment(db,{
            "project":"Finite series", "title":"Running-sum cross-check", "kind":"Analysis",
            "performed_on":date.today().isoformat(), "problem":model["problem"],
            "method":"Add the next integer to the accumulated total once per iteration.",
            "results":"The running accumulation matches the direct summation for all 20 values.",
            "inputs":f"{direct['id']}@1",
            "attachments":[attachment("running-sums.csv",csv_bytes(("n","sum"),rows))],
        },author,workspace)["id"]
        handler.body = lambda: {"kind":"repeat-comparison", "name":"Exact arithmetic cross-check",
            "left":f"{model['id']}@1", "repeats":[f"{direct['id']}@1",f"{repeat}@1"],
            "interpretation":"Both numerical methods agree with each other and with the exact formula. Their spread is zero.",
            "question":"What would change if the implementation used fixed-width integers near overflow?"}
        handler.review(db,workspace,author,"POST")


def seed_math_paper(database):
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        user = db.execute("SELECT id FROM users WHERE email=?", (EMAIL,)).fetchone()["id"]
        workspace = db.execute("""SELECT w.id FROM workspaces w JOIN members m ON m.workspace_id=w.id
            WHERE w.name='Mathematics Notebook · Demo' AND m.user_id=? ORDER BY w.id LIMIT 1""", (user,)).fetchone()["id"]
        title = "Finite arithmetic progressions · paper"
        if db.execute("SELECT 1 FROM experiments WHERE workspace_id=? AND title=?", (workspace,title)).fetchone():
            return
        proofs = db.execute("""SELECT id,revision FROM experiments WHERE workspace_id=? AND
            title IN ('Arithmetic series · proof by induction','Arithmetic series · derivation by pairing')
            ORDER BY id""", (workspace,)).fetchall()
        source = r"""\documentclass{article}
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
        handler = object.__new__(Handler)
        handler.save_experiment(db,{
            "project":"Finite series","title":title,"kind":"Math paper","performed_on":date.today().isoformat(),
            "problem":"","method":"","results":"","latex":source,
            "inputs":" ".join(f"{item['id']}@{item['revision']}" for item in proofs),
            "attachments":[attachment("finite-arithmetic-progressions.tex",source.encode("utf-8"))],
        },user,workspace)


def seed_dependency_review(database):
    with closing(db_connection(database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        user = db.execute("SELECT id FROM users WHERE email=?", (EMAIL,)).fetchone()["id"]
        paper = db.execute("""SELECT e.* FROM experiments e JOIN workspaces w ON w.id=e.workspace_id
            WHERE w.name='Mathematics Notebook · Demo' AND e.title='Finite arithmetic progressions · paper'
            ORDER BY e.id LIMIT 1""").fetchone()
        if not paper:
            return
        workspace = paper["workspace_id"]
        title = "Pairing lemma · hypotheses under review"
        if db.execute("SELECT 1 FROM experiments WHERE workspace_id=? AND title=?", (workspace,title)).fetchone():
            return
        handler = object.__new__(Handler)
        template = {"project":paper["project"],"performed_on":date.today().isoformat(),
                    "problem":"","method":"","results":""}
        source = {**template,"kind":"Lemma","title":title,
                  "context":"Let the terms take values in an additive group.",
                  "latex":r"""\begin{lemma}[Pairing by reversal]
Given \(a_1,\ldots,a_n\), pair the terms at positions \(k\) and \(n+1-k\).
The two copies of the sum can be regrouped into these pairs.
\end{lemma}
"""}
        lemma = handler.save_experiment(db,source,user,workspace)["id"]
        proof = handler.save_experiment(db,{**template,"kind":"Proof","title":"Pairing argument for the manuscript",
            "context":"Work over the real numbers.",
            "inputs":f"{lemma}@1",
            "latex":r"""\begin{proof}
Reverse one copy of \(S_n\) and apply the pairing lemma.
Then \(2S_n=\sum_{k=1}^n(a_k+a_{n+1-k})\).
\end{proof}
"""},user,workspace)["id"]
        paper_snapshot = json.loads(db.execute("SELECT snapshot FROM revisions WHERE experiment_id=? AND revision=?",
                                             (paper["id"],paper["revision"])).fetchone()["snapshot"])
        paper_snapshot["revision"] = paper["revision"]
        paper_snapshot["inputs"] = (paper_snapshot.get("inputs","") + f" {proof}@1").strip()
        handler.save_experiment(db,paper_snapshot,user,workspace,handler.experiment(db,paper["id"],user))
        source.update(revision=1,context="Let the terms take values in a commutative additive group; the sum is finite.",
                      latex=r"""\begin{lemma}[Pairing by reversal]
Let \(a_1,\ldots,a_n\) lie in a commutative additive group.
Reversal permutes the terms and commutativity permits interleaving the two finite sums into pairs \(a_k+a_{n+1-k}\).
\end{lemma}
""")
        handler.save_experiment(db,source,user,workspace,handler.experiment(db,lemma,user))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=8001)
    parser.add_argument("--alias-port",type=int,action="append",default=[],
                        help="Serve the same demo database on an additional local port.")
    parser.add_argument("--seed-only",action="store_true")
    args = parser.parse_args()
    database = ROOT / "labtrace-demo.sqlite3"
    with ExitStack() as stack:
        server = stack.enter_context(LabServer(("127.0.0.1", 0 if args.seed_only else args.port),database))
        aliases = [] if args.seed_only else [
            stack.enter_context(LabServer(("127.0.0.1", port), database))
            for port in dict.fromkeys(args.alias_port) if port != args.port
        ]
        seed(database)
        seed_math(database)
        expand_math_demo(database)
        seed_math_repeatability(database)
        seed_math_paper(database)
        seed_dependency_review(database)
        print(f"LabTrace demo: http://127.0.0.1:{server.server_port}\nEmail: {EMAIL}\nPassword: {PASSWORD}",flush=True)
        if not args.seed_only:
            for alias in aliases:
                Thread(target=alias.serve_forever, daemon=True).start()
                stack.callback(alias.shutdown)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
