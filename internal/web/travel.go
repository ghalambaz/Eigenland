package web

import (
	"context"
	"net/http"
	"strconv"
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

// travel finds the way from one point to the places of the user.
func (s *Server) travel(w http.ResponseWriter, r *http.Request, _ *user) {
	var in struct { // in = input
		From    travel.Point   `json:"from"`
		Targets []travel.Point `json:"targets"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	for _, p := range append([]travel.Point{in.From}, in.Targets...) { // p = point
		if p.Lng < 5 || p.Lng > 16 || p.Lat < 47 || p.Lat > 56 {
			fail(w, http.StatusBadRequest, "this place is not in Germany", nil)
			return
		}
	}
	if len(in.Targets) == 0 || len(in.Targets) > 10 {
		fail(w, http.StatusBadRequest, "send 1 to 10 places", nil)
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

// lines returns the public transport lines and stops as a vector tile. Far away
// there are only trains; buses and stops come when you are closer.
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
		stops AS (
			SELECT p.kind, p.name, p.lines, ST_AsMVTGeom(ST_Transform(p.geom, 3857), box.b, 4096, 128) AS geom
			FROM place p, box
			WHERE p.kind IN ('station', 'bus') AND p.geom && ST_Transform(box.b, 4326) AND ($1 >= 13 OR $1 >= 10 AND p.kind = 'station'))
		SELECT coalesce((SELECT ST_AsMVT(ways, 'ways') FROM ways WHERE geom IS NOT NULL), '')
		    || coalesce((SELECT ST_AsMVT(stops, 'stops') FROM stops WHERE geom IS NOT NULL), '')`, z, x, y).Scan(&body)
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
