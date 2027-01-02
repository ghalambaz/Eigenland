package travel

import (
	"fmt"
	"math/rand/v2"
	"sort"
	"strings"
	"testing"
)

// A small town. Stops are 0.05 degrees (3.3 km) apart, so nobody can walk between them:
// S1 goes A -> B every 10 minutes, bus 5 goes B2 -> C. B and B2 are 3 minutes apart.
func town() *Timetable {
	t := &Timetable{
		Stops: []Stop{{"A", 10, 53.5}, {"B", 10.05, 53.5}, {"B2", 10.0501, 53.5}, {"C", 10.1, 53.5}},
		Lines: []Line{{"S1", "S-Bahn"}, {"5", "Bus"}},
		Walks: []Walk{{1, 2, 3}, {2, 1, 3}},
	}
	for minute := 7 * 60; minute < 10*60; minute += 10 {
		t.Trips = append(t.Trips, 0, 1)
		s, bus := int32(len(t.Trips)-2), int32(len(t.Trips)-1)
		t.Hops = append(t.Hops, Hop{From: 0, To: 1, Trip: s, Dep: int16(minute), Arr: int16(minute + 5)},
			Hop{From: 2, To: 3, Trip: bus, Dep: int16(minute + 8), Arr: int16(minute + 20)})
	}
	sort.SliceStable(t.Hops, func(i, j int) bool { return t.Hops[i].Dep < t.Hops[j].Dep })
	return t
}

func show(legs []Leg) string {
	var parts []string
	for _, l := range legs { // l = leg
		parts = append(parts, fmt.Sprintf("%s:%s>%s %s-%s", l.Line, l.From, l.To, l.Depart, l.Arrive))
	}
	return strings.Join(parts, " | ")
}

func TestFind(t *testing.T) {
	r := NewRouter(town())
	got := r.Find(Point{10, 53.5}, []Point{{10.1, 53.5}, {10.05, 53.5}, {10.001, 53.5}, {11, 53.5}})
	trip := got[0].Trip
	// S1 7:30-7:35, change 3 minutes, bus 7:38-7:50. Exactly in time.
	if trip == nil || trip.Minutes != 20 || trip.Changes != 1 || trip.Depart != "07:30" || trip.Arrive != "07:50" || trip.Choices != 7 {
		t.Fatalf("%+v", trip)
	}
	want := ":>A 07:30-07:30 | S1:A>B 07:30-07:35 | :B>B2 07:35-07:38 | 5:B2>C 07:38-07:50 | :C> 07:50-07:50"
	if text := show(trip.Legs); text != want {
		t.Fatal(text)
	}
	if path := fmt.Sprint(trip.Legs[2].Path, trip.Legs[3].Path); path != "[[10.05 53.5] [10.0501 53.5]] [[10.0501 53.5] [10.1 53.5]]" {
		t.Fatal(path)
	}
	if b := got[1].Trip; b == nil || b.Minutes != 5 || b.Changes != 0 {
		t.Fatalf("%+v", b)
	}
	if near := got[2]; near.Trip != nil || near.Metres != 66 || near.Walk != 2 {
		t.Fatalf("walking is faster: %+v", near)
	}
	if got[3].Trip != nil {
		t.Fatal("there is no stop near this target")
	}
	// Nobody can get on at B2: then there is no way to C.
	closed := town()
	for i := range closed.Hops {
		closed.Hops[i].NoEntry = closed.Hops[i].From == 2
	}
	if got := NewRouter(closed).Find(Point{10, 53.5}, []Point{{10.1, 53.5}}); got[0].Trip != nil {
		t.Fatal("a stop without entry was used")
	}
	// A place far away from every stop.
	if got := r.Find(Point{12, 50}, []Point{{10.1, 53.5}}); got[0].Trip != nil || got[0].Walk == 0 {
		t.Fatalf("%+v", got[0])
	}
}

