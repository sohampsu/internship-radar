"""Turn location text into places on a map, without ever guessing.

City coordinates come from GeoNames. Names it lacks are fixed in
reference/location_fixes.csv. Anything still unknown is reported, not approximated.
"""

from __future__ import annotations

import csv
import math
import re
import unicodedata
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path

import geonamescache

from pipeline.clean import slug, squash
from pipeline.models import Place, Precision

REFERENCE = Path(__file__).parent.parent / "reference"

US_STATES = {
    "AL": "Alabama",
    "AK": "Alaska",
    "AZ": "Arizona",
    "AR": "Arkansas",
    "CA": "California",
    "CO": "Colorado",
    "CT": "Connecticut",
    "DE": "Delaware",
    "DC": "District of Columbia",
    "FL": "Florida",
    "GA": "Georgia",
    "HI": "Hawaii",
    "ID": "Idaho",
    "IL": "Illinois",
    "IN": "Indiana",
    "IA": "Iowa",
    "KS": "Kansas",
    "KY": "Kentucky",
    "LA": "Louisiana",
    "ME": "Maine",
    "MD": "Maryland",
    "MA": "Massachusetts",
    "MI": "Michigan",
    "MN": "Minnesota",
    "MS": "Mississippi",
    "MO": "Missouri",
    "MT": "Montana",
    "NE": "Nebraska",
    "NV": "Nevada",
    "NH": "New Hampshire",
    "NJ": "New Jersey",
    "NM": "New Mexico",
    "NY": "New York",
    "NC": "North Carolina",
    "ND": "North Dakota",
    "OH": "Ohio",
    "OK": "Oklahoma",
    "OR": "Oregon",
    "PA": "Pennsylvania",
    "PR": "Puerto Rico",
    "RI": "Rhode Island",
    "SC": "South Carolina",
    "SD": "South Dakota",
    "TN": "Tennessee",
    "TX": "Texas",
    "UT": "Utah",
    "VT": "Vermont",
    "VA": "Virginia",
    "WA": "Washington",
    "WV": "West Virginia",
    "WI": "Wisconsin",
    "WY": "Wyoming",
}
STATE_CODES = {name.lower(): code for code, name in US_STATES.items()}
_ANY_STATE = "|".join(sorted([*US_STATES, *US_STATES.values()], key=len, reverse=True))
# "Cranberry Township, Butler County, Pennsylvania" names the town first.
_CITY_AND_STATE = re.compile(
    rf"([A-Z][\w.'’ -]*?)(?:, [A-Z][\w.'’ -]* County)?,\s*({_ANY_STATE})\b(?! City)"
    r"|(New York City)\b"
)

# GeoNames numbers Canadian provinces instead of using their postal codes.
CANADA = {
    "AB": "01",
    "BC": "02",
    "MB": "03",
    "NB": "04",
    "NL": "05",
    "NS": "07",
    "ON": "08",
    "PE": "09",
    "QC": "10",
    "SK": "11",
    "YT": "12",
    "NT": "13",
    "NU": "14",
}
PROVINCES = {
    "alberta": "AB",
    "british columbia": "BC",
    "manitoba": "MB",
    "new brunswick": "NB",
    "nova scotia": "NS",
    "ontario": "ON",
    "quebec": "QC",
    "saskatchewan": "SK",
}
US_NAMES = {"us", "usa", "united states", "united states of america"}
COUNTRY_NAMES = {
    "uk": "United Kingdom",
    "uae": "United Arab Emirates",
    "netherlands": "The Netherlands",
}


