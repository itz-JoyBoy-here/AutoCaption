import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["AUTOCAPTION_DATA_DIR"] = tempfile.mkdtemp(prefix="autocaption-test-")

import app as autocaption  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

client = TestClient(autocaption.app)
WORDS = [
    {"start": 0.1, "end": 0.5, "text": "bhai"},
    {"start": 0.55, "end": 0.9, "text": "yeh"},
    {"start": 0.95, "end": 1.4, "text": "secret"},
    {"start": 1.45, "end": 1.9, "text": "jagah"},
    {"start": 2.1, "end": 2.5, "text": "dekho"},
]


def make_video(path, size="320x240", seconds=3):
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=size={size}:rate=15:duration={seconds}",
         "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path)],
        check=True, capture_output=True, timeout=120)


def wait_job(job_id):
    for _ in range(120):
        job = client.get(f"/api/jobs/{job_id}").json()
        if job["status"] in ("done", "error"):
            return job
        time.sleep(0.5)
    raise AssertionError("job did not finish")


class AutoCaptionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp())
        cls.video = cls.tmp / "clip.mp4"
        make_video(cls.video)

    def upload(self):
        with self.video.open("rb") as fh:
            response = client.post("/api/projects", files={"file": ("clip.mp4", fh, "video/mp4")}, data={"force_new": "true"})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_health_lists_styles_fonts_anims(self):
        health = client.get("/api/health").json()
        self.assertTrue(health["ffmpeg"])
        self.assertEqual(len(health["styles"]), 13)
        self.assertIn("karaoke", health["styles"])
        self.assertIn("Impact", health["fonts"])
        self.assertIn("one_by_one", health["anims"])

    def test_upload_probe_and_reject_non_video(self):
        meta = self.upload()
        self.assertEqual((meta["width"], meta["height"]), (320, 240))
        self.assertGreater(meta["duration"], 2.5)
        bad = client.post("/api/projects", files={"file": ("x.txt", b"hello", "text/plain")})
        self.assertEqual(bad.status_code, 400)

    def test_save_words_settings_and_downloads(self):
        meta = self.upload()
        pid = meta["id"]
        saved = client.post(f"/api/projects/{pid}/save", json={
            "words": WORDS,
            "settings": {"caption_style": "hormozi", "anim": "pop_in", "caption_font": "Impact",
                         "caption_size": 90, "caption_color": "#FFFFFF", "caption_active": "#3DDC84",
                         "caption_outline": "#000000", "caption_max_words": 3, "caption_y": 0.8,
                         "aspect": "vertical", "fit": "blur", "resolution": 720}})
        self.assertEqual(saved.status_code, 200, saved.text)
        srt = client.get(f"/api/projects/{pid}/download/captions.srt")
        self.assertEqual(srt.status_code, 200)
        self.assertIn("bhai yeh secret", srt.text)
        ass = client.get(f"/api/projects/{pid}/download/captions.ass")
        self.assertIn("PlayResX: 720", ass.text)
        self.assertIn("PlayResY: 1280", ass.text)
        self.assertIn("Impact", ass.text)
        vtt = client.get(f"/api/projects/{pid}/download/captions.vtt")
        self.assertTrue(vtt.text.startswith("WEBVTT"))
        self.assertIn("00:00:00.100 -->", vtt.text)
        txt = client.get(f"/api/projects/{pid}/download/transcript.txt")
        self.assertEqual(txt.text, "bhai yeh secret jagah dekho")
        words = client.get(f"/api/projects/{pid}/download/words.json").json()
        self.assertEqual(len(words), 5)

    def test_invalid_settings_rejected(self):
        meta = self.upload()
        for settings in ({"caption_style": "nope"}, {"anim": "spin"}, {"aspect": "wide"},
                         {"caption_color": "red"}, {"caption_size": 999}):
            response = client.post(f"/api/projects/{meta['id']}/save", json={"settings": settings})
            self.assertEqual(response.status_code, 400, settings)

    def test_export_vertical_and_horizontal(self):
        meta = self.upload()
        pid = meta["id"]
        for aspect, expected in (("vertical", (720, 1280)), ("horizontal", (1280, 720)),
                                 ("original", (320, 240))):
            response = client.post(f"/api/projects/{pid}/export", json={
                "words": WORDS,
                "settings": {"caption_style": "karaoke", "aspect": aspect, "fit": "blur",
                             "resolution": 720, "caption_y": 0.76}})
            self.assertEqual(response.status_code, 200, response.text)
            job = wait_job(response.json()["job"])
            self.assertEqual(job["status"], "done", job)
            self.assertEqual((job["result"]["width"], job["result"]["height"]), expected)
            download = client.get(job["result"]["download"])
            self.assertEqual(download.status_code, 200)
            self.assertGreater(len(download.content), 10000)

    def test_transcribe_chunks_merge_and_dedupe(self):
        meta = self.upload()
        pid = meta["id"]
        # pretend the video is long so chunking kicks in
        stored = autocaption._meta(pid)
        stored["duration"] = 1300.0
        autocaption._save_meta(pid, stored)
        calls = []

        def fake_transcribe(source, start, end, data, report=lambda m: None, language=None, model=None):
            calls.append((start, end, language))
            report(f"speech {int(end - start)}/{int(end - start)} s")
            return {"words": [{"start": 1.0, "end": 1.4, "text": f"chunk{int(start)}"},
                              {"start": end - start - 2.0, "end": end - start - 1.6, "text": "boundary"}],
                    "language": "hi", "duration": end - start, "model": "fake"}

        original = autocaption.captions.transcribe
        autocaption.captions.transcribe = fake_transcribe
        try:
            response = client.post(f"/api/projects/{pid}/transcribe", json={"language": "hinglish"})
            job = wait_job(response.json()["job"])
        finally:
            autocaption.captions.transcribe = original
        self.assertEqual(job["status"], "done", job)
        self.assertEqual([c[0] for c in calls], [0.0, 600.0, 1200.0])
        self.assertTrue(all(c[2] == "hinglish" for c in calls))
        words = client.get(f"/api/projects/{pid}").json()["words"]
        texts = [w["text"] for w in words]
        self.assertIn("chunk0", texts)
        self.assertIn("chunk1200", texts)
        # the overlap duplicate of "boundary" is dropped
        starts = [w["start"] for w in words if w["text"] == "boundary"]
        self.assertTrue(all(abs(a - b) > 1.0 for a, b in zip(starts, starts[1:])))

    def test_same_video_upload_reopens_existing_project(self):
        first = self.upload()
        # caption the first copy so it is the one that must win
        client.post(f"/api/projects/{first['id']}/save", json={"words": WORDS})
        with self.video.open("rb") as fh:
            again = client.post("/api/projects", files={"file": ("clip.mp4", fh, "video/mp4")})
        self.assertEqual(again.status_code, 200, again.text)
        body = again.json()
        self.assertTrue(body.get("duplicate"))
        self.assertEqual(body["id"], first["id"])
        self.assertEqual(len(body["words"]), len(WORDS))

    def test_delete_project(self):
        meta = self.upload()
        self.assertEqual(client.delete(f"/api/projects/{meta['id']}").status_code, 200)
        self.assertEqual(client.get(f"/api/projects/{meta['id']}").status_code, 404)


if __name__ == "__main__":
    unittest.main()
