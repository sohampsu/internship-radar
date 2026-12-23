"""Company facts from Wikidata, with Wikipedia's infobox as a second source for headcount.

Both are free, need no sign-up and are updated by the public. A company is only matched when
the evidence is strong: the same website, or an exact name that belongs to one company. A
near miss is written to the review file and stays "size unknown".
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx
from rapidfuzz import fuzz

WIKIDATA = "https://www.wikidata.org/w/api.php"
WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
AGENT = "InternshipRadar/0.1 (https://github.com/sohampsu/internship-radar)"

EMPLOYEES, WEBSITE, INCEPTION, HEADQUARTERS, INDUSTRY = "P1128", "P856", "P571", "P159", "P452"
KIND, POINT_IN_TIME, COORDINATES, COUNTRY = "P31", "P585", "P625", "P17"
# Only companies and other employers have these: legal form, stock exchange, parent company.
EMPLOYER_SIGNS = (EMPLOYEES, INDUSTRY, HEADQUARTERS, "P1454", "P414", "P749", "P169", "P1128")
NOT_EMPLOYERS = {"Q5", "Q4167410", "Q101352", "Q202444", "Q11424", "Q482994", "Q7889", "Q571"}

_SUFFIX = re.compile(
    r"\b(?:incorporated|inc|corporation|corp|company|co|limited|ltd|llc|llp|lp|plc|ag|sa|se|nv"
    r"|gmbh|holdings?|the)\b"
)
# Hiring systems that host many companies, so their address says nothing about the employer.
HIRING_HOSTS = (
    "myworkdayjobs.com", "myworkdaysite.com", "greenhouse.io", "lever.co", "ashbyhq.com",
    "icims.com", "oraclecloud.com", "smartrecruiters.com", "ultipro.com", "avature.net",
    "workable.com", "eightfold.ai", "jobvite.com", "paylocity.com", "bamboohr.com",
    "rippling.com", "breezy.hr", "applytojob.com", "dayforcehcm.com", "adp.com", "jibeapply.com",
    "taleo.net", "grnh.se", "successfactors.com", "yello.co", "careerpuck.com", "brassring.com",
    "hrmdirect.com", "saashr.com", "gem.com", "linkedin.com", "ziprecruiter.com",
    "paycomonline.net", "myworkday.com", "pinpointhq.com", "recruitee.com", "teamtailor.com",
    "personio.com", "csod.com", "silkroad.com", "governmentjobs.com", "ripplematch.com",
    "phenompeople.com",
)  # fmt: skip


def plain(name: str) -> str:
    """A name with case, punctuation and legal endings removed, for comparing."""
    name = re.sub(r"\(.*?\)", " ", name.lower()).replace("&", " and ")
    name = re.sub(r"[^a-z0-9 ]+", " ", name.replace("'", "").replace(".", ""))
    # "W. W. Grainger" and "W.W. Grainger" are the same name.
    name = re.sub(r"\b([a-z]) +(?=[a-z]\b)", r"\1", " ".join(name.split()))
    return " ".join(_SUFFIX.sub(" ", name).split()) or name


def domain(url: str) -> str:
    """The registered part of a web address: careers.amtrak.com gives amtrak.com."""
    host = urlsplit(url if "//" in url else f"//{url}").netloc.lower().split(":")[0]
    parts = host.removeprefix("www.").split(".")
    keep = 3 if len(parts) > 2 and parts[-2] in ("co", "com", "ac", "org") else 2
    return ".".join(parts[-keep:])


def handles(links: Iterable[str]) -> tuple[set[str], set[str]]:
    """Return a company's own web domains, and the names it uses on hiring systems."""
    own, names = set(), set()
    for link in links:
        parts = urlsplit(link)
        host = parts.netloc.lower().removeprefix("www.")
        system = next((h for h in HIRING_HOSTS if host.endswith(h)), None)
        if not system:
            own.add(domain(link))
            continue
        label = host.removesuffix(system).strip(".").split(".")[0]
        label = re.sub(r"^(?:careers?|jobs?|uscareers|external|apply)-", "", label)
        if system in ("greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com",
                      "rippling.com", "workable.com", "jobvite.com"):  # fmt: skip
            label = next((s for s in parts.path.split("/") if s), "")
        names.add(re.sub(r"[^a-z0-9]", "", label.lower()))
    return own, names - {"", "jobs", "careers", "embed", "apply", "recruiting", "ats"}


