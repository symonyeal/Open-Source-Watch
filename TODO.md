# TODO

Working task list for **Open-Source-Watch** (fork of IRONSIGHT). Read this at the start of a work session and keep it current as work completes - check items off with a date, add follow-ups as they surface. Stale TODOs are worse than none. Security debt (if any) is tracked separately in `SECURITY-DEBT.md`.

---

## Open-Source-Watch phases

- [x] 2026-12-21 Add local corridor comparisons, ranked by change against a pre-crisis week. Keep reconstructed history separate from rolling observations. The South Asian urea import view was built, then removed to keep the scope lean.
- [ ] Review the [validation](docs/VALIDATION.md) before simulation or any commodity view.
- [x] 2026-12-21 Serve the 415-week corridor history once (`/api/corridors`, 108 KB); regional context files fell to 6–14 KB.
- [x] 2026-12-21 Rolling PortWatch poll: the provider's shared per-minute quota was exhausted by other users on every try; now recorded as `blocked`, and refresh imports the Hub CSV automatically.
- [x] 2026-12-21 Phase 3 model: `src/lib/stress.ts`, accounting tests in `tests/stress.test.mjs`.
- [x] 2026-12-21 Phase 3 UI: Stress test view with editable, labelled assumptions, weekly table and assumption export/load (`tests/scenario.test.mjs`).
- [x] 2026-12-21 Phase 3: low, central and high assumptions (booking share, disruption length, Cape days, reserve) with ranking changes.
- [x] 2026-12-21 Phase 3 integration checks: seven regions at 390 and 1,400 px, keyboard, overflow, render time (docs/VALIDATION.md).
- [x] 2026-12-21 Phase 4: Panama and Bosporus crossings; stress presets for the Red Sea, Panama drought and Black Sea grain with sourced values; reserve against a second supplier; warning when both rely on one crossing (model stress-2).
- [ ] Phase 4 not done: Asian container and manufacturing delays (no sourced capacity), air and rail for eligible goods, multi-stage input chains (explained, not modelled), private destination list.

- [x] 2026-11-06 Restore the intelligence monitor default, theater map and sensor panels; include their eight route families in accepted snapshots, preserving recorded-view generation checks.
- [x] 2026-11-05 Focused energy/trade, disruptions and supporting reports; complete-window comparisons, provider revisions and MND sample counts. Dataset generations, writer leases, required-data validation, runtime roots, bounded HTTP admission and strict snapshot acceptance; [scope and limits](docs/ENGINE-INTEGRITY.md), [checks](docs/VALIDATION.md).
- [ ] Define a reviewed archival policy for retained generations and input blobs; compaction deliberately retains recovery files.

