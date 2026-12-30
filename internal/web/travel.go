package web

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"eigenland/internal/collect"
	"eigenland/internal/travel"
)

// router keeps the timetable in memory, because unpacking it needs a moment.
type router struct {
	mu   sync.Mutex // mu = mutex
	job  int64      // which collector run made this timetable
	find *travel.Router
}

func (r *router) newest(ctx context.Context, s *Server) (*travel.Router, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	table, job, err := collect.LoadTimetable(ctx, s.db, r.job)
	if err != nil {
		return nil, err
	}
	if table != nil {
		r.find, r.job = travel.NewRouter(table), job
	} else if job == 0 {
		r.find, r.job = nil, 0
	}
	return r.find, nil
}

type travelInput struct {
	From    travel.Point   `json:"from"`
	Targets []travel.Point `json:"targets"`
	Mode    string         `json:"mode"` // only for road: car, bike or foot
}

func (in travelInput) problem() string {
	for _, p := range append([]travel.Point{in.From}, in.Targets...) { // p = point
		if p.Lng < 5 || p.Lng > 16 || p.Lat < 47 || p.Lat > 56 {
			return "this place is not in Germany"
		}
	}
	if len(in.Targets) == 0 || len(in.Targets) > 10 {
		return "send 1 to 10 places"
	}
	return ""
}

// road answers for car, bicycle and walking on real roads. One target: with the path for the map.
func (s *Server) road(w http.ResponseWriter, r *http.Request, _ *user) {
	var in travelInput // in = input
	if !readJSON(w, r, &in) {
		return
	}
	problem := in.problem()
	if !collect.RoadModes[in.Mode] {
		problem = "the mode must be car, bike or foot"
	}
	if problem != "" {
		fail(w, http.StatusBadRequest, problem, nil)
		return
	}
	var roads []collect.Road
	var err error
	if len(in.Targets) == 1 {
		var one collect.Road
		one, err = s.lookup.Road(r.Context(), in.Mode, in.From, in.Targets[0])
		roads = []collect.Road{one}
	} else {
		roads, err = s.lookup.Roads(r.Context(), in.Mode, in.From, in.Targets)
	}
	if err != nil { // only when the user already left
		return
	}
	send(w, http.StatusOK, roads)
}

// travel finds the way from one point to the places of the user by public transport.
func (s *Server) travel(w http.ResponseWriter, r *http.Request, _ *user) {
	var in travelInput // in = input
	if !readJSON(w, r, &in) {
		return
	}
	if problem := in.problem(); problem != "" {
		fail(w, http.StatusBadRequest, problem, nil)
		return
	}
	find, err := s.router.newest(r.Context(), s)
	if err != nil {
		if r.Context().Err() == nil {
			fail(w, http.StatusInternalServerError, "database error", err)
		}
		return
	}
	day := ""
	if find == nil { // no timetable yet: only distances and walking
		find = travel.NewRouter(&travel.Timetable{})
	} else {
		day = find.Day
	}
	send(w, http.StatusOK, map[string]any{"day": day, "answers": find.Find(in.From, in.Targets)})
}

// lines returns the public transport lines and all places (stops, shops, schools ...)
// as a vector tile. Far away there are only trains; the rest comes when you are closer.
func (s *Server) lines(w http.ResponseWriter, r *http.Request) {
	z, errZ := strconv.Atoi(r.PathValue("z"))
	x, errX := strconv.Atoi(r.PathValue("x"))
	y, errY := strconv.Atoi(r.PathValue("y"))
	if errZ != nil || errX != nil || errY != nil || z < 7 || z > 14 || x < 0 || y < 0 || x >= 1<<z || y >= 1<<z {
		fail(w, http.StatusBadRequest, "bad tile number", nil)
		return
	}
	var body []byte
	err := s.db.QueryRowContext(r.Context(), `
		WITH box AS (SELECT ST_TileEnvelope($1, $2, $3) AS b),
		ways AS (
			SELECT l.name, l.mode, l.color, ST_AsMVTGeom(ST_Transform(l.geom, 3857), box.b, 4096, 128) AS geom
			FROM transport_line l, box
			WHERE l.geom && ST_Transform(box.b, 4326) AND ($1 >= 11 OR l.mode <> 'Bus')
			ORDER BY l.mode = 'Bus' DESC, l.name),
		places AS (
			SELECT p.kind, coalesce(p.name, '') AS name, p.lines, ST_AsMVTGeom(ST_Transform(p.geom, 3857), box.b, 4096, 128) AS geom
			FROM place p, box
			WHERE p.geom && ST_Transform(box.b, 4326) AND ($1 >= 13 OR $1 >= 10 AND p.kind = 'station')
			ORDER BY p.kind <> 'station', p.kind)
		SELECT coalesce((SELECT ST_AsMVT(ways, 'ways') FROM ways WHERE geom IS NOT NULL), '')
		    || coalesce((SELECT ST_AsMVT(places, 'places') FROM places WHERE geom IS NOT NULL), '')`, z, x, y).Scan(&body)
	if err != nil {
		if r.Context().Err() == nil {
			fail(w, http.StatusInternalServerError, "database error", err)
		}
		return
	}
	w.Header().Set("Content-Type", "application/vnd.mapbox-vector-tile")
	cacheVersion(w, r)
	_, _ = w.Write(body)
}

// search finds places by their name: districts, stops, schools, shops ...
func (s *Server) search(w http.ResponseWriter, r *http.Request) {
	text := strings.TrimSpace(r.URL.Query().Get("q"))
	if len([]rune(text)) < 2 || len(text) > 100 {
		send(w, http.StatusOK, []string{})
		return
	}
	// % and _ have a special meaning in LIKE.
	like := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
	s.queryJSON(w, r, `
		SELECT coalesce(json_agg(json_build_object('name', name, 'kind', kind, 'near', near, 'lng', ST_X(geom), 'lat', ST_Y(geom)) ORDER BY rank, name, near), '[]'::json)
		FROM (SELECT * FROM (
			SELECT DISTINCT ON (f.name, f.kind, ST_SnapToGrid(f.geom, 0.01)) f.name, f.kind, f.geom, d.name AS near,
			       CASE f.kind WHEN 'area' THEN 0 WHEN 'station' THEN 1 WHEN 'bus' THEN 2 ELSE 3 END + CASE WHEN f.name ILIKE $1 || '%' THEN 0 ELSE 10 END AS rank
			FROM (
				SELECT name, kind, geom FROM place WHERE name ILIKE '%' || $1 || '%'
				UNION ALL
				-- Parts of a town, from the names of the land values.
				SELECT name, 'area', ST_Centroid(ST_Collect(ST_PointOnSurface(geom))) FROM zone WHERE kind = 'house' AND name ILIKE '%' || $1 || '%' GROUP BY name, municipality) f
			LEFT JOIN LATERAL (SELECT name FROM district WHERE ST_Intersects(district.geom, f.geom) LIMIT 1) d ON true
			ORDER BY f.name, f.kind, ST_SnapToGrid(f.geom, 0.01)) all_found ORDER BY rank, name LIMIT 12) x`, like)
}
