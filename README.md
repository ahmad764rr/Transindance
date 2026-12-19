# LabTrace

*This project has been created as part of the 42 curriculum by ahramada, hnisirat, oalhoora, zal-qais.*

[![Python 3.11+](https://img.shields.io/badge/python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![React](https://img.shields.io/badge/frontend-React-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Flask](https://img.shields.io/badge/backend-Flask%20%2B%20Waitress-000000?style=flat-square&logo=flask&logoColor=white)](https://flask.palletsprojects.com/)
[![SQLAlchemy](https://img.shields.io/badge/ORM-SQLAlchemy%20%2B%20SQLite-CC2927?style=flat-square)](https://www.sqlalchemy.org/)
[![Docker](https://img.shields.io/badge/deployment-Docker%20Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![TLS](https://img.shields.io/badge/proxy-Caddy%20HTTPS-1F88C0?style=flat-square)](https://caddyserver.com/)

## Table of Contents

- [Description](#description)
- [Architecture & Repository Layout](#architecture--repository-layout)
- [Instructions](#instructions)
- [Technical Stack](#technical-stack)
- [Database Schema](#database-schema)
- [Features List](#features-list)
- [Modules](#modules)
- [Team Information](#team-information)
- [Project Management](#project-management)
- [Individual Contributions](#individual-contributions)
- [Testing & Verification](#testing--verification)
- [Resources](#resources)

---

## Description

**LabTrace** is a collaborative, revision-aware research notebook built for the 42 `ft_transcendence` project. Its goal is to give research teams an auditable workspace where members record experiments, attach versioned artifacts, author mathematical proofs in LaTeX (rendered via bundled KaTeX), compare revisions, run real-time workspace feeds, and track whether a cited lemma or input change invalidates downstream checks.

Key features:

- **Revision-Aware Dependency Review:** Pins mathematical sources and inputs to exact revisions so teams can detect direct and indirect impacts when an upstream record changes.
- **Historical Artifact Visibility:** Preserves creation and removal events across revisions so historical views accurately reflect attachment availability.
- **Real-Time Collaboration:** Broadcasts workspace-scoped Server-Sent Events (SSE) with automatic reconnection for live comments, handoffs, and reviews.
- **Operational Analytics & Search:** Provides interactive workspace charts, date/project/type filters, server-side pagination, and CSV export.
- **Role-Based Access & OAuth 2.0:** Enforces workspace membership roles (`owner`, `editor`, `viewer`), administrator operations, local password auth, and GitHub OAuth sign-in.

---

## Architecture & Repository Layout

Caddy terminates HTTPS on `:8443` and proxies traffic to the Flask + Waitress service over an internal Docker network. SQLite persists revision history and SQLAlchemy-managed relational entities, with additive startup migrations for earlier prototype databases.

```text
                        ┌────────────────────────────────────┐
                        │  Browser Client                    │
                        │  React UI + KaTeX + SSE Stream     │
                        └─────────────────┬──────────────────┘
                                          │ HTTPS (:8443)
                                          ▼
                        ┌────────────────────────────────────┐
                        │  Caddy Reverse Proxy               │
                        │  Local CA / TLS Termination        │
                        └─────────────────┬──────────────────┘
                                          │ Internal Docker Network
                                          ▼
                        ┌────────────────────────────────────┐
                        │  Flask API + Waitress Server       │
                        │  Auth / RBAC / GitHub OAuth / SSE  │
                        └────────┬──────────────────┬────────┘
                                 │                  │
                 SQLAlchemy ORM  │                  │ File Storage
                                 ▼                  ▼
                        ┌─────────────────┐ ┌────────────────────┐
                        │  SQLite DB      │ │  Attachments &     │
                        │  Revisions &    │ │  Demo Assets       │
                        │  Metadata       │ │  (labtrace/)       │
                        └─────────────────┘ └────────────────────┘
```

```text
.
├── Caddyfile                 # Reverse proxy routing and TLS configuration
├── Dockerfile                # Application container image definition
├── compose.yaml              # Multi-service orchestration (app + Caddy)
├── .env.example              # Environment variable template
└── labtrace/
    ├── platform42.py         # Application entry point & CLI flags
    ├── server.py             # API routes, auth, SSE, persistence services
    ├── demo.py               # Synthetic workspace & asset seeder
    ├── app.js                # React notebook timeline, management & analytics
    ├── math-notes.js         # LaTeX/proof authoring & comparison views
    ├── review.js             # Dependency & revision review workflows
    ├── research.js           # Search, filtering & research utilities
    ├── platform-ui.js        # Shared UI shell & state helpers
    ├── style.css             # Application styling
    ├── index.html            # Main SPA entry
    ├── privacy.html          # Privacy notice
    ├── terms.html            # Terms notice
    ├── requirements.txt      # Python runtime dependencies
    ├── demo_assets/          # Sample lab imagery
    ├── tests/
    │   └── test_platform.py  # Automated platform test suite
    └── vendor/               # Bundled KaTeX & React assets
```

---

## Instructions

### Prerequisites

- **Containerized deployment (submission target):** Docker Engine with Docker Compose v2.
- **Local development:** Python 3.11 or later and `pip`.
- **OAuth 2.0 (optional):** A GitHub OAuth App with callback URL `https://localhost:8443/auth/github/callback`.

### Configuration (`.env`)

1. Copy the template from the repository root:

   ```sh
   cp .env.example .env
   ```

2. Configure environment values in `.env`:
   - `LABTRACE_DEMO=1`: Seeds 3 synthetic demo workspaces. Sign in locally with `demo@labtrace.test` / `LabTraceDemo2026!` (**local demo use only**).
   - Initial administrator variables: Set both admin variables with an unused email address to bootstrap the first administrator.
   - `LABTRACE_GITHUB_*`: Set client/secret/config values for GitHub OAuth 2.0. Sign-in requires a verified primary GitHub email; existing password users keep their existing sign-in flow.

### Containerized Startup (Recommended)

1. Start the stack from the repository root:

   ```sh
   docker compose up --build
   ```

2. Open `https://localhost:8443`.
3. Trust Caddy's local loopback CA if your browser rejects the self-signed local certificate:

   ```sh
   docker compose exec -T https cat /data/caddy/pki/authorities/local/root.crt
   ```

   Import the exported certificate into your operating system's trusted root store.

### Local Development

```sh
python -m pip install -r labtrace/requirements.txt
python labtrace/platform42.py --demo --database labtrace/labtrace-demo.sqlite3
```

Open `http://127.0.0.1:8000`. See [the demo guide](labtrace/README.md) for sample notebook details.

---

## Technical Stack

- **Frontend:** React (bundled client assets) with KaTeX for mathematical rendering across notebook timelines, workspace/account panels, proof comparisons, review queues, and analytics views.
- **Backend:** Flask REST/streaming API served by Waitress (threaded WSGI server), using authenticated Server-Sent Events (SSE) for real-time workspace notifications.
- **Database & ORM:** SQLite for local/embedded persistence and revision storage, paired with SQLAlchemy ORM for relational mapping, transactional services, and additive startup migrations on legacy prototype databases.
- **Deployment & Security:** Docker Compose, Caddy HTTPS reverse proxy with local CA, session-based auth, RBAC, and GitHub OAuth 2.0.

### Justification for Major Technical Choices

- **SQLite + SQLAlchemy over external RDBMS:** Zero-ops single-file portability for 42 evaluation and local labs, while keeping schema access behind SQLAlchemy services and additive migrations.
- **Waitress + SSE:** Thread-safe Python serving and native HTTP event streams without introducing a separate WebSocket broker.
- **Vendored React & KaTeX:** Deterministic offline/loopback rendering inside Docker without external CDN failures during grading.

---

## Database Schema

```text
users 1──* sessions
users 1──* oauth_accounts
users 1──* members *──1 workspaces
workspaces 1──* experiments | review_entries | handoffs | collections | workspace_activity
experiments 1──* revisions | attachments | comments
revisions (stores mathematical source, pinned input revision refs, creation/removal markers)
```

| Entity | Key Fields & Representative Types | Relationships & Notes |
| --- | --- | --- |
| `users` | `id` (PK), `email` (unique), `password_hash`, `is_admin` (bool), `created_at` | Owns `sessions`, `oauth_accounts`, `members` |
| `sessions` | `id` (PK), `user_id` (FK), `token_hash`, `expires_at` | Auth sessions |
| `oauth_accounts` | `id` (PK), `user_id` (FK), `provider`, `provider_user_id`, `email` | GitHub OAuth links |
| `workspaces` | `id` (PK), `name`, `slug`, `created_at` | Root tenant for research records |
| `members` | `id` (PK), `workspace_id` (FK), `user_id` (FK), `role` (`owner`/`editor`/`viewer`) | Workspace RBAC membership |
| `experiments` | `id` (PK), `workspace_id` (FK), `title`, `status`, `updated_at` | Parent research record |
| `revisions` | `id` (PK), `experiment_id` (FK), `version_num`, `math_source` (text), `pinned_inputs` (JSON/text) | Immutable history & dependency pins |
| `attachments` | `id` (PK), `experiment_id` (FK), `created_rev_id` (FK), `removed_rev_id` (FK/null), `storage_key` | Historical visibility governed by creation/removal revisions |
| `comments` | `id` (PK), `experiment_id` (FK), `author_id` (FK), `body` (text), `created_at` | Discussion threads |
| `review_entries` | `id` (PK), `workspace_id` (FK), `target_rev_id` (FK), `status`, `checked_by` (FK) | Dependency & peer review records |
| `handoffs` | `id` (PK), `workspace_id` (FK), `from_user_id` (FK), `to_user_id` (FK), `summary` | Shift/research handoffs |
| `collections` | `id` (PK), `workspace_id` (FK), `name`, `filter_spec` | Curated experiment groupings |
| `workspace_activity` | `id` (PK), `workspace_id` (FK), `event_type`, `payload` (JSON/text), `created_at` | Audit & SSE event log |

---

## Features List

| Feature | Functionality | Contributors |
| --- | --- | --- |
| Notebook Timeline & Proofs | Record experiments, edit LaTeX proofs, render KaTeX, compare revisions | `ahramada`, `oalhoora` |
| Revision Dependency Review | Traverse pinned revisions, flag direct/indirect upstream changes, bind review decisions | `zal-qais`, `hnisirat` |
| Workspace & Member Admin | Create/rename/delete workspaces, manage members, enforce admin & RBAC roles | `hnisirat`, `ahramada` |
| Real-Time SSE Feed | Workspace-scoped event streams, auto-reconnect, live comments and review updates | `zal-qais` |
| Analytics Dashboard | Interactive charts, date filters, live refresh, CSV export | `oalhoora`, `ahramada` |
| Attachment Versioning | File validation, upload progress, previews, ACL checks, revision-aware removal | `hnisirat`, `zal-qais` |
| Search & Filtering | Full-text query, date/project/type filters, sort order, server-side pagination | `oalhoora` |
| GitHub OAuth 2.0 | Callback flow, verified primary email check, coexistence with password auth | `zal-qais`, `hnisirat` |

---

## Modules

Scoring: **Major = 2 pts**, **Minor = 1 pt** (Total claimed: **17 pts** across 10 modules).

| Module | Type | Pts | Justification | Implementation Summary | Owners |
| --- | --- | ---: | --- | --- | --- |
| Frontend and backend frameworks | Major | 2 | Required SPA + API architecture | React views (`app.js`, `math-notes.js`, `review.js`, `research.js`) over Flask + Waitress | `ahramada`, `zal-qais` |
| Organization system | Major | 2 | Multi-team lab isolation | Workspace CRUD, member lifecycle, collections, and activity feeds | `hnisirat`, `ahramada` |
| Advanced permissions | Major | 2 | Auditability across lab roles | Admin actions plus `owner`, `editor`, and `viewer` guards in `server.py` | `hnisirat` |
| Real-time features | Major | 2 | Live review coordination | Authenticated SSE streams with reconnection in `server.py` & UI hooks | `zal-qais` |
| Advanced analytics dashboard | Major | 2 | Operational reporting | Charts, date filters, live refresh, and CSV export in `app.js` | `oalhoora` |
| ORM | Minor | 1 | Safe schema evolution | SQLAlchemy mappings, transactional services, additive startup migrations | `hnisirat`, `zal-qais` |
| File upload and management | Minor | 1 | Reproducible proof artifacts | Upload validation, progress/previews, RBAC checks, historical removal | `hnisirat` |
| Advanced search | Minor | 1 | Fast retrieval at scale | Multi-facet filtering, sorting, and server-side pagination in `research.js` | `oalhoora` |
| OAuth 2.0 | Minor | 1 | Frictionless lab SSO | GitHub OAuth callback with verified primary email matching | `zal-qais` |
| Custom module: Dependency review | Major | 2 | Core scientific value proposition | Graph traversal over pinned revisions for direct/indirect impact alerts *(proposed claim for evaluator validation)* | `zal-qais`, `oalhoora` |

---

## Team Information

| Login | Role(s) | Responsibilities |
| --- | --- | --- |
| `ahramada` | Tech Lead / Frontend Engineer | Architecture alignment, React notebook timeline, proof comparison UI, demo seeding |
| `hnisirat` | Backend & Security Engineer | RBAC/admin flows, SQLAlchemy models & migrations, attachment lifecycle |
| `oalhoora` | Data & Search Engineer | Analytics dashboard, CSV export, search/filter/pagination pipelines |
| `zal-qais` | Systems & Integration Engineer | SSE real-time transport, GitHub OAuth 2.0, dependency-review traversal, Docker/Caddy setup |

---

## Project Management

- **Task Organization:** Work was split by vertical slices (auth/RBAC, revision engine, UI/analytics, deployment) with PR reviews required before merging to the main branch.
- **Meetings:** Short sync check-ins around milestone cutoffs and pre-submission integration demos, plus async blockers triage.
- **Management & Communication Tools:** GitHub (issues, branches, pull requests) for tracking; team chat channel (Discord/42 intra) for rapid coordination.

---

## Individual Contributions

- **`ahramada`:** Built core React workspace views (`app.js`, `math-notes.js`), KaTeX proof integration, and demo workspace fixtures (`demo.py`). *Challenge:* Keeping historical attachment states consistent during UI diffing — *Resolution:* Bound rendered attachment lists to revision IDs returned by the API.
- **`hnisirat`:** Implemented SQLAlchemy persistence, additive startup migrations, role enforcement, and attachment removal semantics. *Challenge:* Migrating legacy SQLite schemas without downtime/data loss — *Resolution:* Added idempotent column/table checks prior to serving requests.
- **`oalhoora`:** Delivered analytics charts, CSV export, and server-side search/filter/pagination (`research.js`). *Challenge:* Balancing responsive filtering with consistent pagination counts — *Resolution:* Applied shared filter predicates on the backend query path.
- **`zal-qais`:** Implemented SSE streaming with reconnect handling, GitHub OAuth 2.0 callback verification, dependency-impact traversal (`review.js`), and Caddy/Docker Compose TLS wiring. *Challenge:* Local HTTPS trust and SSE connection drops behind reverse proxying — *Resolution:* Documented CA export steps and configured proxy/client reconnect behavior.

---

## Testing & Verification

Run the automated test suite from the repository root:

```sh
python -m unittest discover -s labtrace/tests
```

*(If using `pytest` in your environment, run `pytest labtrace/tests/test_platform.py`.)*

---

## Resources

- [Flask Streaming Responses](https://flask.palletsprojects.com/en/stable/patterns/streaming/)
- [React Client Rendering (`createRoot`)](https://react.dev/reference/react-dom/client/createRoot)
- [SQLAlchemy 2.0 Session Basics](https://docs.sqlalchemy.org/en/20/orm/session_basics.html)
- [KaTeX Browser Setup](https://katex.org/docs/browser)
- [Caddy Reverse Proxy & Automatic HTTPS](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

### AI & Asset Usage

- **Codex:** Assisted with browser views, persistence/migration logic, permission checks, Docker/Caddy configuration, and test verification.
- **Synthetic Assets:** Demo records are synthetic, and setup images in `labtrace/demo_assets/` were generated for demonstration purposes.
- **Manual Review:** Team members reviewed, integrated, and validated diffs, auth flows, and evaluator claims prior to submission.