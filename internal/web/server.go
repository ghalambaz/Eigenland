// Package web is the HTTP API and serves the built UI.
package web

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"eigenland/internal/agent"
	"eigenland/internal/book"
	"eigenland/internal/collect"
	"eigenland/internal/directory"
)

type Server struct {
	db        *sql.DB
	collector *collect.Collector
	lookup    *collect.Lookup
	router    router
	ui        fs.FS
	jobs      context.Context // lives as long as the app, not as one request
	logins    logins
	library   library
	directory *directory.Directory
	assistant Assistant
	local     LocalModel
	helper    *agent.Client
	// One question at a time for the local model, two for the Claude login of the admin.
	localSlots, claudeSlots chan struct{}
}

func New(jobs context.Context, db *sql.DB, collector *collect.Collector, ui fs.FS, text *book.Book, companies *directory.Directory, ai Assistant, local LocalModel, helper *agent.Client) http.Handler {
	s := &Server{db: db, collector: collector, lookup: collect.NewLookup(db), ui: ui, jobs: jobs, logins: newLogins(), directory: companies, assistant: ai,
		local: local, helper: helper, localSlots: make(chan struct{}, 1), claudeSlots: make(chan struct{}, 2)}
	s.library.set(text, nil)
	s.loadBook(jobs)
	mux := http.NewServeMux() // mux = multiplexer, the router
	mux.HandleFunc("GET /health", s.health)
	mux.HandleFunc("GET /api/districts", s.districts)
	mux.HandleFunc("GET /api/state", s.state)
	mux.HandleFunc("GET /api/at", s.at)
	mux.HandleFunc("GET /api/lines/{z}/{x}/{y}", s.lines)
	mux.HandleFunc("POST /api/road", s.needs(false, s.road))
	mux.HandleFunc("GET /api/around", s.around)
	mux.HandleFunc("GET /api/search", s.search)
	mux.HandleFunc("POST /api/travel", s.needs(false, s.travel))
	mux.HandleFunc("GET /api/ground", s.live(s.lookup.Ground))
	mux.HandleFunc("GET /api/history", s.live(s.lookup.History))
	mux.HandleFunc("GET /api/tiles/{z}/{x}/{y}", s.tile)
	mux.HandleFunc("PUT /api/admin/area", s.adminOnly(s.saveArea))
	mux.HandleFunc("PUT /api/admin/values", s.adminOnly(s.saveValues))
	mux.HandleFunc("GET /api/login", s.loginState)
	mux.HandleFunc("POST /api/login", s.doLogin)
	mux.HandleFunc("POST /api/logout", s.doLogout)
	mux.HandleFunc("POST /api/users", s.addUser)
	mux.HandleFunc("PUT /api/settings", s.needs(false, s.saveSettings))
	mux.HandleFunc("PUT /api/admin/users", s.needs(true, s.setAdmin))
	mux.HandleFunc("GET /api/directory", s.needs(false, s.readDirectory))
	mux.HandleFunc("GET /api/companies", s.needs(false, s.companies))
	mux.HandleFunc("POST /api/companies", s.needs(false, s.saveCompany))
	mux.HandleFunc("PUT /api/companies/{id}", s.needs(false, s.saveCompany))
	mux.HandleFunc("DELETE /api/companies/{id}", s.needs(false, s.deleteCompany))
	mux.HandleFunc("GET /api/plots", s.needs(false, s.plots))
	mux.HandleFunc("POST /api/plots", s.needs(false, s.savePlot))
	mux.HandleFunc("PUT /api/plots/{id}", s.needs(false, s.savePlot))
	mux.HandleFunc("DELETE /api/plots/{id}", s.needs(false, s.deletePlot))
	mux.HandleFunc("PUT /api/plots/{id}/vote", s.needs(false, s.votePlot))
	mux.HandleFunc("PUT /api/plots/{id}/step", s.needs(false, s.stepPlot))
	mux.HandleFunc("GET /api/searches", s.needs(false, s.searches))
	mux.HandleFunc("POST /api/searches", s.needs(false, s.addSearch))
	mux.HandleFunc("PUT /api/searches/check", s.needs(false, s.checkSearch))
	mux.HandleFunc("DELETE /api/searches/{id}", s.needs(false, s.deleteSearch))
	mux.HandleFunc("GET /api/notes", s.needs(false, s.notes))
	mux.HandleFunc("POST /api/notes", s.needs(false, s.saveNote))
	mux.HandleFunc("PUT /api/notes/{id}", s.needs(false, s.saveNote))
	mux.HandleFunc("DELETE /api/notes/{id}", s.needs(false, s.deleteNote))
	mux.HandleFunc("POST /api/advice", s.needs(false, s.advice))
	mux.HandleFunc("GET /api/book", s.needs(false, s.readBook))
	mux.HandleFunc("GET /api/book/zip", s.needs(false, s.bookZip))
	mux.HandleFunc("PUT /api/admin/book", s.needs(true, s.saveBook))
	mux.HandleFunc("DELETE /api/admin/book", s.needs(true, s.originalBook))
	mux.HandleFunc("GET /api/ai", s.needs(false, s.aiState))
	mux.HandleFunc("PUT /api/ai/key", s.needs(false, s.saveKey))
	mux.HandleFunc("DELETE /api/ai/key", s.needs(false, s.deleteKey))
	mux.HandleFunc("POST /api/ai/wish", s.needs(false, s.readWish))
	mux.HandleFunc("POST /api/ai/web", s.needs(false, s.searchWeb))
	mux.HandleFunc("POST /api/find", s.needs(false, s.find))
	mux.HandleFunc("POST /api/ask", s.needs(false, s.ask))
	// No login here: "make collect" uses it, and it only starts a download.
	mux.HandleFunc("POST /api/admin/collect/{source}", s.collect)
	mux.HandleFunc("GET /", s.page)
	return sameSite(mux)
}

