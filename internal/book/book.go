// Package book reads the knowledge book. The text is in chapters/*.md, one
// file for each part. A chapter starts with "# id", then lines like
// "en: title", then the English text, "=== fa" and the Farsi text.
package book

import (
	"embed"
	"fmt"
	"io/fs"
	"strings"
)

//go:embed chapters
var files embed.FS

// Checked is the day when the facts were compared with the sources.
// Change it only after a new check.
const Checked = "2026-12-29"

type Title struct {
	De string `json:"de"` // De = Deutsch
	En string `json:"en"` // En = English
	Fa string `json:"fa"` // Fa = Farsi
}

type Source struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

type Text struct {
	En string `json:"en"`
	Fa string `json:"fa"`
}

type Chapter struct {
	ID      string   `json:"id"`
	Title   Title    `json:"title"`
	Keys    string   `json:"keys"` // more words for the search
	Sources []Source `json:"sources"`
	Text    Text     `json:"text"`
}

type Part struct {
	Title    Title     `json:"title"`
	Chapters []Chapter `json:"chapters"`
}

type Book struct {
	Checked string  `json:"checked"`
	Parts   []Part  `json:"parts"`
	Words   []Title `json:"words"`
}

// Load reads the whole book. The files are inside the program, so an error
// means a mistake in a text file. The test finds it.
func Load() (*Book, error) {
	names, err := fs.Glob(files, "chapters/*.md") // sorted by name
	if err != nil {
		return nil, err
	}
	b := &Book{Checked: Checked} // b = book
	for _, name := range names {
		text, err := files.ReadFile(name)
		if err != nil {
			return nil, err
		}
		part, err := parsePart(string(text))
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		b.Parts = append(b.Parts, part)
	}
	words, err := files.ReadFile("chapters/words.txt")
	if err != nil {
		return nil, err
	}
	for line := range strings.Lines(string(words)) {
		title, err := parseTitle(line)
		if err != nil {
			return nil, err
		}
		b.Words = append(b.Words, title)
	}
	return b, nil
}

func parseTitle(line string) (Title, error) {
	cells := strings.Split(line, "|")
	if len(cells) != 3 {
		return Title{}, fmt.Errorf("need 3 languages: %q", line)
	}
	return Title{strings.TrimSpace(cells[0]), strings.TrimSpace(cells[1]), strings.TrimSpace(cells[2])}, nil
}

func parsePart(text string) (Part, error) {
	head, rest, _ := strings.Cut(text, "\n# ")
	title, err := parseTitle(strings.TrimPrefix(strings.TrimSpace(head), "part:"))
	if err != nil {
		return Part{}, err
	}
	part := Part{Title: title}
	for _, block := range strings.Split("\n"+rest, "\n# ") {
		chapter, err := parseChapter(strings.TrimSpace(block))
		if err != nil {
			return Part{}, err
		}
		part.Chapters = append(part.Chapters, chapter)
	}
	return part, nil
}

func parseChapter(block string) (Chapter, error) {
	head, body, _ := strings.Cut(block, "\n\n")
	en, fa, ok := strings.Cut(body, "\n=== fa\n")
	id, lines, _ := strings.Cut(head, "\n")
	if !ok {
		return Chapter{}, fmt.Errorf("chapter %q has no Farsi text", id)
	}
	c := Chapter{ID: id, Sources: []Source{}, Text: Text{strings.TrimSpace(en), strings.TrimSpace(fa)}} // c = chapter
	for _, line := range strings.Split(lines, "\n") {
		key, value, _ := strings.Cut(line, ": ")
		switch key {
		case "de":
			c.Title.De = value
		case "en":
			c.Title.En = value
		case "fa":
			c.Title.Fa = value
		case "keys":
			c.Keys = value
		case "source":
			title, url, _ := strings.Cut(value, " | ")
			c.Sources = append(c.Sources, Source{title, url})
		default:
			return Chapter{}, fmt.Errorf("chapter %q: unknown line %q", id, line)
		}
	}
	return c, nil
}

// English returns the whole book as one text for the AI.
func (b *Book) English() string {
	var out strings.Builder
	for _, part := range b.Parts {
		for _, c := range part.Chapters { // c = chapter
			if c.ID == "words" {
				continue
			}
			fmt.Fprintf(&out, "<chapter id=%q part=%q title=%q german=%q>\n%s\n</chapter>\n\n", c.ID, part.Title.En, c.Title.En, c.Title.De, c.Text.En)
		}
	}
	out.WriteString("<dictionary>\n")
	for _, w := range b.Words { // w = word
		fmt.Fprintf(&out, "%s | %s | %s\n", w.De, w.En, w.Fa)
	}
	out.WriteString("</dictionary>")
	return out.String()
}
