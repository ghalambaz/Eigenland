package web

import (
	"context"
	"database/sql"
	"encoding/json"
	"math"
	"net/http"
)

// The advisor ranks the land values for houses with the priorities of the user.
const (
	bestPlaces   = 5
	noPricePlace = 3
)

type adviceInput struct {
	Line       [][2]float64       `json:"line"`       // empty = the whole collection area
	Weights    [5]float64         `json:"weights"`    // price, transport, supermarkets, culture, noise
	MaxValues  map[string]float64 `json:"maxValues"`  // highest land value per state that fits the budget; empty = no limit
	AvoidFlood bool               `json:"avoidFlood"` // leave out all official flood shapes
}

func (in adviceInput) problem() string {
	sum := 0.0
	for _, weight := range in.Weights {
		if weight < 0 || weight > 100 {
			return "a priority must be between 0 and 100"
		}
		sum += weight
	}
	if sum <= 0 {
		return "choose at least one priority"
	}
	if n := len(in.Line); n != 0 && (n < 3 || n > 2000) {
		return "a drawn area needs 3 to 2000 points"
	}
	return ""
}

// spot is a possible answer, before we know everything about it.
type spot struct {
	lng, lat float64
	score    float64
	minutes  int // travel time, only for a wish with a destination
}

// metres between two spots. Good enough for some kilometres.
func (a spot) metres(b spot) float64 {
	dx := (a.lng - b.lng) * 111_320 * math.Cos(a.lat*math.Pi/180)
	return math.Hypot(dx, (a.lat-b.lat)*111_320)
}

// spread takes the best spots, but never two that are close together.
// Without it, all answers would be in the same street.
func spread(spots []spot, gap float64, most int) []spot {
	var chosen []spot
next:
	for _, s := range spots { // s = spot
		for _, c := range chosen { // c = chosen spot
			if s.metres(c) < gap {
				continue next
			}
		}
		if chosen = append(chosen, s); len(chosen) == most {
			break
		}
	}
	return chosen
}

type advicePlace struct {
	Lng   float64         `json:"lng"`
	Lat   float64         `json:"lat"`
	Score int             `json:"score"`
	Place json.RawMessage `json:"place"` // the same as /api/at
	// Minutes is the travel time by public transport, only for a wish with a destination.
	Minutes int `json:"minutes,omitempty"`
}

// searchArea is the drawn line inside the collection area, or all of it.
const searchArea = `area AS (
	SELECT CASE WHEN $1::text IS NULL THEN geom ELSE ST_CollectionExtract(ST_Intersection(geom,
	       ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 3)), 3) END AS g
	FROM collection_area WHERE id = 1)`

func (s *Server) advice(w http.ResponseWriter, r *http.Request, _ *user) {
	var in adviceInput
	if !readJSON(w, r, &in) {
		return
	}
	if problem := in.problem(); problem != "" {
		fail(w, http.StatusBadRequest, problem, nil)
		return
	}
	var line any // stays null for the whole area
	if len(in.Line) > 0 {
		text, err := json.Marshal(map[string]any{"type": "Polygon", "coordinates": [][][2]float64{append(in.Line, in.Line[0])}})
		if err != nil {
			fail(w, http.StatusBadRequest, "the line is not readable", err)
			return
		}
		line = string(text)
	}
	out, err := s.advise(r.Context(), in, line, nil)
	if err != nil {
		if r.Context().Err() == nil {
			fail(w, http.StatusInternalServerError, "database error", err)
		}
		return
	}
	send(w, http.StatusOK, out)
}