// Compares the search with a slow and simple one on random timetables.
// In the country the next stop can be far away: then a long walk is better than no answer.
func TestFarStop(t *testing.T) {
	r := NewRouter(town())
	from, to := Point{9.96, 53.5}, Point{10.1, 53.5} // 2.6 km to A = 44 minutes
	trip := r.Find(from, []Point{to})[0].Trip
	if trip == nil || trip.Legs[0].Line != "" || trip.Legs[0].Minutes < 44 || trip.Minutes != trip.Legs[0].Minutes+20 {
		t.Fatalf("%+v", trip)
	}
	if ways := r.Ways(from, to); len(ways) == 0 || ways[0].Minutes != trip.Minutes {
		t.Fatalf("%+v", ways)
	}
	if r.Find(Point{9.9, 53.5}, []Point{to})[0].Trip != nil {
		t.Fatal("more than 5 km is too far")
	}
}

func TestAgainstSimple(t *testing.T) {
	random := rand.New(rand.NewPCG(1, 2))
	ways := 0
	for round := range 3000 {
		tt := &Timetable{Lines: []Line{{"1", "Bus"}}} // tt = timetable
		for i := range 12 {
			tt.Stops = append(tt.Stops, Stop{fmt.Sprint(i), 10 + float64(i)*0.05, 53.5})
		}
		for trip := range 60 {
			tt.Trips = append(tt.Trips, 0)
			at, stop := firstStart+random.IntN(150), random.IntN(12)
			for range 1 + random.IntN(5) {
				next := (stop + 1 + random.IntN(11)) % 12
				arrive := at + 1 + random.IntN(15)
				tt.Hops = append(tt.Hops, Hop{From: int32(stop), To: int32(next), Trip: int32(trip), Dep: int16(at), Arr: int16(arrive)})
				stop, at = next, arrive+random.IntN(3)
			}
		}
		for range 6 {
			a, b := random.IntN(12), random.IntN(12)
			if a != b {
				tt.Walks = append(tt.Walks, Walk{int32(a), int32(b), int16(1 + random.IntN(9))})
			}
		}
		sort.SliceStable(tt.Hops, func(i, j int) bool { return tt.Hops[i].Dep < tt.Hops[j].Dep })
		best := never
		for start := firstStart; start <= lastStart; start++ {
			best = min(best, simple(tt, start)-start)
		}
		got := NewRouter(tt).Find(Point{10, 53.5}, []Point{{10 + 11*0.05, 53.5}})[0].Trip
		if best > 5000 {
			if got != nil {
				t.Fatalf("round %d: found a way that does not exist: %s", round, show(got.Legs))
			}
			continue
		}
		ways++
		if got == nil || got.Minutes != best {
			t.Fatalf("round %d: %+v, want %d minutes", round, got, best)
		}
		for i := 1; i < len(got.Legs); i++ { // no part may start before the part before it ends
			if got.Legs[i].Depart < got.Legs[i-1].Arrive || got.Legs[i].From != got.Legs[i-1].To ||
				got.Legs[i].Path[0] != got.Legs[i-1].Path[len(got.Legs[i-1].Path)-1] {
				t.Fatalf("round %d: %s", round, show(got.Legs))
			}
		}
	}
	if ways < 50 {
		t.Fatal("too few ways to compare:", ways)
	}
}

// simple repeats all rides until nothing gets better. Walks only after a ride.
func simple(t *Timetable, start int) int {
	ready := make([]int, 12)
	for i := range ready {
		ready[i] = never
	}
	ready[0] = start
	on := make([]bool, len(t.Trips))
	for changed := true; changed; {
		changed = false
		clear(on)
		for _, h := range t.Hops { // h = hop
			if !on[h.Trip] && ready[h.From] > int(h.Dep) {
				continue
			}
			on[h.Trip] = true
			if int(h.Arr) < ready[h.To] {
				ready[h.To], changed = int(h.Arr), true
			}
			for _, w := range t.Walks {
				if w.From == h.To && int(h.Arr+w.Minutes) < ready[w.To] {
					ready[w.To], changed = int(h.Arr+w.Minutes), true
				}
			}
		}
	}
	return ready[11]
}