// sameSite blocks changes that another website tries to send through your
// browser.
func sameSite(next http.Handler) http.Handler {
	return http.NewCrossOriginProtection().Handler(next)
}

func fail(w http.ResponseWriter, code int, message string, err error) {
	if err != nil {
		log.Printf("%s: %v", message, err)
	}
	w.Header().Set("Cache-Control", "no-store")
	send(w, code, map[string]string{"error": message})
}

func send(w http.ResponseWriter, code int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(value)
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	var version string
	if err := s.db.QueryRowContext(ctx, `SELECT postgis_lib_version()`).Scan(&version); err != nil {
		fail(w, http.StatusServiceUnavailable, "database does not answer", err)
		return
	}
	send(w, http.StatusOK, map[string]string{"status": "ok", "postgis": version})
}

// queryJSON sends the result of a query that builds the whole JSON itself.
func (s *Server) queryJSON(w http.ResponseWriter, r *http.Request, query string, args ...any) {
	var body []byte
	if err := s.db.QueryRowContext(r.Context(), query, args...).Scan(&body); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(body)
}

// districts returns all district borders. "active" = touches the collection
// area. "whole" = lies inside it (98%: Hamburg owns a small island far away).
// "value" is the median land value for houses, or null without data.
func (s *Server) districts(w http.ResponseWriter, r *http.Request) {
	cacheVersion(w, r)
	s.queryJSON(w, r, `
		SELECT json_build_object('type', 'FeatureCollection', 'features', json_agg(json_build_object(
			'type', 'Feature',
			'properties', json_build_object('id', d.id, 'name', d.name, 'state', d.state, 'value', v.value,
				'active', i.size > 10000, 'whole', i.size > 0.98 * ST_Area(d.geom::geography)),
			'geometry', ST_AsGeoJSON(d.geom, 5)::json) ORDER BY d.id))
		FROM district d CROSS JOIN collection_area a
		CROSS JOIN LATERAL (SELECT CASE WHEN ST_Intersects(d.geom, a.geom) THEN ST_Area(ST_Intersection(d.geom, a.geom)::geography) ELSE 0 END AS size) i
		LEFT JOIN LATERAL (
			SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY z.value) AS value
			FROM zone z WHERE z.kind = 'house' AND z.state = d.state
			  AND ST_Intersects(d.geom, ST_PointOnSurface(z.geom))) v ON true
		WHERE a.id = 1`)
}

