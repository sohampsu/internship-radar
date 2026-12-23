import csv
import json
from pathlib import Path

import pytest

from pipeline.label import degrees_for, roles_for
from pipeline.models import Role

FIXTURES = Path(__file__).parent / "fixtures"
LABELS = list(csv.DictReader((FIXTURES / "role_labels.csv").open(encoding="utf-8")))


@pytest.mark.parametrize("sample", ["first", "second"])
def test_at_least_95_of_100_titles_get_the_right_role(sample):
    """Two random samples, labeled by reading each title before the rules were run on it."""
    rows = [r for r in LABELS if r["sample"] == sample]
    assert len(rows) == 100
    wrong = [
        r["title"] for r in rows if roles_for(r["title"], r["category"])[0].value != r["label"]
    ]
    assert len(wrong) <= 5, wrong


@pytest.mark.parametrize(
    ("title", "category", "roles"),
    [
        ("Safety Intern", "AI/ML/Data", [Role.OTHER]),
        ("GIS Intern Co-op - GIS", "AI/ML/Data", [Role.OTHER]),
        ("Software Engineer Intern - Machine Learning", "Software", [Role.SOFTWARE, Role.AI_DATA]),
        ("Embedded Software Engineer Intern", "Hardware", [Role.SOFTWARE, Role.HARDWARE]),
        ("Quantitative Developer Intern", "Quant", [Role.QUANT, Role.SOFTWARE]),
        ("Quantum Computing Research Associate Intern", "AI/ML/Data", [Role.OTHER]),
        ("AI Product Manager Intern", "Product", [Role.PRODUCT, Role.AI_DATA]),
        ("Data Center Operations Intern", "Hardware", [Role.HARDWARE]),
        ("Radio Frequency Front End Modules Co-op", "Hardware", [Role.HARDWARE]),
        ("Technology Intern", "Software", [Role.SOFTWARE]),
        ("Intern", "AI/ML/Data", [Role.AI_DATA]),
    ],
)
def test_roles(title, category, roles):
    assert roles_for(title, category) == roles


@pytest.mark.parametrize(
    ("title", "listed", "degrees"),
    [
        ("Research Intern - PhD", ["Bachelor's", "PhD"], ["PhD"]),
        ("Product Management MBA Intern", [], ["MBA"]),
        ("Software Engineer Intern", ["Master's", "Bachelor's"], ["Bachelor's", "Master's"]),
        ("Digital IC Design Intern Co-op - BS/MS", [], ["Bachelor's", "Master's"]),
        ("Data Science Intern", [], []),
    ],
)
def test_degrees(title, listed, degrees):
    assert degrees_for(title, listed) == degrees


def test_the_examples_shared_with_the_app():
    examples = json.loads((FIXTURES / "role_examples.json").read_text(encoding="utf-8"))
    assert len(examples) >= 50
    for title, role in examples:
        assert roles_for(title, None)[0] == role, title
