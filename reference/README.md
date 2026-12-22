# Reference data

| File | What it is | Where it comes from |
| --- | --- | --- |
| `us_zip_codes.csv` | Every US ZIP code with its post office name and coordinates | [GeoNames](https://www.geonames.org/) postal codes, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `location_fixes.csv` | Location names the sources write in a way no city table has | Kept by hand, with a reason for each |
| `role_words.toml` | The words that decide each role type | Kept by hand |

City coordinates also come from GeoNames, through the `geonamescache` package.

`keep_label` in `location_fixes.csv` is "yes" when the original name should still be shown, such as a
township that shares a neighboring town's post office.
