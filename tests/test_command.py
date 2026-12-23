"""The command the daily job runs, including what happens when a source is down."""

import json

import httpx
import pytest

from pipeline import __main__ as command
from pipeline.sources import boards, simplify

LISTING = {
    "company_name": "Example Co",
    "title": "Software Engineer Intern",
    "url": "https://boards.greenhouse.io/example/jobs/1",
    "locations": ["Media, PA"],
    "terms": ["Summer 2027"],
    "active": True,
    "date_posted": 1_790_000_000,
}


@pytest.fixture
def last_good(tmp_path, monkeypatch):
    """A folder holding yesterday's data, and a build log that stays out of the repo."""
    monkeypatch.setattr(command, "ROOT", tmp_path)
    out = tmp_path / "data"
    out.mkdir()
    (out / "postings.json").write_text('"yesterday"')
    return out


def published(out) -> str:
    return (out / "postings.json").read_text()


def test_when_the_main_list_is_down_the_last_good_data_stays(last_good, monkeypatch, capsys):
    def down(*args, **kwargs):
        raise httpx.ConnectError("no answer")

    monkeypatch.setattr(simplify.httpx, "get", down)
    assert command.main(["build", "--boards", "--out", str(last_good)]) == 1
    assert "Not published" in capsys.readouterr().err
    assert published(last_good) == '"yesterday"'


def test_when_the_list_shrinks_suddenly_the_last_good_data_stays(last_good, monkeypatch, capsys):
    monkeypatch.setattr(simplify, "download", lambda *_: json.dumps([LISTING]).encode())
    status = last_good / "status.json"
    status.write_text(json.dumps({"postings": 100}))
    assert command.main(["build", "--previous", str(status), "--out", str(last_good)]) == 1
    assert "postings fell from 100 to 1" in capsys.readouterr().err
    assert published(last_good) == '"yesterday"'


def test_when_the_hiring_boards_are_down_the_main_list_is_still_published(last_good, monkeypatch):
    monkeypatch.setattr(simplify, "download", lambda *_: json.dumps([LISTING]).encode())
    monkeypatch.setattr(boards.time, "sleep", lambda _: None)
    monkeypatch.setattr(
        boards.httpx.Client,
        "get",
        lambda *_, **__: httpx.Response(503, request=httpx.Request("GET", "https://x")),
    )
    assert command.main(["build", "--boards", "--out", str(last_good)]) == 0
    assert "Software Engineer Intern" in published(last_good)
    status = json.loads((last_good / "status.json").read_text())
    assert status["sources"]["boards"]["ok"] is False
    assert status["sources"]["simplify"]["ok"] is True