// advise ranks the places. f = the hard limits of a wish (find.go), nil = none.
func (s *Server) advise(ctx context.Context, in adviceInput, line any, f *filter) (map[string]any, error) {
	// A small area needs answers that are closer together: 150 m to 1.5 km.
	var gap float64
	err := s.db.QueryRowContext(ctx, `WITH `+searchArea+`
		SELECT greatest(150, least(1500, sqrt(ST_Area(g::geography)) / 8)) FROM area`, line).Scan(&gap)
	if err != nil {
		return nil, err
	}
	gap = f.gap(gap)
	var median sql.NullFloat64
	var checked int
	err = s.db.QueryRowContext(ctx, `WITH `+searchArea+`
		SELECT count(*), percentile_cont(0.5) WITHIN GROUP (ORDER BY z.value::float8)
		FROM zone z, area WHERE z.kind = 'house' AND ST_Intersects(area.g, ST_PointOnSurface(z.geom))`, line).Scan(&checked, &median)
	if err != nil {
		return nil, err
	}
	var limits any // limits = highest land values as JSON, null = no limit
	if len(in.MaxValues) > 0 {
		text, err := json.Marshal(in.MaxValues)
		if err != nil {
			return nil, err
		}
		limits = string(text)
	}
	w := in.Weights // w = weights
	// The same formula as areaScore() in web/src/lib/score.ts: a part without
	// data is left out. We keep the best 10 of each small square, so good places
	// from the whole area stay in the list. Where zones overlap, only the zone
	// that a click on the map shows can win (the smallest one, see placeSQL).
	limit, args := f.conditions("ST_PointOnSurface(z.geom)", true, []any{line, gap, w[0], w[1], w[2], w[3], limits, in.AvoidFlood, w[4]})
	spots, err := s.spots(ctx, `WITH `+searchArea+`,
		scored AS (
			SELECT ST_PointOnSurface(z.geom) AS pt, z.value, z.ext_id, ST_Area(z.geom) AS size,
			       (coalesce(s_price * $3::float8, 0) + coalesce(s_transport * $4::float8, 0) + coalesce(s_shops * $5::float8, 0) + coalesce(s_culture * $6::float8, 0) + coalesce(s_noise * $9::float8, 0))
			       / nullif(CASE WHEN s_price IS NULL THEN 0 ELSE $3 END + CASE WHEN s_transport IS NULL THEN 0 ELSE $4 END
			              + CASE WHEN s_shops IS NULL THEN 0 ELSE $5 END + CASE WHEN s_culture IS NULL THEN 0 ELSE $6 END + CASE WHEN s_noise IS NULL THEN 0 ELSE $9 END, 0) AS score
			FROM zone z, area
			WHERE z.kind = 'house' AND ST_Intersects(area.g, ST_PointOnSurface(z.geom))
			  AND ($7::jsonb IS NULL OR z.value <= ($7::jsonb ->> z.state)::float8)`+limit+`),
		best AS (
			SELECT *, row_number() OVER (PARTITION BY ST_SnapToGrid(pt, $2::float8 / 66000, $2::float8 / 111000) ORDER BY score DESC, value) AS place
			FROM scored WHERE score IS NOT NULL)
		SELECT ST_X(pt), ST_Y(pt), score FROM best
		WHERE place <= 10 AND NOT EXISTS (SELECT 1 FROM zone o WHERE o.kind = 'house' AND ST_Intersects(o.geom, pt)
		                                  AND (ST_Area(o.geom), o.ext_id) < (size, best.ext_id))
		  AND NOT ($8 AND EXISTS (SELECT 1 FROM flood f WHERE ST_Intersects(f.geom, pt)))
		ORDER BY score DESC, value LIMIT 2000`, args...)
	if err != nil {
		return nil, err
	}
	best, err := s.choose(ctx, f, spots, gap, bestPlaces)
	if err != nil {
		return nil, err
	}
	places, err := s.describe(ctx, best)
	if err != nil {
		return nil, err
	}

	// Some states do not give us land values. There we rate the places around
	// bus stops and kindergartens, because people live there. They get their own
	// list: without a price they cannot be compared with the others.
	covered := []string{}
	for _, src := range s.collector.Sources() {
		if src.Kind == "land" {
			covered = append(covered, src.State)
		}
	}
	states, err := json.Marshal(covered)
	if err != nil {
		return nil, err
	}
	noPrice := []advicePlace{}
	if w[1]+w[2]+w[3]+w[4] > 0 {
		limit, args := f.conditions("p.geom", false, []any{line, string(states), w[1], w[2], w[3], in.AvoidFlood, w[4]})
		spots, err = s.spots(ctx, `WITH `+searchArea+`,
			points AS (
				SELECT DISTINCT ON (ST_SnapToGrid(p.geom, 0.003, 0.0018)) p.geom AS pt FROM place p, area
				WHERE p.kind IN ('bus', 'kindergarten') AND ST_Intersects(area.g, p.geom)
				  AND EXISTS (SELECT 1 FROM district d WHERE ST_Intersects(d.geom, p.geom) AND NOT $2::jsonb ? d.state)
				  AND NOT EXISTS (SELECT 1 FROM zone z WHERE z.kind = 'house' AND ST_Intersects(z.geom, p.geom))`+limit+`
				ORDER BY ST_SnapToGrid(p.geom, 0.003, 0.0018), p.ext_id LIMIT 3000)
			SELECT ST_X(pt), ST_Y(pt), score FROM (
				SELECT pt, (coalesce(s.transport * $3::float8, 0) + coalesce(s.shops * $4::float8, 0) + coalesce(s.culture * $5::float8, 0) + coalesce(s.noise * $7::float8, 0))
				       / nullif(CASE WHEN s.transport IS NULL THEN 0 ELSE $3 END + CASE WHEN s.shops IS NULL THEN 0 ELSE $4 END
				              + CASE WHEN s.culture IS NULL THEN 0 ELSE $5 END + CASE WHEN s.noise IS NULL THEN 0 ELSE $7 END, 0) AS score
				FROM points, area_score(pt) s) x
			WHERE score IS NOT NULL AND NOT ($6 AND EXISTS (SELECT 1 FROM flood f WHERE ST_Intersects(f.geom, pt)))
			ORDER BY score DESC, pt`, args...)
		if err != nil {
			return nil, err
		}
		best, err := s.choose(ctx, f, spots, gap, noPricePlace)
		if err != nil {
			return nil, err
		}
		if noPrice, err = s.describe(ctx, best); err != nil {
			return nil, err
		}
	}
	out := map[string]any{"checked": checked, "median": nil, "places": places, "noPrice": noPrice}
	if median.Valid {
		out["median"] = median.Float64
	}
	return out, nil
}

func (s *Server) spots(ctx context.Context, query string, args ...any) ([]spot, error) {
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var spots []spot
	for rows.Next() {
		var one spot
		if err := rows.Scan(&one.lng, &one.lat, &one.score); err != nil {
			return nil, err
		}
		spots = append(spots, one)
	}
	return spots, rows.Err()
}

func (s *Server) describe(ctx context.Context, spots []spot) ([]advicePlace, error) {
	places := []advicePlace{}
	for _, one := range spots {
		place := advicePlace{Lng: one.lng, Lat: one.lat, Score: int(math.Round(one.score)), Minutes: one.minutes}
		if err := s.db.QueryRowContext(ctx, placeSQL, one.lng, one.lat, defaultNear).Scan(&place.Place); err != nil {
			return nil, err
		}
		places = append(places, place)
	}
	return places, nil
}
