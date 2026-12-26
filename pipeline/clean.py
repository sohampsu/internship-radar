"""Clean links and text, and work out which job a link points to."""

from __future__ import annotations

import hashlib
import re
import unicodedata
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit, urlunsplit

# Query parameters that say how a page should look or where the visitor came from.
# Everything else is kept, because some hiring systems put the job ID in the query.
NOISE_PARAMS = {
    "ats",
    "embed",
    "fr",
    "gh_src",
    "hub",
    "icims",
    "in_iframe",
    "lever-origin",
    "lever-source",
    "mobile",
    "needsredirect",
    "nl",
    "ref",
    "source",
    "src",
    "trk",
}
# Query parameters that name the job itself. Two jobs are only told apart by one that's here.
ID_PARAMS = (
    "opportunityid",
    "jobid",
    "job_id",
    "job",
    "jid",
    "req",
    "reqid",
    "rid",
    "showjob",
    "requisitionid",
    "career_job_req_id",
    "joblistingid",
    "jk",
    "id",
)

_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
# Workday ends each link with "_R-1234", and adds "-1", "-2" when one job is listed in
# several places. Those copies are the same job.
_WORKDAY_REQ = re.compile(r"_([A-Za-z]{0,10}[-_ ]?\d[\w-]*)$")
_WORKDAY_COPY = re.compile(r"^(.*\d{3,}.*?)-\d{1,2}$")
_FORM_SUFFIX = re.compile(r"/(apply|application|login)/?$", re.I)
_TERM_SUFFIX = re.compile(
    r"\s*[-–—,|(]+\s*(?:(?:summer|sum\.?|intern(?:ship)?s?|co-?op|program)\s*)*"
    r"(?:summer\s*)?(?:2027|'27)(?:\s*(?:summer|intern(?:ship)?s?|co-?op|program))*\s*\)?\s*$",
    re.I,
)


def squash(text: str) -> str:
    """Collapse runs of whitespace."""
    return re.sub(r"\s+", " ", text or "").strip()


def clean_title(title: str) -> str:
    """Drop a trailing "- Summer 2027", which every role here shares."""
    title = squash(title)
    shorter = _TERM_SUFFIX.sub("", title)
    return shorter if len(shorter) >= 8 else title


def clean_url(url: str) -> str:
    """Remove tracking and display parameters, and link to the posting, not its form."""
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise ValueError(f"not a web link: {url!r}")
    query: list[tuple[str, str]] = []
    for key, value in parse_qsl(parts.query, keep_blank_values=False):
        name = key.lower()
        if name in NOISE_PARAMS or name.startswith("utm_") or (key, value) in query:
            continue
        query.append((key, value))
    path = _FORM_SUFFIX.sub("", parts.path)
    return urlunsplit(("https", parts.netloc.lower(), path, urlencode(query), ""))


def job_key(url: str) -> str:
    """Return an ID for the job behind a link, the same for every link to that job.

    The app has a matching function in web/src/lib/jobKey.ts. Both are tested against
    tests/fixtures/job_keys.json, so an imported application finds its posting.
    """
    parts = urlsplit(url.strip())
    host = parts.netloc.lower().removeprefix("www.")
    path = unquote(parts.path)
    query = {k.lower(): v for k, v in parse_qsl(parts.query)}
    segments = [s for s in path.split("/") if s]

    if "gh_jid" in query:
        return f"greenhouse:{query['gh_jid']}"
    if host.endswith("greenhouse.io"):
        if "token" in query:
            return f"greenhouse:{query['token']}"
        if match := re.search(r"/jobs/(\d+)", path):
            return f"greenhouse:{match[1]}"
    for name, domain in (("lever", "lever.co"), ("ashby", "ashbyhq.com")):
        if host.endswith(domain) and (match := _UUID.search(path)):
            return f"{name}:{match[0].lower()}"
    if host.endswith(("myworkdayjobs.com", "myworkdaysite.com")) and segments:
        tenant = host.split(".")[0]
        if host.endswith("myworkdaysite.com") and "recruiting" in segments:
            tenant = segments[segments.index("recruiting") + 1]
        last = _FORM_SUFFIX.sub("", path).rstrip("/").split("/")[-1]
        if match := _WORKDAY_REQ.search(last):
            req = _WORKDAY_COPY.sub(r"\1", match[1])
            return f"workday:{tenant.lower()}:{req.lower()}"
    if host.endswith("icims.com") and (match := re.search(r"/jobs/(\d+)", path)):
        return f"icims:{host.removesuffix('.icims.com')}:{match[1]}"
    if host.endswith("oraclecloud.com") and (match := re.search(r"/job/(\w+)", path)):
        return f"oracle:{host.split('.')[0]}:{match[1].lower()}"
    if host.endswith("smartrecruiters.com") and (match := re.search(r"/(\d{9,})", path)):
        return f"smartrecruiters:{match[1]}"
    if host.endswith("linkedin.com"):
        # Its search page names the job that's open beside the results.
        match = re.search(r"/view/(?:.*-)?(\d{6,})", path)
        if job := match[1] if match else query.get("currentjobid"):
            return f"linkedin:{job}"
    if host.endswith("joinhandshake.com") and (match := re.search(r"/job[a-z-]*/(\d{5,})", path)):
        return f"handshake:{match[1]}"

    where = _FORM_SUFFIX.sub("", path).rstrip("/").lower()
    ids = [f"{k}={query[k].lower()}" for k in ID_PARAMS if k in query]
    return f"web:{host}{where}" + (f"?{'&'.join(ids)}" if ids else "")


_LEGAL_ENDING = re.compile(r",?\s+(?:Inc|LLC|L\.L\.C|Ltd|LLP|L\.P|Corp|PLC)\.?$", re.I)


def company_id(name: str) -> str:
    """One ID for a company however it's written: "SRC, Inc" and "Susquehanna (SIG)"."""
    short = re.sub(r"\s*\([A-Z0-9][A-Za-z0-9&]{0,6}\)$", "", squash(name))
    return slug(_LEGAL_ENDING.sub("", short) or name)


def short_id(text: str, length: int = 10) -> str:
    """A short, stable ID that is safe in a link."""
    return hashlib.sha1(text.encode()).hexdigest()[:length]


def slug(text: str) -> str:
    """Turn a name into a readable ID, such as "fort-washington-pa"."""
    plain = unicodedata.normalize("NFKD", text)
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    ascii_text = plain.lower().replace("&", " and ").replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-") or short_id(text)
