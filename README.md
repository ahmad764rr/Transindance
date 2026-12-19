*This project has been created as part of the 42 curriculum by zal-qais, hnisirat, oalhoora, ahramada.*

# LabTrace

**[Evaluation guide · 28 questions, answers and live demos](#evaluation-guide)**

## Description

**LabTrace is a shared research notebook that tells a team what to recheck when something changes.**

A research result usually rests on earlier work: a paper uses a proof, and the proof uses a lemma. If someone corrects the lemma, the proof and the paper may no longer hold, and nobody notices. LabTrace stores every version of every record and remembers which exact version each record used. When a source changes, it marks all the work that relied on the old version, directly or through other records.

Key features:

- Records for experiments, datasets, decisions and mathematics, with files and full revision history
- LaTeX writing with a live preview
- A dependency map that shows outdated sources
- Workspaces with owner, editor and viewer roles
- Live updates, comments, questions and reviews for the team
- Side-by-side comparison of measurements
- A dashboard with charts and export

## Instructions

### Requirements

Docker with Docker Compose v2 supporting `--wait`, and the latest Google Chrome. Nothing else needs to be installed.

### Run the project

1. Copy `.env.example` to `.env` and fill it in. Each line has an explanation.
2. Start everything with one command:

   ```sh
   docker compose up --build
   ```

3. Open <https://localhost:8443>.

Caddy creates its own local HTTPS certificate, so Chrome shows a warning the first time. To remove the warning, export the certificate and add it to the trusted root certificates of your system:

```sh
docker compose cp https:/data/caddy/pki/authorities/local/root.crt labtrace-root.crt
```

With `LABTRACE_DEMO=1`, LabTrace creates three sample workspaces. Sign in as `demo@labtrace.test` or `omar@labtrace.test` with the `LABTRACE_DEMO_PASSWORD` from your `.env`. All sample measurements are synthetic and the photos are AI-generated illustrations.

### Rehearse on Linux

With port 8443 free, run `sh docs/rehearse.sh` in a private terminal. This creates a separate Compose project with new volumes, runs the backend tests and prints temporary demo and administrator passwords. Keep the printed stop command. Existing installations keep their own data. See the [module walkthrough](docs/DEFENSE.md).

For the regular installation, set a persistent random `LABTRACE_SECRET_KEY`. Use distinct admin and demo email addresses and passwords of at least 10 characters. Existing accounts retain their original passwords. To enable GitHub OAuth, set both GitHub variables and register `https://localhost:8443/auth/github/callback`. Keep credentials out of Git.

### Develop without Docker

This needs Python 3.11 or later and Node.js 22 or later.

```sh
pip install -r backend/requirements.txt
cd frontend && npm install && npm run build && cd ..
python backend/app.py --dev
```

Open <http://localhost:8000>. While changing the interface, run `npm run dev` in `frontend` and use <http://localhost:5173>, which reloads after every edit. Development mode uses plain HTTP and only accepts connections from the same computer.

### Run the tests

```sh
python -m unittest discover -s backend/tests
```

## Team Information

| Login | Role | Responsibility |
|---|---|---|
| zal-qais | Product Owner and Developer | Define the notebook workflow and acceptance criteria for research records and search. |
| hnisirat | Project Manager and Developer | Coordinate integration and verify workspace membership, collaboration and notifications. |
| oalhoora | Developer | Maintain authentication, administration, upload validation and attachment access. |
| ahramada | Technical Lead and Developer | Coordinate API and database design, integration, analytics, dependency tracking and deployment. |

## Project Management

The work plan groups each feature with a developer who can trace it from the screen to the database. Use the tables below to assign changes, track open issues in GitHub and discuss implementation in pull requests. Before merging, a second member should reproduce the change, run the tests and check the affected module with its owner. Use the [defense checklist](docs/DEFENSE.md) together before submission.

The assignments describe responsibility for the current version. Each member should document their actual implementation, communication channels and review evidence before submission.

## Technical Stack

| Part | Technology | Why |
|---|---|---|
| Frontend | React | Each screen is a component that redraws when its data changes, which suits live updates |
| Styling | Bootstrap with react-bootstrap | Ready-made accessible components and a responsive grid |
| Charts | Chart.js | Standard interactive line, bar and pie charts |
| Mathematics | KaTeX | Draws LaTeX equations quickly in the browser |
| Build tool | Vite | Turns the React code into files that a browser can load |
| Backend | Flask (Python) | Small and readable, and Python is common in research |
| Web server | Waitress | Runs Flask with many threads, so many users can work at once |
| Database | SQLite | Relational, reliable and free of setup. One file is enough for a laboratory team |
| ORM | SQLAlchemy | Tables are Python classes, and queries are safe from SQL injection |
| HTTPS | Caddy | Encrypts all browser traffic and passes it to Flask |
| Deployment | Docker Compose | One command starts everything |

## Database Schema

The tables are defined in [`backend/models.py`](backend/models.py).

```mermaid
erDiagram
    users ||--o{ members : "belongs through"
    workspaces ||--o{ members : has
    users ||--o{ notifications : receives
    users ||--o{ oauth_accounts : "signs in with"
    workspaces ||--o{ records : contains
    workspaces ||--o{ activity : logs
    records ||--|{ revisions : "has versions"
    records ||--o{ attachments : has
    records ||--o{ comments : has
    revisions ||--o{ citations : uses
    citations }o--|| revisions : "points to source"
    revisions ||--o{ dependency_checks : "checked in"
    revisions ||--o{ handoffs : "questioned in"
    revisions ||--o{ comparisons : "compared in"
    revisions ||--o{ math_reviews : "reviewed in"
    math_reviews ||--o{ math_responses : receives
    attachments ||--o{ photo_notes : has
    workspaces ||--o{ equipment_events : logs
```

| Table | Key fields and types |
|---|---|
| `users` | `id` integer, `name` text, `email` text (unique), `password_hash` text, `site_role` text, `active` boolean |
| `oauth_accounts` | `provider` text, `subject` text, `user_id` → users |
| `workspaces` | `id` integer, `name` text, `invite_code` text (unique) |
| `members` | `workspace_id` → workspaces, `user_id` → users, `role` text |
| `records` | `id` integer, `workspace_id`, `author_id`, `current_revision` integer |
| `revisions` | `record_id` + `number` (primary key), `editor_id`, `kind`, `title`, `performed_on`, the text fields, `latex` |
| `citations` | `record_id` + `revision` → revisions, `source_id` + `source_revision` → revisions |
| `attachments` | `id`, `record_id`, `added_revision`, `removed_revision`, `name`, `size` integer, `content` binary |
| `comments` | `id`, `record_id`, `author_id`, `body` text, `created_at` text |
| `dependency_checks` | the record revision, the cited and latest source revisions, `reviewer_id`, `note` |
| `handoffs` | the record revision, `assignee_id`, `question`, the answering revision |
| `comparisons` | two record revisions, `name`, `interpretation`, `question` |
| `math_reviews`, `math_responses` | the record revision, `assignee_id`, `line` integer, `note`; `status`, `note` |
| `photo_notes` | `attachment_id`, `parent_id`, `x` and `y` decimal, `note` |
| `equipment_events` | `workspace_id`, `asset`, `event`, `date`, `note` |
| `notifications` | `user_id` → users, `text`, `address`, `is_read` boolean, `created_at` |
| `activity` | `workspace_id`, `user_id`, `action`, `created_at` |

## Features List

| Feature | What it does | Code | Assigned owner |
|---|---|---|---|
| Accounts | Sign-up, sign-in, GitHub sign-in, login limit | `accounts.py`, `SignIn.jsx` | oalhoora |
| Site administration | Create, read, update and delete accounts | `accounts.py`, `Accounts.jsx` | oalhoora |
| Workspaces and roles | Create, rename, delete, invite, change roles | `workspaces.py`, `Settings.jsx` | hnisirat |
| Records and revisions | Write, edit, compare versions, delete | `records.py`, `RecordPage.jsx`, `RecordForm.jsx` | zal-qais |
| Search | Text, filters, sorting, pages | `records.py`, `Notebook.jsx` | zal-qais |
| Files | Upload, checks, preview, removal, photo notes | `files.py`, `Attachments.jsx` | oalhoora |
| Mathematics | LaTeX editor and reader | `Latex.jsx`, `Mathematics.jsx` | zal-qais |
| Dependency check | Map and list of work to recheck | `dependencies.py`, `Dependencies.jsx` | ahramada |
| Live updates | Changes appear in every open browser | `live.py`, `App.jsx` | hnisirat |
| Notifications | A list and live messages about teammates' changes | `notifications.py`, `helpers.py`, `Notifications.jsx` | hnisirat |
| Comparison | Two records on one chart | `reviews.py`, `Compare.jsx` | ahramada |
| Team | Questions, answers and reviews | `reviews.py`, `Team.jsx` | hnisirat |
| Equipment log | Calibration, issues and maintenance | `reviews.py`, `Equipment.jsx` | zal-qais |
| Dashboard | Charts, filters, CSV and PDF | `dashboard.py`, `Dashboard.jsx` | ahramada |

## Modules

**Target of 17 points subject to evaluation** (6 Major × 2 + 5 Minor × 1).

| Module | Points | Why we chose it | How it works | Assigned owner |
|---|---:|---|---|---|
| Frontend and backend frameworks (Major) | 2 | A structured base for both sides | React and Flask | ahramada |
| Real-time features (Major) | 2 | Teammates must see changes at once | Server-Sent Events, with automatic reconnection | hnisirat |
| Organization system (Major) | 2 | Each laboratory needs its own space | Workspaces: create, edit, delete, add and remove members | hnisirat |
| Advanced permissions (Major) | 2 | Not everyone may change research | Administrators manage accounts. Owners, editors and viewers have different views and actions | oalhoora |
| Advanced analytics dashboard (Major) | 2 | Shows activity and open work | Line, pie and bar charts, date and member filters, live updates, CSV and PDF export | ahramada |
| Custom: dependency check (Major) | 2 | The central idea of the project | See below | ahramada |
| ORM (Minor) | 1 | Safe and readable database code | SQLAlchemy models with foreign keys | ahramada |
| Advanced search (Minor) | 1 | Research must be easy to find again | Text search, filters (project, type, dates, author, bookmarks), sorting, pagination | zal-qais |
| File upload and management (Minor) | 1 | Results need their evidence | Type, size and content checks, progress bar, preview, access control, removal | oalhoora |
| Notifications (Minor) | 1 | Teammates must not miss a change | Every creation, update and deletion in a workspace notifies its other members, in a list and as a live message | hnisirat |
| OAuth 2.0 (Minor) | 1 | Sign in without another password | GitHub, with a verified email | oalhoora |

### Custom module: dependency check

**Why we chose it.** Research tools store documents, but they do not say what a correction affects. This is the problem that LabTrace exists to solve.

**Technical challenges.**

- *Exact versions.* A link to "the lemma" is not enough. We link to one revision of it, so earlier revisions must never change or disappear.
- *Indirect effects.* A paper can depend on a lemma that it never mentions. The records form a graph, and we walk through it with a breadth-first search.
- *Shared sources.* Several paths can lead to the same source. The search remembers what it has visited, so it reports each source once and always stops.
- *Checks that expire.* "Still correct" is only true for the versions that someone compared. A check stores all three revisions, so the next change asks again.
- *Deletion.* A foreign key stops a cited record from being deleted.

**How it adds value.** The team sees a map with the affected work in orange, the exact differences in the source, and a note from whoever checked it.

**Why it deserves Major status.** It needs its own data model, a graph algorithm, a review process, live updates and a drawn map. It also changes how every record is stored. It is covered by automated tests.

**Its limit.** LabTrace says what to recheck. It does not decide whether the result is still correct.

## Individual Contributions

These are the assigned areas and the engineering problems each owner should verify. The feature and module tables identify the corresponding code.

- **zal-qais** — Follow a record from the form to its revision history. Check how the editor preserves the original revision number so a stale save cannot overwrite a teammate's update. Verify search pagination with more than 15 records.
- **hnisirat** — Trace an owner changing a member to viewer. Check how an open event stream refreshes permissions and how a removed member receives the final notification.
- **oalhoora** — Trace sign-in, administrator actions and file access. Check that an invalid upload leaves no partial record, and that a removed photo survives in its historical revision while disappearing from the current notebook.
- **ahramada** — Trace indirect dependencies from a paper through a proof to a lemma. Verify that checks expire after a new source revision. Compare the dashboard with its CSV and explain why demo accounts and their data need a single transaction.

## Evaluation guide

Follow the [42 EvalHub sheet](https://www.42evalhub.com/common/fttranscendence) in order. These are rehearsal questions in our own words. Use the assigned subject and the evaluator's live sheet for grading. Read the short answers, then demonstrate the evidence.

[Team](#team-checks) · [Deployment](#general-requirements) · [Technical checks](#technical-requirements) · [Modules](#module-demonstrations) · [Code](#code-quality) · [Functionality](#functionality) · [Score](#final-verification)

**Before sharing the screen** prepare a disposable demo installation using [the instructions](#run-the-project) with `LABTRACE_DEMO=1` and an administrator configured. Keep passwords private. Use Chrome normally for `demo@labtrace.test`, Incognito for `omar@labtrace.test` and another profile for the administrator. All three use **https://localhost:8443**. Two ordinary tabs share a session. Use a temporary workspace and spare accounts for deletion tests.

### Team checks

**1. Is everyone here?** All four members listed in [Team Information](#team-information) must attend. Stop if someone is absent.

**2. What did each person build?** Each person should give their role, a specific change, a problem and its fix, then open their own diff. These prompts follow the assigned responsibilities. Use only contributions you can substantiate.

| Speaker | Question to rehearse | What to explain and show |
|---|---|---|
| zal-qais · Product Owner | How do we stop an old edit overwriting new work? | Open [RecordForm](frontend/src/RecordForm.jsx) and [records.py](backend/records.py). The form carries the starting revision. A stale save receives HTTP 409. |
| hnisirat · Project Manager | How does a teammate learn that access changed? | Change a role in [Settings](frontend/src/Settings.jsx). Trace the membership update in [workspaces.py](backend/workspaces.py) and refresh in [App](frontend/src/App.jsx). |
| oalhoora · Developer | What happens if an upload fails? | Show [file checks](backend/files.py) and the [invalid record test](backend/tests/test_app.py). A rejected save must leave no partial record. |
| ahramada · Technical Lead | How can a paper depend on a lemma it never cites directly? | Draw paper → proof → lemma. Trace the queue in [dependencies.py](backend/dependencies.py) and explain why checking one revision cannot approve future changes. |

**3. Where is each required README item?** Open [Description](#description), [Team Information](#team-information), [Project Management](#project-management), [Technical Stack](#technical-stack), [Database Schema](#database-schema), [Features List](#features-list), [Modules](#modules) and [Individual Contributions](#individual-contributions). Verify the owners and process against actual work.

**4. Can two people explain the same system?** One person can say “LabTrace tells a lab which results to revisit after a source changes. A paper can become outdated even when nobody edits it.” A second can explain “React shows the notebook, Flask checks who can change it, and SQLite keeps each version and its citations.” Both should describe the same real example of how a task was assigned, discussed, reviewed and integrated.

**5. How can we verify teamwork in Git?** Run these in the repository being graded. Check authors, meaningful messages and distribution. Each member should open one substantive change and explain how it connects to someone else's feature.

```sh
git shortlog -sn HEAD
git log -25 --format='%h %an %s' --stat
git log --oneline -- backend/dependencies.py
```

Use `git show <commit>` with a real hash. If history is incomplete, explain the gap and provide genuine review or pairing evidence. The assignments alone cannot prove authorship.

### General requirements

**6. Where are the three parts?** [React](frontend/src/App.jsx) renders the browser interface. [Flask](backend/app.py) serves the API and built assets. [SQLAlchemy models](backend/models.py) map to SQLite in persistent storage. Have different speakers follow one record from the editor to a saved revision and reload it.

**7. Can one command deploy everything?** With the local environment prepared, run `docker compose up --build`. In a second terminal run `docker compose ps`. Look for a healthy `app` and running `https` service, then open the sign-in page. The [Dockerfile](Dockerfile) builds React first and copies its output into the Python image. SQLite runs inside the app, so two services cover three components.

**8. Does current stable Chrome run cleanly?** Open DevTools → Console, enable Preserve log, reload, sign in, save a record and open the dashboard. Inspect warnings and errors, including those on first load. Investigate any failures and explain any third-party warning.

**9. Where are the legal pages?** From sign-in, open [Privacy Policy](https://localhost:8443/privacy) and [Terms of Service](https://localhost:8443/terms). Explain what data the notebook holds and what users are responsible for. Check both pages while signed out. Missing or placeholder content can stop the evaluation. See [Legal.jsx](frontend/src/Legal.jsx).

### Technical requirements

**10. Can people use it on different screens?** Demonstrate desktop and a 390 px mobile viewport. Navigate, search, edit, read a chart and submit a form. Check labels, keyboard focus, readable controls and horizontal overflow.

**11. What provides responsive styling?** [main.jsx](frontend/src/main.jsx) imports Bootstrap. [SignIn.jsx](frontend/src/SignIn.jsx) uses React Bootstrap’s `Row` and `Col md={6}`. Two half-width columns stack on small screens. Resize to demonstrate the breakpoint.

**12. How are credentials kept out of Git?** Compose reads local settings from `.env`. The tracked example documents the keys. Run these checks without displaying any values.

```sh
test -f .env && echo 'Local configuration present'
git check-ignore -v .env
git ls-files -- .env .env.example
```

Expect an ignore rule and only `.env.example` in the tracked list. Review tracked files and history privately for secrets. These commands alone cannot prove the whole history is clean.

**13. How do the tables relate?** Use the [diagram](#database-schema). A membership joins a user to a workspace and stores their role. A record has many revisions identified by record ID and revision number. A citation joins two exact revisions, so editing the source preserves what the author originally read.

**14. How does sign-in work?** Register a spare email, log out, try an incorrect password and then the correct one. [accounts.py](backend/accounts.py) uses Werkzeug’s salted scrypt hashes. The salt makes equal passwords produce different stored values. Login verifies the supplied password against the stored hash. Show the session cookie flags in [app.py](backend/app.py) without exposing the cookie.

**15. What happens with invalid input?** Try blank required fields, malformed email, a short password, duplicate signup and an oversized file. Show client checks in [ui.jsx](frontend/src/ui.jsx) and independent server checks in [helpers.py](backend/helpers.py). Test each form, including settings, comments and admin edits. Use harmless text such as `O'Brien` and `<b>sample</b>` in a plain-text field. Verify quotes remain data and markup stays inert. Explain bound ORM parameters and React text escaping. Show the failed-save test and confirm no partial data appears.

**16. Where does encryption end?** Inspect Network for HTTPS on the page, API, downloads and event stream. [Compose](compose.yaml) exposes loopback port 8443. [Caddy](Caddyfile) terminates TLS and proxies over HTTP to `app:8000` inside Docker. The internal hop is unencrypted. If the evaluator requires TLS there too, flag this gap. Use the Compose deployment for the demonstration.

### Module demonstrations

**17. How many points are we claiming?** The [module table](#modules) lists six majors and five minors. That gives **12 + 5 = 17 possible points**. For each row below, check the subject requirements, prerequisites, live result and explanation before counting it. Incomplete modules earn zero. No game modules are claimed.

**18. Can we demonstrate each major independently?**

| Major · 2 each | What to say | What to show |
|---|---|---|
| Frameworks | React owns the editor state. Flask validates the submitted record and writes a revision. | Save a record, inspect the request in Network, open [records.py](backend/records.py) and reload the saved version. |
| Real time | Writes use ordinary requests. Server-Sent Events push change signals to browsers, which refresh their data. | Open the same record in both sessions. Comment in one and watch the other update without reloading. Take one browser offline, reconnect and repeat. Show [live.py](backend/live.py) and the EventSource in App. |
| Organizations | A workspace groups its own records and members. | Create a temporary lab, add the second user, rename it, create and edit a record, remove the member and verify loss of access. Delete the temporary lab after the other demos. |
| Permissions | Site administrators manage accounts. Workspace owners control membership. Editors can write and viewers can read. The server checks the role. | Create, inspect, edit and delete a spare account in Accounts. Change an editor to viewer while their editor is open. Verify the restricted UI and show `test_roles` for server enforcement. Restore editor access. |
| Analytics | Filters let us compare contributions over a chosen period. | In [Dashboard](frontend/src/Dashboard.jsx), filter by member and dates, inspect line, bar and pie charts, then add a matching record in the other session. Compare the refreshed figures with Export CSV. Save as PDF opens the print dialog. |
| Dependency check | A revision can affect work several citations away. | Follow question 20. Show the indirect path and prove that a new change invalidates a previous check. |

**19. Can we demonstrate each minor independently?**

| Minor · 1 each | Action and expected evidence |
|---|---|
| ORM | Open [models.py](backend/models.py). Follow Record → Revision → Citation. Show how a failed write rolls back in `test_invalid_record_does_not_leave_partial_data`. |
| Search | Prepare 16 or more records in one workspace. Search a title, filter by project, type and date, reverse the order, then clear filters. Show page 2 after the first 15 results. Changing a filter returns to page 1. |
| Files | Upload CSV and image files. Show progress, preview and download. Try a malformed file and one over 5 MiB. [files.py](backend/files.py) allows up to three per upload. Remove a photo, compare old and new revisions, then verify a removed member cannot fetch it. |
| Notifications | With two members in the same lab, create, edit and delete an uncited test record. Inspect the other member’s inbox after each action. Mark a notification read and reload to verify persistence. See [notifications.py](backend/notifications.py). |
| GitHub OAuth | Configure both GitHub settings and the [callback](#rehearse-on-linux). Use a GitHub account with a verified email unused by a local account. Authorize, return to the app, sign out and sign in again. A mock test alone earns no live demonstration credit. |

**20. Why does dependency checking merit a custom major?** A normal edit history tells us what changed. Our graph answers a different question, “Which conclusions used the old evidence?” It combines versioned foreign keys, traversal, review state and a visual explanation.

1. Open **Mathematics Notebook → Dependencies**. Find **Pairing lemma**, **Pairing proof** and the paper. The proof used an older lemma. The paper used that proof.
2. Open [find_outdated_sources](backend/dependencies.py). Start at a current revision, enqueue its cited revisions and compare each cited number with the current one. A visited set keyed by record and version avoids repeated work along shared paths.
3. Compare the versions and save a review note. The check identifies the dependent revision, cited revision and latest source revision.
4. Edit the lemma again. The latest number changes, so the previous check no longer covers this comparison. Show the new pending review. A human decides whether the mathematics still holds.

### Code quality

**21. How is the code organized?** Follow [RecordForm](frontend/src/RecordForm.jsx) → [API helper](frontend/src/api.js) → [record routes](backend/records.py) → [models](backend/models.py) → [tests](backend/tests/test_app.py). Show one shared validation helper and compare two routes for consistent naming and error handling.

**22. What trade-offs did we make?** SQLite keeps deployment small but serializes writes. SSE suits one-way updates because edits already use HTTP, though open streams consume server capacity. A revision number catches conflicting edits without locking a form while somebody types. The second editor must reconcile the changes manually.

**23. Where is the evidence of integration?** Have a second speaker trace the first speaker’s feature across a boundary. For example, explain how a membership change affects both the event stream and attachment access. Connect the explanation to real commits, reviews and the feature owners.

### Functionality

**24. What if two users edit at once?** With two editors, open the same revision before either saves. Save in window A, then submit B’s older draft. Expect a conflict instead of silent data loss. Copy B’s edits, reopen the latest revision, merge manually and save. Confirm both sessions can continue, the history is intact and neither browser crashes.

**25. What did we learn, and what makes the project useful?** Show how one corrected lemma creates two review tasks even though only the proof cites it directly. Explain the difference between storing history and tracking consequences. Each member should add one real lesson from implementing or testing the system.

### Final verification

**26. Did we reach 14 validated points?** Count only successful demonstrations. Record the accepted module names first, then calculate `2 × accepted majors + accepted minors`.

| Accepted majors | Accepted minors | Points | Interpretation |
|---:|---:|---:|---|
| 6 | 5 | 17 | Three points above threshold |
| 5 | 4 | 14 | Exactly enough if the custom major and OAuth are excluded |
| 5 | 3 | 13 | Below threshold |

**27. Is the whole submission ready?** Check mandatory behavior, Chrome, legal pages, security, the actual team history, each member’s explanation, README accuracy and the subject requirements. A score of 14 alone cannot establish a pass. Run the regression tests from the repository root against the running Compose installation.

```sh
docker compose exec -T app python -m unittest discover -s tests -v
```

Use [the local command](#run-the-tests) outside Docker. The suite covers conflicts, roles, files, search, notifications, dependency tracking, login, administration and interrupted demo setup. Browser behavior and external authorization still require live checks.

**28. When does bonus count?** Only after the entire mandatory part works, including recovery from bad input. Demonstrate each extra module against the same standard and explain its value. Count two per extra major and one per extra minor, capped at five. With the current 17-point claim the ceiling is **three extra points**.

## Known Limitations

- The server accepts 80 live connections at the same time. Further browsers still work and retry the live connection every five seconds.
- SQLite allows one write at a time. Others wait for a moment, which is fine for a laboratory but not for thousands of users.
- KaTeX draws equations, not complete LaTeX documents with packages or figures.
- Deleting an account keeps the person's contributions under the name "Former member".

## Resources

- [Flask](https://flask.palletsprojects.com/) and [SQLAlchemy](https://docs.sqlalchemy.org/) documentation
- [React](https://react.dev/learn) and [react-bootstrap](https://react-bootstrap.netlify.app/) documentation
- [Server-Sent Events on MDN](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events)
- [GitHub OAuth documentation](https://docs.github.com/en/apps/oauth-apps)
- [OWASP password storage advice](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [Breadth-first search](https://en.wikipedia.org/wiki/Breadth-first_search)

### How we used AI

AI assistants (Codex and Claude) wrote a large part of the code: the first version, and then its simplification into the present React and Flask structure. They also helped with the sample data, the tests and this document. The sample photos are AI-generated.

Codex also assisted with transaction handling, notebook photo previews, validation, the evaluation checklist and regression tests. The tests use temporary databases. The OAuth test simulates GitHub responses and requires a separate live check.
