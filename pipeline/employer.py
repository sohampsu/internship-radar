"""Recognise an employer from one season to the next, and find where it lists all its openings."""

from __future__ import annotations

import re
from urllib.parse import parse_qs, unquote, urlsplit

from pipeline.clean import company_id

# For each hiring system, the part of a posting's path that leads to the employer's full list.
_PAGES = tuple(
    (domain, re.compile(pattern, re.I), page)
    for domain, pattern, page in (
        ("myworkdayjobs.com", r"^(?:/[a-z]{2}-[a-z]{2})?(/.+?)/(?:job|details)/", r"\1"),
        ("myworkdaysite.com", r"^(?:/[a-z]{2}-[a-z]{2})?(/.+?)/(?:job|details)/", r"\1"),
        ("oraclecloud.com", r"^(/.*/sites/[^/]+)", r"\1/jobs"),
        ("icims.com", r"^/jobs/", "/jobs/search"),
        ("greenhouse.io", r"^(/(?!embed\b)[^/]+)", r"\1"),
        ("lever.co", r"^(/[^/]+)", r"\1"),
        ("ashbyhq.com", r"^(/[^/]+)", r"\1"),
        ("smartrecruiters.com", r"^(?:/oneclick-ui/company)?(/[^/]+)", r"\1"),
        ("workable.com", r"^(/[^/]+)/j/", r"\1"),
        ("gem.com", r"^(/[^/]+)", r"\1"),
        ("rippling.com", r"^(?:/[a-z]{2}-[a-z]{2})?(/[^/]+/jobs)", r"\1"),
        ("jobvite.com", r"^(/.+?)/job/", r"\1"),
        ("taleo.net", r"^(/careersection/[^/]+)/", r"\1/jobsearch.ftl"),
        ("ultipro.com", r"^(/[^/]+/JobBoard/[^/]+)", r"\1"),
        ("dayforcehcm.com", r"^(/.+?)/jobs/", r"\1"),
        ("eightfold.ai", r"^/careers", "/careers"),
        ("bamboohr.com", r"^/careers", "/careers"),
        ("applytojob.com", r"^/apply", "/apply"),
    )
)
# Sites many employers share, whose links don't say whose openings page to go to.
_SHARED = (
    "adp.com", "careerpuck.com", "indeed.com", "linkedin.com", "paylocity.com",
    "simplify.jobs", "ultipro.ca", "ziprecruiter.com",
)  # fmt: skip
_NAME_ENDING = re.compile(r"-(?:inc|llc|ltd|corp|corporation|and-co|and-company|company|co|group)$")


def name_key(name: str) -> str:
    """One key for the ways a list writes a name: "FMC Corporation" and "FMC"."""
    key = company_id(name).removeprefix("the-")
    while (shorter := _NAME_ENDING.sub("", key)) != key and shorter:
        key = shorter
    return key


def openings_page(url: str) -> str | None:
    """The page where an employer lists all its openings, worked out from a link to one."""
    parts = urlsplit(url.strip())
    host = parts.netloc.lower()
    if parts.scheme not in ("http", "https") or host.endswith(_SHARED):
        return None
    for domain, pattern, page in _PAGES:
        if not host.endswith(domain):
            continue
        if domain == "greenhouse.io" and (board := parse_qs(parts.query).get("for")):
            return f"https://boards.greenhouse.io/{board[0]}"
        if domain == "smartrecruiters.com":
            host = "careers.smartrecruiters.com"
        match = pattern.search(parts.path)
        return f"https://{host}{match.expand(page)}" if match else None
    # An employer's own site. Its careers section, or else its front page.
    path = re.match(r"^(/(?:.*?/)?(?:careers|jobs))/", parts.path, re.I)
    own_section = path and not re.match(r"(?:careers?|jobs?)\b", host)
    return f"https://{host}{path[1] if own_section else '/'}"


def page_key(page: str) -> str:
    """The same key for two addresses of one page."""
    return unquote(page).lower().removeprefix("https://").removeprefix("www.").rstrip("/")
