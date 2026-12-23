"""Employers' own hiring boards on Greenhouse, Lever and Ashby.

All three systems publish each employer's open jobs as data, for anyone to read:

    https://developers.greenhouse.io/job-board.html
    https://github.com/lever/postings-api
    https://developers.ashbyhq.com/docs/public-job-posting-api

They are used for two things. A posting from the main list is checked against its employer's
board, which also says how the job is worked and sometimes what it pays. And other tech
internships on the same boards are added, because the main list doesn't have all of them.

Each board is read once a day, one at a time.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from urllib.parse import parse_qsl, quote, unquote, urlsplit

import httpx

from pipeline.clean import job_key, squash
from pipeline.label import roles_for
from pipeline.models import Place, RawPosting, Role, WorkMode
from pipeline.sources.simplify import TERM

AGENT = "InternshipRadar/0.1 (+https://github.com/sohampsu/internship-radar)"
# Older jobs with no year in the title are most likely for a season that has passed.
SEASON_OPENED = int(datetime.fromisoformat("2026-08-01T00:00:00+00:00").timestamp())


@dataclass(frozen=True)
class Board:
    system: str
    name: str
    region: str = ""

    @property
    def address(self) -> str:
        name = quote(self.name, safe="")
        if self.system == "greenhouse":
            return f"https://boards-api{self.region}.greenhouse.io/v1/boards/{name}/jobs"
        if self.system == "lever":
            return f"https://api{self.region}.lever.co/v0/postings/{name}?mode=json"
        return f"https://api.ashbyhq.com/posting-api/job-board/{name}?includeCompensation=true"


@dataclass
class Job:
    """An open job as its employer's board describes it."""

    key: str
    title: str
    url: str
    locations: list[str]
    posted_at: int = 0
    is_internship: bool = False
    work_mode: WorkMode | None = None
    pay: str | None = None


def board_of(url: str) -> Board | None:
    """The board a posting link belongs to, when the link shows it."""
    parts = urlsplit(url)
    host = parts.netloc.lower()
    first = next((unquote(s) for s in parts.path.split("/") if s), "")
    region = ".eu" if ".eu." in host else ""
    if host.endswith("greenhouse.io"):
        if first == "embed":
            first = dict(parse_qsl(parts.query)).get("for", "")
        # Boards elsewhere in the world answer at addresses of their own, which aren't documented.
        return Board("greenhouse", first.lower(), region) if first and ".anz." not in host else None
    if host.endswith("lever.co"):
        return Board("lever", first, region) if first else None
    if host.endswith("ashbyhq.com"):
        return Board("ashby", first) if first else None
    return None


_MODES = {
    "remote": WorkMode.REMOTE,
    "hybrid": WorkMode.HYBRID,
    "onsite": WorkMode.ONSITE,
}


def _mode(text: str | None) -> WorkMode | None:
    return _MODES.get(re.sub(r"[^a-z]", "", (text or "").lower()))


def _seconds(text: str | None) -> int:
    try:
        return int(datetime.fromisoformat((text or "").replace("Z", "+00:00")).timestamp())
    except ValueError:
        return 0


INTERN = re.compile(r"\b(?:intern(?:ship)?s?|co-?ops?)\b", re.I)


# Amounts outside these are a typing slip, or not really pay.
_LIKELY = {"an hour": (7, 500), "a month": (500, 60_000), "a year": (5_000, 900_000)}


def _money(low: float | None, high: float | None, unit: str) -> str | None:
    """Pay in plain words: "$40 to $52 an hour"."""
    least, most = _LIKELY.get(unit, (0, 0))
    if not low or not least <= low <= most or (high or low) > most:
        return None

    def write(amount: float) -> str:
        return f"${amount:,.0f}" if float(amount).is_integer() else f"${amount:,.2f}"

    amounts = f"{write(low)} to {write(high)}" if high and high > low else write(low)
    return f"{amounts} {unit}"


def _greenhouse(data: dict) -> list[Job]:
    return [
        Job(
            key=f"greenhouse:{job['id']}",
            title=squash(job["title"]),
            url=job["absolute_url"],
            locations=[squash((job.get("location") or {}).get("name") or "")],
            posted_at=_seconds(job.get("first_published") or job.get("updated_at")),
            is_internship=bool(INTERN.search(job["title"])),
        )
        for job in data["jobs"]
    ]


