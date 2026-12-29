# Open-Source-Watch

Open-source intelligence monitor for eight conflict and shipping regions. The default
view is a full-width theater map with an analytics drawer beside it: deduplicated
events, reports and Telegram, sensors, disruption signals, energy and trade context,
and source health. A strip above the map shows each priority intelligence question
with its worst indicator status; a timeline below filters the map and the event list
to 24 hours, 72 hours, 7 days or one day. Shipping corridors and the stress test are
separate views in the same frame. A Rust
engine retains releases, compares complete shipping weeks against recent history,
records provider revisions and produces regional indicators. The front end is based on
[IRONSIGHT](https://github.com/NoblerWorks-HQ/IRONSIGHT) by Nobler Works.

[Dashboard](https://symonyeal.github.io/Open-Source-Watch/). The published site is a
snapshot. Check its timestamp before relying on it. No automatic refresh is configured here.
Local operation supports live feeds.

## Coverage

The regions are Iran/Israel, Russia/Ukraine, Red Sea, Strait of Hormuz, Taiwan Strait,
Black Sea, South Asia and Cuba/Caribbean (added 2026-12-29; sources and questions in
`regions/caribbean/region.toml`, adapted from IRONSIGHT under its MIT licence). Configuration on 2026-10-29 listed 351 sources and 24 priority
intelligence requirements. Energy, shipping, navigation and connectivity measurements
provide context alongside news and incident reports.

## Processing

### Storage

Each news item, Telegram post, air-raid alert, military aircraft position and satellite fire
detection is stored as an immutable raw report with its source and fetch time.
The 2026-10-25 audit used 49,782 raw reports, 42,502 observations and 6,898 merged events.
Processing translates each report, finds the place and time it describes, and
classifies what kind of event it reports, producing an *observation*. Because raw
reports are never changed, they can be reprocessed with the current method.
Derivation also depends on configuration, geography, labels, code and translation
outcomes; raw reports alone do not reproduce an earlier interpretation.

The published dashboard accepts seven recorded route families and eight map/sensor
route families. Required responses must pass their shape contract and reconcile with
the published file hashes. Recorded engine views must name the same generation;
upstream-shaped map and sensor responses carry their own collection times and are
not claimed to share that generation. A failed extraction stops publication.
The recording proxy serves upstream-compatible map and sensor feeds. In the
2026-10-21 route test, the engine handled all 106 requests: 103 returned HTTP 200 and
three returned HTTP 502 from failed upstream feeds.

Storage uses immutable Parquet files and one generation manifest. Related writes
publish together, requests pin their reads, and an OS lock rejects a second writer.
Previous generations and transformation inputs are retained. See
[integrity and recovery](docs/ENGINE-INTEGRITY.md) for the guarantees and limits.

### Place

Places come from GeoNames. For Russia/Ukraine the gazetteer holds every Ukrainian and
Russian village in the region, with its oblast and raion, so each report and event
carries both; a report that names only an oblast ("Kharkiv region") is placed at the
oblast, not the city. On the region's 5,018 classified stored reports, the share
with a known oblast rose from none to 62 %, and the share with no location fell from
32 % to 21 %. In a reviewed sample of 100 changed placements, 89 were right, 7 wrong
and 4 were roundups of several places. A town with a site word ("Kstovo refinery",
"airfield near Millerovo") is placed at the site, from OpenStreetMap
(`regions/sites.tsv`, refreshed monthly by the Sites workflow): 2.7 % of the classified
reports, 90 of 100 reviewed right. Other regions use towns of 15,000 people or more.

### What happened

For Russia/Ukraine each report also carries, by keyword rules, the ACLED sub-event type,
the weapons (drone, missile and its type, glide bomb, artillery), the target class
(energy, military, infrastructure, civilian), people killed and injured, and who acted on
whom. A statement filed as a strike ("Zelensky: 2 ways to halt strikes") is set aside
as a plain report. On a fresh labelled sample the filter set aside 28 of 50 statements
and 4 of 163 real incidents; each field's precision and recall are in
[validation](docs/VALIDATION.md), and the labels in `docs/labels/`.

### Source reliability and report credibility

Every source carries an Admiralty reliability grade (A, completely reliable, to F,
cannot be judged). A report's credibility (1, confirmed, to 6, cannot be judged) is computed
from how many *independent* reliable sources say the same thing. Channels with the same
owner count once; Google News items are credited to the outlet that wrote
them, not to Google. A report contradicted by a silent warning system scores 5,
improbable.

### Event fusion

Reports of the same kind of event within two hours and 25 km of each other are merged
into one event, using ACLED's conflict taxonomy. Country-level locations do not link
otherwise unrelated incidents. For Russia/Ukraine, news and Telegram reports that name
the same oblast and share most of their words are also one incident, if it spans at
most a day: reports of one night's strike run on into the next day. On the judged
history to 2026-11-03 this cut the unusual-activity flags from 64 to 39 and kept 11 of
the 13 real ones. Rerun on 2026-11-07 with the current engine and data
(`osw backtest russia-ukraine 2026-10-14 2026-11-03 --step 6 --healthy`), it gives 38
flags and keeps 10 of the 13; `engine/tests/unusual_flags.rs` (ignored) checks this on a rebuilt store. In the 2026-10-25 audit, Rust linkage took 0.06 seconds
against 0.54 for the NumPy implementation, and 0.58 against 4.8 at nine times the history.
Tests compare the result against a brute-force check of every pair. On 360 labelled test pairs (2026-11-10) fusion scores precision 0.754, recall 0.737 and F1 0.745; graph methods tried against it gained at most 2.5 points and were not adopted ([validation](docs/VALIDATION.md)).

### Indicators and reports

Each region's configuration lists sources, grades and questions, such as whether a direct
missile or drone exchange between Iran and Israel is under way. Each question has
indicators with time windows and thresholds, shown in the header strip. A source that
fails is reported as a gap: a failed
feed makes its indicator *no data*, not *inactive*. An alert or drone-track count
needs its warning feed itself: news reporting no alert does not show that none sounded.
A source configured for twelve-hour collection counts as current for three of its periods. Competing explanations are ranked by
how much evidence contradicts each one (analysis of competing hypotheses), and each
region gets a written daily summary (INTSUM) and six-hourly situation report (SITREP).
Where reports are placed to oblasts (Russia/Ukraine), the INTSUM tables each oblast's
events, and each oblast an indicator flags has an INTSUM of its own, opened from the
header strip.

## Validation

- The starting keyword rules were scored on 200 labelled
  observations: 54 % correct. A trained text classifier reached 68 % under
  cross-validation and replaced them; rare event types remain weak for both. On a
  random sample of a later week, 70 % of stored kinds were right, but only 13 of 27
  violent incidents were found as violent. 12 % of stored texts were never translated,
  because the free endpoint refused them; they are retried weekly.
- 1,206 of 1,435 satellite fire detections in one day over
  Iran/Israel were gas flares and other permanent heat sources. A detection now counts
  only if its 0.1° cell was active on fewer than 3 of the 7 previous days, which cut one strike
  indicator from 228 events to 42.
- A rule meant to flag reports contradicted by silent sirens fired
  falsely on live data: the reports were published hours after the alert they
  described. The rule now uses the event time stated in the text, and that case is a
  permanent test.
- Ship traffic through each strait is counted only from observed gate crossings
  between positions at most 15 minutes apart, and undated ship positions inherited from
  IRONSIGHT were removed instead of being shown as current.

The dated evidence and checks are recorded in [Validation](docs/VALIDATION.md), with
method choices in [Decisions](docs/DECISIONS.md).

## Energy and trade

Select SOUTH ASIA for Bangladesh, India, Pakistan, Sri Lanka, Myanmar, Nepal, Bhutan
and Maldives. The ENERGY & TRADE view adds dated oil spot prices (US Energy
Information Administration, via FRED), vessel traffic at four chokepoints and nine South
Asian ports (IMF PortWatch), and each country's energy and fuel imports (World Bank):
17 series, each with its date, unit and collection status. South Asia indicators are
reporting counts with no alert thresholds, because none have been validated. Satellite
ship-detection research was assessed but is not used as observation
([Maritime methods](docs/MARITIME-METHODS.md)).

## Navigation and connectivity

The Disruption signals view displays four signal families for each
region ([method and limits](docs/SIGNALS.md)):

- Aircraft report how far their GPS position can be trusted.
  gpsjam.org counts, for each hexagonal cell and day, the aircraft that reported low
  accuracy; cells where 2 % to 10 % (medium) or more than 10 % (high) did are counted using gpsjam.org's
  own formula. On 2026-10-22 to 28 Iran/Israel had 95 to 141 such cells over 10 % a
  day and the Taiwan Strait none. Jamming is one cause, not the only one, so the
  dashboard says "low accuracy", not "jamming". A local engine also computes the cells
  from the aircraft it already tracks; its cell arithmetic
  reproduces all 47,482 of gpsjam.org's cell indices for one day.
- IODA (Georgia Tech) detects country-wide connectivity drops in
  routing, probing and telescope data; each outage becomes an event in the indicator
  board.
- Taiwan's defence ministry reports PLA aircraft sorties, ships, ADIZ entries and
  median-line crossings. The view shows about 90 days, beside each
  count's median over up to 30 preceding reports, with the actual field-specific
  sample size and date bounds. It is a party's claim and is shown as one.
- UCDP, the Uppsala conflict dataset, codes each
  lethal incident with its date and location precision. `engine validate` measures
  how many of them the engine found. Not measured yet: UCDP's newest monthly release
  ends before this project's data begins.

## Local corridor preview

Install the locked dependencies and run `python scripts/local-preview.py --refresh --serve`.
Refresh also downloads the [ArcGIS Hub export](https://hub.arcgis.com/api/download/v1/items/3da2b9ca97684916b75c4013f95d18ab/csv?layers=0)
of the same PortWatch layer into `data/portwatch/` and imports it as revised history. The live
PortWatch API shares a per-minute quota across all its users; when it is exhausted those polls
are recorded as `blocked`. `--portwatch path/to/daily.csv` imports a CSV you already have.
Use a dedicated OSW_DATA directory, initially empty. This command collects context
only. The monitor will lack other recorded feeds until collected separately.
Open [Shipping corridors](http://127.0.0.1:8093/?view=corridors&region=red-sea). It leads
with the crossings ranked by their change against a pre-crisis week (2023-10-01 by default).
[Stress test](http://127.0.0.1:8093/?view=stress&region=red-sea) compares waiting, diverting
via the Cape and a substitute supplier under editable, invented quantities. It is not a forecast.
The 12-hour target measures publication age. Refreshes are manual.

The engine rebuilds reports, then serves read-only. Staging requires one corridor response and
16 per region (129 for eight regions) plus
area reports, matching engine generations, valid structures and matching file hashes.
Map and sensor routes can still contact providers during staging.

On failure, inspect the staging manifest under `build/previews`. Run
`python scripts/local-preview.py --serve` to reopen the last accepted export.
To roll back, put a previous accepted folder name in `build/previews/current.txt`
and restart. Links to the retired views (`?view=context`, `signals`, `reports`) open the
matching drawer tab.
Retain raw files and manifests.

Compaction groups past partitions while preserving older generations for recovery.
Earlier storage benchmarks in [Validation](docs/VALIDATION.md) predate this commit
protocol; its performance has not been measured.

## Daily updates and weekly summaries

`python scripts/daily.py <gh-pages checkout>` collects every region, imports the PortWatch
Hub export (or the newest stored one when the Hub refuses), stages a preview, exports it for
Pages and publishes it. Windows Task Scheduler runs it once a day on the owner's machine
(`pythonw.exe`, so it relaunches itself without a window and logs to `data/logs/`); each run
appends a line to `data/daily-runs.jsonl`. It refuses to run while `src/`, `public/`,
`regions/` or `scripts/` have uncommitted changes, since the export is built from the working tree.

The live store is `data/live`. The first run of each ISO week (UTC) closes the past week:
- it condenses that week's daily previews into `data/weekly/<week>.json`, published as
  [Weekly summaries](https://symonyeal.github.io/Open-Source-Watch/weekly/): distinct stories,
  strike, conflict and Telegram reports per region, each PIR's status by day, source failures,
  the latest strike reports verbatim and the latest PortWatch crossings;
- it zips the week's store and previews into `data/archive/<week>.zip`, reads the zip back,
  and only then removes the originals, so raw reports are archived, not deleted;
- the new week starts with an empty store.

Windows that look back 48 to 72 hours read only the new week's store, so on Monday they hold
what that day's collection fetched (feeds still carry recent items). Crossing history comes
from the full Hub export each day and is unaffected.

## Publishing

`scripts/daily.py` builds the Pages export from the accepted preview: the front end without
`src/app/api`, the preview's `site/api` at `public/api`, `next build --webpack` with
`NEXT_PUBLIC_SNAPSHOT` set to the manifest's `fetched_at` and
`NEXT_PUBLIC_BASE_PATH=/Open-Source-Watch`, plus `.nojekyll` and the weekly pages. It commits
the export as the next commit of a `gh-pages` checkout, pushes it, waits for Pages to serve
the new manifest and compares every recorded file's SHA-256 with the export. Pages serves
`gh-pages` from `/` (legacy build). No GitHub Actions workflow is used. `--no-push` stops
after the export, in `build/pages-site`.

## Limits

Each item is a source's claim. A reliability grade does not establish its truth.
Collection gaps are recorded separately from periods with no reported activity.

## Local use

```powershell
cargo build --release --manifest-path engine/Cargo.toml
engine\target\release\osw serve                  # engine on http://127.0.0.1:8790
```

In a second PowerShell terminal:

```powershell
npm.cmd ci
$env:ENGINE_URL = 'http://127.0.0.1:8790'
npm.cmd run dev                                  # dashboard on http://localhost:3000
```

- Without `ENGINE_URL`, the incident feeds use their direct sources and the Energy &
  Trade view reports that its engine is unavailable.
- Set `AISSTREAM_KEY` (free at aisstream.io) before `osw serve` to count ship transits.
- To add a region, copy `regions/red-sea/region.toml`, edit it, and run
  `osw regions`.
- Data is written to `./data` (or `$OSW_DATA`). `osw collect --adapter
  context` collects only the oil, shipping and country series; no key is needed. A local
  engine polls oil and shipping every six hours and country indicators daily.
- Enable the pre-push gate once per clone: `git config core.hooksPath .githooks`.
- Tests: `python gate.py` runs lint, Node tests, the build, Rust tests under the fast `gate` profile and one LTO build of `osw`; `python gate.py --full` runs every Rust test under LTO.

## Project map

| Path | Contents |
| --- | --- |
| `engine/src/collect`, `engine/src/process` | collectors for each feed type and readers of what they store; translation, place, time and event type |
| `engine/src/fuse.rs` | merging reports into events |
| `engine/src/analyze.rs`, `engine/src/produce.rs` | indicators, competing hypotheses, INTSUM and SITREP |
| `engine/src/store.rs`, `engine/src/api.rs` | the Parquet store; the engine's web API |
| `regions/<id>/region.toml` | one file per region: sources, grades, questions, indicators |
| `src/` | IRONSIGHT's Next.js dashboard, with the engine seams |
| [Design](docs/specs/2026-10-20-open-source-watch-design.md), [Decisions](docs/DECISIONS.md), [Validation](docs/VALIDATION.md) | the plan, each choice with its evidence, each check |
| [Data context](docs/DATA-CONTEXT.md), [Sources](docs/SOURCES.md), [Review log](docs/REVIEW-LOG.md) | energy and trade sources and limits; source research |

## Upstream: IRONSIGHT

The dashboard is [IRONSIGHT](https://github.com/NoblerWorks-HQ/IRONSIGHT) by Nobler Works
(MIT); its feature list is in the upstream README. Its data sources and attribution
follow; the region files list every source this project adds, with its grade.

## Data sources

The intelligence monitor mounts the map and tracking panels. Market, crypto and
prediction-market panels remain in the source; economic context has its own view.
The upstream feeds use publicly accessible endpoints without API keys. The optional
AISSTREAM collection described above requires a key. Data belongs to its providers;
see [Credits & Attribution](#credits--attribution).

### APIs and feeds

| Service | Data | Provider | Cost |
|---------|------|----------|------|
| Yahoo Finance | Stocks, indices, commodities, oil futures | Yahoo | Free, no key |
| CoinGecko | Cryptocurrency prices (BTC, ETH, SOL, BNB) | CoinGecko | Free, no key |
| Polymarket | Prediction-market odds | Polymarket (Gamma API) | Free, no key |
| NASA FIRMS | Fire / thermal-anomaly satellite data | NASA | Free, no key |
| adsb.lol | Military aircraft ADS-B tracking | Community ADS-B network | Free, no key |
| Tzeva Adom | Israeli missile/rocket/drone alerts | Community mirror of Pikud HaOref | Free, no key |
| alerts.com.ua | Ukrainian oblast air-raid alerts (EN names) | alerts.com.ua | Free, no key |
| Neptun | Ukraine real-time drone/missile/KAB tracks | neptun.in.ua | Free, no key |
| Google News RSS | Keyword/location-scoped news aggregation | Google | Free, no key |
| Google Translate | Hebrew/Arabic/Farsi + Ukrainian/Russian translation | Google (unofficial) | Free, no key |
| Telegram | Public channel posts via embed scraping | Telegram | Free, no key |

### Map

| Layer | Provider | License |
|-------|----------|---------|
| Dark basemap tiles | [Esri](https://www.esri.com/) World Dark Gray Canvas (Esri, HERE, Garmin, © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors) | Esri attribution |
| Country border lines | [Natural Earth](https://www.naturalearthdata.com/) `ne_50m_admin_0_boundary_lines_land` | Public domain |
| Map engine | [Leaflet](https://leafletjs.com/) | BSD-2-Clause |

### News RSS feeds

<details>
<summary><strong>Iran / Israel theater</strong></summary>

BBC Middle East, New York Times Middle East, Al Jazeera, Reuters World, CNN Middle East, Fox News World, Wall Street Journal, Times of Israel, Jerusalem Post, Ynet News, N12 (Mako), Walla News, Haaretz, PressTV (Iran), The National (UAE/GCC), Drop Site News, Breaking Defense, Long War Journal, Military Times, War on the Rocks, CENTCOM, U.S. DoD, and conflict-scoped Google News searches.
</details>

<details>
<summary><strong>Russia / Ukraine theater</strong></summary>

BBC Europe, New York Times Europe, Al Jazeera, Reuters World, Fox News World, Wall Street Journal, Kyiv Independent, Ukrainska Pravda (EN), Kyiv Post, The New Voice of Ukraine (NV), Ukrinform, TASS, RT, The Moscow Times, Meduza (EN), Breaking Defense, Military Times, War on the Rocks, U.S. DoD, and war-scoped Google News searches.
</details>

### Telegram channels

Public channels only, scraped via Telegram's public embed endpoint. Channels are periodically activity-checked; the Russia/Ukraine set was last verified for recent activity in July 2026.

<details>
<summary><strong>Iran / Israel theater</strong></summary>

IDF Official, Rocket Alert, Alert Israel, Times of Israel, Abu Ali Express, OSINT Defender, Warfare Analysis, RN Intel, GeoPol Watch, ME Spectator (×2), Hamas-Israel War, PressTV, Iran International, Fars News, Tasnim News, Saberin (IRGC), DefaPress (Iran MOD), IRGC Official, Fotros Resistance, Quds News, Al-Saa EN, The Cradle, Drop Site News, France 24, WAM (UAE), Gulf News (UAE), Ali Bk, Al Jazeera, Bint Jbeil, Kian Meli (Iran).
</details>

<details>
<summary><strong>Russia / Ukraine theater</strong></summary>

**Ukrainian official / military:** UA General Staff, UA Air Force (kpszsu), Zelensky Official, Operatyvno ZSU, Ukraine NOW.

**Ukrainian outlets:** Kyiv Independent, Ukrainska Pravda, UNIAN, Suspilne, Trukha UA, NEXTA, Insider UA, LIGA-adjacent aggregators, BBC Ukraine, Radio Svoboda.

**Ukrainian journalists / independents:** Yuriy Butusov, Serhii Sternenko, Serhii Flash, Lachen, Anton Gerashchenko (EN), Tsaplienko, Motolko (Belarus).

**Russian state / war correspondents:** RIA Novosti, Russian MoD, Readovka, WarGonzo, RV Voenkor, Poddubny, Colonel Cassad, Grey Zone, Two Majors, Kots, Kotenok.

**Independent Russian journalists / outlets:** Meduza, Astra, Mediazona, Agentstvo, Holod, Maxim Katz.

**OSINT aggregators:** OSINT Defender, War Monitor, DeepState UA, Rybar.
</details>

### Polling intervals

| Feed | Interval |
|------|----------|
| Air-raid alerts (Pikud HaOref / alerts.com.ua) | 15 seconds |
| Drone / missile tracker (Neptun) | 20 seconds |
| Telegram channels | 60 seconds |
| Regional threat monitor | 60 seconds |
| News RSS | 90 seconds |
| Strikes | 2 minutes |
| Conflicts / Flights | 3 minutes |
| Naval | 5 minutes |
| Markets, Oil, Crypto & Polymarket | 10 minutes |
| Fires (NASA FIRMS) | 10 minutes |

## Credits & attribution

The feeds, datasets, headlines, alerts, tracks, tiles and posts belong to their providers.
This project claims no ownership of third-party data or software. Provider attribution follows:

- **News:** the news organizations and wire services listed above, via their public RSS feeds
- **Air-raid alerts:** [Pikud HaOref](https://www.oref.org.il/) via the community Tzeva Adom mirror; Ukrainian oblast alerts via [alerts.com.ua](https://alerts.com.ua/)
- **Drone / missile tracking:** [Neptun](https://neptun.in.ua/) (neptun.in.ua)
- **Aircraft:** [adsb.lol](https://www.adsb.lol) community ADS-B network
- **Satellite thermal:** [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/)
- **Markets / energy:** Yahoo Finance; **crypto:** [CoinGecko](https://www.coingecko.com/); **prediction markets:** [Polymarket](https://polymarket.com/)
- **Maps:** [Leaflet](https://leafletjs.com/), basemap by [Esri](https://www.esri.com/) with data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, borders from [Natural Earth](https://www.naturalearthdata.com/)
- **Translation:** Google Translate (unofficial endpoint)
- **Social OSINT:** public Telegram channels, owned by their respective operators

For upstream provider removal or attribution requests, [contact Nobler Works](https://noblerworks.com/).

## Terms and limitations

### Use

This project is provided for education and research. It is not intended for commercial
use, data resale or activity that violates applicable laws or third-party terms.

### Access and content

Data comes from publicly accessible endpoints. The project does not bypass paywalls or
authentication or reproduce copyrighted articles in full. It displays headlines, links
and public metadata; stored article and post text is limited to 280 characters.

### Unofficial endpoints

Yahoo Finance chart data, Google Translate, Telegram embeds, Google News RSS and some
community alert and tracking feeds use unofficial or undocumented endpoints. These endpoints:

- Are not officially supported APIs and may violate the respective provider's Terms of Service
- May stop working, change, or be blocked without notice
- Are used here solely for non-commercial educational demonstration
- Should be replaced with official APIs if you intend to use this project commercially or in production

### Content rights

Market data may carry additional redistribution restrictions from upstream licensors.
Provider ownership and attribution are listed [above](#credits--attribution).

### User responsibility

By using this software, you agree that:

- You are solely responsible for compliance with applicable laws and third-party terms in your jurisdiction.
- The authors and contributors are not liable for misuse, terms-of-service violations, legal claims or damages arising from use of the software.
- You will not use the software for commercial data redistribution, automated trading or purposes that violate providers' terms.
- The software is provided "as is", without warranty.

### ADS-B attribution

Military aircraft tracking data is provided by [adsb.lol](https://www.adsb.lol) under the [Open Database License (ODbL 1.0)](https://opendatacommons.org/licenses/odbl/1-0/).

### Map attribution

Basemap tiles © Esri, HERE, Garmin, map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Country boundary lines from [Natural Earth](https://www.naturalearthdata.com/) (public domain).

### Affiliation

This project is not affiliated with, endorsed by, or sponsored by any of the data providers, news organizations, governments, or military entities whose data it aggregates.

## License

[MIT](LICENSE)
