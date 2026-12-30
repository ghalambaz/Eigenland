// Package directory holds the companies with their reviews and prices
// (companies.json) and the "do it yourself" guide (works.json). The rating of a
// company is never written into the file: it is calculated here with one rule
// for all, so a new review changes it everywhere.
package directory

import (
	"embed"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"slices"
)

//go:embed companies.json works.json
var files embed.FS

type Text struct {
	En string `json:"en"`
	Fa string `json:"fa"` // Fa = Farsi
}

// Source says where a review or a price comes from.
type Source struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Date  string `json:"date"` // year-month
	URL   string `json:"url"`
	About Text   `json:"about"`
}

// List is a comparison on another website, for example 66 painters in Hamburg.
type List struct {
	Title Text   `json:"title"`
	URL   string `json:"url"`
}

type Section struct {
	ID      string   `json:"id"`
	Builds  bool     `json:"builds"` // true = builds houses, so the price per m² counts in the rating
	Title   Text     `json:"title"`
	De      string   `json:"de"`
	About   Text     `json:"about"`
	Save    Text     `json:"save"` // how to pay less here
	Sources []string `json:"sources"`
	Lists   []List   `json:"lists"`
}

// Review has exactly one of Mark, Stars, Points and Grade.
type Review struct {
	Source string  `json:"source"`
	Mark   string  `json:"mark,omitempty"`   // very good, good, award or tested (= not among the best)
	Stars  float64 `json:"stars,omitempty"`  // 1 to 5
	Count  int     `json:"count,omitempty"`  // number of reviews behind the stars, 0 = not shown
	Points float64 `json:"points,omitempty"` // 0 to 100
	Grade  float64 `json:"grade,omitempty"`  // 1 = best, 5 = worst
	Used   bool    `json:"used"`             // false = too few reviews, it is only shown
}

type Price struct {
	From   int    `json:"from"` // € per m²
	To     *int   `json:"to"`   // null = only the lowest price is known
	Source string `json:"source"`
}

// Level is the price level when no price per m² is known: 1 = cheap, 5 = expensive.
type Level struct {
	Value  int    `json:"value"`
	Source string `json:"source"`
}

// Rating has 0 to 100 points, 100 = best.
type Rating struct {
	Total   int  `json:"total"`
	Reviews int  `json:"reviews"`
	Price   *int `json:"price"` // null = no price found; it then counts like a middle price
}

type Company struct {
	ID      string   `json:"id"`
	Section string   `json:"section"`
	Name    string   `json:"name"`
	Place   string   `json:"place"`
	Area    string   `json:"area"` // hamburg, germany (= whole country) or ask (= not known if it works in Hamburg)
	Link    string   `json:"link"` // "" = not known
	Own     bool     `json:"own"`  // made for people who want to do a lot themselves
	Price   *Price   `json:"price"`
	Level   *Level   `json:"level"`
	Cost    *Text    `json:"cost"` // price in words, for services
	Reviews []Review `json:"reviews"`
	Pros    []Text   `json:"pros"`
	Cons    []Text   `json:"cons"`
	Rating  *Rating  `json:"rating"` // null = not enough reviews
}

type Range struct {
	From int `json:"from"`
	To   int `json:"to"`
}

// Work is one kind of work in or around the house.
type Work struct {
	ID      string   `json:"id"`
	Section string   `json:"section"` // the companies that do it
	Level   int      `json:"level"`   // 1 = beginner, 2 = with help, 3 = only a professional
	De      string   `json:"de"`
	Title   Text     `json:"title"`
	Why     Text     `json:"why"`
	Save    *Range   `json:"save"`    // €, for a house of about 140 m²
	Hours   *Range   `json:"hours"`   // hours of own work
	Guess   bool     `json:"guess"`   // true = guide values without a source (≈)
	PerHour int      `json:"perHour"` // € that one hour of own work saves, 0 = not known
	Pro     *Text    `json:"pro"`     // what a company takes
	Half    *Text    `json:"half"`    // how to share the work with a professional
	Steps   []Text   `json:"steps"`
	Tools   *Text    `json:"tools"`
	Watch   *Text    `json:"watch"` // the typical mistake
	Agree   *Text    `json:"agree"` // what to agree with the building company
	Sources []string `json:"sources"`
}

type Directory struct {
	Checked   string    `json:"checked"`
	Sources   []Source  `json:"sources"`
	Sections  []Section `json:"sections"`
	Companies []Company `json:"companies"`
	Works     []Work    `json:"works"`
}

const (
	reviewShare = 0.7 // reviews count 70%, the price 30%
	noPrice     = 50  // points for the price when it is not known
	fewReviews  = 20  // stars of fewer people are shown, but not used
)

var marks = map[string]float64{"very good": 90, "good": 75, "award": 75, "tested": 50}

// points turns every kind of review into 0 to 100.
func (r Review) points() float64 {
	switch {
	case r.Mark != "":
		return marks[r.Mark]
	case r.Stars > 0:
		return (r.Stars - 1) * 25
	case r.Grade > 0:
		return (5 - r.Grade) * 25
	}
	return r.Points
}

// level: 1 = cheap ... 5 = expensive, 0 = not known.
func (c Company) level() int {
	if c.Price != nil {
		level := 1
		for _, limit := range []int{2000, 2400, 2800, 3200} { // € per m²
			if c.Price.From >= limit {
				level++
			}
		}
		return level
	}
	if c.Level != nil {
		return c.Level.Value
	}
	return 0
}

