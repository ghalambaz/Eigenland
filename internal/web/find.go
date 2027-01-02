package web

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"sync"

	"eigenland/internal/travel"
)

// findInput is a wish plus the normal priorities of the user, for a wish without own priorities.
type findInput struct {
	Wish       wish     `json:"wish"`
	Priorities []string `json:"priorities"`
}

func (in findInput) problem() string {
	w := in.Wish // w = wish
	for _, value := range []*float64{w.MaxValue, w.MinValue} {
		if value != nil && (*value < 0 || *value > 100_000) {
			return "this price is not possible"
		}
	}
	for _, n := range w.Importance {
		if n < 0 || n > 3 {
			return "a priority must be between 0 and 3"
		}
	}
	if len(w.Near) > len(nearKinds) {
		return "too many wishes"
	}
	for _, near := range w.Near {
		if !slices.Contains(nearKinds, near.Kind) || near.Minutes < 1 || near.Minutes > 60 {
			return "the way on foot must be 1 to 60 minutes"
		}
	}
	if t := w.Travel; t != nil && (t.Minutes < 1 || t.Minutes > 180 || t.Lng < 5 || t.Lng > 16 || t.Lat < 47 || t.Lat > 56) {
		return "the travel time must be 1 to 180 minutes"
	}
	if g := w.Region; g != nil && !slices.Contains(regionKinds, g.Kind) { // g = region
		return "unknown region"
	}
	return ""
}

// What the five importances of a wish mean, see wish.Importance.
var wished = [5][]string{{"price"}, {"station", "bus"}, {"supermarket"}, {"culture"}, {"noise"}}

// advice makes the question for the advisor. The importance 0-3 becomes an order, 0 is left out.
func (in findInput) advice() adviceInput {
	out := adviceInput{Priorities: in.Priorities, AvoidFlood: in.Wish.AvoidFlood}
	if in.Wish.Importance != [5]int{} {
		out.Priorities = nil
		for level := 3; level > 0; level-- {
			for i, n := range in.Wish.Importance {
				if n == level {
					out.Priorities = append(out.Priorities, wished[i]...)
				}
			}
		}
	}
	return out
}

// filter holds the hard limits of a wish: a place that breaks one is never shown.
type filter struct{ wish }

// The fastest trains do about 90 km/h with the way to the station. A place further away cannot be in time.
const fastest = 1500 // metres per minute

// conditions returns SQL for a point (pt) and its values. zone = the query has the land value zone z.
func (f *filter) conditions(pt string, zone bool, args []any) (string, []any) {
	if f == nil {
		return "", args
	}
	sql := ""
	add := func(text string, values ...any) {
		numbers := []any{}
		for _, value := range values {
			args = append(args, value)
			numbers = append(numbers, len(args))
		}
		sql += " AND " + fmt.Sprintf(text, numbers...)
	}
	if zone && f.MaxValue != nil {
		add("z.value <= $%d::float8", *f.MaxValue)
	}
	if zone && f.MinValue != nil {
		add("z.value >= $%d::float8", *f.MinValue)
	}
	if g := f.Region; g != nil { // g = region
		switch {
		case g.Kind == "district":
			add("EXISTS (SELECT 1 FROM district r WHERE r.name = $%d::text AND ST_Intersects(r.geom, "+pt+"))", g.Name)
		case g.Kind == "around":
			add("ST_DistanceSphere("+pt+", ST_SetSRID(ST_MakePoint($%d::float8, $%d::float8), 4326)) <= 3000", g.Lng, g.Lat)
		case !zone: // towns and their parts are names of the land values
			sql += " AND false"
		case g.Kind == "town":
			add("z.municipality = $%d::text", g.Name)
		default:
			add("z.name = $%d::text AND z.municipality = $%d::text", g.Name, g.Town)
		}
	}
	for _, near := range f.Near {
		metres := travel.Reach(near.Minutes)
		// The box uses the index, the distance is exact. 1 degree is about 111 km, and 64 km from west to east.
		add("EXISTS (SELECT 1 FROM place n WHERE n.kind = $%d::text AND n.geom && ST_Expand("+pt+", $%d::float8, $%d::float8) AND ST_DistanceSphere(n.geom, "+pt+") <= $%d::float8)",
			near.Kind, metres/64_000, metres/110_000, metres)
	}
	if t := f.Travel; t != nil { // t = travel
		add("ST_DistanceSphere("+pt+", ST_SetSRID(ST_MakePoint($%d::float8, $%d::float8), 4326)) <= $%d::float8", t.Lng, t.Lat, float64(t.Minutes*fastest))
	}
	return sql, args
}

// gap makes the answers stand closer together in a small region.
func (f *filter) gap(normal float64) float64 {
	if f == nil || f.Region == nil {
		return normal
	}
	if f.Region.Kind == "district" {
		return min(normal, 1000)
	}
	return min(normal, 300)
}

// Each trip search needs some milliseconds, so only the best places are checked.
const mostTrips = 240

// choose takes the best spots. With a travel wish it keeps only those that are in time.
func (s *Server) choose(ctx context.Context, f *filter, spots []spot, gap float64, most int) ([]spot, error) {
	if f == nil || f.Travel == nil {
		return spread(spots, gap, most), nil
	}
	router, err := s.router.newest(ctx, s)
	if err != nil || router == nil {
		return nil, err // no timetable yet: we do not know it, so we show nothing
	}
	goal := []travel.Point{{Lng: f.Travel.Lng, Lat: f.Travel.Lat}}
	list, good := spread(spots, gap, mostTrips), []spot{}
	const together = 8 // so many trips at the same time
	for start := 0; start < len(list) && len(good) < most && ctx.Err() == nil; start += together {
		part := list[start:min(start+together, len(list))]
		var wg sync.WaitGroup // wg = wait group
		for i := range part {
			wg.Add(1)
			go func() {
				defer wg.Done()
				answer := router.Find(travel.Point{Lng: part[i].lng, Lat: part[i].lat}, goal)[0]
				part[i].minutes = answer.Walk
				if answer.Trip != nil {
					part[i].minutes = answer.Trip.Minutes
				}
			}()
		}
		wg.Wait()
		for _, one := range part {
			if one.minutes <= f.Travel.Minutes && len(good) < most {
				good = append(good, one)
			}
		}
	}
	return good, ctx.Err()
}

// find searches places for a wish. No AI is used here.
func (s *Server) find(w http.ResponseWriter, r *http.Request, _ *user) {
	var in findInput
	if !readJSON(w, r, &in) {
		return
	}
	problem, question := in.problem(), in.advice()
	if problem == "" {
		problem = question.problem()
	}
	if problem != "" {
		fail(w, http.StatusBadRequest, problem, nil)
		return
	}
	out, err := s.advise(r.Context(), question, nil, &filter{in.Wish})
	if err != nil {
		if r.Context().Err() == nil {
			fail(w, http.StatusInternalServerError, "database error", err)
		}
		return
	}
	out["priorities"] = question.Priorities
	send(w, http.StatusOK, out)
}
