# Internship Radar

Tech internships for Summer 2027 around any US town you pick. Every opening shows how far away it is
and how big the company is, and a private tracker keeps up with what you've applied to.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/explore-dark.jpg">
  <img src="docs/explore.jpg" alt="A list of openings, nearest first, beside a map with a 30-mile ring around the starting town.">
</picture>

## What it does

**Find openings near you**

- Pick a starting town and drag the ring on the map to change the distance.
- Filter by role, company size, work mode, date posted and degree.
- Save a search and see how many openings are new since you last looked.
- Follow a company, or hide a company, an opening or a word.
- See who listed here last season and hasn't yet, with the date they did, and set a reminder to look.
- Get links to nearby employers whose openings can't be read automatically.

<img src="docs/expected.jpg" alt="An employer that hasn't opened yet, with the date it listed last season, the roles it had, and a button to set a reminder.">

**Track applications**

- Bring in a spreadsheet you already keep. The app says what it made of every row first.
- Add a save button to your browser. Press it on a job's page anywhere, and the job opens in the
  tracker with the company, role and place filled in for you to check.
- See what's due, with a reminder to follow up when an employer goes quiet.
- Work from a board, a table or a map, and see which kinds of company answer.
- Save interview dates to your calendar, and save a full copy of everything.

<img src="docs/tracker.jpg" alt="The tracker's board, with made-up applications in columns from Saved to Closed.">

It works on a phone, with a keyboard alone, and in light or dark.

## Your applications stay with you

There is no account and no server. The tracker saves to your browser, and the app only downloads its
own files and map pictures. A [test](web/tests/tracker.spec.ts) checks every request the page makes
for that.

The save button works the same way. It reads the page you press it on and hands what it found to the
app after the `#` in the address, which browsers never send to a server. On LinkedIn, Handshake,
Indeed, Glassdoor and ZipRecruiter it takes the page's address and title and nothing else.

Keeping everything in the browser also means that clearing its data clears the tracker. Use **Import
and export**, then **Save a full copy**, now and then.

## Run it yourself

You need Python 3.11 or newer and Node 22.12 or newer.

```sh
python -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
python -m pipeline build --boards   # today's openings, in about two minutes

cd web
npm ci
npm run dev
```

`python -m pipeline build --frozen` builds from the December 22, 2026 list instead, which is what the
tests use.

## How it works

1. Read the main list, then the hiring boards of the employers on it.
2. Clean the links and merge repeats, keeping a reason for every row that isn't shown.
3. Put each town on the map, label the role, and add the company's size.
4. Compare it with last season, town by town, to find who hasn't opened yet.
5. Check the result, then write it to `web/public/data/`.

`pipeline/` does this in Python once a day. `web/` is a React app with no backend, so the whole site
is plain files.

The [daily update](.github/workflows/daily.yml) runs at 10:17 UTC, which is 5:17 a.m. Eastern in
winter. If the main list can't be read, or openings fall by more than 40% overnight, nothing is
published. The last good version stays up, and says how old it is.

## Put it online

1. In the repository's settings, open **Pages** and set the source to **GitHub Actions**.
2. In the **Actions** tab, run **Daily update**.

The save button opens whichever copy of the app it was made in, so add it to your browser from the
online one.

Until step 1 is done the update builds the site but publishes nothing. GitHub pauses scheduled runs in
a public repository after 60 days without activity. The Actions tab has a button to resume them.

## Fix a mistake in the data

| What's wrong | Where to fix it |
| --- | --- |
| Role type | [`role_words.toml`](reference/role_words.toml) |
| Company size, headquarters or industry | [`company_fixes.csv`](reference/company_fixes.csv) |
| Facts from a different company with the same name | [`company_pins.csv`](reference/company_pins.csv) |
| Place not on the map | [`location_fixes.csv`](reference/location_fixes.csv) |
| Nearby employer missing | [`local_employers.csv`](reference/local_employers.csv) |

[reference/README.md](reference/README.md) explains the columns.

## What it doesn't know

- **Exact addresses.** Postings name a town, so distances are straight lines to the middle of it.
- **Every company's size.** On December 22, 2026, 43% of the companies had a figure from a source
  worth trusting. They had 61% of the openings. The rest say "size unknown".
- **Every role type.** Roles are worked out from the words in a title. In two samples of 100 titles
  each, at least 95 came out right.
- **Every season.** About three openings in ten never name one. They're listed when they went up after
  August 1 and nothing in the title points to another time of year. Each one says so, and a filter
  leaves them out.
- **When an employer will open.** Last season's dates are only a guide. On December 22, 2026, 57% of
  the employers that had listed in a town by that day a year earlier had listed near it again. The
  main list keeps eight months of openings, so last season starts at August 30, 2025.
- **LinkedIn, Indeed or ZipRecruiter.** Their terms don't allow reading them automatically, so it
  doesn't.

## Sources

| Source | Used for | Terms |
| --- | --- | --- |
| [Summer 2027 Tech Internships](https://github.com/SimplifyJobs/Summer2027-Internships) by Simplify and Pitt CSC | Most openings | No license stated. Ask its maintainers before you put a copy online. |
| [Greenhouse](https://developers.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api) and [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) job boards | More openings, work mode, pay, and what has closed | Public feeds that employers publish |
| [Wikidata](https://www.wikidata.org/) and [Wikipedia](https://en.wikipedia.org/) | Company size, headquarters, industry | CC0, and CC BY-SA 4.0. Each company links to its page. |
| [GeoNames](https://www.geonames.org/) | Towns and ZIP codes | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap](https://www.openstreetmap.org/copyright) | The map | Credited on the map |
| [US Atlas](https://github.com/topojson/us-atlas), from the US Census Bureau | The simpler map shown when the main one can't load | ISC, public domain data |
| [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) | The typeface | SIL Open Font License |

## Tests

```sh
pytest                      # the pipeline
cd web
npm run check && npm test   # types, style and logic
npx playwright install chromium
npm run e2e                 # the app in a real browser, on a desktop and a phone
```
