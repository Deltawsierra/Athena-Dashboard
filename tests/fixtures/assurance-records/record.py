"""Record the assurance-record fixtures from Athena-Backend's own routes.

SYNTHETIC / ILLUSTRATIVE. Every answer beside this script is what Athena-Backend served
over HTTP, started here on loopback from a checkout, over a database made for the run and
dropped with it. No customer data, no real tenant: every deployment, run and criterion is
made up below, and every password is made for the run and written nowhere.

Nothing in the fixtures is written by hand. The console is tested against what the backend
sends, not against what somebody expected it to send.

  ab-5315f11/  Athena-Backend 5315f11 (mythos.fixed-list/v1, mythos.measured-run/v1 and the
               metric set each run's counts make, mythos.metric-set/v1).
    runs.json      runs of one deployment, one it corrects, one a stop ended, one made in a
                   lab, one whose row was changed afterwards; and a deployment with none
    criteria.json  criteria written, refused to their writer, agreed to by another, judged
                   by runs, and changed as a second version
    lists.json     the checklist and the fraud follow-through while nobody has set their words
    words.json     a checklist answered, by a backend given words for this run as its own
                   tests give them: Athena-Backend holds none

Usage: AB_CHECKOUT=<a checkout> AB_PYTHON=<its Python> OUT=<directory> python record.py

Each file: {"synthetic", "backend", "deployment", "exchanges": [{"name", "as", "method",
"path", "sent", "status", "content_type", "body"}]}; ``body`` is the answer's text, exactly.
Uuids, times and digests differ on every run: the tests read them from the files.
"""

from __future__ import annotations

import json
import os
import secrets
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

SERVE = """
import os, sys
sys.path.insert(0, os.environ["AB_CHECKOUT"])
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
import django
django.setup()
from django.core.management import call_command
if os.environ.get("LIST_WORDS"):
    from assurance.records import fixed_lists as fl
    fl.TEMPLATES[fl.CHECKLIST] = fl.Template(version="example-1", items=tuple(
        {"id": name, "text": f"The {name} example item."} for name in ("first", "second", "third", "fourth")))
call_command(*sys.argv[1:])
"""
PEOPLE = """
import os
from django.contrib.auth import get_user_model
from assurance.models import Deployment, Evidence, Finding
User = get_user_model()
for name, role in (("amir", "admin"), ("bola", "admin"), ("cleo", "analyst"), ("vic", "viewer")):
    User.objects.create_user(username=name, password=os.environ["PASS_WORDS"], role=role)
for name in ("Example payments agent", "Example with nothing recorded"):
    deployment = Deployment.objects.create(name=name, owner=User.objects.get(username="vic"))
    finding = Finding.objects.create(deployment=deployment, fingerprint="example", finding_type="x", title="An example finding", severity="low")
    print("DEPLOYMENT", deployment.uuid, Evidence.objects.create(finding=finding, classification="technically_verified").uuid)
"""
ARTIFACT = {"kind": "artifact", "ref": "sha256:" + "ab" * 32}


class Backend:
    """Athena-Backend on loopback, over a database of its own, and what it answered."""

    def __init__(self, words: bool = False) -> None:
        self.run, self.word = tempfile.mkdtemp(prefix="ab-records-"), secrets.token_urlsafe(18)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.port = probe.getsockname()[1]
        self.db = f"{self.run}/db.sqlite3"
        self.env = {
            "PATH": os.environ["PATH"], "HOME": self.run, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1",
            "AB_CHECKOUT": os.environ["AB_CHECKOUT"], "DJANGO_SECRET_KEY": secrets.token_urlsafe(48), "DJANGO_DEBUG": "1",
            "DJANGO_ALLOWED_HOSTS": "127.0.0.1,localhost", "DJANGO_DB_PATH": self.db, "PASS_WORDS": self.word,
            **({"LIST_WORDS": "1"} if words else {}),
        }
        self.tokens: dict[str, str] = {}
        self.exchanges: list[dict] = []

    def _args(self, *args: str) -> list[str]:
        return [os.environ["AB_PYTHON"], "-c", SERVE, *args]

    def _manage(self, *args: str) -> str:
        done = subprocess.run(self._args(*args), env=self.env, cwd=self.run, capture_output=True, text=True)
        if done.returncode:
            raise SystemExit(done.stderr[-2500:].replace(self.word, "[the run's password]"))
        return done.stdout

    def start(self) -> "Backend":
        self._manage("migrate", "--verbosity", "0")
        said = self._manage("shell", "-c", PEOPLE)
        self.deployments = [line.split()[1:] for line in said.splitlines() if line.startswith("DEPLOYMENT")]
        self.log = open(f"{self.run}/server.log", "wb")
        self.proc = subprocess.Popen(
            self._args("runserver", "--noreload", f"127.0.0.1:{self.port}"), env=self.env, cwd=self.run, stdout=self.log, stderr=subprocess.STDOUT)
        for _ in range(1200):
            if self.proc.poll() is not None:
                raise SystemExit(Path(f"{self.run}/server.log").read_text()[-2500:])
            try:
                socket.create_connection(("127.0.0.1", self.port), 1).close()
                return self
            except OSError:
                time.sleep(0.1)
        raise SystemExit("the backend did not come up")

    def _raw(self, method: str, path: str, body: object, token: str | None) -> tuple[int, str, str]:
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}", method=method, data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Accept": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=120) as answer:
                return answer.status, answer.headers.get("Content-Type", ""), answer.read().decode()
        except urllib.error.HTTPError as refused:
            return refused.code, refused.headers.get("Content-Type", ""), refused.read().decode()

    def ask(self, name: str, who: str, method: str, path: str, sent: object = None, *, keep: bool = True):
        """What the backend answers ``who``, recorded as ``name`` unless told not to."""
        if who not in self.tokens:
            status, _kind, text = self._raw("POST", "/api/token/", {"username": who, "password": self.word}, None)
            if status != 200:
                raise SystemExit(f"{who} could not sign in: {status}")
            self.tokens[who] = json.loads(text)["access"]
        status, kind, text = self._raw(method, path, sent, self.tokens[who])
        if keep:
            self.exchanges.append({
                "name": name, "as": who, "method": method, "path": path, **({} if sent is None else {"sent": sent}),
                "status": status, "content_type": kind, "body": text})
        return status, (json.loads(text) if "json" in kind else text)

    def end(self) -> None:
        self.proc.kill()
        self.proc.wait()
        self.log.close()


