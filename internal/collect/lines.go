package collect

import (
	"archive/zip"
	"bytes"
	"cmp"
	"compress/gzip"
	"context"
	"database/sql"
	"encoding/gob"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"eigenland/internal/travel"
)

// line is one public transport line, for example U1.
type line struct{ name, mode, color string }

// linePath is the way of a line on the map. It can have several parts, because
// a line can have branches.
type linePath struct {
	line
	parts [][]Point // longitude, latitude
}

// rides collects everything for the route search and the map while we read stop_times.txt.
type rides struct {
	table    travel.Timetable
	stops    map[string]int32 // stop_id -> number in table.Stops
	lines    map[line]int32
	shapes   map[string]*shape  // shape_id -> how often it is used
	current  int32              // number of the current trip
	before   stopTime           // the last row of the same trip
	walkSeen map[[2]int32]int16 // from, to -> minutes
}

type shape struct {
	line  line
	trips int
	pairs [][2]string // stops next to each other, as names of whole stations
}

type stopTime struct {
	stop         int32
	station      string
	depart       int
	noEntry, yes bool // yes = this row exists
}

func newRides() *rides {
	return &rides{stops: map[string]int32{}, lines: map[line]int32{}, shapes: map[string]*shape{}, walkSeen: map[[2]int32]int16{}}
}

func (r *rides) addStop(id, name string, p Point) {
	r.stops[id] = int32(len(r.table.Stops))
	r.table.Stops = append(r.table.Stops, travel.Stop{Name: name, Lng: p.X, Lat: p.Y})
}

// startTrip begins a new ride. first is true if this is the first ride with this shape.
func (r *rides) startTrip(l line, shapeID string) (first bool) { // l = line
	number, ok := r.lines[l]
	if !ok {
		number = int32(len(r.table.Lines))
		r.lines[l] = number
		r.table.Lines = append(r.table.Lines, travel.Line{Name: l.name, Mode: l.mode})
	}
	r.current = int32(len(r.table.Trips))
	r.table.Trips = append(r.table.Trips, number)
	r.before = stopTime{}
	if shapeID == "" {
		return false
	}
	s := r.shapes[shapeID] // s = shape
	if s == nil {
		s = &shape{line: l}
		r.shapes[strings.Clone(shapeID)] = s
		first = true
	}
	s.trips++
	return first
}

// addTime adds the next stop of the current ride.
func (r *rides) addTime(id, station, arrive, depart, pickup, dropOff string, shapeID string, first bool) {
	number, known := r.stops[id]
	at, okArrive := clockMinutes(arrive)
	leave, okLeave := clockMinutes(depart)
	if !known || !okArrive || !okLeave {
		return
	}
	// 0 or empty = normal, 3 = tell the driver. 1 = not possible, 2 = you must call before.
	possible := func(kind string) bool { return kind == "" || kind == "0" || kind == "3" }
	if b := r.before; b.yes {
		if b.depart >= travel.FirstHop && b.depart < travel.LastHop && at >= b.depart {
			r.table.Hops = append(r.table.Hops, travel.Hop{From: b.stop, To: number, Trip: r.current,
				Dep: int16(b.depart), Arr: int16(at), NoEntry: b.noEntry, NoExit: !possible(dropOff)})
		}
		if first && b.station != station {
			s := r.shapes[shapeID]
			s.pairs = append(s.pairs, [2]string{b.station, strings.Clone(station)})
		}
	}
	r.before = stopTime{stop: number, station: strings.Clone(station), depart: leave, noEntry: !possible(pickup), yes: true}
}

// clockMinutes reads "7:05:00". After midnight the hours go on: "24:10:00".
func clockMinutes(text string) (int, bool) {
	parts := strings.Split(strings.TrimSpace(text), ":")
	if len(parts) != 3 {
		return 0, false
	}
	hour, errHour := strconv.Atoi(parts[0])
	minute, errMinute := strconv.Atoi(parts[1])
	return hour*60 + minute, errHour == nil && errMinute == nil
}

