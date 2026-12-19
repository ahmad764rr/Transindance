"""Exercise demo initialization and downloads using a disposable database."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import demo
from app import create_app
from models import Attachment, User, Workspace, db


class DemoTest(unittest.TestCase):
    def test_interrupted_setup_and_retry(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            "LABTRACE_DEMO_PASSWORD": "test-only-password", "LABTRACE_ADMIN_EMAIL": ""
        }):
            app = create_app(Path(folder) / "test.db")
            with patch.object(demo, "seed_mirror", side_effect=OSError("missing photo")):
                with self.assertRaises(OSError):
                    demo.seed(app)
            with app.app_context():
                self.assertEqual(User.query.count(), 0)
                self.assertEqual(Workspace.query.count(), 0)
            demo.seed(app)
            demo.seed(app)
            with app.app_context():
                self.assertEqual(User.query.count(), 2)
                self.assertEqual(Workspace.query.count(), 3)
                photos = {a.id: a.name for a in Attachment.query.all() if a.photo_type}
                self.assertCountEqual(photos.values(), ["bench.jpg", "encoder.jpg", "mirror-bench.jpg"])
            for email in (demo.OWNER, demo.TEAMMATE):
                client = app.test_client()
                self.assertEqual(client.post("/api/login", json={
                    "email": email, "password": os.environ["LABTRACE_DEMO_PASSWORD"]
                }).status_code, 200)
                spaces = client.get("/api/workspaces").json
                covers = [r["cover_id"] for space in spaces
                          for r in client.get(f"/api/workspaces/{space['id']}/records").json["records"]
                          if r["cover_id"]]
                self.assertCountEqual(covers, photos.keys())
                for key, name in photos.items():
                    url = f"/api/attachments/{key}/photo"
                    self.assertEqual(app.test_client().get(url).status_code, 401)
                    response = client.get(url)
                    self.assertEqual(response.mimetype, "image/jpeg")
                    self.assertEqual(response.data, (demo.ROOT / "demo_assets" / name).read_bytes())
            with app.app_context():
                db.engine.dispose()
