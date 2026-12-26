# Reference data

Files kept by hand win over anything looked up. After a change, run `pytest`, which checks that each
file still makes sense.

| File | What it is | Kept |
| --- | --- | --- |
| `role_words.toml` | The words that decide each role type | by hand |
| `company_fixes.csv` | Corrections to a company's facts, with a reason for each | by hand |
| `company_pins.csv` | Which Wikidata record a company is, where the search picks the wrong one | by hand |
| `industry_names.csv` | Everyday words for Wikidata's industry labels | by hand |
| `location_fixes.csv` | Place names that no city table has | by hand |
| `local_employers.csv` | Nearby employers that the main list leaves out | by hand |
| `company_sizes.csv` | Headcount, headquarters and industry for each company | by `python -m pipeline sizes` |
| `us_zip_codes.csv` | Every US ZIP code with its post office name and coordinates | from GeoNames |

## Company facts

`company_sizes.csv` is written by the **Company sizes** workflow, which looks companies up and saves
the result to the `company-sizes` branch. It can add the ones that are missing, redo the pinned ones,
or start over with all of them. Read the changes there before merging them. Between those runs, the
daily update looks up a few hundred missing companies at a time, and only believes a match when the
company's own website agrees.

The headcount is the newest one on Wikipedia or Wikidata. One that is more than four years old is
left out unless the company is very large. "500+" is stored as 501, so that it lands in the 501 to
1,000 range. Headquarters come from Wikipedia first, because Wikidata often still has the old address
after a company moves.

In `company_fixes.csv`, an empty cell leaves the looked-up value alone and a dash clears it.
`size_range` is one of 1-10, 11-50, 51-200, 201-500, 501-1000, 1001-5000, 5001-10000 or 10001+.

In `company_pins.csv`, `wikidata` is the record's number, "none" when no record is the right company,
or the company's fuller name when a search for the short one finds somebody else.

In `industry_names.csv`, a dash hides a label that says little about the company.

## Places

`keep_label` in `location_fixes.csv` is "yes" when the original name should still be shown, such as a
township that shares a neighboring town's post office.

## Nearby employers

`local_employers.csv` holds employers one at a time, after checking what each site allows. With a
`system` (greenhouse, lever or ashby) and a `board` name, their internships are read every day.
Without them, the app links to `hiring_page` when the employer is inside the ring.

## Credits

- Towns, ZIP codes and coordinates: [GeoNames](https://www.geonames.org/),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). City coordinates come through the
  `geonamescache` package.
- Company facts: [Wikidata](https://www.wikidata.org/), CC0, and
  [Wikipedia](https://en.wikipedia.org/), CC BY-SA 4.0. Each row links to its page.
