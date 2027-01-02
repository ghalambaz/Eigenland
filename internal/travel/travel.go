// Package travel finds the fastest way by public transport, with the real timetable.
package travel

import (
	"cmp"
	"fmt"
	"maps"
	"math"
	"slices"
	"sort"
	"strings"
)

// Timetable is one normal working day. Times are minutes after midnight.
type Timetable struct {
	Day   string // for example 2027-01-21
	Stops []Stop
	Lines []Line
	Trips []int32 // line number of each ride
	Hops  []Hop   // sorted by departure
	Walks []Walk  // change of platform or walk to a stop next door, from the hvv
}

type Stop struct {
	Name     string
	Lng, Lat float64
}

type Line struct{ Name, Mode string }

// Hop is one ride from one stop to the next stop.
type Hop struct {
	From, To, Trip int32
	Dep, Arr       int16
	NoEntry        bool // you cannot get on at From
	NoExit         bool // you cannot get off at To
}

type Walk struct {
	From, To int32
	Minutes  int16
}

type Point struct {
	Lng float64 `json:"lng"`
	Lat float64 `json:"lat"`
}

// Walking is an estimate: real ways are about 30% longer than the straight line,
// and people walk about 80 m per minute (4.8 km/h). placeSQL in web/server.go
// uses the same numbers.
const (
	wayFactor       = 1.3
	metresPerMinute = 80
	maxWalk         = 1500.0 // metres in a straight line to the first stop and from the last stop
	farWalk         = 5000.0 // only if there is no closer stop with a ride: as far as the app shows stops near a place
	firstStart      = 7*60 + 30
	lastStart       = 8*60 + 30
	FirstHop        = 7 * 60  // the collector keeps the rides between these times
	LastHop         = 12 * 60 // enough for a trip of 3.5 hours
)

func metres(a, b Point) float64 {
	dx := (a.Lng - b.Lng) * 111_320 * math.Cos(a.Lat*math.Pi/180)
	return math.Hypot(dx, (a.Lat-b.Lat)*111_320)
}

func walkMinutes(metres float64) int { return int(math.Ceil(metres * wayFactor / metresPerMinute)) }

// Reach is how far you come on foot, in metres in a straight line.
func Reach(minutes int) float64 { return float64(minutes) * metresPerMinute / wayFactor }

// Leg is one part of a trip. Line "" = walk.
type Leg struct {
	Line    string `json:"line"`
	Mode    string `json:"mode"`
	Color   string `json:"color"` // official color; the web server fills it
	From    string `json:"from"`  // "" = the start
	To      string `json:"to"`    // "" = the target
	Depart  string `json:"depart"`
	Arrive  string `json:"arrive"`
	Minutes int    `json:"minutes"`
	// Path has all stops of this part as [lng, lat], for the map. A walk has only start and end.
	Path [][2]float64 `json:"path"`

	first, last int32 // numbers of hops; only for rides
}

type Trip struct {
	Minutes int    `json:"minutes"` // from door to door
	Depart  string `json:"depart"`
	Arrive  string `json:"arrive"`
	Changes int    `json:"changes"`
	Choices int    `json:"choices"` // how many trips of about this length start in this hour
	Legs    []Leg  `json:"legs"`
	// Starts are all departures from door to door with the same lines, only from Ways.
	Starts []string `json:"starts,omitempty"`
}

type Answer struct {
	Metres int   `json:"metres"` // straight line
	Walk   int   `json:"walk"`   // minutes, estimate
	Trip   *Trip `json:"trip"`   // null = no way found, or walking is faster
}

type access struct {
	stop    int32
	minutes int
}

const never = math.MaxInt16

// Router holds a timetable that is ready for questions.
type Router struct {
	*Timetable
	walks [][]Walk // walks[stop] = where you can walk from this stop
}

func NewRouter(t *Timetable) *Router {
	r := &Router{Timetable: t, walks: make([][]Walk, len(t.Stops))}
	for _, w := range t.Walks { // w = walk
		r.walks[w.From] = append(r.walks[w.From], w)
	}
	return r
}