func TestWays(t *testing.T) {
	// From A to C: S1 and bus 5 (20 minutes), or the direct but slower bus 9 (29 minutes),
	// or bus 77 that needs 90 minutes. Nobody wants the last one.
	tt := town()
	tt.Lines = append(tt.Lines, Line{"9", "Bus"}, Line{"77", "Bus"})
	for minute := 7 * 60; minute < 9*60; minute += 30 {
		tt.Trips = append(tt.Trips, 2, 3)
		n := int32(len(tt.Trips)) // n = number of rides
		tt.Hops = append(tt.Hops, Hop{From: 0, To: 3, Trip: n - 2, Dep: int16(minute + 2), Arr: int16(minute + 31)},
			Hop{From: 0, To: 3, Trip: n - 1, Dep: int16(minute + 1), Arr: int16(minute + 91)})
	}
	sort.SliceStable(tt.Hops, func(i, j int) bool { return tt.Hops[i].Dep < tt.Hops[j].Dep })
	r := NewRouter(tt)
	ways := r.Ways(Point{10, 53.5}, Point{10.1, 53.5})
	if len(ways) != 2 || ways[0].Minutes != 20 || ways[0].Changes != 1 || ways[1].Minutes != 29 || ways[1].Changes != 0 || ways[1].Legs[1].Line != "9" {
		t.Fatalf("%+v", ways)
	}
	if a, b := fmt.Sprint(ways[0].Starts), fmt.Sprint(ways[1].Starts); a != "[07:30 07:40 07:50 08:00 08:10 08:20 08:30]" || b != "[07:32 08:02]" {
		t.Fatal(a, b)
	}
	if ways := r.Ways(Point{10, 53.5}, Point{12, 53.5}); len(ways) != 0 {
		t.Fatal(ways)
	}
	if ways := r.Ways(Point{10, 53.5}, Point{10.001, 53.5}); len(ways) != 0 {
		t.Fatal("walking is faster", ways)
	}
}

// About the size of the real hvv timetable: 17,500 stops and 240,000 hops.
func BenchmarkWays(b *testing.B) {
	random := rand.New(rand.NewPCG(3, 4))
	tt := &Timetable{}
	for range 17500 {
		tt.Stops = append(tt.Stops, Stop{"s", 9.7 + random.Float64()*0.6, 53.4 + random.Float64()*0.3})
	}
	for line := range 700 {
		tt.Lines = append(tt.Lines, Line{fmt.Sprint(line), "Bus"})
		var stops []int32
		at := random.IntN(17500)
		for range 25 { // the next stop is one of the nearest of some random ones
			stops = append(stops, int32(at))
			best, near := at, 1e9
			for range 150 {
				c := random.IntN(17500) // c = candidate
				if m := metres(Point{tt.Stops[at].Lng, tt.Stops[at].Lat}, Point{tt.Stops[c].Lng, tt.Stops[c].Lat}); m > 300 && m < near {
					best, near = c, m
				}
			}
			at = best
		}
		for start := 7*60 + random.IntN(20); start < 11*60; start += 17 {
			tt.Trips = append(tt.Trips, int32(line))
			for i := range 24 {
				tt.Hops = append(tt.Hops, Hop{From: stops[i], To: stops[i+1], Trip: int32(len(tt.Trips) - 1), Dep: int16(start + 2*i), Arr: int16(start + 2*i + 2)})
			}
		}
	}
	for range 40000 {
		tt.Walks = append(tt.Walks, Walk{int32(random.IntN(17500)), int32(random.IntN(17500)), 3})
	}
	sort.SliceStable(tt.Hops, func(i, j int) bool { return tt.Hops[i].Dep < tt.Hops[j].Dep })
	r := NewRouter(tt)
	b.Logf("%d hops", len(tt.Hops))
	for b.Loop() {
		r.Ways(Point{9.8, 53.45}, Point{10.2, 53.65})
	}
}