@dataclass
class Facts:
    qid: str
    name: str
    description: str = ""
    names: set[str] = field(default_factory=set)
    employees: int | None = None
    as_of: str | None = None
    website: str | None = None
    founded: int | None = None
    hq_id: str | None = None
    industry_id: str | None = None
    wikipedia: str | None = None
    is_employer: bool = False
    sitelinks: int = 0


def _values(entity: dict, prop: str) -> list[dict]:
    """Statements for a property: preferred ones if any are marked, never deprecated ones."""
    rows = [
        s
        for s in entity.get("claims", {}).get(prop, [])
        if s.get("rank") != "deprecated" and s["mainsnak"].get("snaktype") == "value"
    ]
    preferred = [s for s in rows if s.get("rank") == "preferred"]
    return preferred or rows


def _value(statement: dict):
    return statement["mainsnak"]["datavalue"]["value"]


def _year(value: dict) -> int | None:
    match = re.match(r"^\+?(\d{4})-", value.get("time", ""))
    return int(match[1]) if match else None


def _when(statement: dict) -> int:
    dates = statement.get("qualifiers", {}).get(POINT_IN_TIME, [])
    years = [_year(d["datavalue"]["value"]) for d in dates if d.get("snaktype") == "value"]
    return max((y for y in years if y), default=0)


def read_entity(entity: dict) -> Facts:
    """Pull the facts we use out of one Wikidata record."""
    label = entity.get("labels", {}).get("en", {}).get("value", "")
    aliases = [a["value"] for a in entity.get("aliases", {}).get("en", [])]
    facts = Facts(
        qid=entity["id"],
        name=label,
        description=entity.get("descriptions", {}).get("en", {}).get("value", ""),
        names={plain(n) for n in [label, *aliases] if n},
        wikipedia=entity.get("sitelinks", {}).get("enwiki", {}).get("title"),
        sitelinks=len(entity.get("sitelinks", {})),
    )
    if counts := _values(entity, EMPLOYEES):
        newest = max(counts, key=_when)
        amount = int(float(_value(newest)["amount"]))
        if amount > 0:
            facts.employees = amount
            facts.as_of = str(_when(newest) or "") or None
    if sites := _values(entity, WEBSITE):
        facts.website = _value(sites[0])
    if dates := _values(entity, INCEPTION):
        facts.founded = _year(_value(dates[0]))
    if places := _values(entity, HEADQUARTERS):
        facts.hq_id = _value(places[-1]).get("id")
    if industries := _values(entity, INDUSTRY):
        facts.industry_id = _value(industries[0]).get("id")
    kinds = {_value(s).get("id") for s in _values(entity, KIND)}
    signs = any(entity.get("claims", {}).get(p) for p in EMPLOYER_SIGNS)
    facts.is_employer = signs and not kinds & NOT_EMPLOYERS
    return facts


def choose(
    name: str, own: set[str], hiring: set[str], candidates: list[Facts]
) -> tuple[Facts | None, str]:
    """Pick the matching company, or explain why none is good enough."""
    employers = [c for c in candidates if c.is_employer]
    same_site = [c for c in employers if c.website and domain(c.website) in own]
    wanted = {plain(name)}
    if inside := re.search(r"\((.+?)\)", name):
        wanted.add(plain(inside[1]))

    def close(c: Facts) -> bool:
        return any(fuzz.token_set_ratio(a, b) >= 85 for a in wanted for b in c.names)

    # A website match still needs a similar name, since brands share their parent's site.
    if related := [c for c in same_site if close(c)]:
        return max(related, key=lambda c: (bool(c.names & wanted), c.sitelinks)), "website"

    exact = [c for c in employers if c.names & {plain(name)}]
    with_handle = [
        c
        for c in exact
        if c.website and re.sub(r"[^a-z0-9]", "", domain(c.website).split(".")[0]) in hiring
    ]
    if len(with_handle) == 1:
        return with_handle[0], "name and hiring page"
    if own and exact and any(c.website for c in exact):
        return None, "name matches, but the website is different"
    if len(exact) == 1:
        return exact[0], "exact name"
    if len(exact) > 1:
        return None, "several companies share this name"
    return None, "no exact match"


