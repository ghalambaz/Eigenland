package book

import (
	"regexp"
	"strings"
	"testing"
)

func TestBook(t *testing.T) {
	b, err := Load() // b = book
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]bool{}
	for _, part := range b.Parts {
		for _, c := range part.Chapters { // c = chapter
			if ids[c.ID] {
				t.Errorf("%s: this id is used twice", c.ID)
			}
			ids[c.ID] = true
		}
	}
	link := regexp.MustCompile(`\[\[([^\]]*)\]\]`)
	count := func(text, start string) int { return strings.Count("\n"+text, "\n"+start) }
	for _, part := range b.Parts {
		for _, c := range part.Chapters {
			if c.Title.De == "" || c.Title.En == "" || c.Title.Fa == "" || c.Text.En == "" || c.Text.Fa == "" || c.Keys == "" {
				t.Errorf("%s: something is empty", c.ID)
			}
			for _, source := range c.Sources {
				if source.Title == "" || !strings.HasPrefix(source.URL, "https://") {
					t.Errorf("%s: bad source %v", c.ID, source)
				}
			}
			for _, found := range link.FindAllStringSubmatch(c.Text.En+c.Text.Fa, -1) {
				if !ids[found[1]] {
					t.Errorf("%s: link to unknown chapter %q", c.ID, found[1])
				}
			}
			// Both languages must have the same build, so nothing is missing.
			for _, start := range []string{"## ", "|", "- ", "> ", "```", "1. "} {
				if en, fa := count(c.Text.En, start), count(c.Text.Fa, start); en != fa {
					t.Errorf("%s: %q is %d times in English and %d times in Farsi", c.ID, start, en, fa)
				}
			}
			// Every row of a table has the same number of cells.
			for _, text := range []string{c.Text.En, c.Text.Fa} {
				cells := 0
				for line := range strings.Lines(text) {
					if !strings.HasPrefix(line, "|") {
						cells = 0
						continue
					}
					if n := strings.Count(line, "|"); cells != 0 && n != cells { // n = number
						t.Errorf("%s: wrong number of cells: %s", c.ID, line)
					} else {
						cells = n
					}
				}
			}
		}
	}
	if len(ids) < 40 || len(b.Words) < 70 {
		t.Errorf("%d chapters, %d words", len(ids), len(b.Words))
	}
	if text := b.English(); !strings.Contains(text, `<chapter id="kfw"`) || strings.Contains(text, "=== fa") {
		t.Error("bad text for the AI")
	}
}