// state returns what the UI needs at start: area, sources and general values.
func (s *Server) state(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var label string
	var geometry json.RawMessage
	var bounds json.RawMessage
	var updated time.Time
	err := s.db.QueryRowContext(ctx, `
		SELECT label, ST_AsGeoJSON(geom, 5)::json, updated_at, (
			-- The view ignores small far parts: Hamburg owns an island in the North Sea.
			SELECT json_build_array(ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)) FROM (
				SELECT ST_Extent(part.geom) e FROM ST_Dump(a.geom) part
				WHERE ST_Area(part.geom) > 0.05 * ST_Area(a.geom)) x)
		FROM collection_area a WHERE id = 1`).Scan(&label, &geometry, &updated, &bounds)
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}

	type sourceState struct {
		collect.Source
		Links    []string   `json:"links"`
		Status   string     `json:"status"` // none, running, ok or failed
		Message  string     `json:"message"`
		Zones    int        `json:"zones"`
		LastOK   *time.Time `json:"lastOk"`
		InArea   bool       `json:"inArea"`
		Finished *time.Time `json:"finishedAt"`
	}
	sources := []sourceState{}
	covered := map[string]bool{}
	for _, src := range s.collector.Sources() {
		if src.Kind == "land" {
			covered[src.State] = true
		}
		item := sourceState{Source: src, Links: src.Links()}
		err := s.db.QueryRowContext(ctx, `
			SELECT coalesce(j.status, 'none'), coalesce(j.message, ''), j.finished_at,
			       (SELECT count(*) FROM zone WHERE source = $1) + (SELECT count(*) FROM place WHERE source = $1)
			       + (SELECT count(*) FROM flood WHERE source = $1) + (SELECT count(*) FROM noise WHERE source = $1)
			       + (SELECT count(*) FROM people WHERE source = $1),
			       (SELECT max(finished_at) FROM job WHERE source = $1 AND status = 'ok' AND started_at > $2)
			FROM (SELECT 1) one LEFT JOIN LATERAL
			     (SELECT * FROM job WHERE source = $1 ORDER BY id DESC LIMIT 1) j ON true`,
			src.Key, src.Since).Scan(&item.Status, &item.Message, &item.Finished, &item.Zones, &item.LastOK)
		if err != nil {
			fail(w, http.StatusInternalServerError, "database error", err)
			return
		}
		sources = append(sources, item)
	}

	missing := []string{} // states in the area that have no source yet
	rows, err := s.db.QueryContext(ctx, `
		SELECT DISTINCT d.state FROM district d, collection_area a
		WHERE ST_Intersects(d.geom, a.geom)
		  AND ST_Area(ST_Intersection(d.geom, a.geom)::geography) > 10000 ORDER BY 1`)
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var state string
		if err := rows.Scan(&state); err != nil {
			fail(w, http.StatusInternalServerError, "database error", err)
			return
		}
		if !covered[state] {
			missing = append(missing, state)
		}
		for i := range sources {
			if sources[i].In(state) {
				sources[i].InArea = true
			}
		}
	}
	if err := rows.Err(); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}

	var values json.RawMessage
	err = s.db.QueryRowContext(ctx, `SELECT value FROM setting WHERE key = 'values'`).Scan(&values)
	if errors.Is(err, sql.ErrNoRows) {
		values = json.RawMessage("null") // the UI uses its defaults
	} else if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	var version string
	if err := s.db.QueryRowContext(ctx, `
		SELECT $1 || '-' || floor(extract(epoch FROM greatest(
			(SELECT updated_at FROM collection_area WHERE id = 1),
			(SELECT max(finished_at) FROM job),
			(SELECT (value #>> '{}')::timestamptz FROM setting WHERE key = 'scored'))) * 1000)`, mapFormat).Scan(&version); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	send(w, http.StatusOK, map[string]any{
		"version":       version, // changes when the map has new data
		"area":          map[string]any{"label": label, "geometry": geometry, "bounds": bounds, "updatedAt": updated},
		"sources":       sources,
		"live":          collect.LiveLinks(),
		"missingStates": missing,
		"values":        values,
	})
}

// at answers a click on the map.
func (s *Server) at(w http.ResponseWriter, r *http.Request) {
	if lng, lat, ok := pointOf(w, r); ok {
		near := defaultNear
		if n, err := strconv.Atoi(r.URL.Query().Get("near")); err == nil && n >= 1 && n <= 10 { // n = number
			near = n
		}
		s.queryJSON(w, r, placeSQL, lng, lat, near)
	}
}

const defaultNear = 3 // how many places of each kind

func pointOf(w http.ResponseWriter, r *http.Request) (lng, lat float64, ok bool) {
	lng, errLng := strconv.ParseFloat(r.URL.Query().Get("lng"), 64)
	lat, errLat := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	if errLng != nil || errLat != nil || !(lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90) {
		fail(w, http.StatusBadRequest, "lng and lat must be numbers", nil)
		return 0, 0, false
	}
	return lng, lat, true
}

