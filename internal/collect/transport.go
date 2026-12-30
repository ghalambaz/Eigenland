package collect

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"eigenland/internal/travel"
)

// The hvv timetable has the format GTFS: CSV files in a zip. A route is a
// line, a trip is one ride of a line, stop_times has every stop of every trip.

// collectTransport saves each stop with its lines and departures per hour.
func (c *Collector) collectTransport(ctx context.Context, src Source, jobID int64) (string, error) {
	address, err := c.newestTimetable(ctx, src)
	if err != nil {
		return "", err
	}
	body, _, err := c.client.once(ctx, address)
	if err != nil {
		return "", err
	}
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return "", err
	}
	stops, rides, day, err := readTimetable(archive, time.Now())
	if err != nil {
		return "", err
	}
	paths, err := rides.readPaths(archive)
	if err != nil {
		return "", err
	}
	if err := c.saveLines(ctx, src, jobID, &rides.table, paths); err != nil {
		return "", err
	}
	return "departures counted for " + day.Format("Mon, 2 Jan 2006") + ", 6:00-20:00", c.savePlaces(ctx, src, jobID, stops)
}

// newestTimetable asks the open data catalog of Hamburg: every month there is a new file.
func (c *Collector) newestTimetable(ctx context.Context, src Source) (string, error) {
	body, err := c.client.get(ctx, src.URL, url.Values{"q": {"hvv gtfs"}, "rows": {"20"}, "sort": {"metadata_modified desc"}})
	if err != nil {
		return "", fmt.Errorf("catalog: %w", err)
	}
	var answer struct {
		Result struct {
			Results []struct {
				Name      string `json:"name"`
				Resources []struct {
					Format string `json:"format"`
					URL    string `json:"url"`
				} `json:"resources"`
			} `json:"results"`
		} `json:"result"`
	}
	if err := json.Unmarshal(body, &answer); err != nil {
		return "", fmt.Errorf("catalog: %w", err)
	}
	for _, data := range answer.Result.Results {
		if !strings.HasPrefix(data.Name, "hvv-fahrplandaten-gtfs") {
			continue
		}
		for _, file := range data.Resources {
			if strings.EqualFold(file.Format, "zip") {
				return file.URL, nil
			}
		}
	}
	return "", errors.New("no hvv timetable in the catalog")
}

// readCSV calls each for every row. get returns the value of a column.
func readCSV(archive *zip.Reader, name string, each func(get func(column string) string) error) error {
	file, err := archive.Open(name)
	if err != nil {
		return err
	}
	defer file.Close()
	reader := csv.NewReader(file)
	reader.ReuseRecord = true // faster: use the same memory for every row
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true // do not stop because of one strange name
	head, err := reader.Read()
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	index := map[string]int{}
	for i, column := range head {
		index[strings.Trim(column, "\ufeff\" ")] = i
	}
	for {
		row, err := reader.Read()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		if err := each(func(column string) string {
			if i, ok := index[column]; ok && i < len(row) {
				return row[i]
			}
			return ""
		}); err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
	}
}

var (
	subway  = regexp.MustCompile(`^U\d`)
	sTrain  = regexp.MustCompile(`^S\d`)
	station = regexp.MustCompile(`^[a-z]{2}:\d+:[^:]+`) // de:02000:11001 is the stop, the rest is the platform
)

func modeOf(line, routeType string) string {
	switch {
	case subway.MatchString(line):
		return "U-Bahn"
	case sTrain.MatchString(line):
		return "S-Bahn"
	}
	number, _ := strconv.Atoi(routeType)
	switch {
	case number == 0 || number >= 900 && number < 1000:
		return "Tram"
	case number == 1 || number >= 400 && number < 500:
		return "U-Bahn"
	case number == 109:
		return "S-Bahn"
	case number == 2 || number >= 100 && number < 200:
		return "Train"
	case number == 4 || number >= 1000 && number < 1300:
		return "Ferry"
	}
	return "Bus"
}

// colorOf returns the official color as "#1a962b". White means: no own color.
func colorOf(text string) string {
	if text = strings.ToLower(text); !hexColor.MatchString(text) || text == "ffffff" {
		return ""
	}
	return "#" + text
}

var hexColor = regexp.MustCompile(`^[0-9a-f]{6}$`)

const firstHour, lastHour = 6, 20 // we count departures from 6:00 to 19:59

