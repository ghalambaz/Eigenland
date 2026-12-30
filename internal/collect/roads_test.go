package collect

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"eigenland/internal/travel"
)

func TestRoads(t *testing.T) {
	var times []time.Time
	down := false
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		times = append(times, time.Now())
		switch {
		case down:
			http.Error(w, "busy", http.StatusTooManyRequests)
		case strings.HasPrefix(r.URL.Path, "/routed-car/route/v1/driving/10.00000,53.50000;10.10000,53.60000"):
			fmt.Fprint(w, `{"code":"Ok","routes":[{"duration":1646.4,"distance":28681.6,"geometry":{"coordinates":[[10,53.5],[10.1,53.6]]}}]}`)
		case strings.HasPrefix(r.URL.Path, "/routed-bike/table/") && r.URL.Query().Get("sources") == "0":
			fmt.Fprint(w, `{"code":"Ok","durations":[[0,600,null]],"distances":[[0,3000,null]]}`)
		default:
			http.Error(w, `{"code":"NoRoute"}`, http.StatusBadRequest)
		}
	}))
	defer service.Close()
	l := NewLookup(nil) // l = lookup
	l.roadsURL, l.roadPause = service.URL, 60*time.Millisecond
	a, b := travel.Point{Lng: 10, Lat: 53.5}, travel.Point{Lng: 10.1, Lat: 53.6}

	down = true
	if road, err := l.Road(t.Context(), "car", a, b); err != nil || road.Status != "failed" {
		t.Fatal(err, road)
	}
	down = false
	road, err := l.Road(t.Context(), "car", a, b)
	if err != nil || road.Status != "ok" || road.Minutes != 27.44 || len(road.Path) != 2 {
		t.Fatal(err, road)
	}
	roads, err := l.Roads(t.Context(), "bike", a, []travel.Point{b, {Lng: 8, Lat: 54}})
	if err != nil || roads[0].Minutes != 10 || roads[0].Metres != 3000 || roads[1].Status != "none" {
		t.Fatal(err, roads)
	}
	asked := len(times)
	if _, err := l.Road(t.Context(), "car", a, b); err != nil || len(times) != asked {
		t.Fatal("the second answer must come from memory")
	}
	for i := 1; i < len(times); i++ {
		if gap := times[i].Sub(times[i-1]); gap < 50*time.Millisecond {
			t.Fatal("requests are too fast:", gap)
		}
	}
}
