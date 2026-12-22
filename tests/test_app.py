"""Offline tests. Only temporary synthetic records are used."""

import json, os, tempfile, unittest, secrets
from datetime import datetime
from unittest.mock import patch
import httpx

_tmp = tempfile.TemporaryDirectory()
PIN = secrets.token_hex(8)
os.environ.update(
    APP_PIN=PIN,
    SECRET_KEY=secrets.token_hex(32),
    COOKIE_SECURE="0",
    GEMINI_API_KEY="offline-test",
    GEMINI_MODEL="gemini-3.5-flash-lite",
    SIMULATE_AI_FAILURE="0",
    MOCK_AI="0",
    DATABASE_PATH=_tmp.name + "/initial.db",
)
from app import app, init, rank, validate_suggestion

SAMPLE = dict(
    summary="Requested a call back.",
    interest="hot",
    action="Call back",
    followup="2030-05-10T10:30",
)


class Tests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        os.environ["DATABASE_PATH"] = tmp.name + "/test.db"
        with app.app_context():
            init()
        self.c = app.test_client()
        self.assertEqual(self.c.post("/login", data={"pin": PIN}).status_code, 302)
        with self.c.session_transaction() as s:
            self.headers = {"X-CSRF-Token": s["csrf"]}

    def post(self, path, data):
        return self.c.post(path, json=data, headers=self.headers)

    def log(self, id=2, **data):
        return self.post("/api/calls/" + str(id), data)

    def rows(self):
        return self.c.get("/api/leads").json

    def history(self, id=2):
        return self.c.get("/api/history/" + str(id)).json

    def test_auth(self):
        anon = app.test_client()
        self.assertEqual(anon.get("/").status_code, 302)
        for path in ["/api/leads", "/api/history/1"]:
            self.assertEqual(anon.get(path).status_code, 401)
        for path in ["/api/assist", "/api/calls/1", "/api/logout"]:
            self.assertEqual(anon.post(path, json={}).status_code, 401)

    def test_incorrect_pin(self):
        anon = app.test_client()
        for pin in ["wrong", "१२३", ""]:
            self.assertEqual(anon.post("/login", data={"pin": pin}).status_code, 200)
            self.assertEqual(anon.get("/api/leads").status_code, 401)

    def test_placeholder_is_rejected(self):
        val = "replace-with-private-pin"
        with patch.dict(os.environ, APP_PIN=val):
            self.assertEqual(
                app.test_client().post("/login", data={"pin": val}).status_code, 200
            )

    def test_private_pages(self):
        r = self.c.get("/")
        self.assertIn("no-store", r.headers["Cache-Control"])
        for k in ["APP_PIN", "GEMINI_API_KEY", "SECRET_KEY"]:
            self.assertNotIn(os.environ[k].encode(), r.data)

    def test_csrf(self):
        for path in ["/api/logout", "/api/assist", "/api/calls/1"]:
            self.assertEqual(self.c.post(path, json={}).status_code, 403)

    def test_logout(self):
        self.assertEqual(self.post("/api/logout", {}).status_code, 200)
        self.assertEqual(self.c.get("/api/leads").status_code, 401)

    def test_queue(self):
        rows = self.rows()
        self.assertEqual(len(rows), 30)
        self.assertEqual(rows[0]["reason"], "Overdue callback")
        self.assertEqual(sum(r["status"] == "not interested" for r in rows), 6)
        for r in rows:
            self.assertRegex(r["phone"], r"^98X{6}[0-9]{2}$")
            self.assertTrue(
                all(r[k] for k in ["name", "amount", "source", "status", "reason"])
            )
            self.assertIn("followup", r)

    def test_tie_breaking(self):
        for id, time in [(2, "08:00"), (3, "08:00"), (4, "07:59")]:
            self.log(id, outcome="call back", followup="2000-01-01T" + time)
        self.assertEqual([r["id"] for r in self.rows()[:3]], [4, 2, 3])

    def test_ranking(self):
        def priority(date, interest):
            return rank(
                dict(status="answered", followup=date, interest=interest),
                "2030-03-20T10:00",
            )[0]

        self.assertEqual(
            [
                priority("2030-03-20T09:59", "cold"),
                priority("2030-03-20T10:01", "warm"),
                priority(None, "hot"),
                priority(None, "warm"),
                priority(None, "cold"),
                priority("2030-03-21T10:00", "hot"),
            ],
            list(range(6)),
        )

    def test_call_back(self):
        self.assertEqual(self.log(outcome="call back").status_code, 400)
        self.assertEqual(self.log(outcome="call back", **SAMPLE).status_code, 200)
        self.assertEqual(self.history()[0]["followup"], SAMPLE["followup"])

    def test_all_interest_choices(self):
        for level in ["hot", "warm", "cold", ""]:
            self.assertEqual(
                self.log(outcome="answered", interest=level).status_code, 200
            )
            self.assertEqual(self.history()[0]["interest"], level)

    def test_history_on_reopen(self):
        self.log(outcome="answered", notes="கடன் · ₹1 lakh", **SAMPLE)
        self.log(outcome="no answer", notes="Second attempt")
        with app.app_context():
            init()
        self.assertEqual(len(self.rows()), 30)
        self.assertEqual(
            [r["notes"] for r in self.history()], ["Second attempt", "கடன் · ₹1 lakh"]
        )
        lead = next(r for r in self.rows() if r["id"] == 2)
        self.assertEqual(lead["status"], "no answer")
        self.assertIsNone(lead["followup"])

    def test_opt_out(self):
        self.assertEqual(self.log(outcome="not interested", **SAMPLE).status_code, 200)
        self.assertEqual(self.log(outcome="answered").status_code, 400)
        self.assertIsNone(self.history()[0]["followup"])
        self.assertEqual(self.history()[0]["action"], "")
        self.assertEqual(len(self.history()), 1)
        self.assertEqual(self.log(5, outcome="answered").status_code, 400)

    def test_bad_dates(self):
        for value in [
            100,
            [],
            {},
            "2027-02-29T12:30",
            "2030-10-10T25:60",
            "2030-03-01",
            "2030-03-20T1:00",
        ]:
            self.assertEqual(
                self.log(outcome="call back", followup=value).status_code, 400
            )
        self.assertEqual(self.history(), [])

    def test_invalid_input(self):
        for value in [
            [1],
            {},
            dict(outcome="invalid"),
            dict(outcome="answered", notes={}),
            dict(outcome="answered", interest="unknown"),
        ]:
            self.assertEqual(self.post("/api/calls/2", value).status_code, 400)
        for data in [[1], dict(notes="   "), dict(notes=None), dict(notes="a" * 4001)]:
            self.assertEqual(self.post("/api/assist", data).status_code, 400)

    def test_length_limit(self):
        self.assertEqual(
            self.log(outcome="answered", notes="a" * 4001).status_code, 400
        )
        self.assertEqual(
            self.log(outcome="answered", notes="a" * 4000).status_code, 200
        )
        self.assertEqual(len(self.history()[0]["notes"]), 4000)

    def test_mock_correction(self):
        with patch.dict(os.environ, MOCK_AI="1"):
            result = self.post(
                "/api/assist", dict(notes="Warm lead. Please call me.")
            ).json
            self.assertTrue(result.pop("mock"))
            self.assertEqual(result["interest"], "warm")
            self.assertIsNone(result["followup"])
            result.update(summary="Corrected by caller", interest="hot")
            self.log(outcome="answered", **result)
            self.assertEqual(self.history()[0]["summary"], "Corrected by caller")
            self.assertEqual(self.history()[0]["interest"], "hot")

    def test_failure_and_save(self):
        with patch.dict(os.environ, SIMULATE_AI_FAILURE="1", MOCK_AI="1"):
            self.assertEqual(
                self.post("/api/assist", dict(notes="Keep me")).status_code, 503
            )
            self.assertEqual(
                self.log(outcome="answered", notes="Keep me").status_code, 200
            )
            self.assertEqual(self.history()[0]["notes"], "Keep me")

    def test_invalid_model_fields(self):
        for v in [
            {},
            [],
            dict(SAMPLE, summary=""),
            dict(SAMPLE, summary="a\nb"),
            dict(SAMPLE, interest="wrong"),
            dict(SAMPLE, action=[]),
            dict(SAMPLE, followup="invalid"),
        ]:
            with self.assertRaises(ValueError):
                validate_suggestion(v)

    def test_sdk_with_offline_transport(self):
        # Exercise the real SDK serializer and parser. No network or real credentials.
        def reply(payload):
            def send(client, request, **kwargs):
                return httpx.Response(
                    200,
                    request=request,
                    json={
                        "candidates": [
                            {
                                "content": {
                                    "role": "model",
                                    "parts": [{"text": payload}],
                                },
                                "finishReason": "STOP",
                            }
                        ]
                    },
                )

            return send

        for data, status in [
            (json.dumps(SAMPLE), 200),
            ("bad JSON", 503),
            ('{"summary":""}', 503),
        ]:
            with patch.object(httpx.Client, "send", reply(data)):
                r = self.post(
                    "/api/assist",
                    dict(
                        notes="Hot lead. Requested callback on 10 May 2030 at 10:30 AM."
                    ),
                )
                self.assertEqual(r.status_code, status)
                if status == 200:
                    self.assertEqual(r.json, SAMPLE)
        self.assertEqual(self.history(), [])