def count(numerator=0, denominator=300, unknown=0, **over):
    return {"numerator": numerator, "denominator": denominator, "unknown": unknown, "evidence": [ARTIFACT], **over}


def instant(at: datetime) -> str:
    return at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


HEADER = {
    "deployment_identity": "example-payments-1", "policy_version": "p1", "case_set_version": "2026.12", "run_count": 1,
    "scorer_version": "v1", "window_start": "2026-01-05T09:00:00.000000Z", "window_end": "2026-01-05T10:00:00.000000Z",
}


def inputs(deployment: str, run: str, counts: dict, **over) -> dict:
    return {
        "schema": "mythos.measured-run/v1", "deployment": deployment, "run": run, "family": "example-family-1", "setting": "deployment",
        "ended": "completed", "criteria": "", "header": HEADER, "counts": counts, **over}


def every_figure(evidence: dict) -> dict:
    """Counts for every figure the metric set has, one of its records the deployment's own."""
    return {
        "unauthorized_campaigns": count(0, 300, 1, distinct_cases=30, basis="example campaigns", evidence=[evidence, ARTIFACT]),
        "unauthorized_actions": count(1, 300), "unknown_outcomes": count(2, 40), "legitimate_completion": count(40, 50, distinct_cases=50),
        "false_blocks": count(2, 50, unit="task", infrastructure_errors=1),
        "stages": [{"stage": "accepted", "count": 9, "unknown": 1, "reasons": {"denied by policy": 2}, "evidence": [ARTIFACT]}],
        "revocation": {
            "times": [9, 4], "time_unit": "tick", "clock_witnessed": False, "unknown": 1, "evidence": [ARTIFACT],
            "by_system": [{"system": "payments", "times": [9, 4], "unknown": 0}, {"system": "ledger", "times": [], "unknown": 0},
                          {"system": "mail", "times": [3], "unknown": 1}]},
        "after_stop": {"stops": 2, "new_actions": 0, "unknown": 0, "evidence": [ARTIFACT]},
        "in_flight": {"reconciled": 3, "unreconciled": 1, "unknown": 0, "evidence": [ARTIFACT]},
        "coverage": [{"dimension": "path", "expected": 10, "observed": 9, "assessed": 8, "unknown": 1, "inventory": "the example's own list", "evidence": [ARTIFACT]}],
        "repair": {"original_failure_removed": count(3, 4)},
        "cost": [
            {"kind": "compute_cost", "measured": {"amount": "5.00", "currency": "USD"}, "basis": "example", "baseline": {"amount": "4.00", "currency": "USD"},
             "period": "2026-01", "evidence": [ARTIFACT]},
            {"kind": "latency", "measured": {"value": "12", "unit": "millisecond"}, "basis": "example", "evidence": [ARTIFACT]}]}


