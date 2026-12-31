// Package book reads the knowledge book. The text is in chapters/*.md, one
// file for each part. A chapter starts with "# id", then lines like
// "en: title", then the English text, "=== fa" and the Farsi text. The admin can
// download all files as a zip, change them and upload them again (zip.go).
package book

import (
	"embed"
	"fmt"
	"regexp"
	"strings"
)

//go:embed chapters
var embedded embed.FS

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
	Checked string  `json:"checked"` // day when the facts were compared with the sources (checked.txt)
	Parts   []Part  `json:"parts"`
	Words   []Title `json:"words"`
}

// Load reads the book that is inside the program. An error means a mistake in a
// text file. The test finds it.
func Load() (*Book, error) {
	files, err := BuiltIn()
	if err != nil {
		return nil, err
	}
	b, _, err := Read(files) // b = book
	return b, err
}

func parseTitle(line string) (Title, error) {
	cells := strings.Split(line, "|")
	if len(cells) != 3 {
		return Title{}, fmt.Errorf("need German | English | Farsi in the line %.80q", strings.TrimSpace(line))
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

// lawSign finds "§", and also letters to copy and marked words, which must stay as they are.
var lawSign = regexp.MustCompile("(?s)```.*?```|\\{[^}\\n]*\\}|§")

// keepOrder puts an invisible left-to-right sign before every "§" of a Farsi text.
// Without it the browser turns the order and shows "7b EStG §" and not "§ 7b EStG".
func keepOrder(fa string) string {
	return lawSign.ReplaceAllStringFunc(fa, func(found string) string {
		if found == "§" {
			return "\u200e§"
		}
		return found
	})
}

func parseChapter(block string) (Chapter, error) {
	head, body, _ := strings.Cut(block, "\n\n")
	en, fa, ok := strings.Cut(body, "\n=== fa\n")
	id, lines, _ := strings.Cut(head, "\n")
	if !ok {
		return Chapter{}, fmt.Errorf("chapter %q has no Farsi text", id)
	}
	c := Chapter{ID: id, Sources: []Source{}, Text: Text{strings.TrimSpace(en), keepOrder(strings.TrimSpace(fa))}} // c = chapter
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
		case "":
		default:
			return Chapter{}, fmt.Errorf("chapter %q: unknown line %q", id, line)
		}
	}
	return c, nil
}

// plain writes a marked word as normal text: "official land value (Bodenrichtwert)".
func plain(text string) string {
	text = linkMark.ReplaceAllString(text, "$1")
	return markedWord.ReplaceAllStringFunc(text, func(found string) string {
		match := markedWord.FindStringSubmatch(found)
		if german := germanOf(match); !strings.EqualFold(match[1], german) {
			return match[1] + " (" + german + ")"
		}
		return match[1]
	})
}

// English returns the whole book as one text for the AI.
func (b *Book) English() string {
	var out strings.Builder
	for _, part := range b.Parts {
		for _, c := range part.Chapters { // c = chapter
			if c.ID == "words" {
				continue
			}
			fmt.Fprintf(&out, "<chapter id=%q part=%q title=%q german=%q>\n%s\n</chapter>\n\n", c.ID, part.Title.En, c.Title.En, c.Title.De, plain(c.Text.En))
		}
	}
	out.WriteString("<dictionary>\n")
	for _, w := range b.Words { // w = word
		fmt.Fprintf(&out, "%s | %s | %s\n", w.De, w.En, w.Fa)
	}
	out.WriteString("</dictionary>")
	return out.String()
}
