# Eigenland

A map app to find land in Germany and see what a house there would cost you.
It starts with Hamburg and the towns around it. The admin can move the collection area to any place in Germany.

It runs on your own computer. All data comes from official open services and OpenStreetMap. No scraping.
Go · PostgreSQL/PostGIS · React/MapLibre · Docker

## Start on a new computer

You need git, make and Docker.

```bash
git clone https://github.com/ghalambaz/Eigenland.git
cd Eigenland
make start     # then open http://localhost:9090
```

The folder `data/` holds the map data (land values, transport, places, flood, noise). The first start loads
it by itself, this needs some minutes. Without these files the app collects everything from the official
services, which needs more than one hour. The first user who adds a name on the first page is the admin.

## Run

```bash
make start     # build and start, also after a code change
make build     # only build, the app keeps running
make restart   # restart without a build: after "make build" or a change in .env
make collect   # collect the land values of Hamburg now
make status    # last collector runs and number of saved values
make logs      # follow the app log
make stop      # stop the app, the data stays
make save-map  # save the map data to data/ for GitHub (no users, notes or plots)
make push      # give every new commit a tag and push all to GitHub
```

### Open it, also on your phone

Open http://localhost:9090. If port 9090 is used, add the port to every command: `make start PORT=9091`.

On another device in your home network (phone, laptop) open the address that `make start` prints, for
example `http://192.168.178.20:9090`.

Everybody in the same network can open the app and add a user, and the connection is not encrypted.
In a network that is not yours (hotel, train, office), close it first: write `LISTEN_IP=127.0.0.1`
into `.env` and run `make restart`. Then only this computer can open the app. Never open the port in your router.

### Versions

Every change is one commit with one tag: `v0.1` is the first commit, `v0.2` the second, and so on.
`make push` makes the missing tags. See all: `git tag -n --sort=v:refname`. Look at an old one: `git checkout v0.20`,
and back: `git checkout main`.

### Backup

There are two kinds:

- `make save-map`: only the map data, into `data/`. It is made for GitHub, and a new computer loads it at the
  first start. Details and licences: [data/README.md](data/README.md)
- `make backup`: everything, also your private data. It stays on your computer, git ignores the folder `backups/`

```bash
make backup                                              # saves a zip file in backups/
make restore FILE=backups/eigenland-2026-12-29-180000.zip  # replaces all data
```

Inside the zip of `make backup`: all collected data, collection area, collector runs, general values, companies, notes, users and their
settings (also salary and savings, readable). Keep the zip file private. On a new computer: `make start` first, then `make restore`.

Delete everything, also the data: `docker compose down -v`.

## What works (phases P1 and P2)

- Map of Germany with 400 districts, Hamburg as the first collection area
- Admin: choose districts, draw a line, or take all of Germany
- Collectors: land values (Hamburg, Niedersachsen), public transport (hvv), supermarkets,
  schools and culture (OpenStreetMap), flood risk (Hamburg, Niedersachsen, Schleswig-Holstein),
  noise of main roads and railways (all of Germany)
- Click a place: building plan with PDF (Hamburg), groundwater (Hamburg, Niedersachsen; soil type in
  Schleswig-Holstein) and land prices since 2010 (Hamburg), asked live from the official services
- Area score with own priorities: 16 criteria (land price, quiet, train, bus, shops, doctors, schools ...), sorted by dragging
- "Who lives here?": age (census 2022) and average income of the area, not part of the score
- Advisor on the map: ranks the best places for your priorities, in the whole area or inside your
  own line, or compares up to 5 points, and says why
- Map: public transport lines, and when you zoom in stations, stops, supermarkets, schools,
  kindergartens, culture and gas stations
- Near a clicked point: also restaurants, fast food, shopping centers and markets, doctors, pharmacies, banks, post
  offices and parcel lockers. On the big map these are off at first, because there are thousands
- Directions between two places by public transport (hvv timetable, up to 5 ways), car, bicycle or on foot, and
  travel times from any point to your own places
- Click a place: a window shows what is within 1 to 30 minutes on foot, in tiles (trains, shops, doctors ...). Choose one to see only
  this kind on the map, with a link to Google Maps for ratings and photos. Save good places as stars, only for you
- Companies: 114 house builders, checkers, loan partners, craftsmen, kitchens and shops with rating, reviews, guide prices,
  pros and cons, each with its source and date. "Do it yourself" shows which work you can do, what it saves and how.
  "Our list" is your own list with the status of each company
- Plots for sale with votes, price check, flood warning and own total cost
- Each plot has a status (found, called, visited, offer made, rejected) and a next step with a date. 2 to 4 plots can be compared
- Search list: the best areas for you, and pages with land offers to look at every week (the app does not read these pages)
- Companies (builders and banks) and notes, shared by all users
- Users: everybody can add a name and a password (4 to 6 characters) on the first page. The
  first user is the admin. Forgotten? `make reset-password NAME=Mohammad`
- Click a place: land value, source, date and the cost of your house. Where there is no open land value
  (Schleswig-Holstein), you see the official average of the district and can type your own price
- Setup, settings and price colors (saved for each user)
- English or Farsi (right to left, Vazirmatn font, Persian digits), chosen by each user