_TEMPLATE = re.compile(r"\{\{[^{}]*\}\}")
_NUMBER = re.compile(r"(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s*(?:million|thousand|k\b))?", re.I)


def infobox_employees(wikitext: str) -> tuple[int, str | None] | None:
    """Read a headcount and its year from a Wikipedia infobox, if there is a clear one."""
    match = re.search(
        r"^\s*\|\s*(?:num_employees|number_of_employees|employees)\s*=(.*?)(?=^\s*\||^\s*\}\})",
        wikitext,
        re.I | re.M | re.S,
    )
    if not match:
        return None
    text = re.sub(r"<!--.*?-->", " ", match[1], flags=re.S)
    text = re.sub(r"<ref[^>/]*/>|<ref.*?</ref>", " ", text, flags=re.S | re.I)
    # Keep what circa and nowrap hold, then drop every other template.
    text = re.sub(r"\{\{\s*(?:circa|c\.?|nowrap|approx)\s*\|\s*([^{}|]*)[^{}]*\}\}", r"\1", text,
                  flags=re.I)  # fmt: skip
    while _TEMPLATE.search(text):
        text = _TEMPLATE.sub(" ", text)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)

    year = re.search(r"\b(20[0-3]\d|19[5-9]\d)\b(?!\s*(?:employees|people|staff|full))", text)
    body = re.sub(r"\([^)]*\)", " ", text)
    for found in _NUMBER.finditer(body):
        digits, unit = found[1], (found[2] or "").strip().lower()
        amount = float(digits.replace(",", ""))
        amount *= {"million": 1_000_000, "thousand": 1000, "k": 1000}.get(unit, 1)
        # A bare four-digit year is a date, not a headcount.
        if year and "," not in digits and digits == year[1]:
            continue
        if amount >= 1:
            return int(amount), year[1] if year else None
    return None


class Client:
    """A polite client: one request at a time, a clear name, and it waits when asked to."""

    def __init__(self, http: httpx.Client | None = None, pause: float = 0.1):
        self.http = http or httpx.Client(headers={"User-Agent": AGENT}, timeout=30)
        self.pause = pause

    def get(self, url: str, **params) -> dict:
        for attempt in range(7):
            response = self.http.get(url, params={"format": "json", **params})
            if response.status_code not in (429, 500, 502, 503, 504):
                response.raise_for_status()
                data = response.json()
                if "error" in data:
                    raise RuntimeError(f"{urlsplit(url).netloc}: {data['error'].get('info')}")
                time.sleep(self.pause)
                return data
            wait = response.headers.get("Retry-After", "")
            time.sleep(min(90, float(wait) if wait.isdigit() else 2 ** (attempt + 1)))
        raise RuntimeError(f"{urlsplit(url).netloc} kept answering {response.status_code}")

    def search(self, name: str) -> list[str]:
        data = self.get(WIKIDATA, action="wbsearchentities", search=name, language="en",
                        type="item", limit=8)  # fmt: skip
        return [hit["id"] for hit in data.get("search", [])]

    def entities(self, ids: Iterable[str], props: str) -> dict[str, dict]:
        ids, found = sorted(set(ids)), {}
        for i in range(0, len(ids), 50):
            data = self.get(WIKIDATA, action="wbgetentities", ids="|".join(ids[i : i + 50]),
                            props=props, languages="en")  # fmt: skip
            found.update({k: v for k, v in data["entities"].items() if "missing" not in v})
        return found

    def lead_sections(self, titles: Iterable[str]) -> dict[str, str]:
        titles, found = sorted(set(titles)), {}
        for i in range(0, len(titles), 40):
            data = self.get(WIKIPEDIA, action="query", prop="revisions", rvprop="content",
                            rvslots="main", rvsection=0, formatversion=2,
                            titles="|".join(titles[i : i + 40]))  # fmt: skip
            for page in data.get("query", {}).get("pages", []):
                if page.get("revisions"):
                    found[page["title"]] = page["revisions"][0]["slots"]["main"]["content"]
        return found