// sameStation is used when the timetable has no change time between two
// platforms of one station. It is a careful guess.
const sameStation = 4

// readWalks reads the official change times.
func (r *rides) readWalks(archive *zip.Reader, keyOf func(string) string) error {
	add := func(from, to int32, minutes int16) {
		key := [2]int32{from, to}
		if old, ok := r.walkSeen[key]; from != to && (!ok || minutes < old) {
			r.walkSeen[key] = minutes
		}
	}
	if err := readCSV(archive, "transfers.txt", func(get func(string) string) error {
		from, okFrom := r.stops[get("from_stop_id")]
		to, okTo := r.stops[get("to_stop_id")]
		seconds, err := strconv.Atoi(get("min_transfer_time"))
		// Rows for single lines or rides are exceptions; the normal time is the safe one.
		if okFrom && okTo && err == nil && get("transfer_type") == "2" && seconds < 3600 &&
			get("from_route_id") == "" && get("to_route_id") == "" && get("from_trip_id") == "" && get("to_trip_id") == "" {
			add(from, to, int16((seconds+59)/60))
		}
		return nil
	}); err != nil {
		return err
	}
	stations := map[string][]int32{}
	for id, number := range r.stops {
		stations[keyOf(id)] = append(stations[keyOf(id)], number)
	}
	for _, platforms := range stations {
		for _, a := range platforms { // a, b = two platforms of one station
			for _, b := range platforms {
				if _, ok := r.walkSeen[[2]int32{a, b}]; !ok {
					add(a, b, sameStation)
				}
			}
		}
	}
	for key, minutes := range r.walkSeen {
		r.table.Walks = append(r.table.Walks, travel.Walk{From: key[0], To: key[1], Minutes: minutes})
	}
	slices.SortFunc(r.table.Walks, func(a, b travel.Walk) int { return cmp.Or(cmp.Compare(a.From, b.From), cmp.Compare(a.To, b.To)) })
	return nil
}

// readPaths reads the ways of the lines. A line has many shapes that are almost
// the same (other direction, shorter ride), so we take the most used one and
// then only shapes that go to new places.
func (r *rides) readPaths(archive *zip.Reader) ([]linePath, error) {
	ids := make([]string, 0, len(r.shapes))
	for id := range r.shapes {
		ids = append(ids, id)
	}
	slices.SortFunc(ids, func(a, b string) int {
		return cmp.Or(cmp.Compare(r.shapes[b].trips, r.shapes[a].trips), cmp.Compare(a, b))
	})
	seen := map[line]map[[2]string]bool{}
	wanted := map[string][]pathPoint{}
	for _, id := range ids {
		s := r.shapes[id]
		if seen[s.line] == nil {
			seen[s.line] = map[[2]string]bool{}
		}
		fresh := false
		for _, pair := range s.pairs {
			back := [2]string{pair[1], pair[0]}
			fresh = fresh || !seen[s.line][pair] && !seen[s.line][back]
		}
		if !fresh {
			continue
		}
		for _, pair := range s.pairs {
			seen[s.line][pair] = true
		}
		wanted[id] = []pathPoint{}
	}
	if err := readCSV(archive, "shapes.txt", func(get func(string) string) error {
		id := get("shape_id")
		points, ok := wanted[id]
		if !ok {
			return nil
		}
		lat, errLat := strconv.ParseFloat(get("shape_pt_lat"), 64)
		lng, errLng := strconv.ParseFloat(get("shape_pt_lon"), 64)
		number, errNumber := strconv.Atoi(get("shape_pt_sequence"))
		if errLat == nil && errLng == nil && errNumber == nil {
			wanted[strings.Clone(id)] = append(points, pathPoint{Point{lng, lat}, number})
		}
		return nil
	}); err != nil {
		return nil, err
	}
	byLine := map[line]*linePath{}
	var paths []linePath
	var order []line
	for _, id := range ids {
		points := wanted[id]
		if len(points) < 2 {
			continue
		}
		slices.SortFunc(points, func(a, b pathPoint) int { return a.number - b.number })
		part := make([]Point, len(points))
		for i, p := range points { // p = point
			part[i] = p.Point
		}
		l := r.shapes[id].line // l = line
		if byLine[l] == nil {
			byLine[l] = &linePath{line: l}
			order = append(order, l)
		}
		byLine[l].parts = append(byLine[l].parts, part)
	}
	for _, l := range order {
		paths = append(paths, *byLine[l])
	}
	return paths, nil
}