// live answers with data that we ask from the official services at this moment.
func (s *Server) live(ask func(ctx context.Context, lng, lat float64) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		lng, lat, ok := pointOf(w, r)
		if !ok {
			return
		}
		answer, err := ask(r.Context(), lng, lat)
		if err != nil {
			if r.Context().Err() == nil { // a new click cancels the old request
				fail(w, http.StatusInternalServerError, "database error", err)
			}
			return
		}
		send(w, http.StatusOK, answer)
	}
}

// placeSQL builds everything the app knows about one point ($1 = lng, $2 = lat, $3 = number of near places).
const placeSQL = `
	WITH p AS (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS pt),
	here AS (
		SELECT z.* FROM zone z, p WHERE ST_Intersects(z.geom, p.pt)
		ORDER BY z.kind = 'house' DESC, z.kind = 'flat' DESC, ST_Area(z.geom), z.ext_id)
	SELECT json_build_object(
		'inside', EXISTS (SELECT 1 FROM collection_area a, p WHERE ST_Intersects(a.geom, p.pt)),
		'district', (SELECT json_build_object('id', d.id, 'name', d.name, 'state', d.state)
		             FROM district d, p WHERE ST_Intersects(d.geom, p.pt) LIMIT 1),
		'zones', coalesce((SELECT json_agg(json_build_object(
			'id', source || '/' || ext_id, 'source', source, 'state', state, 'name', name,
			'municipality', municipality, 'value', value, 'kind', kind, 'use', use_text,
			'plotSize', plot_size, 'refDate', ref_date, 'priceScore', scores -> 'price')) FROM here), '[]'::json),
		'score', (SELECT area_scores(pt) FROM p),
		-- Distances are straight lines in metres. "near" = the nearest of each kind within 5 km.
		-- "walk" = minutes, an estimate: see the constants in travel/travel.go.
		'near', coalesce((SELECT json_object_agg(kind, list) FROM (
			SELECT kind, json_agg(json_build_object('name', name, 'distance', round(distance), 'walk', ceil(distance * 1.3 / 80), 'modes', modes,
			       'lines', lines, 'perHour', round(per_hour, 1)) ORDER BY distance) AS list
			FROM (SELECT *, row_number() OVER (PARTITION BY kind ORDER BY distance) AS place FROM (
				SELECT l.*, ST_Distance(l.geom::geography, p.pt::geography) AS distance
				FROM place l, p WHERE l.geom && ST_Expand(p.pt, 0.08, 0.046)) d WHERE distance <= 5000) n
			WHERE place <= $3::int GROUP BY kind) k), '{}'::json),
		'flood', coalesce((SELECT json_agg(json_build_object('kind', kind, 'name', name)) FROM (
			SELECT DISTINCT f.kind, f.name FROM flood f, p WHERE ST_Intersects(f.geom, p.pt)) f), '[]'::json),
		'noise', coalesce((SELECT json_agg(json_build_object('kind', kind, 'level', level) ORDER BY level DESC) FROM (
			SELECT n.kind, max(n.level) AS level FROM noise n, p WHERE ST_Intersects(n.geom, p.pt) GROUP BY n.kind) n), '[]'::json),
		'people', json_build_object(
			'square', (SELECT json_build_object('age', age, 'under18', under18, 'over65', over65, 'year', year)
			           FROM people e, p WHERE level = 'square' AND ST_Intersects(e.geom, p.pt) LIMIT 1),
			'town', (SELECT json_build_object('name', name, 'level', level, 'income', income, 'median', median, 'incomeYear', year, 'source', source)
			         FROM people e, p WHERE level <> 'square' AND ST_Intersects(e.geom, p.pt) LIMIT 1)))`

// mapFormat is a part of the data version. Change it when the content of
// tiles or districts changes, so no browser uses old saved ones.
const mapFormat = "5"

