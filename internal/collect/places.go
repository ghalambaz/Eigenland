package collect

import (
	"archive/zip"
	"context"
	"database/sql"
	"fmt"
	"strings"
)

// place is one point on the map: a stop, a shop, a school ...
type place struct {
	id, kind, name string
	point          Point // longitude, latitude
	modes, lines   string
	perHour        *float64 // only for stops; nil = not known
}

// placeKinds: name in the OpenStreetMap files -> our kind.
var placeKinds = map[string]string{
	"supermarket": "supermarket", "school": "school", "kindergarten": "kindergarten",
	"theatre": "culture", "cinema": "culture", "museum": "culture", "library": "culture", "arts_centre": "culture",
	"fuel": "fuel", "restaurant": "restaurant", "fast_food": "fastfood", "food_court": "fastfood",
	"mall": "shopping", "department_store": "shopping", "marketplace": "shopping",
	"doctors": "doctor", "dentist": "doctor", "clinic": "doctor", "hospital": "doctor",
	"pharmacy": "pharmacy", "bank": "service", "post_office": "service",
}

const geofabrik = "https://download.geofabrik.de/europe/germany"

// osmParts: Geofabrik has one file per state. Three big states are split.
var osmParts = map[string][]string{
	"Baden-Württemberg": {"baden-wuerttemberg/freiburg-regbez", "baden-wuerttemberg/karlsruhe-regbez",
		"baden-wuerttemberg/stuttgart-regbez", "baden-wuerttemberg/tuebingen-regbez"},
	"Bayern": {"bayern/mittelfranken", "bayern/niederbayern", "bayern/oberbayern", "bayern/oberfranken",
		"bayern/oberpfalz", "bayern/schwaben", "bayern/unterfranken"},
	"Berlin": {"berlin"}, "Brandenburg": {"brandenburg"}, "Bremen": {"bremen"}, "Hamburg": {"hamburg"},
	"Hessen": {"hessen"}, "Mecklenburg-Vorpommern": {"mecklenburg-vorpommern"}, "Niedersachsen": {"niedersachsen"},
	"Nordrhein-Westfalen": {"nordrhein-westfalen/arnsberg-regbez", "nordrhein-westfalen/detmold-regbez",
		"nordrhein-westfalen/duesseldorf-regbez", "nordrhein-westfalen/koeln-regbez", "nordrhein-westfalen/muenster-regbez"},
	"Rheinland-Pfalz": {"rheinland-pfalz"}, "Saarland": {"saarland"}, "Sachsen": {"sachsen"},
	"Sachsen-Anhalt": {"sachsen-anhalt"}, "Schleswig-Holstein": {"schleswig-holstein"}, "Thüringen": {"thueringen"},
}

// collectPlaces reads shops, schools and culture for all states that touch the area.
func (c *Collector) collectPlaces(ctx context.Context, src Source, jobID int64) (string, error) {
	box, states, err := c.areaBox(ctx)
	if err != nil {
		return "", err
	}
	var found []place
	seen := map[string]bool{} // the file of Brandenburg also contains Berlin
	for _, state := range states {
		for _, part := range osmParts[state] {
			name := part[strings.LastIndexByte(part, '/')+1:]
			file, err := c.client.openRemote(ctx, fmt.Sprintf("%s/%s/%s-latest-free.shp.zip", src.URL, part, name))
			if err != nil {
				return "", fmt.Errorf("%s: %w", name, err)
			}
			archive, err := zip.NewReader(file, file.size)
			if err != nil {
				return "", fmt.Errorf("%s: %w", name, err)
			}
			// Small places are points, big buildings and school grounds are areas ("_a_").
			// Gas stations are in the files about traffic.
			for _, layer := range []string{"pois_free_1", "pois_a_free_1", "traffic_free_1", "traffic_a_free_1"} {
				err := readShapes(archive, layer, func(r shapeRecord) error { // r = record
					kind, id := placeKinds[r.Fields["fclass"]], layer+"/"+r.Fields["osm_id"]
					if kind != "" && box.contains(r.Center) && !seen[id] {
						seen[id] = true
						found = append(found, place{id: id, kind: kind, name: r.Fields["name"], point: r.Center})
					}
					return nil
				})
				if err != nil {
					return "", fmt.Errorf("%s: %w", name, err)
				}
			}
		}
	}
	if len(found) == 0 {
		return "", fmt.Errorf("no places found in: %s", strings.Join(states, ", "))
	}
	return "", c.savePlaces(ctx, src, jobID, found)
}

func (b Box) contains(p Point) bool {
	return p.X >= b.MinX && p.X <= b.MaxX && p.Y >= b.MinY && p.Y <= b.MaxY
}

// areaBox returns the rectangle around the collection area in degrees, and the states in it.
func (c *Collector) areaBox(ctx context.Context) (box Box, states []string, err error) {
	if err = c.db.QueryRowContext(ctx, `
		SELECT ST_XMin(collect_geom), ST_YMin(collect_geom), ST_XMax(collect_geom), ST_YMax(collect_geom)
		FROM collection_area WHERE id = 1`).Scan(&box.MinX, &box.MinY, &box.MaxX, &box.MaxY); err != nil {
		return box, nil, err
	}
	rows, err := c.db.QueryContext(ctx, `
		SELECT DISTINCT d.state FROM district d, collection_area a WHERE ST_Intersects(d.geom, a.collect_geom) ORDER BY 1`)
	if err != nil {
		return box, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var state string
		if err := rows.Scan(&state); err != nil {
			return box, nil, err
		}
		states = append(states, state)
	}
	return box, states, rows.Err()
}

// replace deletes the old rows of a source and saves the new ones in one step
// (a transaction). If something fails, the old data stays.
func (c *Collector) replace(ctx context.Context, src Source, insert func(tx *sql.Tx) error) error { // tx = transaction
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM `+src.table()+` WHERE source = $1`, src.Key); err != nil {
		return err
	}
	if err := insert(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func (c *Collector) savePlaces(ctx context.Context, src Source, jobID int64, places []place) error {
	return c.replace(ctx, src, func(tx *sql.Tx) error {
		stmt, err := tx.PrepareContext(ctx, `
			INSERT INTO place (source, ext_id, kind, name, modes, lines, per_hour, job_id, geom)
			SELECT $1, $2, $3, nullif($4,''), nullif($5,''), nullif($6,''), $7, $8, g.geom
			FROM (SELECT ST_SetSRID(ST_MakePoint($9, $10), 4326) geom) g, collection_area a
			WHERE ST_Intersects(g.geom, a.collect_geom)`) // stmt = statement
		if err != nil {
			return err
		}
		defer stmt.Close()
		for _, p := range places { // p = place
			if _, err := stmt.ExecContext(ctx, src.Key, p.id, p.kind, p.name, p.modes, p.lines, p.perHour, jobID, p.point.X, p.point.Y); err != nil {
				return fmt.Errorf("save %s %s: %w", p.kind, p.id, err)
			}
		}
		return nil
	})
}
