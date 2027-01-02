# Eigenland

Map app to find land in Germany and see what a house there would cost. Owner: Mohammad.
Go + PostgreSQL/PostGIS + React/MapLibre. Read README.md for the structure.
The full plan (phases P0-P9) is in Notion: "Grund — Land Finder by Building" (old name).

## Work on this computer

- Develop and run everything here, in this folder.
- Start or update: `make start` (= `docker compose up --build -d`; or `make build`, then `make restart`), then open http://localhost:9090
- Port 9090, because Kuberion uses 8080. Never stop or change Kuberion's containers.
- After each change: run the tests, rebuild, check http://localhost:9090/health and
  `docker compose logs app --tail 30`, then tell Mohammad what to look at.
- Commit each finished change with a short message. Every commit gets one tag (`v0.1` = first commit,
  `v0.2` = second ...): `make push` makes the missing tags and pushes to https://github.com/ghalambaz/Eigenland.
  The repository is public: never commit users, salary, savings, notes, plots, `.env` or `backups/`, and no
  personal numbers as default values. The history before GitHub is in `backups/history-before-github.bundle`.
- The number next to the app name (`VERSION` in the Makefile, `Brand.tsx`) is the last commit of `main` in the build, "+" = built with
  changes that are not committed. So build again after the commit; build only with `make`, else it shows "dev".
- Never run `docker compose down -v`
  without asking: it deletes the collected data.

## Rules