// cacheVersion lets the browser keep an answer when its address has the data
// version (?v=...). New data has a new version, so nothing old is shown.
func cacheVersion(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("v") != "" {
		w.Header().Set("Cache-Control", "private, max-age=2592000, immutable") // 30 days
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
}

// tile returns the house zones as a vector tile, the format the map uses.
// The tile holds the land value; the browser calculates the color from it,
// so a change of the house size recolors the map without a new request.
func (s *Server) tile(w http.ResponseWriter, r *http.Request) {
	z, errZ := strconv.Atoi(r.PathValue("z"))
	x, errX := strconv.Atoi(r.PathValue("x"))
	y, errY := strconv.Atoi(r.PathValue("y"))
	if errZ != nil || errX != nil || errY != nil || z < 7 || z > 16 || x < 0 || y < 0 || x >= 1<<z || y >= 1<<z {
		fail(w, http.StatusBadRequest, "bad tile number", nil)
		return
	}
	// Far away, less detail is enough: a grid of half a pixel, and no ids.
	extent := 4096
	if z < 12 {
		extent = 1024
	}
	var body []byte
	err := s.db.QueryRowContext(r.Context(), `
		WITH box AS (SELECT ST_TileEnvelope($1, $2, $3) AS b),
		shapes AS (
			SELECT DISTINCT ON (z.geom) CASE WHEN $1 >= 11 THEN z.source || '/' || z.ext_id END AS id, z.value::float8 AS value, z.state,
			       z.scores, -- every key becomes a value of the shape
			       ST_AsMVTGeom(ST_Transform(z.geom, 3857), box.b, $4, $4 / 16) AS geom
			FROM zone z, box
			WHERE z.kind = 'house' AND z.geom && ST_Transform(box.b, 4326)
			ORDER BY z.geom, z.value)
		SELECT coalesce((SELECT ST_AsMVT(shapes, 'zones', $4) FROM shapes WHERE geom IS NOT NULL), '')
		    || coalesce((SELECT ST_AsMVT(squares, 'cells', $4) FROM (
				SELECT c.scores,
				       ST_AsMVTGeom(ST_Transform(c.geom, 3857), box.b, $4, $4 / 16) AS geom
				FROM cell c, box WHERE c.geom && ST_Transform(box.b, 4326)) squares WHERE geom IS NOT NULL), '')`, z, x, y, extent).Scan(&body)
	if err != nil {
		if r.Context().Err() == nil { // moving the map cancels old requests
			fail(w, http.StatusInternalServerError, "database error", err)
		}
		return
	}
	w.Header().Set("Content-Type", "application/vnd.mapbox-vector-tile")
	cacheVersion(w, r)
	_, _ = w.Write(body)
}

func readJSON(w http.ResponseWriter, r *http.Request, into any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)) // dec = decoder
	dec.DisallowUnknownFields()
	if err := dec.Decode(into); err != nil {
		fail(w, http.StatusBadRequest, "could not read the request", err)
		return false
	}
	return true
}

