import io
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from platform42 import create_app
from server import SCHEMA


class PlatformTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(root.cleanup)
        self.database = Path(root.name)/"test.sqlite3"
        self.env = patch.dict(os.environ,{"LABTRACE_ADMIN_EMAIL":"","LABTRACE_ADMIN_PASSWORD":"",
                                          "LABTRACE_GITHUB_CLIENT_ID":"","LABTRACE_GITHUB_CLIENT_SECRET":""})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_migration_preserves_owner_and_revision_attachment(self):
        with sqlite3.connect(self.database) as connection:
            connection.executescript(SCHEMA)
            connection.execute("INSERT INTO users VALUES (1,'User','old@example.test',X'00',X'01')")
            connection.execute("INSERT INTO workspaces VALUES (1,'Lab','test-code')")
            connection.execute("INSERT INTO members VALUES (1,1)")
            connection.execute("""INSERT INTO experiments(id,workspace_id,author_id,project,title,performed_on,problem,method,results)
                                  VALUES(1,1,1,'Math','Proof','2026-01-01','Question','Approach','Result')""")
            connection.execute("INSERT INTO revisions(experiment_id,revision,editor_id,snapshot) VALUES(1,1,1,'{}')")
            connection.execute("INSERT INTO attachments(id,experiment_id,revision,name,content) VALUES(1,1,1,'note.txt',X'61')")
        create_app(self.database)
        create_app(self.database)
        with sqlite3.connect(self.database) as connection:
            self.assertEqual(connection.execute("SELECT role FROM members").fetchone(),("owner",))
            self.assertEqual(connection.execute("SELECT revision,content,removed_revision FROM attachments").fetchone(),(1,b"a",None))

    def test_oauth_requires_state_and_resolves_verified_github_user(self):
        os.environ.update(LABTRACE_GITHUB_CLIENT_ID="test-client",LABTRACE_GITHUB_CLIENT_SECRET="test-secret")
        browser=create_app(self.database,public_url="http://localhost").test_client()
        initial=browser.get("/auth/github")
        state=parse_qs(urlsplit(initial.location).query)["state"][0]
        self.assertEqual(browser.get("/auth/github/callback?code=mock&state=wrong").status_code,400)
        initial=browser.get("/auth/github")
        state=parse_qs(urlsplit(initial.location).query)["state"][0]
        replies=[{"access_token":"mock"},{"id":72,"login":"math-user"},
                 [{"primary":True,"verified":True,"email":"math@example.test"}]]
        with patch("platform42.urlopen",side_effect=[io.BytesIO(json.dumps(item).encode()) for item in replies]) as request:
            response=browser.get("/auth/github/callback?code=mock&state="+state)
        self.assertEqual(response.status_code,302)
        self.assertEqual(request.call_count,3)
        self.assertEqual(browser.get("/api/session").json["user"]["email"],"math@example.test")
        self.assertEqual(browser.get("/auth/github/callback?code=mock&state="+state).status_code,400)
