package collect

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Lookup asks the official services about one clicked place. This data is too
// big or changes too often to collect it, so we ask when somebody needs it.
type Lookup struct {
	db     *sql.DB
	client Client
	// Addresses of the services. Tests change them.
	plansURL, waterURL, levelURL, soilURL, valuesURL string

	mu    sync.Mutex // mu = mutex, protects saved
	saved map[string]savedAnswer

	roadsURL  string
	roadPause time.Duration // between two requests to the routing service
	roadMu    sync.Mutex    // protects roadNext
	roadNext  time.Time     // when the next request is allowed
}

type savedAnswer struct {
	answer any
	until  time.Time
}

func NewLookup(db *sql.DB) *Lookup {
	return &Lookup{
		db:        db,
		client:    Client{HTTP: &http.Client{Timeout: 40 * time.Second}, Pause: 50 * time.Millisecond},
		plansURL:  "https://geodienste.hamburg.de/HH_WFS_Bebauungsplaene",
		waterURL:  "https://geodienste.hamburg.de/wfs_grundwasserflurabstand",
		levelURL:  "https://nibis.lbeg.de/net3/public/ogc.ashx",
		soilURL:   "https://umweltgeodienste.schleswig-holstein.de/WFS_BodenkundlicheKarten",
		valuesURL: "https://geodienste.hamburg.de/HH_WFS_Bodenrichtwerte",
		saved:     map[string]savedAnswer{},
		roadsURL:  roadsURL,
		roadPause: 1100 * time.Millisecond,
	}
}

// Status of an answer: ok, none (the service has nothing here), nosource (no
// open data for this state) or failed (the service did not answer).
type Plans struct {
	Status string `json:"status"`
	Source string `json:"source"`
	Items  []Plan `json:"items"`
}

// Plan is one building plan (Bebauungsplan).
type Plan struct {
	Name   string `json:"name"`
	Date   string `json:"date"`
	PDF    string `json:"pdf"`
	Reason string `json:"reason"` // PDF with the explanation (Begründung)
	Draft  bool   `json:"draft"`  // the city still works on it
}

// Water is what the official map says about groundwater.
type Water struct {
	Status string `json:"status"`
	Source string `json:"source"`
	Kind   string `json:"kind"`  // depth (Hamburg), level (Niedersachsen) or soil (Schleswig-Holstein)
	Value  string `json:"value"` // the original text of the map
	Risk   string `json:"risk"`  // for a basement: high, check or low
	Date   string `json:"date"`
}

type Ground struct {
	State string `json:"state"`
	Plans Plans  `json:"plans"`
	Water Water  `json:"water"`
}

type YearValue struct {
	Year  int     `json:"year"`
	Value float64 `json:"value"`
}

type History struct {
	State    string      `json:"state"`
	Status   string      `json:"status"`
	Source   string      `json:"source"`
	Street   string      `json:"street"`
	PlotSize *float64    `json:"plotSize"`
	Years    []YearValue `json:"years"`
}

// spotInfo is what our own database knows about the clicked point.
type spotInfo struct {
	x, y    float64 // metres, EPSG:25832
	state   string
	use     string // text of the land value zone, for example "EFH Ein- und Zweifamilienhäuser"
	value   float64
	refDate sql.NullTime
}

func (l *Lookup) spot(ctx context.Context, lng, lat float64) (spotInfo, error) {
	var s spotInfo
	err := l.db.QueryRowContext(ctx, `
		WITH p AS (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS pt)
		SELECT ST_X(ST_Transform(pt, 25832)), ST_Y(ST_Transform(pt, 25832)),
		       coalesce((SELECT d.state FROM district d WHERE ST_Intersects(d.geom, pt) LIMIT 1), ''),
		       coalesce(z.use_text, ''), coalesce(z.value::float8, 0), z.ref_date
		FROM p LEFT JOIN LATERAL (SELECT * FROM zone WHERE kind = 'house' AND ST_Intersects(geom, pt)
			ORDER BY ST_Area(geom), ext_id LIMIT 1) z ON true`, lng, lat).
		Scan(&s.x, &s.y, &s.state, &s.use, &s.value, &s.refDate)
	return s, err
}

