# Map data

The files `map.gz.aa`, `map.gz.ab` ... are one file, cut into parts of 45 MB because GitHub takes at
most 100 MB per file. On a new computer, `make start` loads them into the empty database, so you do not
wait for the collectors. If the app already has data, it does not read them.

- Make them new: `make save-map` (only when no collector is running)
- Inside: collection area, land values, transport, places, flood, noise, area score, general values
- **Not** inside: users, passwords, salary, savings, notes, plots, companies. For these use `make backup`,
  and keep that zip file private

Every new version makes the repository bigger, so save the map only after big changes.

## Licences

The data belongs to these sources. Coordinates are rounded to about 10 cm, and shapes were cut.

| Data | Source | Licence |
| --- | --- | --- |
| Land values Hamburg | Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Land values Niedersachsen | Landesamt für Geoinformation und Landesvermessung Niedersachsen (LGLN), © GDI-NI | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Public transport | Hamburger Verkehrsverbund GmbH | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Shops, schools, culture | © OpenStreetMap contributors, files from Geofabrik | [ODbL](https://opendatacommons.org/licenses/odbl/) |
| Parcel lockers | © OpenStreetMap contributors, asked with Overpass | [ODbL](https://opendatacommons.org/licenses/odbl/) |
| Flood risk Hamburg | Freie und Hansestadt Hamburg, BUKEA | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Flood risk Niedersachsen | NLWKN Niedersachsen | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Flood risk Schleswig-Holstein | Umweltdaten, Land Schleswig-Holstein (MEKUN) | no limits, no fees |
| Road noise | Umweltbundesamt | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Railway noise | © Eisenbahn-Bundesamt | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |

Land values of Schleswig-Holstein are not inside: copying them needs a written permission.
