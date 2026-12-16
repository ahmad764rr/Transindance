*This project has been created as part of the 42 curriculum by <login1>, <login2>, <login3>, <login4>.*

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

Docker with Docker Compose, and the latest Google Chrome. Nothing else needs to be installed.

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

> **TO COMPLETE BY THE TEAM.** Replace every `<...>` with the truth before submitting, then delete this line.

| Login | Role | Responsibilities |
|---|---|---|
| `<login1>` | `<Product Owner + Developer>` | `<...>` |
| `<login2>` | `<Project Manager + Developer>` | `<...>` |
| `<login3>` | `<Technical Lead + Developer>` | `<...>` |
| `<login4>` | `<Developer>` | `<...>` |

## Project Management

> **TO COMPLETE BY THE TEAM.**

- **How we organized the work:** `<meetings, how often, how tasks were divided>`
- **Tools:** `<GitHub Issues, Trello...>`
- **Communication:** `<Discord, WhatsApp...>`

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

> **TO COMPLETE BY THE TEAM:** the last column.

| Feature | What it does | Code | Made by |
|---|---|---|---|
| Accounts | Sign-up, sign-in, GitHub sign-in, login limit | `accounts.py`, `SignIn.jsx` | `<...>` |
| Site administration | Create, read, update and delete accounts | `accounts.py`, `Accounts.jsx` | `<...>` |
| Workspaces and roles | Create, rename, delete, invite, change roles | `workspaces.py`, `Settings.jsx` | `<...>` |
| Records and revisions | Write, edit, compare versions, delete | `records.py`, `RecordPage.jsx`, `RecordForm.jsx` | `<...>` |
| Search | Text, filters, sorting, pages | `records.py`, `Notebook.jsx` | `<...>` |
| Files | Upload, checks, preview, removal, photo notes | `files.py`, `Attachments.jsx` | `<...>` |
| Mathematics | LaTeX editor and reader | `Latex.jsx`, `Mathematics.jsx` | `<...>` |
| Dependency check | Map and list of work to recheck | `dependencies.py`, `Dependencies.jsx` | `<...>` |
| Live updates | Changes appear in every open browser | `live.py`, `App.jsx` | `<...>` |
| Notifications | A list and live messages about teammates' changes | `notifications.py`, `helpers.py`, `Notifications.jsx` | `<...>` |
| Comparison | Two records on one chart | `reviews.py`, `Compare.jsx` | `<...>` |
| Team | Questions, answers and reviews | `reviews.py`, `Team.jsx` | `<...>` |
| Equipment log | Calibration, issues and maintenance | `reviews.py`, `Equipment.jsx` | `<...>` |
| Dashboard | Charts, filters, CSV and PDF | `dashboard.py`, `Dashboard.jsx` | `<...>` |

## Modules

**Total: 17 points** (6 Major × 2 + 5 Minor × 1).

> **TO COMPLETE BY THE TEAM:** the last column.

| Module | Points | Why we chose it | How it works | Made by |
|---|---:|---|---|---|
| Frontend and backend frameworks (Major) | 2 | A structured base for both sides | React and Flask | `<...>` |
| Real-time features (Major) | 2 | Teammates must see changes at once | Server-Sent Events, with automatic reconnection | `<...>` |
| Organization system (Major) | 2 | Each laboratory needs its own space | Workspaces: create, edit, delete, add and remove members | `<...>` |
| Advanced permissions (Major) | 2 | Not everyone may change research | Administrators manage accounts. Owners, editors and viewers have different views and actions | `<...>` |
| Advanced analytics dashboard (Major) | 2 | Shows activity and open work | Line, pie and bar charts, date and member filters, live updates, CSV and PDF export | `<...>` |
| Custom: dependency check (Major) | 2 | The central idea of the project | See below | `<...>` |
| ORM (Minor) | 1 | Safe and readable database code | SQLAlchemy models with foreign keys | `<...>` |
| Advanced search (Minor) | 1 | Research must be easy to find again | Text search, filters (project, type, dates, author, bookmarks), sorting, pagination | `<...>` |
| File upload and management (Minor) | 1 | Results need their evidence | Type, size and content checks, progress bar, preview, access control, removal | `<...>` |
| Notifications (Minor) | 1 | Teammates must not miss a change | Every creation, update and deletion in a workspace notifies its other members, in a list and as a live message | `<...>` |
| OAuth 2.0 (Minor) | 1 | Sign in without another password | GitHub, with a verified email | `<...>` |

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

> **TO COMPLETE BY EACH MEMBER**, in your own words: what you built, what was difficult and how you solved it.

- **`<login1>`:** `<...>`
- **`<login2>`:** `<...>`
- **`<login3>`:** `<...>`
- **`<login4>`:** `<...>`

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

> **TO COMPLETE BY THE TEAM:** what you wrote or changed yourselves, and how you reviewed and tested the AI's work.