// near lists the stops up to limit metres away. In the country there can be none: then it
// takes the nearest one and those up to 1 km farther, but never more than farWalk.
func (r *Router) near(p Point, limit float64) []access {
	nearest := math.Inf(1)
	for _, stop := range r.Stops {
		nearest = min(nearest, metres(p, Point{stop.Lng, stop.Lat}))
	}
	if nearest > limit {
		limit = min(nearest+1000, farWalk)
	}
	var list []access
	for i, stop := range r.Stops {
		if m := metres(p, Point{stop.Lng, stop.Lat}); m <= limit { // m = metres
			list = append(list, access{int32(i), walkMinutes(m)})
		}
	}
	return list
}

// step remembers how we came to a stop: the first and last hop of a ride, and
// perhaps a walk after it. first = -1: we walked here from the start.
type step struct {
	first, last int32
	walked      bool
}

type found struct {
	start, arrive int
	legs          []Leg
}

// Find returns the fastest trip to each target for a start between 7:30 and 8:30.
// The method is the "connection scan": go through all rides in the order of
// their departure and remember the earliest arrival at each stop.
func (r *Router) Find(from Point, targets []Point) []Answer {
	answers := make([]Answer, len(targets))
	for i, target := range targets {
		m := metres(from, target)
		answers[i] = Answer{Metres: int(math.Round(m)), Walk: walkMinutes(m)}
	}
	lists := r.search(from, targets, nil, maxWalk)
	var far []int // targets without a ride: the stops near the start can have no bus at this time
	var farTargets []Point
	for i, list := range lists {
		if answers[i].Metres > maxWalk && !slices.ContainsFunc(list, func(f found) bool { return f.key() != "" }) {
			far, farTargets = append(far, i), append(farTargets, targets[i])
		}
	}
	if len(far) > 0 {
		for i, list := range r.search(from, farTargets, nil, farWalk) {
			lists[far[i]] = list
		}
	}
	for i, list := range lists {
		best := -1
		for j, trip := range list {
			if best < 0 || trip.minutes() < list[best].minutes() {
				best = j
			}
		}
		if best < 0 {
			continue
		}
		choices := 0
		for _, trip := range list {
			if trip.minutes() <= list[best].minutes()+10 {
				choices++
			}
		}
		if trip := r.trip(list[best], from, targets[i]); trip != nil && trip.Minutes < answers[i].Walk {
			trip.Choices = choices
			answers[i].Trip = trip
		}
	}
	return answers
}

func (f found) minutes() int { return f.arrive - f.start }

// key says which lines a trip uses: "RB81>S1". Two trips with the same key are the same way.
func (f found) key() string {
	var names []string
	for _, leg := range f.legs {
		if leg.Line != "" {
			names = append(names, leg.Line)
		}
	}
	return strings.Join(names, ">")
}

// trip makes the answer for the browser. nil = no ride in it, only walking.
func (r *Router) trip(f found, from, to Point) *Trip {
	key := f.key()
	if key == "" {
		return nil
	}
	r.addPaths(f.legs, from, to)
	return &Trip{Minutes: f.minutes(), Depart: clock(f.start), Arrive: clock(f.arrive), Changes: strings.Count(key, ">"), Choices: 1, Legs: f.legs}
}

const mostWays = 5

