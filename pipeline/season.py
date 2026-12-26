"""Decides whether an internship is for Summer 2027, including when it doesn't say.

About one opening in three names no season. Most of those are for next summer, so they are
added when nothing about them points to another time of year, and the app says that the season
isn't stated.
"""

from __future__ import annotations

import re
from datetime import datetime

from pipeline.label import roles_for
from pipeline.models import Role

TERM = "Summer 2027"
LAST_TERM = "Summer 2026"
# Older openings with no year in the title are most likely for a season that has passed.
OPENED = int(datetime.fromisoformat("2026-08-01T00:00:00+00:00").timestamp())

_OTHER_YEAR = re.compile(r"\b20(?!27)\d\d\b|(?<!\d)'?2[4-6]\b")
# A co-op that starts in January is no use to someone who is free from May to August.
_OTHER_START = re.compile(
    r"\b(?:fall|autumn|winter|spring|off[- ]?season|jan(?:uary)?|feb(?:ruary)?|march"
    r"|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b"
)
# Jobs that run an internship program, such as "Senior Program Manager, Intern Experience".
_RUNS_INTERNS = re.compile(
    r"^(?:senior|sr\.?|staff|principal|director|head)\b"
    r"|\bintern(?:ship)?s? (?:experience|recruit\w*|coordinator|program (?:manager|lead))\b",
    re.I,
)


def names_this_season(title: str) -> bool:
    return "2027" in title


def fits_summer(title: str) -> bool:
    """False when a title names only another time of year."""
    lower = title.lower()
    return "summer" in lower or not _OTHER_START.search(lower)


def is_this_season(title: str, posted_at: int) -> bool:
    """Whether an internship is for Summer 2027, going by its title or else by its date."""
    if not names_this_season(title) and (_OTHER_YEAR.search(title) or posted_at < OPENED):
        return False
    return fits_summer(title)


def is_tech_internship(title: str, category: str | None = None) -> bool:
    return not _RUNS_INTERNS.search(title) and roles_for(title, category) != [Role.OTHER]


def terms_for(title: str) -> list[str]:
    """The season a title names, which is nothing when it was only worked out from a date."""
    return [TERM] if names_this_season(title) else []
