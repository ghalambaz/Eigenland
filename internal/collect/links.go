package collect

import (
	"slices"
	"strings"
)

// Link is one address that a person can open to look for new data.
type Link struct {
	Title string `json:"title"` // what we take from there, in English
	URL   string `json:"url"`
}

// readable turns the address of a service into one that shows something in the
// browser: a WFS without a question only answers with an error.
func readable(address string) string {
	switch {
	case strings.Contains(strings.ToLower(address), "wfs"):
		return address + "?SERVICE=WFS&REQUEST=GetCapabilities"
	case strings.HasPrefix(address, "https://geodienste.hamburg.de/"):
		return address + "?SERVICE=WFS&REQUEST=GetCapabilities"
	case strings.HasSuffix(address, "/package_search"):
		return address + "?q=hvv+gtfs&sort=metadata_modified+desc"
	case strings.HasSuffix(address, "/api/interpreter"): // Overpass only answers questions: show what it is
		return "https://wiki.openstreetmap.org/wiki/Overpass_API"
	case strings.HasSuffix(address, "/1/query"): // an ArcGIS service: show its description
		return strings.TrimSuffix(address, "/1/query")
	}
	return address
}

// Links are the addresses of a collector.
func (s Source) Links() []string {
	all := []string{}
	if s.URL != "" {
		all = append(all, readable(s.URL))
	}
	for _, layer := range s.Layers {
		if link := readable(layer.URL); !slices.Contains(all, link) {
			all = append(all, link)
		}
	}
	return all
}

// LiveLinks are the services that we ask when somebody needs them.
func LiveLinks() []Link {
	l := NewLookup(nil) // l = lookup, only used for its addresses
	return []Link{
		{"Building plans in Hamburg", readable(l.plansURL)},
		{"Groundwater depth in Hamburg", readable(l.waterURL)},
		{"Groundwater level in Niedersachsen", "https://nibis.lbeg.de/cardomap3/"},
		{"Soil type in Schleswig-Holstein", readable(l.soilURL)},
		{"Land prices since 2010 in Hamburg", readable(l.valuesURL)},
		{"Way by car, bicycle and on foot", roadsURL + "/about.html"},
	}
}