def look_up(
    links_by_company: dict[str, list[str]],
    locate: Callable[[str, float, float], str | None],
    client: Client | None = None,
    log: Callable[[str], None] = print,
) -> tuple[list[dict], list[dict]]:
    """Return rows for reference/company_sizes.csv, and the near misses to review.

    `locate` turns a city name and its coordinates into "City, ST" when it is in the US.
    """
    client = client or Client()
    ids: dict[str, list[str]] = {}
    for count, name in enumerate(sorted(links_by_company), 1):
        short = re.sub(r"\s*\(.*?\)", "", name).strip()
        found = client.search(short)
        if not found and (trimmed := plain(short)) != short.lower():
            found = client.search(trimmed)
        ids[name] = found
        if count % 100 == 0:
            log(f"searched {count} of {len(links_by_company)} companies")

    props = "labels|aliases|descriptions|claims|sitelinks"
    entities = client.entities((i for found in ids.values() for i in found), props)
    facts = {qid: read_entity(entity) for qid, entity in entities.items()}

    matches: dict[str, tuple[Facts, str]] = {}
    review: list[dict] = []
    for name, found in ids.items():
        candidates = [facts[i] for i in found if i in facts]
        match, reason = choose(name, *handles(links_by_company[name]), candidates)
        if match:
            matches[name] = (match, reason)
        else:
            nearest = "; ".join(f"{c.name} ({c.description})" for c in candidates[:3])
            review.append({"company": name, "reason": reason, "nearest": nearest})

    missing = [m.wikipedia for m, _ in matches.values() if not m.employees and m.wikipedia]
    boxes = {t: infobox_employees(text) for t, text in client.lead_sections(missing).items()}
    linked = {i for m, _ in matches.values() for i in (m.hq_id, m.industry_id) if i}
    context = client.entities(linked, "labels|claims")
    countries = client.entities(
        {
            _value(rows[0])["id"]
            for entity in context.values()
            if (rows := _values(entity, COUNTRY)) and _value(rows[0]).get("id")
        },
        "labels",
    )

    def label(entity: dict | None) -> str | None:
        return (entity or {}).get("labels", {}).get("en", {}).get("value")

    def headquarters(qid: str | None) -> str | None:
        entity = context.get(qid or "")
        if not (city := label(entity)):
            return None
        if points := _values(entity, COORDINATES):
            point = _value(points[0])
            if here := locate(city, point["latitude"], point["longitude"]):
                return here
        rows = _values(entity, COUNTRY)
        country = label(countries.get(_value(rows[0])["id"])) if rows else None
        return f"{city}, {country}" if country and country != city else city

    rows = []
    for name, (match, reason) in sorted(matches.items(), key=lambda item: item[0].lower()):
        employees, as_of = match.employees, match.as_of
        source, url = "Wikidata", f"https://www.wikidata.org/wiki/{match.qid}"
        if not employees and (box := boxes.get(match.wikipedia or "")):
            employees, as_of = box
            page = (match.wikipedia or "").replace(" ", "_")
            source, url = "Wikipedia", f"https://en.wikipedia.org/wiki/{page}"
        rows.append(
            {
                "company": name,
                "employees": employees or "",
                "as_of": as_of or "",
                "hq": headquarters(match.hq_id) or "",
                "industry": label(context.get(match.industry_id or "")) or "",
                "founded": match.founded or "",
                "website": match.website or "",
                "source": source,
                "source_url": url,
                "matched_to": match.name,
                "matched_by": reason,
                "description": match.description,
            }
        )
    return rows, review
