# LabTrace

LabTrace is a shared research workspace. Teams record experiments by the date
they were performed, attach files, discuss results, and browse earlier work.

## Run locally

Open this folder in VS Code. In its terminal, run:

```powershell
python server.py
```

Open `http://127.0.0.1:8000`. The app uses Python 3.10+ and its standard
library. The server creates `labtrace.sqlite3` beside the source files on
first launch. To pick a different port, run `python server.py --port 8001`.

## Try the team workflow

### Ready-to-show demo

Run `python demo.py` and open `http://127.0.0.1:8001`. Choose **Sign in**
and use `demo@labtrace.test` with password `LabTraceDemo2026!`.
The demo uses its own local database and keeps your regular notebook
available separately. Run `python demo.py --port 8002` to use another port.

- Open **Compare runs** for the saved baseline-versus-tuned overlay.
- Open any of the four runs to preview two CSV files. Choose horizontal and
  vertical columns to plot different variables. Click **Photo notes** on
  the tuned run to see the encoder callouts and a threaded reply.
- Open **My handoffs** and switch between waiting and answered requests.
- Open **Equipment log** and select **ENC-02** for its calibration,
  maintenance, and linked experiments.
- In **New record**, open **Lab templates** and use **Motor speed step test**.
  Drafts, including selected files within upload limits, are stored in this
  browser. Reopen the form and choose **Restore draft** to recover the work.

The demo CSVs contain simulated measurements. The setup photographs are
AI-generated illustrations.

### Mathematical writing

Choose **New math note**, or choose **Proof** or **Derivation** as the record
type. Write prose and KaTeX-compatible equations in the source pane. Use
`\( ... \)` for inline math, `\[ ... \]` for display math, and an
`align*` environment for aligned steps. Use **Insert starter** for an
example and **Download .tex** on the saved record to move to a full LaTeX
editor. Preview and typesetting run locally in your browser.

Use **Review this revision** to choose a teammate and optionally a source
line. The reviewer can open the exact saved revision from **Math reviews**
and comment, request changes, or approve. The **Mathematics Notebook · Demo**
workspace includes two proofs of the arithmetic-series identity, a saved
side-by-side comparison, and a sample review request. The expanded example
includes the uploaded pairing proof source, its original and revised versions,
an independent numerical check, and the group's final decision.

Start at **Project overview** in the mathematics workspace. Open the decision
and choose **Uses** to trace the exact proofs and numerical evidence. In
**Compare runs**, switch between **Induction vs pairing · reviewed revision**
and **Closed form vs direct sum**. Open **Team** for the next task, or
**Reviews** for the approval and its linked evidence. To bring your own work,
choose **New math note → Import .tex**. The preview renders supported math
inside the document body and the saved source retains the full file.

Use the **Mathematics** view to search and read papers, proofs, derivations,
theorems and notes across the selected workspace. The demo opens on a paper
about finite arithmetic progressions. Its section links, revision selector
and **References, attachments and record details** control let you move from
the paper to the original proofs. **New mathematics record** opens the
LaTeX editor with optional summary fields and optional file attachments.

In the mathematics demo, **Changed inputs** shows a strengthened pairing
lemma hypothesis. Open a review to compare the original and current
hypotheses and see the affected proof and paper. The proof cites the lemma
directly, and the paper reaches it through the proof. Marking a change
checked records a team note for those exact revisions. Citations stay pinned
and a later change opens a new review.

Use the workspace selector to open **Deformable Mirror Lab · Demo** or
**Motor Controls Lab · Demo** under the same account. In the mirror workspace,
start at **Project overview** to read the calibration decision, open the model
derivation, and find the next handoff. In **Compare runs**, the saved prediction
overlay compares the local model with the reverse-sweep measurements. A second
saved comparison shows both sweep directions. The mirror command range,
equipment, and readings are illustrative placeholders for the real project.

### Research library

Choose **New record** to log an experiment, dataset, analysis, simulation,
validation, baseline comparison, field observation, decision, or workaround.
Select input revisions and identify equipment or specimens consistently.
**Research library** shows what each revision uses and which contributions
used it. Search by asset ID, symptom, method, or result. Switch to all
revisions to include earlier descriptions. Quality findings on a linked
input show its latest recorded limitation.

Assign a question to a workspace member under **Team handoffs**. The
assignee answers with an output revision. Under **Frozen evidence collections**,
select the revisions for a milestone. Each entry retains its original fields
and the attachments available at that revision.

### Two-account walkthrough

1. Create an account and a workspace. Open **Invite teammate** and copy the code.
2. Open the same address in a private window or a separate browser profile.
   Create a second account and use **Join with code**.
3. From the first account, save an experiment with a performed date, problem,
   method, results, and a file. From the second, open it, download the file,
   and post a comment.
4. Edit the record and expand **Revision history** to see both versions.
   Try **Last 4 days**, **All dates**, and a custom range. The timeline uses
   the performed date even when the upload happened later.

Both browser sessions must connect to the same server. The timeline and open
discussions check for updates every eight seconds. Use the loopback address for
local testing. This development server serves HTTP and is intended for local
use. Real lab data and remote access need an HTTPS deployment.