// cached returns a saved answer of the last day, or asks again.
func (l *Lookup) cached(key string, ask func() (answer any, good bool, err error)) (any, error) {
	l.mu.Lock()
	old, ok := l.saved[key]
	l.mu.Unlock()
	if ok && time.Now().Before(old.until) {
		return old.answer, nil
	}
	answer, good, err := ask()
	if err != nil || !good {
		return answer, err // a failed answer must not stay
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.saved) >= 500 {
		clear(l.saved)
	}
	l.saved[key] = savedAnswer{answer, time.Now().Add(24 * time.Hour)}
	return answer, nil
}

// Ground asks for the building plan and the groundwater at one place.
func (l *Lookup) Ground(ctx context.Context, lng, lat float64) (any, error) {
	return l.cached(fmt.Sprintf("ground %.5f %.5f", lng, lat), func() (any, bool, error) {
		spot, err := l.spot(ctx, lng, lat)
		if err != nil {
			return nil, false, err
		}
		out := Ground{State: spot.state}
		var wg sync.WaitGroup // wg = wait group
		wg.Go(func() { out.Plans = l.plans(ctx, spot) })
		wg.Go(func() { out.Water = l.water(ctx, spot) })
		wg.Wait()
		return out, out.Plans.Status != "failed" && out.Water.Status != "failed", nil
	})
}

const hamburgCredit = "Freie und Hansestadt Hamburg, "

// around is a small box: a click has no size, but the services want one.
func around(x, y, metres float64) Box { return Box{x - metres, y - metres, x + metres, y + metres} }

func (l *Lookup) plans(ctx context.Context, spot spotInfo) Plans {
	out := Plans{Status: "nosource", Items: []Plan{}}
	if spot.state != "Hamburg" {
		return out
	}
	out.Source = hamburgCredit + "Behörde für Stadtentwicklung und Wohnen, dl-de/by-2-0"
	for _, list := range []struct {
		name  string
		draft bool
	}{{"app:hh_hh_festgestellt", false}, {"app:prosin_imverfahren", true}} {
		page, err := l.client.features(ctx, Source{URL: l.plansURL}, list.name, 0, around(spot.x, spot.y, 1))
		if err != nil {
			out.Status = "failed"
			return out
		}
		for _, feature := range page.Features {
			plan := Plan{
				Name: feature.first("geltendes_planrecht", "plan"), Date: feature.first("feststellungsdatum"),
				PDF: webLink(feature.first("planrecht", "hotlink_iv")), Reason: webLink(feature.first("begruendung")), Draft: list.draft,
			}
			if plan.Name != "" && feature.contains(spot.x, spot.y) {
				out.Items = append(out.Items, plan)
			}
		}
	}
	// The newest plan first, because it replaces an older one.
	slices.SortStableFunc(out.Items, func(a, b Plan) int { return cmp.Compare(b.Date, a.Date) })
	out.Status = "ok"
	if len(out.Items) == 0 {
		out.Status = "none"
	}
	return out
}

// webLink accepts only addresses of web pages.
func webLink(text string) string {
	if strings.HasPrefix(text, "https://") || strings.HasPrefix(text, "http://") {
		return text
	}
	return ""
}

func (l *Lookup) water(ctx context.Context, spot spotInfo) Water {
	switch spot.state {
	case "Hamburg":
		return l.waterDepth(ctx, spot)
	case "Niedersachsen":
		return l.waterLevel(ctx, spot)
	case "Schleswig-Holstein":
		return l.waterSoil(ctx, spot)
	}
	return Water{Status: "nosource"}
}

func (l *Lookup) waterDepth(ctx context.Context, spot spotInfo) Water {
	out := Water{Status: "failed", Kind: "depth", Source: hamburgCredit + "BUKEA, dl-de/by-2-0"}
	page, err := l.client.features(ctx, Source{URL: l.waterURL}, "de.hh.up:grundwasserflurabstand_min", 0, around(spot.x, spot.y, 1))
	if err != nil {
		return out
	}
	out.Status = "none"
	for _, feature := range page.Features {
		if text := feature.first("klasse_in_m_unter_gok"); text != "" && feature.contains(spot.x, spot.y) {
			out.Status, out.Value, out.Risk, out.Date = "ok", text, depthRisk(text), feature.first("stand_bearbeitung")
			break
		}
	}
	return out
}