// Ways returns up to 5 really different ways to one target, the fastest first.
// The search knows only the fastest way. So we search again without one of its
// lines, and so on: the next answer must use another line.
func (r *Router) Ways(from, to Point) []Trip {
	all := map[string][]found{} // key -> trips with these lines
	tried := map[string]bool{}
	limit := float64(maxWalk)
	add := func(without []string) (fresh []string) { // fresh = keys that we did not know
		slices.Sort(without)
		without = slices.Compact(without)
		if name := strings.Join(without, "|"); tried[name] || len(tried) >= 12 {
			return nil
		} else {
			tried[name] = true
		}
		for _, trip := range r.search(from, []Point{to}, without, limit)[0] {
			key := trip.key()
			if key == "" {
				continue
			}
			if all[key] == nil {
				fresh = append(fresh, key)
			}
			if !slices.ContainsFunc(all[key], func(old found) bool { return old.arrive == trip.arrive }) {
				all[key] = append(all[key], trip)
			}
		}
		return fresh
	}
	best := func(key string) found {
		return slices.MinFunc(all[key], func(a, b found) int { return cmp.Or(a.minutes()-b.minutes(), a.start-b.start) })
	}
	sorted := func() []string {
		keys := slices.Collect(maps.Keys(all))
		slices.SortFunc(keys, func(a, b string) int {
			return cmp.Or(best(a).minutes()-best(b).minutes(), strings.Count(a, ">")-strings.Count(b, ">"), strings.Compare(a, b))
		})
		return keys
	}
	add(nil)
	if len(all) == 0 && metres(from, to) > maxWalk { // the same as in Find
		limit = farWalk
		clear(tried)
		add(nil)
	}
	if len(all) == 0 {
		return []Trip{}
	}
	fastest := sorted()[0]
	lines := strings.Split(fastest, ">")
	for _, name := range lines {
		add([]string{name})
	}
	add(slices.Clone(lines))
	if keys := sorted(); len(keys) > 1 { // and without the second way too
		add(append(slices.Clone(lines), strings.Split(keys[1], ">")...))
	}

	walk, quickest := walkMinutes(metres(from, to)), best(fastest).minutes()
	ways := []Trip{}
	for _, key := range sorted() {
		one := best(key)
		// Much slower than the best way, or slower than walking: nobody wants it.
		if one.minutes() >= walk || one.minutes() > quickest*3/2+10 || len(ways) == mostWays {
			continue
		}
		// A longer version of a better way (the same lines plus one more) is not another way.
		if slices.ContainsFunc(ways, func(w Trip) bool {
			return strings.Contains(">"+key+">", ">"+found{legs: w.Legs}.key()+">") && w.Changes < strings.Count(key, ">")
		}) {
			continue
		}
		trip := r.trip(one, from, to)
		times := all[key]
		slices.SortFunc(times, func(a, b found) int { return a.start - b.start })
		for _, t := range times { // t = trip at another time
			// The last start of the search can include waiting at the first stop.
			if t.start == lastStart && len(times) > 1 && t.legs[0].Arrive != t.legs[1].Depart {
				continue
			}
			trip.Starts = append(trip.Starts, clock(t.start))
		}
		trip.Choices = len(trip.Starts)
		ways = append(ways, *trip)
	}
	return ways
}

// search returns all useful trips to each target: a later start or an earlier arrival
// than the others. It does not use the lines in without. walk = metres on foot to the
// first stop.
func (r *Router) search(from Point, targets []Point, without []string, walk float64) [][]found {
	trips := make([][]found, len(targets)) // one for each different arrival
	ends := make([][]access, len(targets))
	for i, target := range targets {
		ends[i] = r.near(target, maxWalk)
	}
	starts := r.near(from, walk)
	if len(starts) == 0 {
		return trips
	}
	closed := make([]bool, len(r.Lines))
	for i, line := range r.Lines {
		closed[i] = slices.Contains(without, line.Name)
	}
	arrival := make([]int, len(r.Stops))
	byRide := make([]int, len(r.Stops)) // earliest arrival with a ride
	came := make([]step, len(r.Stops))
	entered := make([]int32, len(r.Trips)) // hop where we got on this ride; -1 = not on it

	for start := firstStart; start <= lastStart; start++ {
		for i := range arrival {
			arrival[i], byRide[i] = never, never
		}
		for i := range entered {
			entered[i] = -1
		}
		for _, a := range starts { // a = access
			if at := start + a.minutes; at < arrival[a.stop] {
				arrival[a.stop], came[a.stop] = at, step{first: -1}
			}
		}
		// All targets reached at this time: later rides cannot help.
		limit := func() int {
			worst := 0
			for i := range targets {
				worst = max(worst, r.best(arrival, ends[i], nil))
			}
			return worst
		}
		until, checked := never, 0
		first := sort.Search(len(r.Hops), func(i int) bool { return int(r.Hops[i].Dep) >= start })
		for i := first; i < len(r.Hops); i++ {
			hop := &r.Hops[i]
			if int(hop.Dep) >= checked { // look at the limit once for every 5 minutes
				until, checked = limit(), int(hop.Dep)+5
			}
			if int(hop.Dep) >= until {
				break
			}
			if entered[hop.Trip] < 0 {
				if hop.NoEntry || closed[r.Trips[hop.Trip]] || arrival[hop.From] > int(hop.Dep) {
					continue
				}
				entered[hop.Trip] = int32(i)
			}
			// A walk can bring us here earlier than a ride. The ride still counts for
			// the next walk, because we do not put two walks together.
			if hop.NoExit || int(hop.Arr) >= byRide[hop.To] {
				continue
			}
			byRide[hop.To] = int(hop.Arr)
			if int(hop.Arr) < arrival[hop.To] {
				arrival[hop.To], came[hop.To] = int(hop.Arr), step{entered[hop.Trip], int32(i), false}
			}
			for _, w := range r.walks[hop.To] {
				if at := int(hop.Arr + w.Minutes); at < arrival[w.To] {
					arrival[w.To], came[w.To] = at, step{entered[hop.Trip], int32(i), true}
				}
			}
		}
		for i := range targets {
			var last access
			at := r.best(arrival, ends[i], &last)
			if at == never {
				continue
			}
			list := trips[i]
			if n := len(list); n > 0 && list[n-1].arrive == at {
				list = list[:n-1] // same arrival, but this start is later: better
			}
			trips[i] = append(list, found{start, at, r.legs(came, arrival, last, start, at)})
		}
	}

	return trips
}

