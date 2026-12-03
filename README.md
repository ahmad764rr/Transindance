*This project has been created as part of the 42 curriculum by <login1>[, <login2>[, <login3>[...]]].*

# LabTrace

## Description

LabTrace is a shared research notebook. Members can record experiments,
attach files, write mathematical proofs in LaTeX, compare results, and review
specific revisions. When a cited lemma or input changes, the notebook shows
which records depend on that revision and lets a teammate record their check.

## Instructions

### Containerized startup

Install Docker with Compose and run this from the repository root.

```sh
docker compose up --build
```

Open `https://localhost:8443`. Caddy uses a local certificate authority for
the default loopback installation. To trust its HTTPS certificate, export
the CA with `docker compose exec -T https cat /data/caddy/pki/authorities/local/root.crt`
and import it into the system's trusted root certificates. The app and reverse
proxy share an internal Docker network. The browser endpoint uses HTTPS.

Copy `.env.example` to `.env` to configure an initial administrator,
GitHub OAuth sign-in, or sample data. Set `LABTRACE_DEMO=1` for the three
synthetic demo workspaces and sign in with `demo@labtrace.test` and
`LabTraceDemo2026!`. Enable this account only for a local demo. Set both
admin variables with an unused email to create the first administrator.

For GitHub OAuth, register an application with callback
`https://localhost:8443/auth/github/callback`, then configure both
`LABTRACE_GITHUB_*` credentials. GitHub sign-in requires a verified primary
email. Existing password users continue to use their existing sign-in method.

### Local development

Use Python 3.11 or later. From the repository root run:

```sh
python -m pip install -r labtrace/requirements.txt
python labtrace/platform42.py --demo --database labtrace/labtrace-demo.sqlite3
```

Open `http://127.0.0.1:8000` for loopback development. The submission
deployment is the HTTPS configuration above. The sample notebooks are
described in [the demo guide](labtrace/README.md).

## Technical stack

- **Frontend** uses React for the notebook timeline, workspace and account
  management, and analytics. The LaTeX, review, and comparison views integrate
  with those components.
- **Backend** uses Flask for the API and Waitress as a threaded server.
  Authenticated server-sent events notify open browsers of workspace updates.
- **Database** uses SQLite for revision history and SQLAlchemy for workspace
  membership, account management, attachment removal, and analytics. The
  startup migration adds fields to earlier prototype databases in place.
- **Deployment** uses Docker Compose and a Caddy HTTPS reverse proxy.

## Database schema

`users` have `sessions` and optional `oauth_accounts`. The `members` table
links users to `workspaces` and assigns a workspace role. A workspace owns
`experiments`, `review_entries`, `handoffs`, `collections`, and
`workspace_activity`. An experiment owns `revisions`, `attachments`, and
`comments`. A revision stores its mathematical source and pinned inputs.
Creation and removal revisions govern attachment visibility in historical views.

## Features and modules

| Module | Target | Demonstration |
|---|---:|---|
| Frontend and backend frameworks | 2 | React notebook and management screens backed by Flask |
| Organization system | 2 | Create, rename, delete, add or remove members, and manage workspace records |
| Advanced permissions | 2 | Administrator account operations and distinct owner, editor and viewer capabilities |
| Real-time features | 2 | Workspace-scoped events, reconnection, and live comments and review updates |
| Advanced analytics dashboard | 2 | Interactive workspace charts, date filters, live refresh and CSV export |
| ORM | 1 | SQLAlchemy mapping, transactional services and additive migration |
| File upload and management | 1 | Validation, upload progress, previews, authorized access and revision-preserving removal |
| Advanced search | 1 | Search, date/project/type filters, sort order and server-side pagination |
| OAuth 2.0 | 1 | GitHub sign-in with a configured OAuth application |
| Custom module of choice | 2 | Revision-aware dependency review with direct and indirect change alerts |

The custom module helps teams check whether an argument still holds when a
cited input changes. It traverses pinned revisions, identifies changes through
indirect dependencies, and ties each review decision to the exact revisions
that were examined. This is a proposed module claim for evaluator validation.

## Team information, project management and individual contributions

Before submission, replace the placeholder logins and complete this section
from the team's actual work. Record team roles, how work was divided, the
management and communication tools used, and each member's contributions.
Attribute the features and modules above to their actual contributors.

## Resources and AI use

- [Flask streaming responses](https://flask.palletsprojects.com/en/stable/patterns/streaming/)
- [React client rendering](https://react.dev/reference/react-dom/client/createRoot)
- [SQLAlchemy sessions](https://docs.sqlalchemy.org/en/20/orm/session_basics.html)
- [KaTeX browser setup](https://katex.org/docs/browser)

Codex helped design and implement browser views, persistence, permissions,
deployment configuration, and verification. The demo records are synthetic,
and the setup illustrations were generated for the demo. The team should add
any further AI use and manual contributions to this section.