def miles_between(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Distance in a straight line."""
    a, b, c, d = map(math.radians, (lat1, lng1, lat2, lng2))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 7917.5 * math.asin(math.sqrt(h))


def fold(text: str) -> str:
    """Lowercase, drop accents and punctuation, and spell out common short forms."""
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    text = re.sub(r"[.'’]", "", text)
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    text = re.sub(r"^st ", "saint ", text)
    text = re.sub(r"^ft ", "fort ", text)
    return re.sub(r"^mt ", "mount ", text)


@dataclass(frozen=True)
class City:
    name: str
    lat: float
    lng: float
    population: int


# Company records often give a part of New York as the headquarters.
_NEW_YORK_PARTS = {
    "New York City", "Manhattan", "Midtown Manhattan", "Lower Manhattan", "Tribeca",
    "Battery Park City", "Financial District", "Hudson Yards", "Brooklyn",
}  # fmt: skip


class Gazetteer:
    """City lookups by name and region, largest city first when names repeat."""

    def __init__(self, reference: Path = REFERENCE):
        self.reference = reference

    @cached_property
    def _cities(self) -> dict[tuple[str, str, str], City]:
        table: dict[tuple[str, str, str], City] = {}
        cache = geonamescache.GeonamesCache(min_city_population=500)
        for row in cache.get_cities().values():
            city = City(row["name"], row["latitude"], row["longitude"], row["population"])
            for region in (row["admin1code"], ""):
                key = (row["countrycode"], region, fold(row["name"]))
                if key not in table or table[key].population < city.population:
                    table[key] = city
        return table

    @cached_property
    def _zip_places(self) -> dict[tuple[str, str], City]:
        """Post office names, which cover places too small to be in the city table."""
        points: dict[tuple[str, str], list[tuple[str, float, float]]] = {}
        for _, name, state, lat, lng in self.zip_codes():
            points.setdefault((state, fold(name)), []).append((name, lat, lng))
        return {
            key: City(
                rows[0][0],
                round(sum(r[1] for r in rows) / len(rows), 5),
                round(sum(r[2] for r in rows) / len(rows), 5),
                0,
            )
            for key, rows in points.items()
        }

    def zip_codes(self) -> list[tuple[str, str, str, float, float]]:
        with (self.reference / "us_zip_codes.csv").open(encoding="utf-8", newline="") as f:
            return [
                (r["zip"], r["name"], r["state"], float(r["lat"]), float(r["lng"]))
                for r in csv.DictReader(f)
            ]

    @cached_property
    def _fixes(self) -> dict[str, tuple[str, bool]]:
        with (self.reference / "location_fixes.csv").open(encoding="utf-8", newline="") as f:
            return {
                r["label"].lower(): (r["use"], r["keep_label"] == "yes") for r in csv.DictReader(f)
            }

    @cached_property
    def _countries(self) -> dict[str, tuple[str, str]]:
        rows = geonamescache.GeonamesCache().get_countries().values()
        return {fold(r["name"]): (r["iso"], r["name"]) for r in rows}

    def us_city(self, name: str, state: str) -> City | None:
        key = fold(name)
        for form in (key, f"{key} city", re.sub(r" (township|city|county|borough)$", "", key)):
            if city := self._cities.get(("US", state, form)):
                return city
            if city := self._zip_places.get((state, form)):
                return city
        return None

    def nearest_us_city(self, name: str, lat: float, lng: float) -> str | None:
        """Give a city its state, using coordinates to tell apart cities that share a name."""
        if name.lower() in STATE_CODES:
            return None
        if name in _NEW_YORK_PARTS and abs(lat - 40.75) + abs(lng + 73.98) < 0.3:
            return "New York, NY"
        best = None
        for (country, region, key), city in self._cities.items():
            if country == "US" and region and key in (fold(name), f"{fold(name)} city"):
                off = abs(city.lat - lat) + abs(city.lng - lng)
                if off < 0.5 and (best is None or off < best[0]):
                    best = (off, f"{name}, {region}")
        return best[1] if best else None

    def us_city_in(self, text: str) -> str | None:
        """The first US city we know that a piece of text names, as "City, ST"."""
        for match in _CITY_AND_STATE.finditer(text.replace("D.C.", "DC")):
            if match[3]:
                return "New York, NY"
            name, state = re.sub(r"^St ", "St. ", squash(match[1])), match[2]
            code = state if state in US_STATES else STATE_CODES[state.lower()]
            if code == "NY" and name in _NEW_YORK_PARTS:
                return "New York, NY"
            if not name.endswith(" County") and self.us_city(name, code):
                return f"{name}, {code}"
        return None

    def us_places(self) -> list[tuple[str, str, float, float, int]]:
        """Every US city and post office name, for the app's starting point search."""
        places: dict[tuple[str, str], tuple[str, str, float, float, int]] = {}
        for (country, region, key), city in self._cities.items():
            if country == "US" and region in US_STATES:
                places[(region, key)] = (city.name, region, city.lat, city.lng, city.population)
        for (state, key), city in self._zip_places.items():
            if state in US_STATES:
                places.setdefault((state, key), (city.name, state, city.lat, city.lng, 0))
        return sorted(places.values(), key=lambda p: (-p[4], p[0], p[1]))

    def is_us_city(self, label: str) -> bool:
        """True when a label names a US city, whether or not we have coordinates for it."""
        label = squash(label)
        if fix := self._fixes.get(label.lower()):
            label = fix[0]
        parts = [p.strip() for p in label.split(",") if p.strip()]
        if len(parts) > 1 and parts[-1].lower() in US_NAMES:
            parts.pop()
        return len(parts) > 1 and (parts[-1] in US_STATES or parts[-1].lower() in STATE_CODES)

    def find(self, label: str) -> list[Place]:
        """Return the place or places a location label names. Empty means unknown."""
        label = squash(label)
        if fix := self._fixes.get(label.lower()):
            use, keep_label = fix
            found = self.find(use)
            if keep_label:
                return [p.model_copy(update={"id": slug(label), "label": label}) for p in found]
            return found
        if match := re.match(r"^remote(?:\s*(?:in|[-,(–]+)\s*(.+?)\)?)?$", label, re.I):
            return [self._remote(match[1])]

        parts = [p.strip() for p in label.split(",") if p.strip()]
        if not parts:
            return []
        if parts[-1].lower() in US_NAMES and len(parts) > 1:
            parts.pop()
        last = parts[-1]
        state = last if last in US_STATES else STATE_CODES.get(last.lower())

        if len(parts) == 1:
            if last.lower() in US_NAMES:
                return [
                    Place(id="us", label="United States", country="US", precision=Precision.COUNTRY)
                ]
            if state:
                return [
                    Place(
                        id=f"us-{state.lower()}",
                        label=US_STATES[state],
                        region=state,
                        country="US",
                        precision=Precision.REGION,
                    )
                ]
            return self._country_only(last)
        if state:
            # "Arlington County, Arlington, VA" and "University Park, State College, PA"
            # name a part of a town first and the town second. Try both.
            for name in parts[:-1]:
                if city := self.us_city(name, state):
                    return [self._city(city, name, state, "US", state)]
            return []
        return self._abroad(parts)

    def _remote(self, where: str | None) -> Place:
        name = squash(where or "")
        if not name or name.lower() in US_NAMES:
            return Place(
                id="remote-us", label="Remote in the US", country="US", precision=Precision.REMOTE
            )
        found = self._country(name)
        return Place(
            id=f"remote-{slug(name)}",
            label=f"Remote in {name}",
            country=found[0] if found else None,
            precision=Precision.REMOTE,
        )

    def _country(self, name: str) -> tuple[str, str] | None:
        return self._countries.get(fold(COUNTRY_NAMES.get(name.lower(), name)))

    def _country_only(self, name: str) -> list[Place]:
        if not (found := self._country(name)):
            return []
        return [Place(id=slug(name), label=found[1], country=found[0], precision=Precision.COUNTRY)]

    def _abroad(self, parts: list[str]) -> list[Place]:
        if not (found := self._country(parts[-1])):
            return []
        iso, _ = found
        region, names = "", parts[:-1]
        if iso == "CA" and names:
            code = names[-1] if names[-1] in CANADA else PROVINCES.get(names[-1].lower())
            if code:
                region, names = code, names[:-1]
                if not names:
                    return [
                        Place(
                            id=f"ca-{code.lower()}",
                            label=f"{parts[0]}, Canada",
                            region=code,
                            country="CA",
                            precision=Precision.REGION,
                        )
                    ]
        lookup = CANADA.get(region, "")
        for name in names:
            if city := self._cities.get((iso, lookup, fold(name))):
                short = "UK" if iso == "GB" else found[1]
                return [self._city(city, name, region or short, iso, region or None)]
        # The country is known but the city isn't in the table, so there is no pin.
        label = ", ".join(parts)
        return [
            Place(
                id=slug(label),
                label=label,
                city=parts[0],
                country=iso,
                region=region or None,
                precision=Precision.COUNTRY,
            )
        ]

    @staticmethod
    def _city(city: City, name: str, suffix: str, country: str, region: str | None) -> Place:
        label = f"{name}, {suffix}"
        return Place(
            id=slug(label),
            label=label,
            city=name,
            region=region,
            country=country,
            lat=round(city.lat, 4),
            lng=round(city.lng, 4),
            precision=Precision.CITY,
        )