var firstNumber = regexp.MustCompile(`\d+(,\d+)?`)

// depthRisk reads "3,0 bis 4,0" (metres below the ground). A basement needs about
// 3 m, and the groundwater can come higher than on the map.
func depthRisk(text string) string {
	depth, ok := number(firstNumber.FindString(text))
	lower := strings.ToLower(text)
	switch {
	case strings.Contains(text, "<") || strings.Contains(lower, "unter") || strings.Contains(lower, "kleiner"):
		return "high" // "less than ..." is only used for the smallest class
	case !ok:
		return "check"
	case depth < 3:
		return "high"
	case depth < 5:
		return "check"
	}
	return "low"
}

var levelLine = regexp.MustCompile(`(?m)^GWS\s*:\s*(\d)\s*$`)

func (l *Lookup) waterLevel(ctx context.Context, spot spotInfo) Water {
	out := Water{Status: "failed", Kind: "level", Source: "Landesamt für Bergbau, Energie und Geologie (LBEG), BK50 Grundwasserstufe, © GeoBasis-DE/LVermGeo SH/CC BY 4.0"}
	box := around(spot.x, spot.y, 50)
	body, err := l.client.get(ctx, l.levelURL, url.Values{
		"NodeId": {"1018"}, "Service": {"WMS"}, "Version": {"1.1.1"}, "Request": {"GetFeatureInfo"},
		"Layers": {"L838"}, "Query_Layers": {"L838"}, "Styles": {""}, "SRS": {"EPSG:25832"},
		"BBOX":  {fmt.Sprintf("%.1f,%.1f,%.1f,%.1f", box.MinX, box.MinY, box.MaxX, box.MaxY)},
		"WIDTH": {"101"}, "HEIGHT": {"101"}, "X": {"50"}, "Y": {"50"}, "FEATURE_COUNT": {"1"}, "INFO_FORMAT": {"text/plain"},
	})
	if err != nil || strings.Contains(string(body), "Exception") {
		return out
	}
	out.Status = "none"
	if found := levelLine.FindStringSubmatch(strings.ReplaceAll(string(body), "\r", "")); found != nil && found[1] >= "1" && found[1] <= "7" {
		out.Status, out.Value, out.Risk = "ok", found[1], "high"
		if found[1] == "7" { // deeper than 2 m; the map does not know more
			out.Risk = "check"
		}
	}
	return out
}

func (l *Lookup) waterSoil(ctx context.Context, spot spotInfo) Water {
	out := Water{Status: "failed", Kind: "soil", Source: "Landesamt für Umwelt des Landes Schleswig-Holstein, Bodenkarte BK50"}
	page, err := l.client.features(ctx, Source{URL: l.soilURL}, "Boden_BodenkundlicheKarten:BK50_Karte", 0, around(spot.x, spot.y, 1))
	if err != nil {
		return out
	}
	out.Status = "none"
	for _, feature := range page.Features {
		if group := feature.first("ebene1"); group != "" && feature.contains(spot.x, spot.y) {
			out.Status, out.Value, out.Risk = "ok", group, soilRisk(group, feature.first("text_bt"))
			if soil := feature.first("text_bt"); soil != "" {
				out.Value = soil + " (" + group + ")"
			}
			break
		}
	}
	return out
}

// soilRisk: groundwater soils and moors are wet, "Stauwasser" is rain water that
// cannot go down. The map has no depth, so it can never say "low".
func soilRisk(group, soil string) string {
	text := strings.ToLower(group + " " + soil)
	for _, word := range []string{"grundwasser", "stauwasser", "moor", "marsch", "watt"} {
		if strings.Contains(text, word) {
			return "high"
		}
	}
	return "check"
}

// contains says if a point in metres lies inside the shape.
func (f Feature) contains(x, y float64) bool {
	inside := false
	for _, polygon := range f.Polygons {
		for _, ring := range polygon { // every line we cross changes inside/outside, also at holes
			for i, a := range ring { // a, b = two corners next to each other
				b := ring[(i+1)%len(ring)]
				if (a.Y > y) != (b.Y > y) && x < (b.X-a.X)*(y-a.Y)/(b.Y-a.Y)+a.X {
					inside = !inside
				}
			}
		}
	}
	return inside
}