- Do not add features, tools or packages that Mohammad did not ask for. Ask first.
- Explain in simple English (B1-B2), short, with examples.
- In Go code, explain each short variable name where it is declared: `wg // wg = wait group`
- Never invent a number. If there is no data, show "No data". Show source and date.
- No scraping of ImmoScout24. Use official open data.
- Users log in with a short password (4-6 characters, Mohammad's wish). Everybody can add a user
  and the map can be read without a login. Since 30 Dec 2026 the app is open in his home network
  (`LISTEN_IP` in `docker-compose.yml`, his decision). Never open it to the internet: that needs a
  real login and HTTPS first. `LISTEN_IP=127.0.0.1` in `.env` closes it.
- Never store land values of Schleswig-Holstein: copying needs a written permission. If a permission comes
  one day, these values must also stay out of `make save-map` (public repository).
- In Schleswig-Holstein a user can type the price he expects to pay (`landPrices` in his own settings, not
  shared), and the app shows the official average of the district (`web/src/lib/averages.ts`).

## State (30 Dec 2026)

Done: P1 and P2 (map, collection area, land values), setup with separate or shared
loans, cost calculation, pros/cons/tips (`web/src/lib/guide.ts`).
Companies, notes and users with own settings are real and in the database.
Area score: rules in `area_scores` (`schema.sql`), 16 criteria with 0-100 points in the column `scores` (jsonb) of `zone` and `cell`,
calculated by `score.go` after the last collector (or at the start, if zones have none). `cell` = squares of 300 m in all states where no house
zone is: in Hamburg house zones are only narrow plots along the streets. The user has an order, no percentages (2 Jan 2027, Mohammad's wish):
`priorities` in the user settings, the first of n counts n times, the last one once. Same formula in `total_score` and `web/src/lib/score.ts`,
same names in `criteria` (`advice.go`). Old `weights` are changed to an order in `prioritiesOf`. UI: `Priorities.tsx`, opened
at the top of the map ("My priorities") or of the side panel; only one is open at a time (`editor` in `MapPage.tsx`).
Plots with votes: `plots.go`.
Book (English, Farsi, German terms): text files in `internal/book/chapters`, format in `book.go`.
Facts were checked on 29 Dec 2026 (`internal/book/chapters/checked.txt`). On 30 Dec 2026 the whole book was reviewed: theory part `01b-basics.md` and the chapters power, permit, builder-bankrupt and rent-out are new. "≈" = guide value without a source.
The admin can download the book as a zip, change it and upload it (`internal/book/zip.go`, `internal/web/book.go`,
table `book_file`). An uploaded book replaces the one in the code, so changes in the code are only visible after
"Back to the original book". Every fact change must be made in both languages; `book_test.go` compares their build.
Style of the book (Mohammad's wish, 30 Dec 2026): connected text, not short notes. Each chapter begins with
"Before you start" (what to know first), explains why, says how to read a table and what it means, and ends with a
sentence to the next chapter. Example family: Sara and Reza. Important words are marked `{shown text = German word}`;
the German word must be in `words.txt`, and the reader sees the translation with the mouse on it (`Gloss.tsx`).
Laws part (31 Dec 2026): `09b-laws.md` (laws-map, law-flat, law-tenant, law-index). `laws.txt` lists every law that the book
names (abbreviation | address | German | English | Farsi). In a text, `[§ 311b BGB]` or `[BGB]` becomes a link to the official text
(`laws.go`, shown by `richText.tsx`); the chapter `law-index` must name every law of `laws.txt`. The old chapters have the marks
at the sentences that use a law. All 74 pages were compared with gesetze-im-internet.de on 31 Dec 2026 (they exist, the title fits).
Not yet written: neighbour law, HOAI/VOB, building laws of Niedersachsen and Schleswig-Holstein. Check: § 43 GModG speaks about
existing buildings; the heating chapter says "new gas heating", so ask an energy planner what counts for a new house.

Company directory (`internal/directory`): `companies.json` (114 companies in 11 sections, sources, pros and cons) and
`works.json` ("Do it yourself": savings, hours, steps). The rating is never in the file, `rate()` calculates it: reviews 70%
and price 30% for house companies, only reviews for the others; the same rule is explained in the UI (`Finder.tsx`). Change
both together. Every number needs a source with a date; without one leave it out. Checked on 30 Dec 2026, check again after
six months. Own entries of the users stay in the table `company` (tab "Our list").
Ask AI (`internal/web/ask.go`): sends the whole English book and the question to the Claude API.
Never send salary, savings or plots. Not tested with the real Claude API yet, only with a test server.

AI (1 Jan 2027): `ai.go` (who may use which AI, web search), `wish.go` (description -> checked filters), `find.go` (search with hard
limits, no AI), UI in `web/src/components/ai/`. Local = Ollama in Docker (`make ai-local`, qwen3.5:4b). Claude = `internal/agent` and
`cmd/claude-helper`, a user service on this computer that runs `claude -p` with no tools or only WebSearch (`make ai-claude`, socket in `run/`).
Own API keys (2 Jan 2027): every user adds an own Anthropic key (`key.go`, column `app_user.ai_key`, plain text, never sent back to the
browser and never written to the log); `claude.go` asks the API directly, without the helper. `askClaude` in `ai.go` chooses: own key first, else
only for the admin the login of Claude Code (rule of Anthropic). There is no shared key and no admin switch any more. `strict` changes our forms
to the rules of the API (no minimum, maximum, maxItems). Never read or print a key from the database. The AI never gives
places or prices: it fills the form, and a value that is not in the text is marked "please check". Web results are shown only if the
search really returned their address. After a change of `wishRules` test with the real local model, it is easy to confuse.

Tested on this computer: Docker build and start, street map.

Hamburg collector: works with the real service. The list `lgv_brw_zoniert_alle` holds all
years since 2010, so we ask only for the newest year (`YearField` in `source.go`).
6 prices were compared with the official service on 29 Dec 2026: all the same.
A full run has about 267,000 objects. Do not rebuild while it runs: it stops the run.

Loan: rule or bank offer (`budgetOf` and `calculateOffer` in `web/src/lib/calc.ts`). All
default values with their sources are in `DEFAULT_VALUES`; the admin can change them.
Extras: heat pump, solar, workshop.

Niedersachsen land values: first real run was ok (799 zones, 29 Dec 2026).

Advisor: `advice.go` (search and ranking), `web/src/lib/advice.ts` (reasons in words, only from data),
`Advisor.tsx`. It uses no AI. States without land values get their own list (no price, not comparable).
Drawing on a map: `web/src/lib/draw.ts`, shared by the advisor and the Admin page.

Map speed: `/api/state` has a `version`. Tiles and districts are kept by the browser for each
version (`cacheVersion` in `server.go`). Change `mapFormat` when the content of tiles changes.

Map data for a new computer: `make save-map` writes `data/map.gz.*` (`internal/mapdata`), the app loads it at
the first start if the database is empty. `make backup` is private and has everything.

Towns around Hamburg (30 Dec 2026): in Niedersachsen "M", "MD", "MDW" and "MI" count as land for houses
(`kindOf` in `zone.go`), "M ASB" does not. `job.area` remembers what a run has collected, so a bigger area in
one state does not collect Hamburg again (`StartDue`, `part_in` in `schema.sql`).

Collectors that ran "ok" with the real services on 30 Dec 2026 (hvv 3,697, osm 3,463,
flood-hamburg 24,198). Values not yet compared with the official maps. flood-niedersachsen: check.
hvv timetable (`transport.go`), OpenStreetMap places (`places.go`), flood (`flood.go`).
New kinds (2 Jan 2027, `placeKinds`): restaurant, fastfood, shopping (malls, markets), doctor, pharmacy, service (bank, post). They do not count
in the area score. `Source.Since`: a run before this moment does not count as complete, so the app shows "No data" and collects again; set it
when a source gets new kinds.
Parcel lockers (2 Jan 2027, `lockers.go`, kind `locker`): an own source, one request to Overpass for the whole area, because the Geofabrik files
do not have them. Volunteers collect them, so some are missing.
The field names and file formats were read from the real files on 29 Dec 2026.
flood-schleswig-holstein: from `WFS_UWAT` (legal areas and the storm surge area without dikes). "ok" on
30 Dec 2026 (3,467). Its pages need `SORTBY`, without it shapes come twice and others are missing.

Noise (`noise.go`): Umweltbundesamt (roads) and Eisenbahn-Bundesamt (railways), maps 2022, table
`noise`. Only main roads and main lines. Quiet is the 5th priority; saved settings with 4 weights are
upgraded in `App.tsx`. Checked on 30 Dec 2026 in the browser: 227 road shapes for Hamburg, all arrived.
Not run with the real app yet.

Live answers (`lookup.go`, `/api/ground`, `/api/history`, `Ground.tsx`): nothing is saved, only kept in
memory for one day. Hamburg: plans, groundwater depth, prices since 2010 (one address for each zone).
Niedersachsen: Grundwasserstufe 1-7, no open list of plans or old prices. Schleswig-Holstein: only
the soil type; its plan service forbids building a second data set, so we only link to the official map.

Public transport: `lines.go` reads line paths, rides and change times from the hvv file; the route search
is `internal/travel` (connection scan, start 7:30-8:30 on one working day, tested against a slow simple
search). Walking is an estimate: straight line + 30%, 80 m per minute. `/api/travel`, `/api/lines`.
First and last stop: up to 1.5 km on foot. If there is no stop or no ride, up to 5 km (`farWalk`): on 2 Jan 2027 32 of 180 random points outside Hamburg
had no way to the central station, with this rule all have one, some with a long walk.
On 30 Dec 2026 the same method gave good times with the real timetable, for example Ahrensburg-Hbf 24 min.
`/api/road`: car, bicycle and walking on real roads, asked live from routing.openstreetmap.de (FOSSGIS). Its
rules: one request per second (`turn` in `roads.go`), show the source and a link to "fix the map". No traffic jams.
`/api/search`: places by name. `cell`: squares with an area score for states without land values.
UI: `mapLayers.ts` (lines, places, chosen way), `Directions.tsx`, `GetThere.tsx` (own places, `places`
in the user settings), `SearchBox.tsx`,
`Ways.tsx` (several ways, `Router.Ways`), `LineBadge.tsx`, `NearbyWindow.tsx` (`/api/around`). Not tested yet with the real collectors and the real route service
in the running app.

Window "nearby" (2 Jan 2027, Mohammad's wish: less text): a click on the map opens `NearbyWindow.tsx`, tiles for each kind within `walkMinutes`
(default 10). A tile shows only this kind on the map. On a phone it is the bottom sheet, never two sheets. Google Maps is only a link (`lib/maps.ts`):
no key, no script, no ratings in our app. `savedPoints` (user settings, private) are the stars on the map; plots are seen by all users.

"Who lives here?" (2 Jan 2027, `people.go`, table `people`, `People.tsx`): census 2022 in squares of 1 km (age) and income per taxpayer:
Hamburg neighborhoods 2022, Schleswig-Holstein towns 2022 (also the median), Niedersachsen only whole districts 2019 (the service with towns
needs a login). All are open data. Shown only as information, never in the area score.

Languages: every UI text goes through `t('English text', {vars})` in `web/src/lib/i18n.ts`; the English text is
the key in `fa.ts`. A new text needs a Farsi line there. Numbers: `num`, `raw`, `money`; dates: `date`. Saved
values stay English. In CSS use logical properties (`margin-inline-start`), because Farsi is right to left.
The language is `language` in the settings of each user. Font: `web/src/fonts/Vazirmatn.woff2` (OFL).

Sources page (31 Dec 2026): `SourcesPage.tsx` takes the collectors (`Source.Links`, `links.go`), live services
(`LiveLinks`), book and company sources by itself. Land offers, price sources and map sources are typed in
`web/src/lib/sources.ts`, with the check date. Land offers are only links: no data service exists (checked
31 Dec 2026) and Baupilot's terms forbid robots, so do not read it. Only Hamburg, Niedersachsen and
Schleswig-Holstein touch Hamburg; all six districts at the border are collected.

Plots page (1 Jan 2027): tabs in `web/src/components/plots/` (our plots, search list, compare). Status and next step: `stepPlot`
in `plots.go`. Search list: table `search_page`, `searches.go`; a row with an empty name is a page of `LAND` in `sources.ts`.
Motion: last part of `styles.css`, `lib/motion.ts` (`useMoveList`, `usePanelDrag`), `Sliding.tsx`. No transform on a parent of
`.map-panel` (fixed on phones) and none on map markers; never count numbers up; reduced motion switches all of it off.

Private branch (31 Dec 2026): `private` is only for this computer and is never pushed. The hook
`.git/hooks/pre-push` (not in the repository, make it again on a new computer) blocks every push that contains its
first commit "PRIVATE: never push". Put private changes only there; bring changes of `main` in with `git merge main`,
never the other way. `save-map` leaves out land values of Schleswig-Holstein.

Do this first:
0. After `make start`: hvv and osm run again (lines, timetable, gas stations). Compare one trip with hvv.de.
   Look at line names and place names on the real street map. noise-road and noise-rail must end with "ok" (`make status`). Click a place in
   Sasel and compare plan, groundwater and prices with geoportal-hamburg.de.
1. Compare one place
   with hvv.de and one flood area with the official map.
2. Book, check again in January 2027: income tax reform (§ 35a: 15% or 20%?), new IFB Hamburg
   rules (the old ones end on 31 Dec 2026), Hamburg green roof details, EU yes to EEG 2027,
   § 35c 15% printed in the Bundesgesetzblatt?, rent law in the Bundesrat (next meeting 29 Jan 2027).
   Later in 2027: only two KfW programmes (announced for summer), Gebäudetyp E in the Bundestag,
   do small solar roofs pay the new grid fee from 2029?
