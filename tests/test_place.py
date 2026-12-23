import pytest

from pipeline.models import Precision
from pipeline.place import Gazetteer


@pytest.fixture(scope="module")
def gazetteer():
    return Gazetteer()


@pytest.mark.parametrize(
    ("label", "shown", "lat", "lng"),
    [
        ("NYC", "New York, NY", 40.75, -73.99),
        ("SF", "San Francisco, CA", 37.77, -122.42),
        ("Glen Mills, PA", "Glen Mills, PA", 39.90, -75.50),
        ("St Paul, MN", "St Paul, MN", 44.95, -93.09),
        ("Basking Ridge, Bernards, NJ", "Basking Ridge, NJ", 40.68, -74.55),
        ("Playa Vista, LA", "Playa Vista, CA", 33.97, -118.43),
        ("Malta, NY", "Malta, NY", 43.0, -73.85),
        ("Toronto, ON, Canada", "Toronto, ON", 43.70, -79.40),
        ("Cambridge, UK", "Cambridge, UK", 52.20, 0.12),
        ("Québec City, QC, Canada", "Québec, QC", 46.81, -71.21),
    ],
)
def test_cities_get_the_right_point(gazetteer, label, shown, lat, lng):
    [place] = gazetteer.find(label)
    assert place.label == shown
    assert place.precision is Precision.CITY
    assert place.lat == pytest.approx(lat, abs=0.06)
    assert place.lng == pytest.approx(lng, abs=0.06)


@pytest.mark.parametrize(
    ("label", "shown", "precision"),
    [
        ("Remote in USA", "Remote in the US", Precision.REMOTE),
        ("Remote in Canada", "Remote in Canada", Precision.REMOTE),
        ("United States", "United States", Precision.COUNTRY),
        ("North Carolina", "North Carolina", Precision.REGION),
        ("Ontario, Canada", "Ontario, Canada", Precision.REGION),
        ("Singapore", "Singapore", Precision.COUNTRY),
    ],
)
def test_vague_places_never_get_a_pin(gazetteer, label, shown, precision):
    [place] = gazetteer.find(label)
    assert (place.label, place.precision) == (shown, precision)
    assert place.lat is None and place.lng is None


def test_unknown_names_are_reported_not_guessed(gazetteer):
    assert gazetteer.find("Nowhereville, PA") == []
    assert gazetteer.is_us_city("Nowhereville, PA")
    assert not gazetteer.is_us_city("Pennsylvania")


def test_the_two_city_sources_agree(gazetteer):
    """A wrong match would put the same name in two places far apart."""
    for name, state in [
        ("Malvern", "PA"),
        ("Wilmington", "DE"),
        ("Camden", "NJ"),
        ("King of Prussia", "PA"),
        ("Springfield", "MA"),
        ("Portland", "ME"),
    ]:
        city = gazetteer._cities.get(("US", state, name.lower()))
        post_office = gazetteer._zip_places[(state, name.lower())]
        if city:
            assert abs(city.lat - post_office.lat) < 0.15
            assert abs(city.lng - post_office.lng) < 0.15


def test_every_us_starting_point_is_in_a_real_state(gazetteer):
    towns = gazetteer.us_places()
    assert len(towns) > 30_000
    assert ("Glen Mills", "PA") in {(name, state) for name, state, *_ in towns}


def test_a_headquarters_in_part_of_new_york_is_new_york():
    assert Gazetteer().nearest_us_city("Tribeca", 40.718, -74.008) == "New York, NY"
    assert Gazetteer().nearest_us_city("Manhattan", 39.18, -96.57) == "Manhattan, KS"
    assert Gazetteer().nearest_us_city("Maryland", 39.0, -76.7) is None
