"""Run with: python -m unittest discover -s backend/tests"""
import base64
import io
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import accounts
import twofactor
from app import create_app
from models import db

PASSWORD = "correct horse"


class LabTraceTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        accounts.failed_logins.clear()
        with patch.dict(os.environ, {"LABTRACE_ADMIN_EMAIL": "admin@x.test", "LABTRACE_ADMIN_PASSWORD": PASSWORD}):
            self.app = create_app(Path(folder.name) / "test.db")
        self.addCleanup(self.close)
        self.owner, self.editor, self.viewer = (self.person(name) for name in ("owner", "editor", "viewer"))
        self.workspace = self.owner.post("/api/workspaces", json={"name": "Lab"}).json["id"]
        for role in ("editor", "viewer"):
            self.owner.post(self.path("members"), json={"email": f"{role}@x.test", "role": role})

    def close(self):
        with self.app.app_context():
            db.engine.dispose()

    def person(self, name):
        client = self.app.test_client()
        client.post("/api/signup", json={"name": name, "email": f"{name}@x.test", "password": PASSWORD})
        return client

    def path(self, end):
        return f"/api/workspaces/{self.workspace}/{end}"

    def form(self, title="A", **changes):
        return {"kind": "Experiment", "project": "P", "title": title, "performed_on": "2026-12-01",
                "problem": "Why?", "method": "Measure", "results": "42", **changes}

    def record(self, title="A", **changes):
        reply = self.owner.post(self.path("records"), json=self.form(title, **changes))
        self.assertEqual(reply.status_code, 201, reply.json)
        return reply.json["id"]

    def changes(self):
        return [(item["record"], item["source"], item["via"])
                for item in self.owner.get(self.path("catalog")).json["changes"] if not item["check"]]

    def test_roles(self):
        outsider = self.person("outsider")
        self.assertEqual(outsider.get(self.path("records")).status_code, 404)
        self.assertEqual(self.viewer.get(self.path("records")).status_code, 200)
        self.assertEqual(self.viewer.post(self.path("records"), json=self.form()).status_code, 403)
        self.assertEqual(self.editor.post(self.path("records"), json=self.form()).status_code, 201)
        self.assertEqual(self.editor.put(f"/api/workspaces/{self.workspace}", json={"name": "X"}).status_code, 403)

    def test_second_editor_cannot_overwrite(self):
        record = self.record()
        self.assertEqual(self.owner.put(f"/api/records/{record}", json=self.form("B", revision=1)).status_code, 200)
        self.assertEqual(self.editor.put(f"/api/records/{record}", json=self.form("C", revision=1)).status_code, 409)
        self.assertEqual(self.owner.get(f"/api/records/{record}").json["title"], "B")

    def test_unchanged_save_keeps_revision(self):
        source = self.record("Source")
        record = self.record("A", inputs=f"{source}@1")
        same = self.owner.put(f"/api/records/{record}", json=self.form(revision=1, inputs=f"{source}@1"))
        self.assertEqual(same.json, {"id": record, "revision": 1, "unchanged": True})
        self.assertEqual(len(self.owner.get(f"/api/records/{record}").json["revisions"]), 1)
        self.assertFalse(self.editor.get("/api/notifications").json["items"][0]["text"].count("edited"))
        # Surrounding spaces are not a change, but a different source, field or new file is
        spaced = self.form(revision=1, inputs=f"{source}@1", title="  A  ")
        self.assertTrue(self.owner.put(f"/api/records/{record}", json=spaced).json["unchanged"])
        for change in ({"inputs": ""}, {"results": "43"}, {"attachments": [self.file("a.txt", b"hi")]}):
            reply = self.owner.put(f"/api/records/{record}", json=self.form(**{"inputs": f"{source}@1", **change},
                                   revision=self.owner.get(f"/api/records/{record}").json["revision"]))
            self.assertNotIn("unchanged", reply.json, change)
        self.assertEqual(self.owner.get(f"/api/records/{record}").json["revision"], 4)
        # A stale revision is still refused before anything is compared
        self.assertEqual(self.owner.put(f"/api/records/{record}", json=self.form(revision=1)).status_code, 409)

    def test_direct_and_indirect_dependencies(self):
        lemma = self.record("Lemma")
        proof = self.record("Proof", inputs=f"{lemma}@1")
        paper = self.record("Paper", inputs=f"{proof}@1")
        self.assertEqual(self.changes(), [])
        self.owner.put(f"/api/records/{lemma}", json=self.form("Lemma", revision=1, results="43"))
        self.assertCountEqual(self.changes(), [(f"{proof}@1", f"{lemma}@1", []),
                                               (f"{paper}@1", f"{lemma}@1", [f"{proof}@1"])])
        check = {"record": f"{proof}@1", "source": f"{lemma}@1", "latest": f"{lemma}@2", "note": "Still holds"}
        self.assertEqual(self.editor.post(self.path("dependency-checks"), json=check).status_code, 201)
        self.assertEqual(len(self.changes()), 1)
        # Another change reopens the check
        self.owner.put(f"/api/records/{lemma}", json=self.form("Lemma", revision=2, results="44"))
        self.assertEqual(len(self.changes()), 2)

    def test_delete_protects_cited_records(self):
        source = self.record("Source")
        user = self.record("User", inputs=f"{source}@1")
        self.assertEqual(self.owner.delete(f"/api/records/{source}").status_code, 409)
        self.assertEqual(self.editor.delete(f"/api/records/{user}").status_code, 403)
        self.assertEqual(self.owner.delete(f"/api/records/{user}").status_code, 200)
        self.assertEqual(self.owner.delete(f"/api/records/{source}").status_code, 200)

    def test_delete_workspace_with_everything(self):
        source = self.record("Source", attachments=[self.file("a.txt", b"hi")])
        other = self.record("User", inputs=f"{source}@1")
        self.owner.post(f"/api/records/{source}/comments", json={"body": "Hi"})
        self.owner.post(self.path("comparisons"), json={"name": "C", "left": f"{source}@1", "right": f"{other}@1"})
        address = f"/api/workspaces/{self.workspace}"
        self.assertEqual(self.owner.delete(address, json={"confirm": "wrong"}).status_code, 400)
        self.assertEqual(self.owner.delete(address, json={"confirm": "Lab"}).status_code, 200)
        self.assertEqual(self.owner.get("/api/workspaces").json, [])

    def file(self, name, content):
        return {"name": name, "data": base64.b64encode(content).decode()}

    def test_files(self):
        for name, content in (("x.exe", b"MZ"), ("x.png", b"no"), ("x.csv", b"a,b\n1"), ("x.pdf", b"no")):
            reply = self.owner.post(self.path("records"), json=self.form(attachments=[self.file(name, content)]))
            self.assertEqual(reply.status_code, 400, name)
        record = self.record(attachments=[self.file("data.csv", b"a,b\n1,2")])
        file = self.owner.get(f"/api/records/{record}").json["attachments"][0]["id"]
        self.assertEqual(self.viewer.get(f"/api/attachments/{file}").data, b"a,b\n1,2")
        self.assertEqual(self.person("outsider").get(f"/api/attachments/{file}").status_code, 404)
        self.owner.delete(f"/api/attachments/{file}", json={"revision": 1})
        saved = self.owner.get(f"/api/records/{record}").json
        self.assertEqual((saved["revision"], saved["attachments"][0]["removed_revision"]), (2, 2))

    def test_notifications(self):
        record = self.record("Lemma")
        self.owner.put(f"/api/records/{record}", json=self.form("Lemma", revision=1, results="43"))
        self.owner.delete(f"/api/records/{record}")
        mine = self.owner.get("/api/notifications").json
        theirs = self.editor.get("/api/notifications").json
        self.assertFalse(any("Record" in item["text"] for item in mine["items"]))     # Not for your own work
        for number, action in enumerate(("deleted", "edited", "created")):
            self.assertIn(f"Record {action}: Lemma", theirs["items"][number]["text"])
        self.editor.post("/api/notifications/read")
        self.assertEqual(self.editor.get("/api/notifications").json["unread"], 0)
        viewer = {item["email"]: item["id"] for item in self.owner.get(f"/api/workspaces/{self.workspace}").json["members"]}
        self.owner.delete(self.path(f"members/{viewer['viewer@x.test']}"))
        self.assertIn("Member removed", self.viewer.get("/api/notifications").json["items"][0]["text"])
        self.owner.delete(f"/api/workspaces/{self.workspace}", json={"confirm": "Lab"})
        self.assertIn("Workspace deleted", self.editor.get("/api/notifications").json["items"][0]["text"])

    def test_export_and_import_round_trip(self):
        lemma = self.record("Lemma", attachments=[self.file("data.csv", b"a,b\n1,2")])
        self.owner.put(f"/api/records/{lemma}", json=self.form("Lemma", revision=1, results="=SUM(A1)"))
        self.record("Proof", inputs=f"{lemma}@1")
        self.owner.post(f"/api/records/{lemma}/comments", json={"body": "Check the units"})
        self.owner.post(self.path("equipment"), json={"asset": "ENC-1", "event": "Calibration",
                                                      "date": "2026-12-01", "note": "Zeroed"})
        exported = self.viewer.get(self.path("export.json"))
        self.assertIn("attachment", exported.headers["Content-Disposition"])
        data = json.loads(exported.data)
        self.assertEqual([len(item["revisions"]) for item in data["records"]], [2, 1])
        # CSV: one row per record, formulas made harmless
        rows = exported_csv = self.viewer.get(self.path("export.csv")).data.decode("utf-8-sig").splitlines()
        self.assertEqual(len(rows), 3)
        self.assertIn("'=SUM(A1)", exported_csv[1])
        # Import into a new, empty workspace: the preview saves nothing
        other = self.owner.post("/api/workspaces", json={"name": "Copy"}).json["id"]
        address = f"/api/workspaces/{other}/import"
        preview = self.owner.post(address + "?preview=1", json=data).json
        self.assertEqual({key: preview[key] for key in ("records", "revisions", "files", "comments", "equipment")},
                         {"records": 2, "revisions": 3, "files": 1, "comments": 1, "equipment": 1})
        self.assertEqual(self.owner.get(f"/api/workspaces/{other}/records").json["total"], 0)
        self.assertEqual(self.owner.post(address, json=data).status_code, 201)
        again = json.loads(self.owner.get(f"/api/workspaces/{other}/export.json").data)
        strip = lambda records: [[{key: value for key, value in revision.items() if key not in ("created_at", "sources")}
                                  for revision in item["revisions"]] for item in records]
        self.assertEqual(strip(again["records"]), strip(data["records"]))
        self.assertEqual(again["records"][0]["files"][0]["data"], data["records"][0]["files"][0]["data"])
        new_lemma = again["records"][0]["key"]
        self.assertEqual(again["records"][1]["revisions"][0]["sources"], [f"{new_lemma}@1"])
        self.assertIn("Check the units", again["records"][0]["comments"][0]["body"])

    def test_import_rejects_bad_files(self):
        address = self.path("import")
        good = {"format": "labtrace-workspace", "version": 1, "records": [
            {"key": "a", "revisions": [self.form("A")]}, {"key": "b", "revisions": [self.form("B", sources=["a@1"])]}]}
        self.assertEqual(self.viewer.post(address, json=good).status_code, 403)
        broken = (
            ({"format": "other"}, "not a LabTrace"),
            ({**good, "records": [{"key": "a", "revisions": [self.form("A", performed_on="soon")]}]}, "Record 1, revision 1"),
            ({**good, "records": [{"key": "a", "revisions": [self.form("A", sources=["b@1"])]}]}, "not a revision in this file"),
            ({**good, "records": [{"key": "a", "revisions": [self.form("A")]}, {"key": "a", "revisions": [self.form("B")]}]}, "own short"),
            ({**good, "records": [{"key": "a", "revisions": [self.form("A")], "files": [self.file("x.exe", b"MZ")]}]}, "file 1"),
        )
        for data, message in broken:
            reply = self.owner.post(address, json=data).json
            self.assertIn(message, reply["error"])
        self.assertEqual(self.owner.get(self.path("records")).json["total"], 0)       # Nothing half-imported
        self.assertEqual(self.owner.post(address, json=good).json["records"], 2)

    def test_bulk_move_and_delete(self):
        source = self.record("Source")
        user = self.record("User", inputs=f"{source}@1")
        other = self.record("Other")
        bulk = self.path("records/bulk")
        self.assertEqual(self.viewer.post(bulk, json={"action": "move", "ids": [source], "project": "Q"}).status_code, 403)
        self.assertEqual(self.owner.post(bulk, json={"action": "move", "ids": [source, user, other], "project": "Q"}).json, {"moved": 3})
        moved = self.owner.get(f"/api/records/{user}").json
        self.assertEqual((moved["project"], moved["revision"], moved["inputs"]), ("Q", 2, f"{source}@1"))
        self.assertEqual(self.owner.post(bulk, json={"action": "move", "ids": [other], "project": "Q"}).json, {"moved": 0})
        # A cited record cannot go alone, but can go together with what cites it
        self.assertEqual(self.owner.post(bulk, json={"action": "delete", "ids": [source]}).status_code, 409)
        self.assertEqual(self.editor.post(bulk, json={"action": "delete", "ids": [other]}).status_code, 403)
        self.assertEqual(self.owner.post(bulk, json={"action": "delete", "ids": [source, user]}).json, {"deleted": 2})
        self.assertEqual(self.owner.get(self.path("records")).json["total"], 1)

    def test_search(self):
        for number in range(17):
            self.record(f"Item {number}", kind="Dataset" if number % 2 else "Analysis")
        page = self.owner.get(self.path("records?page=2&order=old")).json
        self.assertEqual((page["total"], page["pages"], len(page["records"])), (17, 2, 2))
        self.assertEqual(self.owner.get(self.path("records?kind=Dataset&q=item 1")).json["total"], 4)
        self.assertEqual(self.owner.get(self.path("records?start=2026-12-02")).json["total"], 0)

    def test_login_limit_and_page_errors(self):
        client = self.app.test_client()
        wrong = {"email": "owner@x.test", "password": "wrong"}
        self.assertEqual([client.post("/api/login", json=wrong).status_code for _ in range(6)], [401] * 5 + [429])
        reply = client.post("/api/login", json=wrong, headers={"X-LabTrace-Page": "1"})
        self.assertEqual((reply.status_code, reply.json["status"]), (200, 429))

    def test_totp_matches_rfc_6238(self):
        # Test vector from RFC 6238 appendix B: secret "12345678901234567890", time 59 s
        secret = base64.b32encode(b"12345678901234567890").decode()
        self.assertEqual(twofactor.code_at(secret, 59 // 30), "287082")
        self.assertEqual(twofactor.matching_step(secret, "287082", now=59 + 30), 1)     # One step late is fine
        self.assertIsNone(twofactor.matching_step(secret, "287082", now=59 + 90))

    def two_factor_on(self, client):
        secret = client.post("/api/account/2fa/setup", json={"password": PASSWORD}).json["secret"]
        self.assertEqual(client.post("/api/account/2fa/enable", json={"code": "000000"}).status_code, 400)
        step = int(time.time() // 30)
        codes = client.post("/api/account/2fa/enable", json={"code": twofactor.code_at(secret, step)}).json
        return secret, step, codes["recovery_codes"]

    def test_two_factor_sign_in(self):
        self.assertEqual(self.owner.post("/api/account/2fa/setup", json={"password": "wrong pass"}).status_code, 401)
        secret, step, recovery = self.two_factor_on(self.owner)
        self.assertEqual(len(recovery), 8)
        self.assertEqual(self.owner.get("/api/account/2fa").json, {"enabled": True, "recovery_left": 8, "needs_password": True})
        browser = self.app.test_client()
        login = {"email": "owner@x.test", "password": PASSWORD}
        self.assertEqual(browser.post("/api/login", json=login).json, {"code_needed": True})
        self.assertIsNone(browser.get("/api/session").json["user"])                  # The password alone is not enough
        self.assertTrue(browser.get("/api/session").json["code_needed"])
        self.assertEqual(browser.get("/api/workspaces").status_code, 401)
        # The code used to turn 2FA on cannot be used again
        self.assertEqual(browser.post("/api/login/code", json={"code": twofactor.code_at(secret, step)}).status_code, 401)
        self.assertEqual(browser.post("/api/login/code", json={"code": recovery[0]}).status_code, 200)
        self.assertEqual(browser.get("/api/session").json["user"]["email"], "owner@x.test")
        # A recovery code works once
        browser.post("/api/logout")
        browser.post("/api/login", json=login)
        self.assertEqual(browser.post("/api/login/code", json={"code": recovery[0]}).status_code, 401)
        self.assertEqual(browser.post("/api/login/code", json={"code": recovery[1].upper()}).status_code, 200)
        self.assertEqual(self.owner.get("/api/account/2fa").json["recovery_left"], 6)

    def test_two_factor_limits_and_disable(self):
        secret, step, recovery = self.two_factor_on(self.owner)
        browser = self.app.test_client()
        browser.post("/api/login", json={"email": "owner@x.test", "password": PASSWORD})
        for _ in range(5):
            self.assertEqual(browser.post("/api/login/code", json={"code": "123456"}).status_code, 401)
        self.assertEqual(browser.post("/api/login/code", json={"code": recovery[0]}).status_code, 429)
        self.assertFalse(browser.get("/api/session").json["code_needed"])                # Back to the password step
        # Turning it off needs the password and a code
        self.assertEqual(self.owner.post("/api/account/2fa/disable", json={"password": PASSWORD, "code": "1"}).status_code, 401)
        self.assertEqual(self.owner.post("/api/account/2fa/disable", json={"password": PASSWORD, "code": recovery[2]}).status_code, 200)
        self.assertEqual(browser.post("/api/login", json={"email": "owner@x.test", "password": PASSWORD}).json, {"ok": True})

    def test_admin_accounts(self):
        admin = self.app.test_client()
        admin.post("/api/login", json={"email": "admin@x.test", "password": PASSWORD})
        self.assertEqual(self.owner.get("/api/admin/users").status_code, 403)
        people = {item["email"]: item["id"] for item in admin.get("/api/admin/users").json}
        address = f"/api/admin/users/{people['editor@x.test']}"
        self.assertEqual(admin.put(address, json={"name": "New", "role": "member"}).status_code, 200)
        self.assertEqual(admin.delete(address, json={"confirm": "editor@x.test"}).status_code, 200)
        self.assertEqual(self.editor.get("/api/workspaces").status_code, 401)

    def test_other_sites_cannot_send_changes(self):
        reply = self.owner.post("/api/workspaces", json={"name": "X"}, headers={"Origin": "https://evil.test"})
        self.assertEqual(reply.status_code, 403)

    def test_github_sign_in(self):
        replies = [{"access_token": "t"}, {"id": 7, "login": "maths"},
                   [{"primary": True, "verified": True, "email": "maths@x.test"}]]
        client = self.app.test_client()
        with patch.dict(os.environ, {"LABTRACE_GITHUB_CLIENT_ID": "a", "LABTRACE_GITHUB_CLIENT_SECRET": "b"}):
            client.get("/auth/github")
            self.assertEqual(client.get("/auth/github/callback?code=c&state=wrong").status_code, 400)
            state = parse_qs(urlsplit(client.get("/auth/github").location).query)["state"][0]
            with patch("accounts.urlopen", side_effect=[io.BytesIO(json.dumps(item).encode()) for item in replies]):
                self.assertEqual(client.get(f"/auth/github/callback?code=c&state={state}").status_code, 302)
        self.assertEqual(client.get("/api/session").json["user"]["email"], "maths@x.test")


if __name__ == "__main__":
    unittest.main()