- [x] 2026-10-24 Collection/indicator audit: region-scoped cadence, missing-evidence status, daily-source health, finite AIS JSON, summary confidence windows, feed request lifecycle and honest oil errors.
- [x] 2026-10-24 South Asia plus recorded EIA/FRED spot, IMF PortWatch and World Bank country context; [methods and limits](docs/DATA-CONTEXT.md).
- [x] 2026-10-24 Engine debugging audit: duplicate storage of still-listed items, failure isolation, event-time crash, stream gaps, deterministic deduplication, Windows table swap, Rust fusion kernel; [validation](docs/VALIDATION.md).
- [x] 2026-10-25 Removed the duplicate rows on the `data` branch (8da148da): 36,857 raw and 44,806 observation copies; the deduplicated views are unchanged.
- [x] 2026-11-03 South Asia classifier against a random reviewed sample (100): kinds 0.70 right, but 2 of 25 events stored with their kind; event thresholds stay uncalibrated ([validation](docs/VALIDATION.md)).
- [ ] Improve event recall on live text: of 27 violent incidents in a random week 13 were stored as violent (7 of the 14 misses untranslated); retrain on a larger, random-plus-stratified sample once translation holds.
- [x] 2026-10-24 South Asia reporting counts have no alert cutoffs; shipping smoothing follows the published World Bank centered seven-day method. Supplied satellite datasets and iMoonLab methods assessed in [Maritime methods](docs/MARITIME-METHODS.md).
- [ ] Compare PortWatch changes with independent port-authority reports before assigning disruption causes.
- [x] 2026-10-29 Signals: gpsjam.org GNSS cells and own ADS-B integrity snapshots (Rust H3 kernel), IODA outages (`internet_outage`), Taiwan MND daily reports (TW-1c), UCDP Candidate reference and `engine validate`; SIGNALS view and map GNSS layer; [method](docs/SIGNALS.md).
- [x] 2026-10-29 Raw reports are read through their adapters (`engine.collect.stored` and each adapter's reader); gpsjam.org days and UCDP versions skipped per region; derived tables and views unchanged on both stores ([validation](docs/VALIDATION.md)). An unstated MND count is no data; rebuild survives regions and IODA countries removed from the registry.
- [x] 2026-11-01 One Rust engine (`engine/`, binary `osw`) replaces the Python engine and the PyO3 kernel; 54 of 54 tables and views identical on the `data` branch copy, classifier solved to optimality, pytest suite ported to `engine/tests` ([validation](docs/VALIDATION.md)).
- [x] 2026-11-02 Russia/Ukraine places: every UA/RU village, oblast and raion; `admin1`/`admin2` on observations and events; 89 of 100 reviewed placements right ([decision](docs/DECISIONS.md), [validation](docs/VALIDATION.md)).
- [x] 2026-11-02 Russia/Ukraine sites: a town with a site word is a `site` location (`site` on observations and events); 2.7 % of classified reports, 90 of 100 reviewed right ([decision](docs/DECISIONS.md), [validation](docs/VALIDATION.md)).
- [ ] Measure the OpenStreetMap sites (`regions/sites.tsv`) once the Sites workflow has written it. 2026-11-03: Overpass timed out or refused (runs of 11-02 failed, the third hit 180 min); the script now resumes per tile, the job may run 350 min and reruns when the script changes.
- [x] 2026-11-02 Russia/Ukraine incident detail by rules: statement filter, sub-event, weapon, missile, target class, casualties, actors; [validation](docs/VALIDATION.md).
- [x] 2026-11-02 Per-oblast unusual indicator, RU-2 energy strikes by oblast, RU-5, `osw backtest`;
  64 flagged oblast-days judged, 13 supported; `data` rebuilt for the phase 2 fields ([validation](docs/VALIDATION.md)).
- [x] 2026-11-02 Area INTSUM and dashboard drill-down: Areas table, one INTSUM per flagged oblast ([decision](docs/DECISIONS.md)).
- [x] 2026-11-03 Incident linkage across a day (same oblast, word overlap ≥ 0.6, span ≤ 24 h, text reports only): flags 64 → 39, 11 of 13 supported kept, supported share 20 → 28 % ([validation](docs/VALIDATION.md)).
- [ ] Re-measure the unusual indicators after 28 days at full volume (2026-11-17).
- [x] 2026-11-03 First scheduled Collect and Pages runs on the Rust engine succeeded (11-02 14:57 and 11-03 00:39 UTC).
- [x] 2026-11-03 Published products: cron-aware source freshness, a read-only snapshot server, alert and drone counts need their own feed; the INTSUM assessed nothing before ([validation](docs/VALIDATION.md)).
- [ ] Check the next Pages run: INTSUM bottom lines assessed, board and INTSUM agree, news panels filled.
- [ ] Rebuild `data` after a Collect run lands (not during one): stored translations up to 533 characters predate the excerpt cut; also cut the long lines of `cache/translate.jsonl`.
- [ ] Check the first weekly `osw retranslate` (Mondays 03:43 UTC): 12 % of stored texts are untranslated; not measured here because Google refused this machine.
- [ ] Translation provider: the unofficial Google endpoint refuses at times (block page 2026-11-03); assess a keyless or free-key alternative.
- [ ] After the UCDP October 2026 Candidate release (the September file appeared 2026-10-20), run `osw validate` on the `data` branch and record the recall grid in Validation.
- [ ] Run a local engine for whole days, then compare its integrity cells with gpsjam.org's (agreement in the SIGNALS view). Possible on Windows since 2026-11-03 (TLS roots fixed).
- [x] 2026-11-03 gpsjam.org, IODA, Taiwan MND and UCDP graded B ([decision](docs/DECISIONS.md)).

Design: `docs/specs/2026-10-20-open-source-watch-design.md`. Upstream items below are kept as found.

- [x] 2026-10-21 P0: fork, house layout, engine skeleton, schema, region registry, RSS collector, news route via `ENGINE_URL`.
- [x] 2026-10-21 P1: collectors for every upstream feed; recording proxy in `fetchWithTimeout`; Telegram via channel previews; GeoNames gazetteer; source health in the footer.
- [x] 2026-10-21 P2: fusion into events and entities; credibility from corroboration; PIR/indicator status (header strip); collection cron onto `data`.
- [x] 2026-10-24 P2 done-when: `Collect` ran 26 scheduled times 2026-10-21 to 10-25 without failure or repair, but every 2-5 h (GitHub delay); now scheduled twice a day.
- [x] 2026-10-21 P3: TOML region registry (generated.ts); indicator history; INTSUM/SITREP; ACH; classifier (0.68 vs 0.54); event times and contradiction.
- [x] 2026-10-21 P4: chokepoint regions; AIS adapter (needs key); transit indicator; thermal baseline; Supply-Chain-Cuts links.
- [ ] Set `AISSTREAM_KEY` locally and confirm a live PositionReport; transit PIRs need 7 days of coverage.
- [x] 2026-11-03 Second-week kind sample (`docs/labels/kinds-week2.jsonl`, 200 random): 0.70 right against 0.68 cross-validated; event recall is the weakness (above).

## Audit findings (2026-10-02)

Fleet audit follow-up. Fixed items landed on main 2026-10-02 (local only - this repo has no hosted deploy; push to publish).

- [x] 2026-10-02 high - Stored XSS from Telegram/RSS text in map popups (`src/components/map/ConflictMap.tsx`) - `esc()` at every bindPopup/bindTooltip/divIcon sink; regression tests in `tests/escape.test.mjs` (`npm test`).
- [x] 2026-10-02 high - README Docker quickstart failed on COPY of nonexistent `public/` (`Dockerfile:34`) - added `public/.gitkeep`; `docker build` verified.
- [x] 2026-10-02 low - `isConflictKey` accepted prototype keys (`src/lib/conflicts/index.ts:20`) - now `Object.hasOwn`.
- [x] 2026-10-02 low - Unbounded in-memory caches (`src/app/api/telegram/route.ts:28`, `src/app/api/drones/route.ts:45`) - capped at 5000 / 2000 entries, oldest evicted.
- [x] 2026-11-03 medium - Telegram scraper: whole response memoised 45 s per theater, missed probes cached 60 s, lookahead 5 with catch-up to 20 (`src/app/api/telegram/route.ts`); not measured live (serves only without `ENGINE_URL`).
- [x] 2026-11-03 low - CI runs lint, `npm test`, `next build` (typecheck) and now `docker build` on every push.

## Dependencies (2026-10-04)

- [x] 2026-10-04 Dependabot alerts 3 critical / 29 high / 14 medium / 2 low -> 0 open (`npm audit fix`, non-force, lockfile only: next 16.2.9 -> 16.3.8, sharp 0.35.5, postcss 8.5.23, xmldom, js-yaml, nanoid, ...). Build, tsc, `npm test`, `docker build` all pass. Pushed c22cbd4.
- [x] 2026-11-03 triage: `npm audit --omit=dev` 0; full audit 16 moderate, all the ESLint chain through minimatch (dev only); `npm audit fix` resolves none of them and moves 30 packages, so it is held. Recheck 2026-12-01 or with the Tailwind 4 / ESLint work.
- [x] 2026-10-11 check that Dependabot auto-closed its superseded PRs (#28, #30, #34-#40); close any that remain only if their bump is already in the lockfile. ✅ 2026-10-15: none had auto-closed; all 9 closed by hand after checking main's `package-lock.json` holds each target or newer (next 16.3.8, postcss 8.5.23, sharp 0.35.5, nanoid 3.3.19, browserslist 4.29.3, baseline-browser-mapping 2.11.27, js-yaml 4.3.2, xmldom 0.8.15, humanfs 0.16.8, postcss-selector-parser 6.1.4). Non-Dependabot PRs #1, #2, #20, #32, #41, #42 untouched.
- [ ] low - `npm audit` still shows 7 high, all build-time: braces <=3.0.3 (GHSA-vfj7-8cjw-p6xm, no patched release) via tailwindcss 3 + eslint-config-next. GitHub auto-dismissed it as dev-only. Only fix is tailwindcss 4 (major, styling pipeline change) - do it with the lint/flat-config work below.

## Refactor audit (2026-10-01) - found, not started

Read-only fleet audit (nothing changed). Each line: effort S (<half day) / M (1-3 days) / L, and the risk of making the fix. 🔴 = a live bug or safety hole.

- [x] 2026-10-16 API response types defined once in `src/lib/types/api.ts` (type-only; routes, panels and the map import it; `tsc`, lint (18 warnings, unchanged) and `npm test` clean).
- [ ] Split `src/components/map/ConflictMap.tsx` (~900 lines, 18 `useEffect`) into one hook per feed layer. Deliberately NOT done 2026-10-16: no browser/map test exists, so identical behaviour cannot be proven. Needs a Leaflet smoke test (Playwright: markers per layer render from mocked `/api/*`) first. M, low-med.

## Open

_None tracked yet - add items as `- [ ] task`, grouped by priority or theme. Mark done inline: `- [x] ~~task~~ ✅ done YYYY-MM-DD`._

- [x] ✅ 2026-10-16 removed the leftover graphify tooling (a skill and two editor hooks). `graphify-out/` stays in .gitignore as harmless.
- [x] ✅ 2026-10-14 removed unused devDependencies `@tailwindcss/postcss` (v4 plugin; `postcss.config.mjs` uses the v3 `tailwindcss` one) and `@tailwindcss/forms` (`tailwind.config.ts` has `plugins: []`); `next build` green.
- [x] ✅ 2026-10-10 `eslint .` + `eslint.config.mjs` (flat, eslint-config-next presets); lint now runs: 0 errors, 18 warnings (react-hooks, unused vars) left. Was: `npm run lint` is `next lint`, which Next 16 removed - switch to `eslint .` with a flat config.

## Relock loop (Dependabot alerts the loop cannot relock)

- [x] 2026-11-03 source-map-js is 1.2.2 in the lockfile already (Dependabot #64). <!-- relock:#64 -->
- [ ] 2026-10-20 relock (loop): postcss-selector-parser 6.1.4 -> 7.1.6 needs a RANGE CHANGE in ./package.json - postcss-nested wants ^6.1.1; tailwindcss wants ^6.1.2 (Dependabot #63, medium, development). Held for Tailwind 4 (2026-11-03). <!-- relock:#63 -->
