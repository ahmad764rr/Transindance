# How to explain LabTrace

For the team, before the evaluation. Read it with the code open.

## The project in 30 seconds

> Research builds on earlier research. If a lemma changes, the proof that uses it may be wrong, and so may the paper that uses the proof. LabTrace is a shared notebook that remembers which exact version each piece of work used. When something changes, it shows everything that needs another look.

Compare it to code: if a library changes, the programs that use it must be tested again.

## What happens when you click Save

1. **React** collects the form and sends it as JSON (`RecordForm.jsx`, `api.js`).
2. **Caddy** decrypts the HTTPS request and passes it to Flask.
3. **Flask** checks who you are, your role, and every field (`helpers.py`, `records.py`).
4. **SQLAlchemy** adds a new row to `revisions`. The old row stays.
5. `save()` logs the action, notifies the team, commits, and calls `publish()`.
6. Every open browser in the workspace hears "changed" and loads the new data.

If you can explain these six steps, you can explain most of the project.

## Where things are

| Question | File |
|---|---|
| What is in the database? | `backend/models.py` |
| Who may do what? | `require_role` in `backend/helpers.py` |
| How do passwords and GitHub work? | `backend/accounts.py` |
| How are records saved and searched? | `backend/records.py` |
| How does the custom module work? | `backend/dependencies.py` |
| How do live updates work? | `backend/live.py` and the end of `frontend/src/App.jsx` |
| Which screen is which file? | The list at the top of `frontend/src/App.jsx` |

## Each module in plain words

### Frameworks (2)
**Say:** "React draws the screens from components. Flask answers requests such as `GET /api/records/12`."
**Show:** `Notebook.jsx` and `records.py`.
**They may ask:** *Why React?* When data changes, React redraws only what is different, so live updates need no extra code.

### Real-time (2)
**Say:** "Each browser keeps one connection open. When someone saves, the server sends a short message through it, and the browser reloads its data."
**Show:** Two browsers side by side. Post a comment in one.
**They may ask:** *Why not WebSockets?* WebSockets go both ways. We only need server to browser, because changes already travel as normal requests. The subject allows "WebSockets or similar technology".
*What if the connection drops?* The browser reconnects by itself, then reloads everything.

### Organizations (2)
**Say:** "A workspace is an organization. It has its own members and records, and nobody else can see them."
**Show:** Create one, rename it, add and remove a member, delete it.

### Permissions (2)
**Say:** "Viewers have level 1, editors 2 and owners 3. Each route asks for a minimum level. The server checks it, so hiding a button is not our security."
**Show:** Change an editor to viewer while their browser is open. Their buttons disappear. Then show the Accounts page as administrator.

### Dashboard (2)
**Say:** "The server counts rows and Chart.js draws them."
**Show:** Change the dates and the member, save a record in another browser, then export CSV and PDF.

### Custom module: dependency check (2)
**Say:** "Every record is a box and every citation is an arrow to one exact version. We start at a record and follow the arrows. If we reach a version that is no longer the newest, the record needs a check."
**Show:** In the Mathematics workspace, open Dependencies. The lemma is at revision 2, but the proof used revision 1. The paper never mentions the lemma, yet it is marked too, because it uses the proof. Mark the proof as checked. Then edit the lemma again: the check comes back.
**They may ask:**
- *What is the algorithm?* Breadth-first search: look at all direct sources first, then at their sources.
- *Can it run forever?* No. `seen` remembers visited versions. You can also only cite versions that already exist, so versions cannot form a circle.
- *Why is it Major?* It has its own data model, an algorithm, a review process and a map.
- *Does it prove that something is wrong?* No. It says where to look.

### ORM (1)
**Say:** "Each table is a Python class. SQLAlchemy writes the SQL and sends values separately from it, so SQL injection does not work."
**Show:** The `Record` class and the query in `search_records`.

### Search (1)
**Say:** "Each filter adds one condition to the query. The database returns 15 records per page."

### Files (1)
**Say:** "We do not trust the file name. A real PNG starts with certain bytes, so we check them in the browser and again on the server."
**Show:** Rename a text file to `.png` and try to upload it.