- Book: 53 chapters, first the theory for beginners, then land, house types, costs, loans, taxes and contracts, in English and
  Farsi with the German terms, with search, letters and a dictionary. Important words have a line under them: put the
  mouse on a word (or tap it) and you see the translation
- The book as a zip: every user can download it, an admin can change the texts and upload it
- Describe a place in your own words (Map > Advisor > Describe): an AI turns the text into filters, and the app searches
  its own data with them. With Claude it can also look for building areas on the web
- Ask AI: answers questions from the book (needs an own API key, see below)
- Sources: every address the app takes data from, in groups with the date of the last check, and pages where towns
  offer building plots (the app does not read these pages)

### AI

The app works without any AI. There are two, and you can use both:

| | Local | Claude |
| --- | --- | --- |
| Install | `make ai-local` (about 12 GB on the disk, 3 GB memory while it works) | nothing: every user adds an own API key in Settings, part "AI" |
| Describe a place | yes, about 20-60 seconds without a graphics card | yes, about 5 seconds |
| Web search, questions about the book | no (the book is too long for the small model) | yes |
| Your text goes to | nobody, it stays on this computer | Anthropic |
| Who pays | free | the user with the key |

Settings, part "AI", explains how to get a key and what a question costs. The key is checked at Anthropic (free) and saved
in the database as normal text. Other users never see it, but the owner of the computer can read it, and a file of
`make backup` contains it. So use a key only for this app, with a monthly limit.

Optional, only for the admin: `make ai-claude` starts a small helper on your computer. It runs Claude Code with your login,
without files and commands, and is used when the admin has no own key. Anthropic does not allow that your login answers
other people.

The AI can be wrong: the app shows what it understood, and marks what you should check. Salary, savings and plots are never
sent. Another model for the book and the web search: `AI_MODEL=claude-opus-5-6` in the file `.env`, then `make restart`.

## How it works

```
browser ──▶ Go app (API + UI) ──▶ PostgreSQL + PostGIS
                 │
                 └── collectors ──▶ land value services of the states (WFS)
```

| Folder | Content |
| --- | --- |
| `cmd/eigenland` | start of the program |
| `internal/db` | tables and first data |
| `internal/collect` | collectors: `source.go` (list of services), `feature.go` (read the answer), `zone.go` (find the fields), `collector.go` (jobs) |
| `internal/web` | HTTP API and map tiles |
| `internal/geo` | district borders |
| `internal/mapdata` | saves the map data to `data/` and loads it on a new computer |
| `internal/book` | the book: one text file for each part, both languages |
| `internal/directory` | companies and the "do it yourself" guide: two JSON files and the rule for the rating |
| `web` | UI (React, MapLibre) |

### Add a state

Add one entry to `Sources` in `internal/collect/source.go`. If the state uses new
field names, add them to `ToZone` in `zone.go`.

## Develop

```bash
docker run --rm -d --name eigenland-dev-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=eigenland -e POSTGRES_PASSWORD=eigenland -e POSTGRES_DB=eigenland postgis/postgis:16-3.4
go run ./cmd/eigenland                  # API on http://127.0.0.1:9090
cd web && npm install && npm run dev  # UI on http://localhost:5173
```

Tests: `go test ./...`. The database test needs an extra database whose name contains "test":

```bash
docker exec eigenland-dev-db createdb -U eigenland eigenland_test
TEST_DATABASE_URL='postgres://eigenland:eigenland@localhost:5432/eigenland_test?sslmode=disable' go test -p 1 ./...
```

## Data and licences

- Hamburg: Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung (dl-de/by-2-0)
- Niedersachsen: Landesamt für Geoinformation und Landesvermessung Niedersachsen (LGLN), © GDI-NI (dl-de/by-2-0)
- Public transport: Hamburger Verkehrsverbund GmbH (dl-de/by-2-0)
- Shops, schools, culture: © OpenStreetMap contributors (ODbL), files from Geofabrik
- Parcel lockers: © OpenStreetMap contributors (ODbL), asked with Overpass
- Flood risk: Freie und Hansestadt Hamburg, BUKEA; NLWKN Niedersachsen (dl-de/by-2-0);
  Umweltdaten, Land Schleswig-Holstein (MEKUN)
- Noise: Umweltbundesamt; © Eisenbahn-Bundesamt (dl-de/by-2-0)
- Average land prices of the districts in Schleswig-Holstein: Statistikamt Nord, report M I 6 - j 25 SH
- Not used: land values of Schleswig-Holstein. Copying them needs a written permission.
- Age: Statistische Ämter des Bundes und der Länder, Zensus 2022 (dl-de/by-2-0)
- Income: © Statistisches Amt für Hamburg und Schleswig-Holstein; © Landesamt für Statistik Niedersachsen; town and district borders: © BKG (dl-de/by-2-0)
- District borders: © EuroGeographics (Eurostat GISCO, NUTS 2024, via Nuts2json). They are simplified and can be 1-2 km off, so the app also collects 2.5 km around chosen districts.
- Map background: OpenFreeMap, © OpenStreetMap contributors

The official land value is not the selling price. The results are estimates, not a bank offer.
