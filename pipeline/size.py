"""Join company facts. A company with no trustworthy match stays "size unknown"."""

from __future__ import annotations

import csv
from pathlib import Path

from pipeline.clean import company_id
from pipeline.models import Company

REFERENCE = Path(__file__).parent.parent / "reference"

# The eight ranges used by most company databases. The app groups them into four.
RANGES = (
    (10, "1-10"),
    (50, "11-50"),
    (200, "51-200"),
    (500, "201-500"),
    (1000, "501-1000"),
    (5000, "1001-5000"),
    (10000, "5001-10000"),
)
TOP_RANGE = "10001+"


def range_for(employees: int) -> str:
    if employees < 1:
        raise ValueError("a company needs at least one employee")
    return next((name for top, name in RANGES if employees <= top), TOP_RANGE)


def _read(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def load_companies(
    names: list[str], reference: Path = REFERENCE, recent: Path | None = None
) -> list[Company]:
    """Build one record per company name, from the size tables and then the corrections.

    reference/company_sizes.csv is the reviewed table, written by `python -m pipeline sizes`.
    `recent` holds companies looked up since then, which nobody has reviewed yet.
    reference/company_fixes.csv is kept by hand and always wins. A dash there clears a value.
    reference/industry_names.csv turns Wikidata's labels into everyday words.
    """
    plain = {r["wikidata"]: r["shown"].strip("-") for r in _read(reference / "industry_names.csv")}
    facts = {company_id(r["company"]): r for r in _read(recent)} if recent else {}
    facts |= {company_id(r["company"]): r for r in _read(reference / "company_sizes.csv")}
    fixes = {company_id(r["company"]): r for r in _read(reference / "company_fixes.csv")}
    companies = []
    for name in sorted(set(names), key=str.lower):
        row = dict(facts.get(company_id(name), {}))
        label = row.get("industry") or ""
        row["industry"] = plain.get(label.lower(), label)
        for column, value in fixes.get(company_id(name), {}).items():
            if value:
                row[column] = "" if value == "-" else value
        employees = int(row["employees"]) if row.get("employees") else None
        size = row.get("size_range") or (range_for(employees) if employees else None)
        companies.append(
            Company(
                id=company_id(name),
                name=name,
                size_range=size,
                employees=employees,
                employees_as_of=row.get("as_of") or None,
                hq=row.get("hq") or None,
                industry=row.get("industry") or None,
                founded=int(row["founded"]) if row.get("founded") else None,
                website=row.get("website") or None,
                size_source=(row.get("source") or None) if size else None,
                size_source_url=(row.get("source_url") or None) if size else None,
            )
        )
    return companies