### Notifications (1)
**Say:** "Whenever someone creates, edits or deletes something, `notify_members()` writes one notification for each other member. Almost every change goes through `save()`, which calls it, so a new feature gets notifications for free."
**Show:** `notify_members` in `helpers.py`. Then create, edit and delete a record in one browser and watch the other.
**They may ask:** *Why store finished text?* After a deletion there is nothing left to look up, but the message must still make sense.

### Three languages (1)
**Say:** "Every text goes through `t()`. The English text is the key, and `ar.json` and `fr.json` hold the translations."
**Show:** `i18n.js`, then change the language in the top bar. Run `npm run check:i18n` in `frontend`: it fails if a text has no translation.
**They may ask:**
- *Where is the choice saved?* In the browser's `localStorage`. The first visit uses the browser's language.
- *Are records translated?* No. Those are the users' own words.
- *How do you add a language?* Add one JSON file and one line in `LANGUAGES`.

### Right-to-left layout (1)
**Say:** "For Arabic we set `dir="rtl"` on the page and load Bootstrap's mirrored stylesheet. The browser then lays everything out from right to left."
**Show:** Open Dependencies in Arabic: the map starts on the right and its arrows point left. Switch back to English and nothing stays mirrored.
**They may ask:**
- *What needed extra work?* The map and the charts are drawings, so CSS cannot mirror them. `Dependencies.jsx` moves each box to the opposite side, and `Charts.jsx` reverses the axis and the legend.
- *What must not mirror?* Formulas and code. They stay left to right.

### GitHub sign-in (1)
**Say:** "We send the user to GitHub. GitHub returns a code, and our server exchanges it for the user's verified email. We never see the GitHub password."
**They may ask:** *What is `state`?* A random value that must come back unchanged. It proves that the answer belongs to our request.

## Questions about the mandatory part

**How are passwords stored?** As a scrypt hash with a random salt. The salt makes equal passwords look different, and scrypt is slow on purpose, so guessing takes long.

**How do you stay signed in?** Flask puts your user number in a signed cookie. Nobody can change it without our secret key. JavaScript cannot read it.

**Two people edit the same record. What happens?** Both opened revision 3. The first save makes revision 4. The second save says "I edited 3", the server sees 4 and refuses. The text stays in the form. This is called optimistic locking (`claim_next_revision`).

**What about XSS?** React shows text as text. The LaTeX viewer uses `textContent`, which never runs HTML. A Content Security Policy also blocks foreign scripts.

**Why does a wrong password return status 200?** Only for our own page. Chrome prints every 401 in the console, and the subject wants a clean console. The real status is in the reply body, and any other program gets a normal 401.

**Why SQLite?** It is a real relational database with foreign keys and transactions, and it needs no separate server. For thousands of users we would change to PostgreSQL. With SQLAlchemy, most of the code would stay the same.

**Which tables matter most?** `records` is the identity, `revisions` the content, and `citations` the arrows between revisions.

## A 10-minute demonstration

1. `docker compose up --build`, then open the site and point at HTTPS.
2. Open two browsers as two users, side by side.
3. Create a record with a CSV file. It appears in the other browser. Plot it.
4. Both edit the same record. Show the conflict message.
5. Change the second user to viewer. Their buttons disappear.
6. **Dependencies.** Explain the map, check one item, change the lemma again. Spend the most time here.
7. Dashboard: filters, then export.
8. Accounts as administrator, then GitHub sign-in.
9. Show `models.py` and the README module table.

## Practise small changes

The evaluator may ask for a small change. Try these before the day:

- Add a record type, such as "Survey" (`KINDS` in `records.py` and `ui.jsx`).
- Show 10 records per page instead of 15 (`PER_PAGE`).
- Require passwords of 12 characters (`accounts.py`, `SignIn.jsx`, `Accounts.jsx`).
- Add a filter to the search, such as only records with files (`search_records`).
- Allow viewers to comment (`add_comment`, and `canEdit` in `Discussion`).
