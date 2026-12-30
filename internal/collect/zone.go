package collect

import (
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Zone is one official land value with a meaning for every field.
type Zone struct {
	ID, Name, Municipality, Use, Kind string
	Value                             float64
	PlotSize                          *float64 // nil = the source does not say it
	RefDate                           *time.Time
}

// ToZone finds the fields we need. Each state uses other names, so every
// field has a list of known names. If there is no land value, ok is false:
// we never guess a number.
func (f Feature) ToZone() (zone Zone, ok bool) {
	value, found := number(f.first("bodenrichtwert", "brw", "richtwert_euro", "bodenrichtwert_euro", "richtwert"))
	if !found {
		for _, field := range f.Fields { // for example "brw_euro_m2"
			name := lastPart(field.Path)
			if strings.Contains(name, "richtwert") && !badValueName.MatchString(name) {
				if value, found = number(field.Value); found {
					break
				}
			}
		}
	}
	if !found || value <= 0 {
		return Zone{}, false
	}
	zone = Zone{
		ID:           f.ID,
		Value:        value,
		Name:         f.first("stadtteil", "bodenrichtwertzonename", "ortsteil", "zonenname"),
		Municipality: f.nameUnder("gemeinde", "bezirk"),
		Use:          f.use(),
	}
	if zone.ID == "" {
		zone.ID = f.first("brwid", "bodenrichtwertnummer", "richtwertnummer", "brw_id")
	}
	if zone.ID == "" {
		return Zone{}, false // without an id we cannot update it later
	}
	zone.Kind = kindOf(zone.Use)
	if size, ok := number(f.first("flaeche", "grdstk_flaeche", "grundstuecksflaeche", "normflaeche", "grundstuecksgroesse")); ok && size > 0 {
		zone.PlotSize = &size
	}
	zone.RefDate = date(f.first("stichtag"))
	if zone.RefDate == nil {
		zone.RefDate = startOfYear(f.first("jahrgang"))
	}
	return zone, true
}

var badValueName = regexp.MustCompile(`nummer|nr|_id|art|name|datum`)

func lastPart(path string) string {
	return strings.ToLower(path[strings.LastIndexByte(path, '/')+1:])
}

// first returns the value of the first name that exists.
func (f Feature) first(names ...string) string {
	for _, name := range names {
		for _, field := range f.Fields {
			if lastPart(field.Path) == name {
				return field.Value
			}
		}
	}
	return ""
}

var hasLetters = regexp.MustCompile(`\p{L}{2}`)

// nameUnder finds a readable name in a field or in the fields below it.
func (f Feature) nameUnder(names ...string) string {
	for _, name := range names {
		for _, field := range f.Fields {
			top := strings.ToLower(strings.SplitN(field.Path, "/", 2)[0])
			if top == name && hasLetters.MatchString(field.Value) {
				return field.Value
			}
		}
	}
	return ""
}

func (f Feature) use() string {
	if text := f.first("nutzung_kombiniert"); text != "" { // Hamburg: "EFH Ein- und Zweifamilienhäuser"
		return text
	}
	var parts []string
	for _, field := range f.Fields {
		path := strings.ToLower(field.Path)
		if strings.HasPrefix(path, "nutzung") || strings.Contains(path, "br_nutzung/") {
			parts = append(parts, field.Value)
		}
	}
	return strings.Join(parts, " ")
}

var (
	houseUse = regexp.MustCompile(`\b(EFH|ZFH|EZFH|RH|RM|RE|DHH|DH)\b|EINFAMILIEN|EIN- UND ZWEI|ZWEIFAMILIEN`)
	flatUse  = regexp.MustCompile(`\b(MFH|WGH)\b|MEHRFAMILIEN`)
	homeUse  = regexp.MustCompile(`^(W|WS|WR|WA|WB)\b`)
	// Village and mixed areas. Only these exact words: "M ASB" is built land outside a village.
	mixedUse = regexp.MustCompile(`^(M|MD|MDW|MI)$`)
)

// kindOf sorts the use into house, flat or other. "W" alone means land for
// living without more detail; we count it as land for houses. The same for "M"
// (mixed) and "MD" (village): houses are normally allowed there, next to shops,
// workshops or farms. Many villages around Hamburg have only such a value.
func kindOf(use string) string {
	use = strings.ToUpper(use)
	switch {
	case houseUse.MatchString(use):
		return "house"
	case flatUse.MatchString(use):
		return "flat"
	case homeUse.MatchString(use), mixedUse.MatchString(use):
		return "house"
	}
	return "other"
}

// number reads "280.0", "1.234,50" and "435".
func number(text string) (float64, bool) {
	text = strings.TrimSpace(text)
	if strings.Contains(text, ",") {
		text = strings.ReplaceAll(strings.ReplaceAll(text, ".", ""), ",", ".")
	}
	n, err := strconv.ParseFloat(text, 64)
	return n, err == nil
}

// startOfYear is for Hamburg, which sends only the year ("jahrgang"). Since
// 2022 its official date is 1 January of that year. Before 2022 it was another
// day, so there we return no date.
func startOfYear(text string) *time.Time {
	year, err := strconv.Atoi(text)
	if err != nil || year < 2022 || year > 2100 {
		return nil
	}
	t := time.Date(year, time.January, 1, 0, 0, 0, 0, time.UTC) // t = time
	return &t
}

func date(text string) *time.Time {
	for _, layout := range []string{"2006-01-02", "02.01.2006"} {
		if len(text) >= 10 {
			if t, err := time.Parse(layout, text[:10]); err == nil { // t = time
				return &t
			}
		}
	}
	return nil
}
