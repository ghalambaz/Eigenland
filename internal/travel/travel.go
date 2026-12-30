// Package travel finds the fastest way by public transport, with the real timetable.
package travel

import (
	"fmt"
	"math"
	"slices"
	"sort"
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
	maxWalk         = 1500 // metres in a straight line to the first stop and from the last stop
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

// Leg is one part of a trip. Line "" = walk.
type Leg struct {
	Line    string `json:"line"`
	Mode    string `json:"mode"`
	From    string `json:"from"` // "" = the start
	To      string `json:"to"`   // "" = the target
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

func (r *Router) near(p Point) []access {
	var list []access
	for i, stop := range r.Stops {
		if m := metres(p, Point{stop.Lng, stop.Lat}); m <= maxWalk { // m = metres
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
	ends := make([][]access, len(targets))
	trips := make([][]found, len(targets)) // trips to each target, one for each different arrival
	for i, target := range targets {
		m := metres(from, target)
		answers[i] = Answer{Metres: int(math.Round(m)), Walk: walkMinutes(m)}
		ends[i] = r.near(target)
	}
	starts := r.near(from)
	if len(starts) == 0 {
		return answers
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
				if hop.NoEntry || arrival[hop.From] > int(hop.Dep) {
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

	for i := range targets {
		best := -1
		for j, trip := range trips[i] {
			if best < 0 || trip.arrive-trip.start < trips[i][best].arrive-trips[i][best].start {
				best = j
			}
		}
		if best < 0 {
			continue
		}
		b := trips[i][best] // b = best trip
		minutes, rides, choices := b.arrive-b.start, 0, 0
		for _, leg := range b.legs {
			if leg.Line != "" {
				rides++
			}
		}
		for _, trip := range trips[i] {
			if trip.arrive-trip.start <= minutes+10 {
				choices++
			}
		}
		if rides > 0 && minutes < answers[i].Walk {
			r.addPaths(b.legs, from, targets[i])
			answers[i].Trip = &Trip{Minutes: minutes, Depart: clock(b.start), Arrive: clock(b.arrive), Changes: rides - 1, Choices: choices, Legs: b.legs}
		}
	}
	return answers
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