// readTimetable counts the departures of one normal working day.
func readTimetable(archive *zip.Reader, now time.Time) (stops []place, all *rides, day time.Time, err error) {
	all = newRides()
	routes := map[string]line{}
	if err = readCSV(archive, "routes.txt", func(get func(string) string) error {
		name := get("route_short_name")
		if name == "" {
			name = get("route_long_name")
		}
		name = strings.Clone(name)
		routes[strings.Clone(get("route_id"))] = line{name, modeOf(name, get("route_type")), colorOf(get("route_color"))}
		return nil
	}); err != nil {
		return nil, nil, day, err
	}

	// Which services (groups of trips) run on which day?
	var days []time.Time
	for i := 1; i <= 42; i++ {
		if d := now.AddDate(0, 0, i); d.Weekday() >= time.Tuesday && d.Weekday() <= time.Thursday { // d = day
			days = append(days, d)
		}
	}
	runs := map[string][]bool{} // service -> runs on days[i]
	if err = readCSV(archive, "calendar.txt", func(get func(string) string) error {
		active := make([]bool, len(days))
		for i, d := range days {
			date := d.Format("20060102")
			active[i] = get(strings.ToLower(d.Weekday().String())) == "1" && date >= get("start_date") && date <= get("end_date")
		}
		runs[strings.Clone(get("service_id"))] = active
		return nil
	}); err != nil {
		return nil, nil, day, err
	}
	if err = readCSV(archive, "calendar_dates.txt", func(get func(string) string) error {
		i := slices.IndexFunc(days, func(d time.Time) bool { return d.Format("20060102") == get("date") })
		if i < 0 {
			return nil
		}
		service := get("service_id")
		if runs[service] == nil {
			runs[strings.Clone(service)] = make([]bool, len(days))
		}
		runs[service][i] = get("exception_type") == "1" // 1 = added, 2 = removed
		return nil
	}); err != nil {
		return nil, nil, day, err
	}

	type trip struct{ route, service, shape string }
	trips := map[string]trip{}
	perDay := make([]int, len(days)) // number of trips
	if err = readCSV(archive, "trips.txt", func(get func(string) string) error {
		t := trip{strings.Clone(get("route_id")), strings.Clone(get("service_id")), strings.Clone(get("shape_id"))} // t = trip
		trips[strings.Clone(get("trip_id"))] = t
		for i, active := range runs[t.service] {
			if active {
				perDay[i]++
			}
		}
		return nil
	}); err != nil {
		return nil, nil, day, err
	}
	// Holidays have fewer trips, so the day with the most trips is a normal one.
	best := 0
	for i := range days {
		if perDay[i] > perDay[best] {
			best = i
		}
	}
	if perDay[best] == 0 {
		return nil, nil, day, errors.New("the timetable has no trips in the next weeks")
	}
	day = days[best]

	type group struct { // all platforms of one stop
		name       string
		sum        Point
		platforms  int
		departures map[line]int
	}
	groups := map[string]*group{}
	keyOf := func(stop string) string {
		if key := station.FindString(stop); key != "" {
			return key
		}
		return stop
	}
	if err = readCSV(archive, "stops.txt", func(get func(string) string) error {
		lat, errLat := strconv.ParseFloat(get("stop_lat"), 64)
		lng, errLng := strconv.ParseFloat(get("stop_lon"), 64)
		if errLat != nil || errLng != nil {
			return nil
		}
		key := strings.Clone(keyOf(get("stop_id")))
		all.addStop(strings.Clone(get("stop_id")), strings.Clone(get("stop_name")), Point{lng, lat})
		g := groups[key] // g = group
		if g == nil {
			g = &group{name: strings.Clone(get("stop_name")), departures: map[line]int{}}
			groups[key] = g
		}
		g.sum.X += lng
		g.sum.Y += lat
		g.platforms++
		return nil
	}); err != nil {
		return nil, nil, day, err
	}

	// The rows of a trip follow each other. The last stop has no departure, so
	// we count a row only when the next row belongs to the same trip.
	lastTrip, lastStop, lastTime := "", "", ""
	active, first, shapeID := false, false, "" // of the current trip
	count := func() {
		hour, _, _ := strings.Cut(strings.TrimSpace(lastTime), ":")
		h, err := strconv.Atoi(hour) // h = hour
		t := trips[lastTrip]
		g := groups[keyOf(lastStop)]
		if err == nil && g != nil && h >= firstHour && h < lastHour && runs[t.service] != nil && runs[t.service][best] {
			l := routes[t.route] // l = line
			g.departures[line{name: l.name, mode: l.mode}]++
		}
	}
	if err = readCSV(archive, "stop_times.txt", func(get func(string) string) error {
		if get("trip_id") == lastTrip {
			if lastStop != "" {
				count()
			}
		} else {
			lastTrip = strings.Clone(get("trip_id"))
			t := trips[lastTrip]
			active = runs[t.service] != nil && runs[t.service][best]
			shapeID = t.shape
			if active {
				first = all.startTrip(routes[t.route], shapeID)
			}
		}
		if active {
			all.addTime(get("stop_id"), keyOf(get("stop_id")), get("arrival_time"), get("departure_time"), get("pickup_type"), get("drop_off_type"), shapeID, first)
		}
		lastStop, lastTime = strings.Clone(get("stop_id")), strings.Clone(get("departure_time"))
		if get("pickup_type") == "1" { // 1 = you can only get off here
			lastStop = ""
		}
		return nil
	}); err != nil {
		return nil, nil, day, err
	}

	if err = all.readWalks(archive, keyOf); err != nil {
		return nil, nil, day, err
	}
	all.table.Day = day.Format("2006-01-02")
	slices.SortStableFunc(all.table.Hops, func(a, b travel.Hop) int { return int(a.Dep) - int(b.Dep) })

	for key, g := range groups {
		if len(g.departures) == 0 {
			continue
		}
		lines, total := make([]line, 0, len(g.departures)), 0
		for l, n := range g.departures { // l = line, n = number
			lines = append(lines, l)
			total += n
		}
		sort.Slice(lines, func(i, j int) bool {
			a, b := g.departures[lines[i]], g.departures[lines[j]]
			return a > b || a == b && lines[i].name < lines[j].name
		})
		p := place{id: key, kind: "bus", name: g.name, // p = place
			point: Point{g.sum.X / float64(g.platforms), g.sum.Y / float64(g.platforms)}}
		var names, modes []string
		for _, l := range lines {
			names = append(names, l.name)
			if !slices.Contains(modes, l.mode) {
				modes = append(modes, l.mode)
			}
			if l.mode != "Bus" && l.mode != "Ferry" {
				p.kind = "station"
			}
		}
		perHour := float64(total) / (lastHour - firstHour)
		p.perHour, p.modes, p.lines = &perHour, strings.Join(modes, ", "), strings.Join(names, ", ")
		stops = append(stops, p)
	}
	sort.Slice(stops, func(i, j int) bool { return stops[i].id < stops[j].id })
	if len(stops) == 0 {
		return nil, nil, day, errors.New("the timetable has no departures")
	}
	return stops, all, day, nil
}
