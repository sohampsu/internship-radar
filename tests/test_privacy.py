"""Nothing personal may be committed: this repo is public, and the tracker's data is private.

These checks look for the shapes personal details take, so they don't have to name any.
"""

import csv
import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).parent.parent
SAMPLE = "web/tests/fixtures/sample-applications.csv"
# Names Microsoft made up for examples, and nobody's real employer.
MADE_UP = {
    "northwind robotics", "contoso helth", "fabrikam", "tailspin toys", "litware",
    "wide world, inc.",
}  # fmt: skip

STREET = re.compile(
    r"\b\d{1,5} (?:[NSEW]\.? )?(?:[A-Z][a-z]+ ){1,3}"
    r"(?:Trail|Trl|Road|Rd|Street|St|Avenue|Ave|Drive|Dr|Lane|Ln|Court|Ct|Circle|Cir|Way|Place|Pl"
    r"|Boulevard|Blvd|Terrace|Ter)\b\.?,? (?:[A-Z][A-Za-z ]+,? )?[A-Z]{2},? \d{5}\b"
)
PHONE = re.compile(r"(?<![\w.-])\(?[2-9]\d{2}\)?[ .-][2-9]\d{2}[ .-]\d{4}(?![\w-])")
# example.com and its siblings are set aside for examples, so they can't be anyone's address.
EMAIL = re.compile(r"\b[\w.+-]+@(?!example\.)[\w-]+(?:\.[\w-]+)*\.(?:com|edu|org|net|gov)\b")
# The author of the commits that workflows make. It is already public in the commit history.
COMMIT_AUTHOR = {".github/workflows/company-sizes.yml", ".github/workflows/pictures.yml"}


def tracked() -> list[str]:
    listed = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT, capture_output=True, text=True, check=True,
    )  # fmt: skip
    return [name for name in listed.stdout.splitlines() if (ROOT / name).is_file()]


def read(name: str) -> str | None:
    try:
        return (ROOT / name).read_text(encoding="utf-8")
    except UnicodeDecodeError:
        return None


@pytest.mark.parametrize(
    ("kind", "shape", "allowed"),
    [
        ("street address", STREET, set()),
        ("phone number", PHONE, set()),
        ("email address", EMAIL, COMMIT_AUTHOR),
    ],
)
def test_no_personal_details(kind, shape, allowed):
    found = {
        name: match[0]
        for name in tracked()
        if name not in allowed
        and name not in ("tests/test_privacy.py", "web/package-lock.json")
        and (match := shape.search(read(name) or ""))
    }
    assert not found, f"{kind} in {found}"


def test_the_shapes_catch_what_they_should():
    assert STREET.search("Lives at 12 Old Example Trl, Springfield, PA 19000")
    assert PHONE.search("call 215 555 0100")
    assert EMAIL.search("write to someone@some-school.edu")
    assert not EMAIL.search("write to someone@example.com")


def test_the_only_application_file_is_the_made_up_one():
    files = [n for n in tracked() if re.search(r"applications.*\.(csv|tsv|xlsx|json)$", n)]
    assert files == [SAMPLE]
    with (ROOT / SAMPLE).open(encoding="utf-8", newline="") as f:
        companies = {row[0].strip().lower() for row in list(csv.reader(f))[1:] if row[0].strip()}
    assert companies <= MADE_UP


def test_built_data_and_private_files_are_ignored():
    names = ["web/public/data/postings.json", "my.private.csv", "private/x", "my-applications.csv"]
    result = subprocess.run(
        ["git", "check-ignore", *names], cwd=ROOT, capture_output=True, text=True, check=False
    )
    assert result.stdout.split() == names
