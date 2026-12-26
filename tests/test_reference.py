"""Checks on the files that are edited by hand."""

import csv
import re
from pathlib import Path

from pipeline.clean import company_id
from pipeline.size import RANGES, TOP_RANGE

REFERENCE = Path(__file__).parent.parent / "reference"


def rows(name: str) -> list[dict[str, str]]:
    with (REFERENCE / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def test_each_company_is_listed_once():
    for name in ("company_sizes.csv", "company_pins.csv", "company_fixes.csv"):
        ids = [company_id(row["company"]) for row in rows(name)]
        assert len(ids) == len(set(ids)), name


def test_pins_are_a_record_number_a_fuller_name_or_none_with_a_reason():
    for row in rows("company_pins.csv"):
        pin = row["wikidata"]
        assert pin == pin.strip() and pin != row["company"], row
        assert re.fullmatch(r"Q\d+", pin) or not re.match(r"q ?\d", pin, re.I), row
        assert re.fullmatch(r"Q\d+", pin) or row["note"], row


def test_fixes_say_why_and_use_known_ranges():
    known = {name for _, name in RANGES} | {TOP_RANGE, ""}
    for row in rows("company_fixes.csv"):
        assert row["note"], row
        assert row["size_range"] in known, row
        assert row["employees"] == "-" or not row["employees"] or int(row["employees"]) > 0


def test_every_size_has_a_source():
    for row in rows("company_sizes.csv"):
        assert not row["employees"] or row["source_url"].startswith("https://"), row


def test_industry_names_are_lower_case_labels_listed_once():
    labels = [row["wikidata"] for row in rows("industry_names.csv")]
    assert len(labels) == len(set(labels))
    for row in rows("industry_names.csv"):
        assert row["wikidata"] == row["wikidata"].lower() and row["shown"], row
