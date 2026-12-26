"""Company facts from Wikidata, with Wikipedia's infobox as a second source for headcount and
headquarters.

Both are free, need no sign-up and are updated by the public. A company is only matched when
the evidence is strong: the same website, or an exact name that clearly belongs to one
company. A near miss is written to the review file and stays "size unknown". So does a
headcount that is years old, because a small company can grow tenfold in that time.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass, field
from datetime import date
from urllib.parse import urlsplit

import httpx
from rapidfuzz import fuzz

WIKIDATA = "https://www.wikidata.org/w/api.php"
WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
AGENT = "InternshipRadar/0.1 (https://github.com/sohampsu/internship-radar)"

EMPLOYEES, WEBSITE, INCEPTION, HEADQUARTERS, INDUSTRY = "P1128", "P856", "P571", "P159", "P452"
KIND, POINT_IN_TIME, ENDED, COORDINATES = "P31", "P585", "P582", "P625"
COUNTRY, PART_OF, POPULATION = "P17", "P131", "P1082"
# Statements that companies have and people, films or towns don't: headcount, industry,
# headquarters, legal form, stock exchange, parent company, chief executive.
EMPLOYER_SIGNS = (EMPLOYEES, INDUSTRY, HEADQUARTERS, "P1454", "P414", "P749", "P169")
_EMPLOYER_WORDS = re.compile(
    r"\b(?:company|firm|corporation|conglomerate|manufacturer|retailer|bank|insurer|business|startup"
    r"|contractor|developer and publisher|provider|holding|subsidiary|enterprise|operator|chain"
    r"|credit union|nonprofit|laboratory|hedge fund|consultancy|university|agency)\b",
    re.I,
)
# Human, disambiguation page, family name, given name, film, album, video game, book, category.
NOT_EMPLOYERS = {
    "Q5", "Q4167410", "Q101352", "Q202444", "Q12308941", "Q11879590", "Q11424", "Q482994",
    "Q7889", "Q571", "Q4167836", "Q13442814", "Q13406463",
}  # fmt: skip
# Tried only when the plain name finds nothing: "KLA" is listed as "KLA Corporation".
ENDINGS = (" Inc", " Corporation", " Group", " Technologies")
RECORD_OR_NONE = re.compile(r"Q\d+|none")

THIS_YEAR = date.today().year
FRESH_YEARS = 4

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
    """A name with case, punctuation, spaces and legal endings removed, for comparing."""
    name = re.sub(r"\(.*?\)", " ", name.lower()).replace("&", " and ")
    name = re.sub(r"\.(?:com|ai|io)\b", " ", name)
    name = re.sub(r"[^a-z0-9 ]+", " ", name.replace("'", "").replace("’", "").replace(".", ""))
    shorter = "".join(_SUFFIX.sub(" ", " ".join(name.split())).split())
    return shorter or "".join(name.split())


def domain(url: str) -> str:
    """The registered part of a web address: careers.amtrak.com gives amtrak.com."""
    host = urlsplit(url if "//" in url else f"//{url}").netloc.lower().split(":")[0]
    parts = host.removeprefix("www.").split(".")
    keep = 3 if len(parts) > 2 and parts[-2] in ("co", "com", "ac", "org") else 2
    return ".".join(parts[-keep:])


def site_name(url: str) -> str:
    return re.sub(r"[^a-z0-9]", "", domain(url).split(".")[0])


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
        if system in _NAME_IN_PATH:
            label = next((s for s in parts.path.split("/") if s), "")
        names.add(re.sub(r"[^a-z0-9]", "", label.lower()))
    return own, names - {"", "jobs", "careers", "embed", "apply", "recruiting", "ats"}


_NAME_IN_PATH = (
    "greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com", "rippling.com",
    "workable.com", "jobvite.com",
)  # fmt: skip


@dataclass
class Facts:
    """What we keep from one Wikidata record."""

    qid: str
    name: str
    description: str = ""
    names: list[str] = field(default_factory=list)
    """The main name first, then other names, all in plain form."""
    counts: list[tuple[int, int]] = field(default_factory=list)
    """Headcounts as (year, people). Year 0 means undated."""
    box: tuple[int, int] | None = None
    """The same, from the Wikipedia infobox."""
    website: str | None = None
    founded: int | None = None
    hq_id: str | None = None
    hq: str | None = None
    box_hq: str = ""
    """Headquarters as the Wikipedia infobox words it."""
    industry_id: str | None = None
    industry: str | None = None
    wikipedia: str | None = None
    is_employer: bool = False
    sitelinks: int = 0


def _values(entity: dict, prop: str) -> list[dict]:
    """Current statements for a property: preferred ones if any are marked, never deprecated."""
    rows = [
        s
        for s in entity.get("claims", {}).get(prop, [])
        if s.get("rank") != "deprecated"
        and s["mainsnak"].get("snaktype") == "value"
        and not s.get("qualifiers", {}).get(ENDED)
    ]
    preferred = [s for s in rows if s.get("rank") == "preferred"]
    return preferred or rows


def _value(statement: dict):
    return statement["mainsnak"]["datavalue"]["value"]


def _item(entity: dict | None, prop: str) -> str | None:
    rows = _values(entity or {}, prop)
    return _value(rows[0]).get("id") if rows else None


def _text(entity: dict | None, kind: str) -> str:
    """The English text, or the one marked as the same in every language."""
    texts = (entity or {}).get(kind, {})
    return (texts.get("en") or texts.get("mul") or {}).get("value", "")


def _year(value: dict) -> int:
    match = re.match(r"^\+?(\d{4})-", value.get("time", ""))
    return int(match[1]) if match else 0


def _when(statement: dict) -> int:
    dates = statement.get("qualifiers", {}).get(POINT_IN_TIME, [])
    return max(
        (_year(d["datavalue"]["value"]) for d in dates if d.get("snaktype") == "value"), default=0
    )


def read_entity(entity: dict) -> Facts:
    """Pull the facts we use out of one Wikidata record."""
    name = _text(entity, "labels")
    aliases = entity.get("aliases", {})
    others = [a["value"] for lang in ("en", "mul") for a in aliases.get(lang, [])]
    description = _text(entity, "descriptions")
    kinds = {_value(s).get("id") for s in _values(entity, KIND)}
    signs = any(entity.get("claims", {}).get(p) for p in EMPLOYER_SIGNS)
    sites, founded = _values(entity, WEBSITE), _values(entity, INCEPTION)
    return Facts(
        qid=entity["id"],
        name=name,
        description=description,
        names=list(dict.fromkeys(plain(n) for n in [name, *others] if n)),
        counts=[
            (_when(s), int(float(_value(s)["amount"])))
            for s in _values(entity, EMPLOYEES)
            if float(_value(s)["amount"]) > 0
        ],
        website=_value(sites[0]) if sites else None,
        founded=(_year(_value(founded[0])) or None) if founded else None,
        hq_id=_item(entity, HEADQUARTERS),
        industry_id=_item(entity, INDUSTRY),
        wikipedia=entity.get("sitelinks", {}).get("enwiki", {}).get("title"),
        sitelinks=len(entity.get("sitelinks", {})),
        is_employer=(signs or bool(_EMPLOYER_WORDS.search(description)))
        and not kinds & NOT_EMPLOYERS,
    )


def headcount(facts: Facts, this_year: int = THIS_YEAR) -> tuple[int, int, str] | None:
    """The most recent trustworthy headcount as (people, year, source), or None.

    A dated figure must be recent. An older one still counts for a very large employer, since
    those stay in the top size group. An undated one is only taken from Wikipedia, whose
    infoboxes are kept current, or for a very large employer.
    """
    options = [(year, people, "Wikidata") for year, people in facts.counts]
    if facts.box:
        options.append((*facts.box, "Wikipedia"))
    good = []
    for year, people, source in options:
        fresh = year >= this_year - FRESH_YEARS
        if fresh or people > 15_000 or (not year and source == "Wikipedia"):
            good.append((year or this_year - FRESH_YEARS, people, source, year))
    if not good:
        return None
    _, people, source, year = max(good, key=lambda g: (g[0], g[2] == "Wikipedia"))
    return people, year, source


_PUBLIC_SITE = re.compile(r"\.(?:edu|gov|mil)$")
_PUBLIC_NAME = re.compile(
    r"universit|college|school|institute|laborator|state of|city of|county|authority|federal"
    r"|department|national|administration|commission",
    re.I,
)


def choose(
    name: str, own: set[str], hiring: set[str], candidates: list[Facts]
) -> tuple[Facts | None, str]:
    """Pick the matching company, or explain why none is good enough."""
    wanted = plain(name)
    employers = [
        c
        for c in candidates
        if c.is_employer
        and c.names
        # "Haskell" the builder is not Haskell University, and "MBDA" is not an agency.
        and (not _PUBLIC_SITE.search(domain(c.website or "")) or _PUBLIC_NAME.search(name))
    ]

    def similar(c: Facts) -> bool:
        return any(wanted in n or n in wanted or fuzz.ratio(wanted, n) >= 88 for n in c.names if n)

    # A website match still needs a similar name, since brands share their parent's site.
    if same_site := [c for c in employers if c.website and domain(c.website) in own and similar(c)]:
        return max(same_site, key=lambda c: (wanted in c.names, c.sitelinks)), "website"

    exact = [c for c in employers if wanted in c.names]
    if hired := [c for c in exact if c.website and site_name(c.website) in hiring]:
        return max(hired, key=lambda c: c.sitelinks), "name and hiring page"
    if not exact:
        return None, "no exact match"

    # Subsidiaries often carry the parent's name. The parent is far better known.
    exact.sort(key=lambda c: (c.names[0] == wanted, c.sitelinks), reverse=True)
    best, rest = exact[0], exact[1:]
    if best.names[0] != wanted:
        # Known by this name but called something else, such as "Teledyne" for one Teledyne
        # company of many. Only a full name that nobody else starts with is safe.
        others = [c for c in employers if c is not best and c.names[0].startswith(wanted)]
        if len(wanted) <= 4 or others or rest:
            return None, "only another name matches"
    if rest and not (best.wikipedia and best.sitelinks >= 4 * max(c.sitelinks for c in rest)):
        return None, "several companies share this name"

    def fits(site: str) -> bool:
        hiring_site = site_name(site)
        return hiring_site in (wanted, site_name(best.website or "")) or (
            len(wanted) >= 6 and wanted in hiring_site
        )

    if own and best.website and not any(map(fits, own)):
        # Its hiring page is somewhere else. Fine for a household name, risky otherwise.
        if best.sitelinks < 12:
            return None, "name matches, but the website is different"
        return best, "well-known name"
    return best, "exact name"


_TEMPLATE = re.compile(r"\{\{[^{}]*\}\}")
_NUMBER = re.compile(r"(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s*(?:million|thousand|k\b))?", re.I)
_YEAR = re.compile(r"\b(20[0-3]\d|19[5-9]\d)\b(?!\s*(?:employees|people|staff|full))")
_MORE_BEFORE = re.compile(r"(?:over|more than|above|at least|>)\s*$", re.I)
_MORE_AFTER = re.compile(r"\s*(?:\+|(?:-|–|—|&ndash;|to)\s*\d)")


def _infobox(wikitext: str, names: str) -> str:
    """The raw value of the first infobox line with one of these names, without its sources."""
    match = re.search(
        rf"^\s*\|\s*(?:{names})\s*=(.*?)(?=^\s*\||^\s*\}}\}})", wikitext, re.I | re.M | re.S
    )
    text = re.sub(r"<!--.*?-->", " ", match[1] if match else "", flags=re.S)
    return re.sub(r"<ref[^>/]*/>|<ref.*?</ref>", " ", text, flags=re.S | re.I).strip()


def infobox_employees(wikitext: str) -> tuple[int, str | None] | None:
    """Read a headcount and its year from a Wikipedia infobox, if there is a clear one.

    "500+" and "501 to 1,000" give one more than the first number, which is the smallest
    headcount that fits. That keeps "500+" out of the 201 to 500 range.
    """
    text = _infobox(wikitext, "num_employees|number_of_employees|employees")
    # Keep what circa and nowrap hold, then drop every other template.
    text = re.sub(r"\{\{\s*(?:circa|c\.?|nowrap|approx)\s*\|\s*([^{}|]*)[^{}]*\}\}", r"\1", text,
                  flags=re.I)  # fmt: skip
    while _TEMPLATE.search(text):
        text = _TEMPLATE.sub(" ", text)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)

    year = _YEAR.search(text) or _YEAR.search(_infobox(wikitext, "num_employees_year"))
    body = re.sub(r"\([^)]*\)", " ", text)
    for found in _NUMBER.finditer(body):
        digits, unit = found[1], (found[2] or "").strip().lower()
        amount = float(digits.replace(",", ""))
        amount *= {"million": 1_000_000, "thousand": 1000, "k": 1000}.get(unit, 1)
        # A bare four-digit year is a date, not a headcount.
        if year and "," not in digits and digits == year[1]:
            continue
        if amount >= 1:
            before, after = body[: found.start()], body[found.end() :]
            more = _MORE_BEFORE.search(before) or _MORE_AFTER.match(after)
            return int(amount) + bool(more), year[1] if year else None
    return None


# Company infoboxes were given clearer names in 2026. Pages still have both, and other kinds of
# infobox have names of their own. The most exact comes first.
_HEADQUARTERS_LINES = (
    "headquarters_location_city", "headquarters_location", "hq_location_city", "hq_location",
    "headquarters", "location_city", "location",
)  # fmt: skip


def infobox_headquarters(wikitext: str) -> str:
    """Headquarters from a Wikipedia infobox as plain text, such as "San Jose, California, U.S."

    A link's full title is kept when it holds more than its label, because "[[Media,
    Pennsylvania|Media]]" says which Media.
    """
    for names in _HEADQUARTERS_LINES:
        if text := _infobox(wikitext, names):
            text = re.sub(
                r"\[\[([^\]|]*)(?:\|([^\]]*))?\]\]",
                lambda link: link[1] if "," in link[1] or not link[2] else link[2],
                text,
            )
            text = re.sub(r"<br\s*/?>|\{\{|\}\}|\||\n", "; ", text, flags=re.I)
            text = re.sub(r"<[^>]+>|&nbsp;", " ", text)
            return " ".join(text.split()).strip("; ")
    return ""


class Busy(RuntimeError):
    """The service kept asking us to come back later."""


class Client:
    """A polite client: one request at a time, a clear name, and it waits when asked to."""

    def __init__(self, http: httpx.Client | None = None, pause: float = 0.2):
        self.http = http or httpx.Client(headers={"User-Agent": AGENT}, timeout=30)
        self.pause = pause

    def get(self, url: str, **params) -> dict:
        reason = ""
        for attempt in range(7):
            response = self.http.get(url, params={"format": "json", **params})
            data = {}
            if response.status_code in (429, 500, 502, 503, 504):
                reason = f"status {response.status_code}"
            else:
                response.raise_for_status()
                data = response.json()
                reason = data.get("error", {}).get("info", "")
                code = data.get("error", {}).get("code", "")
                if not code:
                    time.sleep(self.pause)
                    return data
                if not re.search(r"busy|maxlag|ratelimit|readonly", code):
                    raise RuntimeError(f"{urlsplit(url).netloc}: {reason}")
            wait = response.headers.get("Retry-After", "")
            time.sleep(min(60, float(wait) if wait.isdigit() else 2 ** (attempt + 1)))
        raise Busy(f"{urlsplit(url).netloc}: {reason}")

    def search(self, name: str) -> list[str]:
        data = self.get(WIKIDATA, action="wbsearchentities", search=name, language="en",
                        type="item", limit=10)  # fmt: skip
        return [hit["id"] for hit in data.get("search", [])]

    def entities(self, ids: Iterable[str], props: str) -> dict[str, dict]:
        ids, found = sorted(set(ids)), {}
        for i in range(0, len(ids), 50):
            data = self.get(WIKIDATA, action="wbgetentities", ids="|".join(ids[i : i + 50]),
                            props=props, languages="en|mul")  # fmt: skip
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


Locate = Callable[[str, float, float], str | None]


def _add_places(facts: Iterable[Facts], locate: Locate, client: Client) -> None:
    """Fill in headquarters and industry names.

    Headquarters are sometimes a building or a street. In that case walk up through what it is
    part of until a US city we know turns up, or anywhere else, a place with a population.
    """
    facts = list(facts)
    props = "labels|claims"
    known = client.entities({i for f in facts for i in (f.hq_id, f.industry_id) if i}, props)
    for _ in range(3):
        parents = {_item(e, PART_OF) for e in known.values()} - known.keys() - {None}
        if not parents:
            break
        known |= client.entities(parents, props)
    countries = {_item(e, COUNTRY) for e in known.values()} - known.keys() - {None}
    known |= client.entities(countries, "labels")

    def city(qid: str | None) -> str | None:
        first = _text(known.get(qid or ""), "labels")
        nation = _text(known.get(_item(known.get(qid or ""), COUNTRY) or ""), "labels")
        nation = nation.replace("People's Republic of China", "China")
        town = None
        for _ in range(5):
            entity = known.get(qid or "")
            if not entity:
                break
            if points := _values(entity, COORDINATES):
                point = _value(points[0])
                if here := locate(_text(entity, "labels"), point["latitude"], point["longitude"]):
                    return here
            if not town and _values(entity, POPULATION):
                town = _text(entity, "labels")
            qid = _item(entity, PART_OF)
        if nation in ("United States", ""):
            return None
        town = town or first
        return f"{town}, {nation}" if town != nation else town

    for f in facts:
        f.hq = city(f.hq_id)
        f.industry = _text(known.get(f.industry_id or ""), "labels") or None


def look_up(
    links_by_company: dict[str, list[str]],
    locate: Locate,
    client: Client | None = None,
    log: Callable[[str], None] = print,
    pins: dict[str, str] | None = None,
    us_city_in: Callable[[str], str | None] = lambda text: None,
) -> tuple[list[dict], list[dict], dict[str, list[dict]]]:
    """Return rows for reference/company_sizes.csv, near misses to review, and every candidate.

    `locate` turns a city name and its coordinates into "City, ST" when it is in the US.
    `pins` holds what a person has decided about a company: its record, "none" where every record
    was wrong, or a fuller name to search for.
    `us_city_in` finds "City, ST" in the infobox's wording. That wins over Wikidata, which often
    still has the old address after a company moves.
    """
    client = client or Client()
    pins = {name: pin for name, pin in (pins or {}).items() if name in links_by_company}
    fuller = {name: pin for name, pin in pins.items() if not RECORD_OR_NONE.fullmatch(pin)}
    pins = {name: pin for name, pin in pins.items() if name not in fuller}
    seen: dict[str, Facts] = {}
    candidates: dict[str, list[Facts]] = {name: [] for name in links_by_company}

    def search(names: Iterable[str], endings: tuple[str, ...]) -> None:
        found: dict[str, list[str]] = {}
        for count, name in enumerate(names, 1):
            short = fuller.get(name) or re.sub(r"\s*\(.*?\)|,?\s+Inc\.?$", "", name).strip()
            try:
                found[name] = [qid for ending in endings for qid in client.search(short + ending)]
            except Busy as error:
                log(f"skipped {name}: {error}")
            if count % 100 == 0:
                log(f"searched {count} companies")
        wanted = {qid for ids in found.values() for qid in ids} - seen.keys()
        props = "labels|aliases|descriptions|claims|sitelinks"
        for qid, entity in client.entities(wanted, props).items():
            seen[qid] = read_entity(entity)
        for name, ids in found.items():
            known = {c.qid for c in candidates[name]}
            candidates[name] += [
                seen[i] for i in dict.fromkeys(ids) if i in seen and i not in known
            ]

    pinned = {
        qid: read_entity(entity)
        for qid, entity in client.entities(
            {pin for pin in pins.values() if pin != "none"},
            "labels|aliases|descriptions|claims|sitelinks",
        ).items()
    }

    def match(name: str) -> tuple[Facts | None, str]:
        if name in pins:
            chosen = pinned.get(pins[name])
            return chosen, "chosen by hand" if chosen else "checked by hand, no good record"
        return choose(fuller.get(name, name), *handles(links_by_company[name]), candidates[name])

    unpinned = sorted(links_by_company.keys() - pins.keys())
    search(unpinned, ("",))
    search([n for n in unpinned if not match(n)[0]], ENDINGS)

    matches = {name: match(name) for name in links_by_company}
    chosen = {m.qid: m for m, _ in matches.values() if m}
    boxes = client.lead_sections(m.wikipedia for m in chosen.values() if m.wikipedia)
    _add_places(chosen.values(), locate, client)
    for m in chosen.values():
        box = boxes.get(m.wikipedia or "", "")
        if found := infobox_employees(box):
            m.box = (int(found[1] or 0), found[0])
        m.box_hq = infobox_headquarters(box)
        m.hq = us_city_in(m.box_hq) or m.hq

    rows, review = [], []
    for name in sorted(links_by_company, key=str.lower):
        m, reason = matches[name]
        if not m:
            nearest = "; ".join(f"{c.qid} {c.name} ({c.description})" for c in candidates[name][:4])
            review.append({"company": name, "reason": reason, "nearest": nearest})
            continue
        rows.append(row_for(name, m, reason))
        if not rows[-1]["employees"] and (m.counts or m.box):
            old = "; ".join(f"{people} in {year or 'no date'}" for year, people in m.counts)
            review.append({"company": name, "reason": "headcount too old", "nearest": old})
    everything = {n: [asdict(c) for c in found if c.is_employer] for n, found in candidates.items()}
    return rows, review, everything


def row_for(name: str, m: Facts, reason: str) -> dict:
    people, year, source = headcount(m) or (0, 0, "Wikidata")
    page = (m.wikipedia or "").replace(" ", "_")
    wikipedia = f"https://en.wikipedia.org/wiki/{page}"
    return {
        "company": name,
        "employees": people or "",
        "as_of": year or "",
        "hq": m.hq or "",
        "industry": m.industry or "",
        "founded": m.founded or "",
        "website": m.website or "",
        "source": source,
        "source_url": wikipedia
        if source == "Wikipedia"
        else f"https://www.wikidata.org/wiki/{m.qid}",
        "matched_to": m.name,
        "matched_by": reason,
        "description": m.description,
    }