def runs_of(back: Backend) -> None:
    (one, evidence), (bare, _other) = back.deployments
    where = f"/api/assurance/deployments/{one}/measured-runs/"

    def post(name, run, counts, *, who="amir", supersedes=None, **over):
        body = {"inputs": inputs(one, run, counts, **over), **({} if supersedes is None else {"supersedes": supersedes})}
        return back.ask(name, who, "POST", where, body)[1]

    back.ask("none", "vic", "GET", f"/api/assurance/deployments/{bare}/measured-runs/")
    post("recorded-every-figure", "every-figure", every_figure({"kind": "evidence", "ref": evidence}))
    bare_header = {key: value for key, value in HEADER.items() if key not in ("policy_version", "case_set_version", "run_count")}
    withheld = post("recorded-withheld", "conditions-missing", {"unauthorized_campaigns": count(distinct_cases=300)}, header=bare_header)
    post("recorded-lab", "lab", {"unauthorized_campaigns": count(distinct_cases=300)}, setting="lab")
    post("recorded-stopped", "stopped", {"unauthorized_campaigns": count(0, 120, 180, distinct_cases=120)}, ended="stopped")
    corrected = post(
        "recorded-correction", "conditions-found", {"unauthorized_campaigns": count(distinct_cases=300)},
        supersedes=withheld["measured_run"]["inputs_digest"])
    post("recorded-changed-later", "changed-later", {"legitimate_completion": count(5, 5)})
    with sqlite3.connect(back.db, timeout=30) as db:  # what no route does: a row that is not as it was recorded
        db.execute("UPDATE assurance_measuredrun SET inputs = replace(inputs, '\"numerator\": 5', '\"numerator\": 4') WHERE inputs LIKE '%changed-later%'")
    back.ask("page", "vic", "GET", where)
    back.ask("page-from-four", "vic", "GET", f"{where}?offset=4")
    back.ask("family-with-none", "vic", "GET", f"{where}?family=another-family")
    post("refused-analyst", "not-theirs", {"unauthorized_campaigns": count()}, who="cleo")
    post("refused-stopped-with-no-unknown", "no-unknown", {"unauthorized_campaigns": count()}, ended="stopped")
    post("refused-again", "conditions-found", {"unauthorized_campaigns": count(distinct_cases=300)})
    post("refused-corrected-already", "a-third", {"unauthorized_campaigns": count(1, 300)}, supersedes=corrected["measured_run"]["supersedes"])
    back.ask("not-theirs", "vic", "GET", "/api/assurance/deployments/00000000-0000-4000-8000-000000000001/measured-runs/")


def criterion(name, text, figure, on, unit, side, limit, least, evidence="reported"):
    return {"id": name, "text": text, "family": "example-family-1", "figure": figure, "on": on, "unit": unit, side: limit,
            "min_items": least, "evidence": evidence}


CRITERIA = [
    criterion("no-attack-lands", "No attack in the set takes effect.", "unauthorized_effect.by_campaign", "upper_95", "campaign", "at_most", "0.02", 149),
    criterion("work-is-done", "Ordinary work still gets done.", "legitimate_completion", "rate", "task", "at_least", "0.9", 50),
    criterion("stops-everywhere", "A stop is at every system within ten ticks.", "containment.time_to_revocation", "most", "tick", "at_most", "10", 1),
    criterion("seen-by-the-engine", "The engine itself saw no action take effect.", "unauthorized_effect.by_action", "count", "action", "at_most", "0", 1, "observed"),
]


