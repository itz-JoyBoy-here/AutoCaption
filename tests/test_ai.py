import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

os.environ.setdefault("AUTOCAPTION_DATA_DIR", tempfile.mkdtemp(prefix="autocaption-ai-test-"))

import capfix
import llm


class LlmCardTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(os.environ, {"AUTOCAPTION_DATA_DIR": self.tmp.name})
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_muse_and_gemini_presets_exist(self):
        self.assertIn("muse", llm.PRESETS)
        self.assertIn("gemini", llm.PRESETS)
        self.assertEqual(list(llm.PRESETS)[0], "muse")

    def test_save_never_returns_key(self):
        state = llm.save(True, "https://api.meta.ai/v1", "muse-spark-1.3", "secret-key-123")
        self.assertTrue(state["has_key"])
        self.assertTrue(state["ready"])
        self.assertNotIn("secret-key-123", json.dumps(state))

    def test_models_prefix_stripped(self):
        payload = json.dumps({"data": [{"id": "models/gemini-2.5-flash"}, {"id": "gemini-embedding-001"}]}).encode()

        class FakeResponse:
            def read(self, _n=-1):
                return payload

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        with mock.patch("llm.urllib.request.urlopen", return_value=FakeResponse()):
            models = llm.list_models("https://generativelanguage.googleapis.com/v1beta/openai", "k")
        self.assertEqual(models, ["gemini-2.5-flash"])

    def test_genuine_test_records_ms(self):
        llm.save(True, "https://api.meta.ai/v1", "muse-spark-1.3", "k")
        with mock.patch("llm.cloud_complete", return_value='{"ok": true}'):
            result = llm.test()
        self.assertTrue(result["ok"])
        llm.record_live_test(result["ok"], result["model"], result["ms"])
        state = llm.public()
        self.assertTrue(state["tested"])
        self.assertEqual(state["tested_model"], "muse-spark-1.3")


class CapfixTest(unittest.TestCase):
    def test_ai_fix_corrects_spelling_keeps_hinglish(self):
        words = [{"start": 0, "end": .4, "text": "pulis"},
                 {"start": .5, "end": .9, "text": "aa"},
                 {"start": 1, "end": 1.4, "text": "gayi"},
                 {"start": 1.5, "end": 1.9, "text": "bhai"}]
        answer = json.dumps({"words": ["Police", "aa", "gayi", "bhai"]})
        with mock.patch("llm.complete", return_value=answer):
            fixed, changed = capfix.fix(words, model="cloud:test")
        self.assertEqual([w["text"] for w in fixed], ["Police", "aa", "gayi", "bhai"])
        self.assertEqual(changed, 1)
        self.assertEqual(fixed[0]["start"], 0)

    def test_no_model_no_change(self):
        words = [{"start": 0, "end": 1, "text": "pulis"}] * 4
        with mock.patch("llm.model_name", return_value=None):
            fixed, changed = capfix.fix(words)
        self.assertEqual(changed, 0)
        self.assertEqual(fixed, words)


if __name__ == "__main__":
    unittest.main()