// History returns the official land value of every year since 2010. Only Hamburg
// has open data for it: the list has one object for each address and year.
func (l *Lookup) History(ctx context.Context, lng, lat float64) (any, error) {
	return l.cached(fmt.Sprintf("history %.5f %.5f", lng, lat), func() (any, bool, error) {
		spot, err := l.spot(ctx, lng, lat)
		if err != nil {
			return nil, false, err
		}
		out := History{State: spot.state, Status: "nosource", Years: []YearValue{}}
		if spot.state != "Hamburg" {
			return out, true, nil
		}
		out.Source = hamburgCredit + "Landesbetrieb Geoinformation und Vermessung, dl-de/by-2-0"
		code, _, _ := strings.Cut(spot.use, " ") // code = short form of the use, for example "EFH"
		if code == "" || !spot.refDate.Valid {
			out.Status = "none" // no land value for houses here
			return out, true, nil
		}
		if err := l.history(ctx, spot, code, &out); err != nil {
			if ctx.Err() == nil {
				out.Status = "failed"
			}
			return out, false, ctx.Err()
		}
		return out, true, nil
	})
}

const valuesType = "app:lgv_brw_zoniert_alle"

func (l *Lookup) history(ctx context.Context, spot spotInfo, code string, out *History) error {
	use := [2]string{"nutzung_ergaenzung", code}
	year := [2]string{"jahrgang", strconv.Itoa(spot.refDate.Time.Year())}
	// 1. Every zone has one address. The service finds only this address, not the
	// zone around it, and it can be far away in a long zone. So search wider step by step.
	var best Feature
	var place Point
	nearest := math.Inf(1)
	for _, metres := range []float64{200, 600, 1500} {
		page, err := l.client.filter(ctx, l.valuesURL, valuesType, around(spot.x, spot.y, metres), year, use)
		if err != nil {
			return err
		}
		for _, feature := range page.Features {
			zone, ok := feature.ToZone()
			at, hasPoint := feature.point()
			if !ok || !hasPoint || math.Abs(zone.Value-spot.value) > 0.01 || !feature.contains(spot.x, spot.y) {
				continue
			}
			if distance := math.Hypot(at.X-spot.x, at.Y-spot.y); distance < nearest {
				best, place, nearest = feature, at, distance
			}
		}
		if !math.IsInf(nearest, 1) {
			break
		}
	}
	out.Status = "none"
	if math.IsInf(nearest, 1) {
		return nil
	}
	// 2. All years of this address, with the same kind of house and the same plot size.
	page, err := l.client.filter(ctx, l.valuesURL, valuesType, around(place.X, place.Y, 2), use)
	if err != nil {
		return err
	}
	years := map[int]float64{}
	for _, feature := range page.Features {
		same := true
		for _, name := range []string{"strassenname", "hausnummer", "hausnummerzusatz", "anbauart", "grdstk_flaeche"} {
			same = same && feature.first(name) == best.first(name)
		}
		year, errYear := strconv.Atoi(feature.first("jahrgang"))
		value, ok := number(feature.first("richtwert_euro"))
		if same && errYear == nil && ok && value > 0 {
			years[year] = value
		}
	}
	for year, value := range years {
		out.Years = append(out.Years, YearValue{year, value})
	}
	if len(out.Years) == 0 {
		return errors.New("the address was not found again")
	}
	slices.SortFunc(out.Years, func(a, b YearValue) int { return a.Year - b.Year })
	out.Status, out.Street = "ok", best.first("strassenname")
	if zone, ok := best.ToZone(); ok {
		out.PlotSize = zone.PlotSize
	}
	return nil
}

// point returns the single point of an object, for example its address.
func (f Feature) point() (Point, bool) {
	for _, field := range f.Fields {
		if strings.HasSuffix(field.Path, "/Point/pos") {
			if p := appendPoints(nil, strings.Fields(field.Value), 2); len(p) == 1 { // p = points
				return p[0], true
			}
		}
	}
	return Point{}, false
}