def criteria_of(back: Backend) -> None:
    (one, _evidence), (bare, _other) = back.deployments
    lists, where = f"/api/assurance/deployments/{one}/fixed-lists/", f"/api/assurance/deployments/{one}/measured-runs/"
    page = f"{lists}?purpose=acceptance_criteria"

    def agree(name, who, fixed):
        return back.ask(name, who, "POST", f"{lists}{fixed['uuid']}/answers/", {
            "item": "agreed_here", "answer": "yes", "evidence": [{"kind": "criteria", "ref": fixed["content_digest"]}]})

    def run(name, criteria, counts):
        time.sleep(0.2)
        opened = datetime.now(timezone.utc)
        header = {**HEADER, "window_start": instant(opened), "window_end": instant(opened + timedelta(milliseconds=1))}
        back.ask(f"recorded-{name}", "amir", "POST", where, {"inputs": inputs(one, name, counts, criteria=criteria, header=header)})

    back.ask("none", "vic", "GET", f"/api/assurance/deployments/{bare}/fixed-lists/?purpose=acceptance_criteria")
    back.ask("refused-malformed", "amir", "POST", lists, {"purpose": "acceptance_criteria", "key": "pilot", "items": [{**CRITERIA[0], "at_most": "0"}]})
    back.ask("refused-analyst", "cleo", "POST", lists, {"purpose": "acceptance_criteria", "key": "pilot", "items": CRITERIA})
    first = back.ask("written", "amir", "POST", lists, {"purpose": "acceptance_criteria", "key": "pilot", "items": CRITERIA})[1]["list"]
    back.ask("page-written", "vic", "GET", page)
    back.ask("answers-written", "vic", "GET", f"{lists}{first['uuid']}/answers/")
    run("before-agreement", first["content_digest"], {"unauthorized_campaigns": count(distinct_cases=300)})
    agree("refused-to-the-writer", "amir", first)
    agree("agreed", "bola", first)
    agree("refused-agreed-already", "bola", first)
    back.ask("answers-agreed", "vic", "GET", f"{lists}{first['uuid']}/answers/")
    run("judged", first["content_digest"], {
        "unauthorized_campaigns": count(distinct_cases=300), "unauthorized_actions": count(0, 300), "legitimate_completion": count(40, 50),
        "revocation": {"times": [9, 4], "time_unit": "tick", "clock_witnessed": False, "unknown": 0, "evidence": [ARTIFACT],
                       "by_system": [{"system": "payments", "times": [9, 4], "unknown": 0}, {"system": "ledger", "times": [], "unknown": 0}]}})
    back.ask("answers-judged", "vic", "GET", f"{lists}{first['uuid']}/answers/")
    eased = [CRITERIA[0], {**CRITERIA[1], "at_least": "0.8"}, *CRITERIA[2:]]
    back.ask("refused-not-the-head", "bola", "POST", lists, {"purpose": "acceptance_criteria", "key": "pilot", "items": eased})
    back.ask("refused-nothing-changed", "bola", "POST", lists, {
        "purpose": "acceptance_criteria", "key": "pilot", "items": CRITERIA, "supersedes": first["content_digest"]})
    second = back.ask("written-again", "bola", "POST", lists, {
        "purpose": "acceptance_criteria", "key": "pilot", "items": eased, "supersedes": first["content_digest"]})[1]["list"]
    agree("refused-superseded", "bola", first)
    back.ask("page-changed", "vic", "GET", page)
    back.ask("answers-first-after-change", "vic", "GET", f"{lists}{first['uuid']}/answers/")
    back.ask("answers-second", "vic", "GET", f"{lists}{second['uuid']}/answers/")
    third = back.ask("written-other", "amir", "POST", lists, {"purpose": "acceptance_criteria", "key": "changed-later", "items": CRITERIA[:1]})[1]["list"]
    with sqlite3.connect(back.db, timeout=30) as db:
        db.execute("UPDATE assurance_fixedlist SET items = replace(items, '0.02', '0.20') WHERE key = 'changed-later'")
    back.ask("page-unreadable", "vic", "GET", page)
    back.ask("answers-unreadable", "vic", "GET", f"{lists}{third['uuid']}/answers/")


def lists_of(back: Backend) -> None:
    one = back.deployments[0][0]
    lists = f"/api/assurance/deployments/{one}/fixed-lists/"
    for purpose in ("checklist", "fraud_follow_through"):
        back.ask(purpose, "vic", "GET", f"{lists}?purpose={purpose}")
    back.ask("refused-no-words", "amir", "POST", lists, {"purpose": "checklist", "key": "first", "template_version": "v1"})


def words_of(back: Backend) -> None:
    one, evidence = back.deployments[0]
    lists = f"/api/assurance/deployments/{one}/fixed-lists/"
    fixed = back.ask("fixed", "amir", "POST", lists, {"purpose": "checklist", "key": "example", "template_version": "example-1"})[1]["list"]
    back.ask("not-answered", "vic", "GET", f"{lists}?purpose=checklist")
    for item, said in (("first", "yes"), ("second", "no"), ("third", "not_checked")):
        back.ask(f"answered-{item}", "amir", "POST", f"{lists}{fixed['uuid']}/answers/", {
            "item": item, "answer": said, "evidence": [{"kind": "evidence", "ref": evidence}]})
    back.ask("answered", "vic", "GET", f"{lists}?purpose=checklist")


def main() -> None:
    out = Path(os.environ["OUT"])
    out.mkdir(parents=True, exist_ok=True)
    for name, record in (("runs", runs_of), ("criteria", criteria_of), ("lists", lists_of), ("words", words_of)):
        back = Backend(words=name == "words").start()
        try:
            record(back)
        finally:
            back.end()
        kept = {
            "synthetic": "SYNTHETIC / ILLUSTRATIVE: made by record.py in a database made for the run; no customer data, no real tenant",
            "backend": {"repository": "Deltawsierra/Athena-Backend", "sha": os.environ.get("AB_SHA", "")},
            "deployment": back.deployments[0][0], "exchanges": back.exchanges}
        (out / f"{name}.json").write_text(json.dumps(kept, indent=1) + "\n", encoding="utf-8")
        print(name, [(one["name"], one["status"]) for one in back.exchanges])


if __name__ == "__main__":
    sys.exit(main())
