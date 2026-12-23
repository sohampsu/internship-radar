"""Give each opening one or two role types, from the words in its title.

The words live in reference/role_words.toml. This file only holds the order of the rules:

1. The part of a title before the first dash names the job. The rest names the team.
2. Words found in the job part come first. Words found only in the team part come second.
3. "Software Engineer", "Data Scientist" and similar names outrank any other word.
4. With no match, the list's own category decides, but only if the title is a blank one such
   as "Summer Intern". The list files a "Safety Intern" under AI and data, so it can't be
   trusted further than that.
"""

from __future__ import annotations

import re
import tomllib
from functools import cache
from pathlib import Path

from pipeline.models import Role

WORDS = Path(__file__).parent.parent / "reference" / "role_words.toml"

# The order settles ties between words of equal weight in the same part of a title.
ORDER = (Role.QUANT, Role.PRODUCT, Role.AI_DATA, Role.HARDWARE, Role.SOFTWARE)
CATEGORIES = {
    "Software": Role.SOFTWARE,
    "Software Engineering": Role.SOFTWARE,
    "AI/ML/Data": Role.AI_DATA,
    "Data Science, AI & Machine Learning": Role.AI_DATA,
    "Hardware": Role.HARDWARE,
    "Product": Role.PRODUCT,
    "Product Management": Role.PRODUCT,
    "Quant": Role.QUANT,
}


def _pattern(phrase: str) -> str:
    """Turn a phrase from the word list into a regular expression."""
    phrase = phrase.replace(" ... ", "~")
    out = ""
    for char in phrase:
        out += {
            "*": r"\w*",
            " ": r"(?:e?s)?[ -]+",
            "~": r"(?: [\w/&+-]+){0,2} ",
            "(": "(?:",
            ")": ")",
            "|": "|",
        }.get(char) or re.escape(char)
    start = r"(?<!\w)" if re.match(r"[\w(*]", phrase) else ""
    end = r"(?:e?s)?(?!\w)" if re.search(r"[\w)]$", phrase) else ""
    return f"{start}(?:{out}){end}"


def _compile(phrases: list[str], flags: int = re.I) -> re.Pattern[str] | None:
    return re.compile("|".join(map(_pattern, phrases)), flags) if phrases else None


class _Rules:
    def __init__(self, path: Path):
        data = tomllib.loads(path.read_text(encoding="utf-8"))
        self.words = {role: _compile(data[role.value]["words"]) for role in ORDER}
        self.skip = {role: _compile(data[role.value].get("skip", [])) for role in ORDER}
        self.exact = {role: _compile(data[role.value].get("exact", []), 0) for role in ORDER}
        self.jobs = [(Role(job["role"]), _compile(job["words"])) for job in data["job"]]
        self.other = _compile(data["other"]["words"])
        self.blank = set(data["blank"]["words"].split())

    def matches(self, text: str) -> list[Role]:
        """Every role type the text mentions, the most telling first."""
        found = []
        for role in ORDER:
            rest = self.skip[role].sub(" ", text) if self.skip[role] else text
            if self.words[role].search(rest) or (
                self.exact[role] and self.exact[role].search(rest)
            ):
                found.append(role)
        for role, names in self.jobs:
            # A "Quantitative Developer" is a quant job first. A trading "Software Engineer" is not.
            if Role.QUANT in found and not re.search(r"software (?:engineer|develop)", text, re.I):
                break
            if role in found and names.search(text):
                found.remove(role)
                found.insert(0, role)
                break
        return found

    def is_blank(self, text: str) -> bool:
        return set(re.findall(r"[a-z][a-z&'-]*", text.lower())) <= self.blank


@cache
def _rules(path: Path = WORDS) -> _Rules:
    return _Rules(path)


def rules_for_app() -> dict:
    """The same word lists as regular expressions, so the tracker can label a typed-in title.

    web/src/lib/roles.ts applies them. Both are tested on tests/fixtures/role_examples.json.
    """
    rules = _rules()
    source = {
        kind: {role.value: found.pattern for role, found in table.items() if found}
        for kind, table in (("words", rules.words), ("skip", rules.skip), ("exact", rules.exact))
    }
    jobs = [[role.value, names.pattern] for role, names in rules.jobs]
    return {"order": [role.value for role in ORDER], **source, "jobs": jobs}


# Mapping work sounds like data or software but is a field of its own.
_MAPPING = re.compile(r"\bGIS\b|geographic information|geospatial", re.I)
_MAPPING_TECH = re.compile(
    r"software|develop|data (?:scien|engineer)|machine learning|\bAI\b", re.I
)
# These jobs exist in several fields, so the list's category settles which one it is.
_SYSTEMS_ENGINEER = re.compile(r"systems? engineer", re.I)
_RESEARCH_SCIENTIST = re.compile(r"research scientist", re.I)


def roles_for(title: str, category: str | None) -> list[Role]:
    """Return one or two role types, the best match first."""
    rules = _rules()
    listed = CATEGORIES.get(category or "", Role.OTHER)
    job, _, team = title.partition(" - ")

    if _MAPPING.search(title) and not _MAPPING_TECH.search(title):
        return [Role.OTHER]
    found = rules.matches(job)
    if not found and _SYSTEMS_ENGINEER.search(job):
        found = [listed if listed is Role.SOFTWARE else Role.HARDWARE]
    if not found and _RESEARCH_SCIENTIST.search(job):
        found = [listed]
    found += [role for role in rules.matches(team) if role not in found]
    if found:
        return found[:2]

    if rules.other.search(title):
        return [Role.OTHER]
    # Almost everything the list misfiles sits in its AI and data group.
    if listed is Role.AI_DATA and not rules.is_blank(job):
        return [Role.OTHER]
    return [listed]


_DEGREES = ("Associate's", "Bachelor's", "Master's", "MBA", "PhD")
_SAID = (
    ("Bachelor's", re.compile(r"\bbs\b|\bb\.?sc?\b|bachelor|undergrad", re.I)),
    ("Master's", re.compile(r"\bmaster'?s\b|\bms/|/ms\b|\bm\.?sc?\b(?!\s*office)", re.I)),
    ("MBA", re.compile(r"\bmba\b", re.I)),
    ("PhD", re.compile(r"\bph\.?d\b|doctoral", re.I)),
)


def degrees_for(title: str, listed: list[str]) -> list[str]:
    """Degrees a role is open to. The title wins when it names one, since it's more specific."""
    said = {degree for degree, rule in _SAID if rule.search(title)}
    wanted = said or set(listed)
    return [degree for degree in _DEGREES if degree in wanted]