func (c *Company) rate(builds bool) {
	sum, used := 0.0, 0.0
	for i := range c.Reviews {
		r := &c.Reviews[i] // r = review
		r.Used = r.Stars == 0 || r.Count == 0 || r.Count >= fewReviews
		if r.Used {
			sum += r.points()
			used++
		}
	}
	if used == 0 {
		return
	}
	reviews := sum / used
	c.Rating = &Rating{Total: int(math.Round(reviews)), Reviews: int(math.Round(reviews))}
	if !builds {
		return
	}
	price := noPrice
	if level := c.level(); level > 0 {
		price = 120 - 20*level // 100, 80, 60, 40, 20
		c.Rating.Price = &price
	}
	c.Rating.Total = int(math.Round(reviewShare*reviews + (1-reviewShare)*float64(price)))
}

// Load reads and checks both files and calculates the ratings.
func Load() (*Directory, error) {
	var d Directory
	for _, name := range []string{"companies.json", "works.json"} {
		body, err := files.ReadFile(name)
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(body, &d); err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
	}
	builds := map[string]bool{}
	for _, s := range d.Sections { // s = section
		builds[s.ID] = s.Builds
	}
	for i := range d.Companies {
		d.Companies[i].rate(builds[d.Companies[i].Section])
	}
	for i := range d.Works {
		if w := &d.Works[i]; w.Save != nil && w.Hours != nil { // w = work
			w.PerHour = (w.Save.From + w.Save.To) / (w.Hours.From + w.Hours.To)
		}
	}
	return &d, d.check()
}

// check finds mistakes in the files, for example a text without Farsi.
func (d *Directory) check() error {
	known := map[string]bool{}
	add := func(kind, id string) error {
		if id == "" || known[kind+id] {
			return fmt.Errorf("%s %q: the id is empty or used twice", kind, id)
		}
		known[kind+id] = true
		return nil
	}
	texts := func(where string, all ...Text) error {
		for _, t := range all { // t = text
			if t.En == "" || t.Fa == "" {
				return fmt.Errorf("%s: a text is missing in English or Farsi", where)
			}
		}
		return nil
	}
	sources := func(where string, ids ...string) error {
		for _, id := range ids {
			if !known["source"+id] {
				return fmt.Errorf("%s: unknown source %q", where, id)
			}
		}
		return nil
	}
	link := func(where, address string) error {
		if u, err := url.Parse(address); err != nil || u.Scheme != "https" || u.Host == "" { // u = parsed address
			return fmt.Errorf("%s: bad address %q", where, address)
		}
		return nil
	}
	for _, s := range d.Sources {
		if err := firstError(add("source", s.ID), texts(s.ID, s.About), link(s.ID, s.URL)); err != nil {
			return err
		}
		if s.Name == "" || s.Date == "" {
			return fmt.Errorf("source %s: name or date is missing", s.ID)
		}
	}
	for _, s := range d.Sections {
		if err := firstError(add("section", s.ID), texts(s.ID, s.Title, s.About, s.Save), sources(s.ID, s.Sources...)); err != nil {
			return err
		}
		for _, l := range s.Lists { // l = list
			if err := firstError(texts(s.ID, l.Title), link(s.ID, l.URL)); err != nil {
				return err
			}
		}
	}
	for _, c := range d.Companies {
		used := []string{}
		for _, r := range c.Reviews {
			used = append(used, r.Source)
			if p := r.points(); p <= 0 || p > 100 { // p = points
				if r.Stars != 1 {
					return fmt.Errorf("%s: bad review from %s", c.Name, r.Source)
				}
			}
		}
		if c.Price != nil {
			used = append(used, c.Price.Source)
		}
		if c.Level != nil {
			used = append(used, c.Level.Source)
		}
		if err := firstError(add("company", c.ID), texts(c.Name, append(slices.Clone(c.Pros), c.Cons...)...), sources(c.Name, used...)); err != nil {
			return err
		}
		if c.Cost != nil {
			if err := texts(c.Name, *c.Cost); err != nil {
				return err
			}
		}
		if c.Link != "" {
			if err := link(c.Name, c.Link); err != nil {
				return err
			}
		}
		if !known["section"+c.Section] || len(c.Pros) == 0 || len(c.Cons) == 0 || !slices.Contains([]string{"hamburg", "germany", "ask"}, c.Area) {
			return fmt.Errorf("%s: section, area, pros or cons are missing", c.Name)
		}
	}
	for _, w := range d.Works {
		all := append([]Text{w.Title, w.Why}, w.Steps...)
		for _, t := range []*Text{w.Pro, w.Half, w.Tools, w.Watch, w.Agree} {
			if t != nil {
				all = append(all, *t)
			}
		}
		if err := firstError(add("work", w.ID), texts(w.ID, all...), sources(w.ID, w.Sources...)); err != nil {
			return err
		}
		if !known["section"+w.Section] || w.Level < 1 || w.Level > 3 || w.Half == nil || w.Level < 3 && len(w.Steps) < 4 {
			return fmt.Errorf("work %s: section, level, half or steps are missing", w.ID)
		}
	}
	return nil
}

func firstError(all ...error) error {
	for _, err := range all {
		if err != nil {
			return err
		}
	}
	return nil
}