type pathPoint struct {
	Point
	number int
}

// saveLines saves the ways of the lines and the timetable for the route search.
func (c *Collector) saveLines(ctx context.Context, src Source, jobID int64, table *travel.Timetable, paths []linePath) error {
	var packed bytes.Buffer
	zipped := gzip.NewWriter(&packed)
	if err := gob.NewEncoder(zipped).Encode(table); err != nil {
		return err
	}
	if err := zipped.Close(); err != nil {
		return err
	}
	tx, err := c.db.BeginTx(ctx, nil) // tx = transaction
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM transport_line WHERE source = $1`, src.Key); err != nil {
		return err
	}
	for _, path := range paths {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO transport_line (source, name, mode, color, job_id, geom)
			SELECT $1, $2, $3, nullif($4, ''), $5, ST_Multi(g) FROM (
				-- PostGIS loses a line that goes exactly north, so a line inside the box is not cut.
				SELECT CASE WHEN ST_Covers(box, line) THEN line ELSE ST_CollectionExtract(ST_Intersection(line, box), 2) END g
				FROM (SELECT ST_Simplify(ST_GeomFromText($6, 4326), 0.00005) line, ST_Expand(ST_Envelope(collect_geom), 0.1) box
				      FROM collection_area WHERE id = 1) y) x
			WHERE NOT ST_IsEmpty(g)`, src.Key, path.name, path.mode, path.color, jobID, lineWKT(path.parts)); err != nil {
			return fmt.Errorf("save line %s: %w", path.name, err)
		}
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO timetable (source, job_id, data) VALUES ($1, $2, $3)
		ON CONFLICT (source) DO UPDATE SET job_id = excluded.job_id, data = excluded.data`, src.Key, jobID, packed.Bytes()); err != nil {
		return err
	}
	return tx.Commit()
}

func lineWKT(parts [][]Point) string {
	var b strings.Builder // b = builder
	b.WriteString("MULTILINESTRING(")
	for i, part := range parts {
		if i > 0 {
			b.WriteByte(',')
		}
		for j, p := range part { // p = point
			b.WriteByte("(,"[min(j, 1)])
			fmt.Fprintf(&b, "%.6f %.6f", p.X, p.Y)
		}
		b.WriteByte(')')
	}
	b.WriteByte(')')
	return b.String()
}

// LoadTimetable reads the saved timetable. It returns nil if there is none, or
// if the caller already has the newest one (job).
func LoadTimetable(ctx context.Context, db *sql.DB, have int64) (*travel.Timetable, int64, error) {
	var job int64
	var packed []byte
	err := db.QueryRowContext(ctx, `SELECT job_id, CASE WHEN job_id <> $1 THEN data END FROM timetable ORDER BY source LIMIT 1`, have).Scan(&job, &packed)
	if err == sql.ErrNoRows {
		return nil, 0, nil
	}
	if err != nil || packed == nil {
		return nil, job, err
	}
	zipped, err := gzip.NewReader(bytes.NewReader(packed))
	if err != nil {
		return nil, 0, err
	}
	var table travel.Timetable
	if err := gob.NewDecoder(zipped).Decode(&table); err != nil {
		return nil, 0, fmt.Errorf("read timetable: %w", err)
	}
	return &table, job, nil
}
