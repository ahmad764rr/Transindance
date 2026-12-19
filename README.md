*This project has been created as part of the 42 curriculum by zal-qais, hnisirat, oalhoora, ahramada.*

# LabTrace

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
