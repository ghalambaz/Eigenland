package collect

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"time"

	"eigenland/internal/travel"
)

// The routing service of FOSSGIS, with the map of OpenStreetMap. Its rules
// (https://routing.openstreetmap.de/about.html, checked 30 Dec 2026): one request
// per second, no heavy use, show the source and a link to "fix the map".
const roadsURL = "https://routing.openstreetmap.de"

// Road is the fastest way by car, by bicycle or on foot. Times are without traffic jams.
type Road struct {
	Status  string       `json:"status"` // ok, none (no way) or failed
	Minutes float64      `json:"minutes"`
	Metres  float64      `json:"metres"`
	Path    [][2]float64 `json:"path"` // [lng, lat]
}

// RoadModes are the ways to travel that the service knows.
var RoadModes = map[string]bool{"car": true, "bike": true, "foot": true}

// turn waits until the next request is allowed.
func (l *Lookup) turn(ctx context.Context) error {
	l.roadMu.Lock()
	at := time.Now()
	if l.roadNext.After(at) {
		at = l.roadNext
	}
	l.roadNext = at.Add(l.roadPause)
	l.roadMu.Unlock()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(time.Until(at)):
		return nil
	}
}

type roadAnswer struct {
	Code   string `json:"code"`
	Routes []struct {
		Duration float64 `json:"duration"` // seconds
		Distance float64 `json:"distance"` // metres
		Geometry struct {
			Coordinates [][2]float64 `json:"coordinates"`
		} `json:"geometry"`
	} `json:"routes"`
	Durations [][]*float64 `json:"durations"` // null = no way
	Distances [][]*float64 `json:"distances"`
}

func (l *Lookup) askRoads(ctx context.Context, service, mode string, points []travel.Point, query url.Values) (roadAnswer, error) {
	var answer roadAnswer
	if err := l.turn(ctx); err != nil {
		return answer, err
	}
	places := make([]string, len(points))
	for i, p := range points { // p = point
		places[i] = fmt.Sprintf("%.5f,%.5f", p.Lng, p.Lat)
	}
	// Only one try: a second one at once would break the rule of one request per second.
	body, _, err := l.client.once(ctx, fmt.Sprintf("%s/routed-%s/%s/v1/driving/%s?%s", l.roadsURL, mode, service, strings.Join(places, ";"), query.Encode()))
	if err != nil {
		return answer, err
	}
	return answer, json.Unmarshal(body, &answer)
}

// Road finds the way between two points.
func (l *Lookup) Road(ctx context.Context, mode string, from, to travel.Point) (Road, error) {
	answer, err := l.cached(fmt.Sprint("road ", mode, from, to), func() (any, bool, error) {
		out := Road{Status: "failed", Path: [][2]float64{}}
		found, err := l.askRoads(ctx, "route", mode, []travel.Point{from, to},
			url.Values{"overview": {"full"}, "geometries": {"geojson"}, "steps": {"false"}})
		if err != nil {
			return out, false, ctx.Err()
		}
		out.Status = "none"
		if found.Code == "Ok" && len(found.Routes) > 0 {
			way := found.Routes[0]
			out = Road{"ok", way.Duration / 60, way.Distance, way.Geometry.Coordinates}
		}
		return out, true, nil
	})
	if err != nil {
		return Road{}, err
	}
	return answer.(Road), nil
}

// Roads returns time and length to several targets with one request. No path.
func (l *Lookup) Roads(ctx context.Context, mode string, from travel.Point, targets []travel.Point) ([]Road, error) {
	answer, err := l.cached(fmt.Sprint("roads ", mode, from, targets), func() (any, bool, error) {
		out := make([]Road, len(targets))
		for i := range out {
			out[i] = Road{Status: "failed", Path: [][2]float64{}}
		}
		found, err := l.askRoads(ctx, "table", mode, append([]travel.Point{from}, targets...),
			url.Values{"sources": {"0"}, "annotations": {"duration,distance"}})
		if err != nil || found.Code != "Ok" || len(found.Durations) != 1 || len(found.Distances) != 1 ||
			len(found.Durations[0]) != len(targets)+1 || len(found.Distances[0]) != len(targets)+1 {
			return out, false, ctx.Err()
		}
		for i := range out {
			seconds, metres := found.Durations[0][i+1], found.Distances[0][i+1]
			out[i].Status = "none"
			if seconds != nil && metres != nil {
				out[i] = Road{"ok", *seconds / 60, *metres, out[i].Path}
			}
		}
		return out, true, nil
	})
	if err != nil {
		return nil, err
	}
	return answer.([]Road), nil
}