// best returns the earliest arrival at a target, and the last stop of this trip.
func (r *Router) best(arrival []int, ends []access, last *access) int {
	earliest := never
	for _, end := range ends {
		if arrival[end.stop] == never {
			continue
		}
		if at := arrival[end.stop] + end.minutes; at < earliest {
			earliest = at
			if last != nil {
				*last = end
			}
		}
	}
	return earliest
}

// legs goes back from the last stop to the start and builds the trip.
func (r *Router) legs(came []step, arrival []int, last access, start, arrive int) []Leg {
	var legs []Leg
	add := func(line Line, from, to string, depart, at int) {
		legs = append(legs, Leg{Line: line.Name, Mode: line.Mode, From: from, To: to, Depart: clock(depart), Arrive: clock(at), Minutes: at - depart, first: -1})
	}
	stop := last.stop
	add(Line{}, r.Stops[stop].Name, "", arrival[stop], arrive)
	for {
		s := came[stop] // s = step
		if s.first < 0 {
			add(Line{}, "", r.Stops[stop].Name, start, arrival[stop])
			break
		}
		first, end := r.Hops[s.first], r.Hops[s.last]
		if s.walked {
			add(Line{}, r.Stops[end.To].Name, r.Stops[stop].Name, int(end.Arr), arrival[stop])
		}
		add(r.Lines[r.Trips[first.Trip]], r.Stops[first.From].Name, r.Stops[end.To].Name, int(first.Dep), int(end.Arr))
		legs[len(legs)-1].first, legs[len(legs)-1].last = s.first, s.last
		stop = first.From
	}
	slices.Reverse(legs)
	// Two walks at the end (change the platform, then walk to the target) are one walk.
	if n := len(legs); n > 1 && legs[n-1].Line == "" && legs[n-2].Line == "" {
		legs[n-2].To, legs[n-2].Arrive = "", legs[n-1].Arrive
		legs[n-2].Minutes += legs[n-1].Minutes
		legs = legs[:n-1]
	}
	return legs
}

// addPaths fills the way of every part. A walk goes from the end of the part
// before to the start of the next one.
func (r *Router) addPaths(legs []Leg, from, to Point) {
	at := func(stop int32) [2]float64 { return [2]float64{r.Stops[stop].Lng, r.Stops[stop].Lat} }
	for i := range legs {
		leg := &legs[i]
		if leg.first < 0 {
			continue
		}
		trip := r.Hops[leg.first].Trip
		for _, hop := range r.Hops[leg.first : leg.last+1] {
			if hop.Trip == trip {
				leg.Path = append(leg.Path, at(hop.From))
			}
		}
		leg.Path = append(leg.Path, at(r.Hops[leg.last].To))
	}
	for i := range legs {
		if legs[i].first >= 0 {
			continue
		}
		a, b := [2]float64{from.Lng, from.Lat}, [2]float64{to.Lng, to.Lat}
		if i > 0 {
			a = legs[i-1].Path[len(legs[i-1].Path)-1]
		}
		if i+1 < len(legs) {
			b = at(r.Hops[legs[i+1].first].From)
		}
		legs[i].Path = [][2]float64{a, b}
	}
}

func clock(minutes int) string { return fmt.Sprintf("%02d:%02d", minutes/60%24, minutes%60) }