def _lever(data: list[dict]) -> list[Job]:
    units = {"per-hour-wage": "an hour", "per-month-salary": "a month", "per-year-salary": "a year"}
    jobs = []
    for job in data:
        kind = job.get("categories") or {}
        pay = job.get("salaryRange") or {}
        jobs.append(
            Job(
                key=f"lever:{job['id'].lower()}",
                title=squash(job["text"]),
                url=job["hostedUrl"],
                locations=kind.get("allLocations") or [kind.get("location") or ""],
                posted_at=int((job.get("createdAt") or 0) / 1000),
                is_internship=bool(INTERN.search(f"{job['text']} {kind.get('commitment') or ''}")),
                work_mode=_mode(job.get("workplaceType")),
                pay=_money(pay.get("min"), pay.get("max"), units.get(pay.get("interval"), ""))
                if pay.get("currency") == "USD"
                else None,
            )
        )
    return jobs


def _ashby(data: dict) -> list[Job]:
    units = {"1 HOUR": "an hour", "1 MONTH": "a month", "1 YEAR": "a year"}
    jobs = []
    for job in data["jobs"]:
        pay = None
        for part in (job.get("compensation") or {}).get("summaryComponents") or []:
            if part.get("compensationType") == "Salary" and part.get("currencyCode") == "USD":
                unit = units.get(part.get("interval") or "", "")
                pay = _money(part.get("minValue"), part.get("maxValue"), unit)
        others = [place.get("location") or "" for place in job.get("secondaryLocations") or []]
        jobs.append(
            Job(
                key=f"ashby:{job['id'].lower()}",
                title=squash(job["title"]),
                url=job["jobUrl"],
                locations=[_ashby_place(job), *others],
                posted_at=_seconds(job.get("publishedAt")),
                is_internship=job.get("employmentType") == "Intern"
                or bool(INTERN.search(job["title"])),
                work_mode=_mode(job.get("workplaceType")),
                pay=pay,
            )
        )
    return jobs


def _ashby_place(job: dict) -> str:
    """The address on file is more exact than the label, which can be an office name."""
    address = ((job.get("address") or {}).get("postalAddress")) or {}
    town, state = address.get("addressLocality"), address.get("addressRegion")
    in_us = (address.get("addressCountry") or "").upper() in ("US", "USA", "UNITED STATES")
    return f"{town}, {state}" if town and state and in_us else job.get("location") or ""


_READERS: dict[str, Callable] = {"greenhouse": _greenhouse, "lever": _lever, "ashby": _ashby}


@dataclass
class Boards:
    """What was read today. A board that couldn't be read is listed, and changes nothing."""

    jobs: dict[Board, dict[str, Job]] = field(default_factory=dict)
    failed: list[Board] = field(default_factory=list)


def read_boards(
    boards: Iterable[Board],
    http: httpx.Client | None = None,
    pause: float = 0.15,
    log: Callable[[str], None] = print,
) -> Boards:
    client = http or httpx.Client(headers={"User-Agent": AGENT}, timeout=30, follow_redirects=True)
    read = Boards()
    for board in boards:
        try:
            response = client.get(board.address)
            if response.status_code == 429:
                time.sleep(min(60, int(response.headers.get("Retry-After") or 20)))
                response = client.get(board.address)
            response.raise_for_status()
            read.jobs[board] = {job.key: job for job in _READERS[board.system](response.json())}
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            read.failed.append(board)
            log(f"couldn't read {board.system} board {board.name}: {type(error).__name__}")
        time.sleep(pause)
    return read