// saveArea sets the collection area from district ids or from a drawn line.
// With "add" the new part is joined to the current area.
func (s *Server) saveArea(w http.ResponseWriter, r *http.Request) {
	var in struct { // in = input
		Label     string       `json:"label"`
		Districts []string     `json:"districts"`
		Line      [][2]float64 `json:"line"`
		Add       bool         `json:"add"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Label = strings.TrimSpace(in.Label)
	if in.Label == "" || len(in.Label) > 200 || (len(in.Districts) == 0) == (len(in.Line) == 0) {
		fail(w, http.StatusBadRequest, "send a label and either districts or a line", nil)
		return
	}
	collectGeom := "with_margin(s.g)"
	shape, arg := `SELECT ST_Union(geom) g FROM district WHERE id IN (SELECT jsonb_array_elements_text($2::jsonb))`, any(nil)
	if len(in.Line) > 0 {
		if len(in.Line) < 3 {
			fail(w, http.StatusBadRequest, "a drawn area needs at least 3 points", nil)
			return
		}
		arg = map[string]any{"type": "Polygon", "coordinates": [][][2]float64{append(in.Line, in.Line[0])}}
		collectGeom = "ST_Multi(ST_CollectionExtract(s.g, 3))"
		// Cut away what is outside Germany.
		shape = `SELECT ST_Intersection(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($2::text), 4326)), 3),
		         (SELECT ST_Union(geom) FROM district)) g`
	} else {
		arg = in.Districts
	}
	geom := "s.g" // geom = geometry
	if in.Add {
		geom = "ST_Union(collection_area.geom, s.g)"
		collectGeom = "ST_Multi(ST_CollectionExtract(ST_Union(collection_area.collect_geom, " + collectGeom + "), 3))"
	}
	argJSON, err := json.Marshal(arg)
	if err != nil {
		fail(w, http.StatusBadRequest, "could not read the area", err)
		return
	}
	tx, err := s.db.BeginTx(r.Context(), nil) // tx = transaction
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(r.Context(), `
		UPDATE collection_area SET label = $1, updated_at = now(),
			geom = ST_Multi(ST_CollectionExtract(`+geom+`, 3)), collect_geom = `+collectGeom+`
		FROM (`+shape+`) s
		WHERE id = 1 AND s.g IS NOT NULL AND NOT ST_IsEmpty(ST_CollectionExtract(s.g, 3))`, in.Label, string(argJSON))
	if err != nil {
		fail(w, http.StatusBadRequest, "this area is not valid", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusBadRequest, "this area is empty or not in Germany", nil)
		return
	}
	if _, err := tx.ExecContext(r.Context(), `
		DELETE FROM zone z USING collection_area a WHERE NOT ST_Intersects(z.geom, a.collect_geom);
		DELETE FROM place p USING collection_area a WHERE NOT ST_Intersects(p.geom, a.collect_geom);
		DELETE FROM flood f USING collection_area a WHERE NOT ST_Intersects(f.geom, a.collect_geom);
		DELETE FROM noise n USING collection_area a WHERE NOT ST_Intersects(n.geom, a.collect_geom);
		UPDATE job SET area = ST_Intersection(area, a.collect_geom) FROM collection_area a WHERE area IS NOT NULL`); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	if err := s.collector.StartDue(s.jobs); err != nil {
		log.Printf("start collectors: %v", err)
	}
	s.state(w, r)
}

func (s *Server) saveValues(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Interest           float64 `json:"interest"`
		Repayment          float64 `json:"repayment"`
		OldInterest        float64 `json:"oldInterest"`
		GovernmentLoan     float64 `json:"governmentLoan"`
		GovernmentInterest float64 `json:"governmentInterest"`
		FreeMonths         float64 `json:"freeMonths"`
		BuildingAttached   float64 `json:"buildingAttached"`
		BuildingSeparate   float64 `json:"buildingSeparate"`
		Basement           float64 `json:"basement"`
		Garage             float64 `json:"garage"`
		PlantedFlatRoof    float64 `json:"plantedFlatRoof"`
		HeatPump           float64 `json:"heatPump"`
		Solar              float64 `json:"solar"`
		Workshop           float64 `json:"workshop"`
		LandMarketFactor   float64 `json:"landMarketFactor"`
		SideCostsPercent   float64 `json:"sideCostsPercent"`
		OutsideWork        float64 `json:"outsideWork"`
		MaxPaymentPercent  float64 `json:"maxPaymentPercent"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if in.Interest < 0 || in.Interest > 20 || in.Repayment <= 0 || in.Repayment > 20 ||
		in.OldInterest < 0 || in.OldInterest > 20 || in.GovernmentInterest < 0 || in.GovernmentInterest > 20 ||
		in.GovernmentLoan < 0 || in.FreeMonths < 0 || in.FreeMonths > 60 ||
		in.BuildingAttached <= 0 || in.BuildingSeparate <= 0 || in.Basement < 0 || in.Garage < 0 ||
		in.PlantedFlatRoof < 0 || in.HeatPump < 0 || in.Solar < 0 || in.Workshop < 0 || in.LandMarketFactor <= 0 || in.SideCostsPercent < 0 ||
		in.OutsideWork < 0 || in.MaxPaymentPercent <= 0 || in.MaxPaymentPercent > 100 {
		fail(w, http.StatusBadRequest, "one of the values is not possible", nil)
		return
	}
	body, _ := json.Marshal(in)
	if _, err := s.db.ExecContext(r.Context(), `
		INSERT INTO setting (key, value) VALUES ('values', $1::jsonb)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`, string(body)); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	s.state(w, r)
}

func (s *Server) collect(w http.ResponseWriter, r *http.Request) {
	if !s.collector.Start(s.jobs, r.PathValue("source")) {
		fail(w, http.StatusNotFound, "unknown source", nil)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

// page serves the built UI.
func (s *Server) page(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if strings.HasPrefix(name, "api/") {
		fail(w, http.StatusNotFound, "unknown address", nil)
		return
	}
	if name != "" {
		if info, err := fs.Stat(s.ui, name); err == nil && !info.IsDir() {
			http.ServeFileFS(w, r, s.ui, name)
			return
		}
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFileFS(w, r, s.ui, "index.html")
}
