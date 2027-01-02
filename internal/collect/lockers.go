package collect

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// collectLockers asks Overpass, the live search of OpenStreetMap, for all parcel
// lockers in one request. The files of Geofabrik (places.go) do not have them.
func (c *Collector) collectLockers(ctx context.Context, src Source, jobID int64) (string, error) {
	box, _, err := c.areaBox(ctx)
	if err != nil {
		return "", err
	}
	// "center" gives one point for lockers that are drawn as a shape.
	question := fmt.Sprintf(`[out:json][timeout:60];nwr["amenity"="parcel_locker"](%f,%f,%f,%f);out center tags;`,
		box.MinY, box.MinX, box.MaxY, box.MaxX)
	body, err := c.client.get(ctx, src.URL, url.Values{"data": {question}})
	if err != nil {
		return "", err
	}
	type position struct{ Lat, Lon float64 }
	var answer struct {
		Remark   string // Overpass says "ok" and writes here that it stopped too early
		Elements []struct {
			Type string
			ID   int64
			position
			Center *position
			Tags   map[string]string
		}
	}
	if err := json.Unmarshal(body, &answer); err != nil {
		return "", fmt.Errorf("read the answer: %w", err)
	}
	if answer.Remark != "" {
		return "", fmt.Errorf("the answer is not complete: %s", answer.Remark)
	}
	if len(answer.Elements) == 0 {
		return "", errors.New("no parcel lockers found")
	}
	var found []place
	for _, e := range answer.Elements { // e = element
		at := e.position
		if e.Center != nil {
			at = *e.Center
		}
		found = append(found, place{id: fmt.Sprintf("%s/%d", e.Type, e.ID), kind: "locker", name: lockerName(e.Tags), point: Point{X: at.Lon, Y: at.Lat}})
	}
	return "", c.savePlaces(ctx, src, jobID, found)
}

// lockerName is the brand, for example "DHL Packstation". Some have two: "DHL Packstation; Smart City DB".
func lockerName(tags map[string]string) string {
	for _, key := range []string{"brand", "operator", "name"} {
		first, _, _ := strings.Cut(tags[key], ";")
		if first = strings.TrimSpace(first); first != "" {
			return first
		}
	}
	return ""
}
