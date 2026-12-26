"""Record types shared by every pipeline step.

A raw posting is what a source gives us. A posting is what the app shows. One posting can
stand for several raw rows, so nothing is lost when repeats are merged.
"""

from __future__ import annotations

from datetime import date
from enum import StrEnum

from pydantic import BaseModel, Field


class Role(StrEnum):
    SOFTWARE = "software"
    AI_DATA = "ai_data"
    HARDWARE = "hardware"
    PRODUCT = "product"
    QUANT = "quant"
    OTHER = "other"


class WorkMode(StrEnum):
    ONSITE = "onsite"
    HYBRID = "hybrid"
    REMOTE = "remote"


class Precision(StrEnum):
    """How exactly a place is known. The map only draws a sharp pin for ADDRESS."""

    ADDRESS = "address"
    CITY = "city"
    REGION = "region"
    COUNTRY = "country"
    REMOTE = "remote"


class RawPosting(BaseModel):
    """One row from one source, before any cleaning."""

    source: str
    company: str
    title: str
    url: str
    locations: list[str] = Field(default_factory=list)
    degrees: list[str] = Field(default_factory=list)
    terms: list[str] = Field(default_factory=list)
    category: str | None = None
    posted_at: int = 0
    updated_at: int = 0
    is_open: bool = True
    work_mode: WorkMode | None = None
    pay: str | None = None


class Place(BaseModel):
    id: str
    label: str
    city: str | None = None
    region: str | None = None
    country: str | None = None
    lat: float | None = None
    lng: float | None = None
    precision: Precision


class Posting(BaseModel):
    """One card in the app. `keys` holds the employer job ID of every raw row it covers."""

    id: str
    title: str
    company_id: str
    place_ids: list[str]
    roles: list[Role]
    degrees: list[str]
    posted_at: int
    links: list[str]
    keys: list[str]
    sources: list[str]
    work_mode: WorkMode | None = None
    pay: str | None = None
    names_season: bool = True
    """False when we only assume Summer 2027, from the date it was posted."""


class Company(BaseModel):
    id: str
    name: str
    size_range: str | None = None
    employees: int | None = None
    employees_as_of: str | None = None
    hq: str | None = None
    industry: str | None = None
    founded: int | None = None
    website: str | None = None
    size_source: str | None = None
    size_source_url: str | None = None


class PastOpening(BaseModel):
    """An internship from last season, with the towns its employer hasn't come back to yet."""

    company_id: str
    title: str
    place_ids: list[str]
    roles: list[Role]
    listed_on: date


class Dropped(BaseModel):
    """Why a raw row did not become its own card. Every row not shown has one of these."""

    source: str
    company: str
    title: str
    url: str
    reason: str
    merged_into: str | None = None