def recheck(rows: list[RawPosting], boards: Boards, now: int) -> tuple[list[RawPosting], int]:
    """Fill in work mode and pay from each employer's board, and close what it no longer lists.

    A board that lists none of an employer's postings is more likely to have moved than to have
    closed everything at once, so nothing is closed on its word.
    """
    by_board: dict[Board, list[RawPosting]] = {}
    for row in rows:
        board = board_of(row.url) if row.is_open else None
        if board in boards.jobs:
            by_board.setdefault(board, []).append(row)

    closed = 0
    changes: dict[int, RawPosting] = {}
    for board, listed in by_board.items():
        jobs = boards.jobs[board]
        found = {id(row): jobs.get(job_key(row.url)) for row in listed}
        trust = any(found.values())
        for row in listed:
            job = found[id(row)]
            if job:
                update = {"work_mode": row.work_mode or job.work_mode, "pay": row.pay or job.pay}
                changes[id(row)] = row.model_copy(update=update)
            elif trust:
                closed += 1
                changes[id(row)] = row.model_copy(update={"is_open": False, "updated_at": now})
    return [changes.get(id(row), row) for row in rows], closed


_OTHER_YEAR = re.compile(r"\b20(?!27)\d\d\b|(?<!\d)'?2[4-6]\b")
# A co-op that starts in January is no use to someone who is free from May to August.
_OTHER_START = re.compile(
    r"\b(?:fall|autumn|winter|spring|off[- ]?season|jan(?:uary)?|feb(?:ruary)?|march"
    r"|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b"
)


def names_this_season(title: str) -> bool:
    return "2027" in title


def is_this_season(job: Job) -> bool:
    """Whether an internship is for Summer 2027, going by its title or else by its date."""
    title = job.title.lower()
    if not names_this_season(title) and (
        _OTHER_YEAR.search(title) or job.posted_at < SEASON_OPENED
    ):
        return False
    return "summer" in title or not _OTHER_START.search(title)


# Jobs that run an internship program, such as "Senior Program Manager, Intern Experience".
_RUNS_INTERNS = re.compile(
    r"^(?:senior|sr\.?|staff|principal|director|head)\b"
    r"|\bintern(?:ship)?s? (?:experience|recruit\w*|coordinator|program (?:manager|lead))\b",
    re.I,
)


_NOISE = re.compile(r"\((?:.*?)\)|\b(?:hq|headquarters|office|campus|hybrid|on-?site)\b", re.I)


def tidy_places(labels: Iterable[str]) -> list[str]:
    """Rewrite the ways boards name places into "Town, ST", one place to a label."""
    places = []
    for label in labels:
        for part in re.split(r"\s*(?:;|\||\s/\s|\bor\b|(?<=, [A-Z]{2}) &)\s*", label):
            if re.search(r"\bremote\b", part, re.I):
                # "Remote" alone doesn't say which country, so it isn't taken to mean the US.
                if re.search(r"\bUSA?\b|\bU\.S|United States", part):
                    places.append("Remote in USA")
                continue
            coded = re.match(r"^USA?[-, ]+([A-Z]{2})[-, ]+(.+)$", part)
            text = f"{coded[2]}, {coded[1]}" if coded else part
            text = squash(_NOISE.sub(" ", text.replace("D.C.", "DC"))).strip(" -,–")
            if text:
                # A board lists offices, so a bare "New York" is the city.
                places.append("New York, NY" if text.lower() == "new york" else text)
    return list(dict.fromkeys(places))


def extra_postings(
    boards: Boards,
    companies: dict[Board, str],
    known: set[str],
    find: Callable[[str], list[Place]],
) -> list[RawPosting]:
    """Tech internships in the US that are on these boards but not in the main list."""
    extras = []
    for board, jobs in boards.jobs.items():
        for job in jobs.values():
            if job.key in known or not job.is_internship or not is_this_season(job):
                continue
            if _RUNS_INTERNS.search(job.title):
                continue
            if roles_for(job.title, None) == [Role.OTHER]:
                continue
            places = [
                label
                for label in tidy_places(job.locations)
                if any(place.country == "US" for place in find(label) or [])
            ]
            if not places:
                continue
            extras.append(
                RawPosting(
                    source="boards",
                    company=companies[board],
                    title=job.title,
                    url=job.url,
                    locations=places,
                    terms=[TERM] if names_this_season(job.title) else [],
                    posted_at=job.posted_at,
                    updated_at=job.posted_at,
                    work_mode=job.work_mode,
                    pay=job.pay,
                )
            )
    return extras
