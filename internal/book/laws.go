package book

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// A law that the book names. laws.txt has one line for each law:
// ABBREVIATION | address | German name | English name | Farsi name
// If the address ends with "/", a paragraph has its own page: address + "__311b.html".
// Without the "/", every mark of this law goes to the address itself.
type law struct {
	abbr, url string
	title     Title
}

var (
	// [§ 311b BGB], [§§ 650i-650n BGB], [§ 573 Abs. 2 BGB]: a paragraph of a law.
	// The invisible left-to-right sign before "§" comes from keepOrder.
	paragraphMark = regexp.MustCompile(`\[(\x{200e}?§§?\s*(\d+[a-z]?)[^\]\[\n]*?\s([A-Za-zÄÖÜ][A-Za-z0-9ÄÖÜäöü]*))\]`)
	// [BGB]: the whole law.
	lawMark = regexp.MustCompile(`\[([A-Za-zÄÖÜ][A-Za-z0-9ÄÖÜäöü]{1,11})\]`)
	// [shown text](https://...), made from a mark when the book is read.
	linkMark = regexp.MustCompile(`\[([^\]\[\n]+)\]\(https://[^\s)]+\)`)
)

func parseLaws(text string) (map[string]law, error) {
	laws := map[string]law{}
	for line := range strings.Lines(text) {
		if strings.TrimSpace(line) == "" {
			continue
		}
		cells := strings.Split(line, "|")
		if len(cells) != 5 {
			return nil, fmt.Errorf("laws.txt: need ABBREVIATION | address | German | English | Farsi in the line %.80q", strings.TrimSpace(line))
		}
		for i := range cells {
			cells[i] = strings.TrimSpace(cells[i])
		}
		if !strings.HasPrefix(cells[1], "https://") {
			return nil, fmt.Errorf("laws.txt: the address of %s must start with https://", cells[0])
		}
		if _, twice := laws[cells[0]]; twice {
			return nil, fmt.Errorf("laws.txt: %s is in the file twice", cells[0])
		}
		laws[cells[0]] = law{cells[0], cells[1], Title{cells[2], cells[3], cells[4]}}
	}
	return laws, nil
}

// linkLaws makes a link of every law mark in the text. A mark with an unknown law stays as it is
// and gives a warning. The chapter "law-index" must name every law of laws.txt.
func (b *Book) linkLaws(laws map[string]law) (warnings []string) {
	used := map[string]bool{}
	for p := range b.Parts {
		for c := range b.Parts[p].Chapters {
			chapter := &b.Parts[p].Chapters[c]
			link := func(text string) string {
				text = paragraphMark.ReplaceAllStringFunc(text, func(found string) string {
					match := paragraphMark.FindStringSubmatch(found)
					l, ok := laws[match[3]] // l = law
					if !ok {
						warnings = append(warnings, fmt.Sprintf("chapter %q: the law %q is not in laws.txt", chapter.ID, match[3]))
						return found
					}
					if chapter.ID == "law-index" {
						used[l.abbr] = true
					}
					url := l.url
					if strings.HasSuffix(url, "/") {
						url += "__" + match[2] + ".html"
					}
					return "[" + match[1] + "](" + url + ")"
				})
				return lawMark.ReplaceAllStringFunc(text, func(found string) string {
					l, ok := laws[found[1:len(found)-1]]
					if !ok {
						return found
					}
					if chapter.ID == "law-index" {
						used[l.abbr] = true
					}
					return "[" + l.abbr + "](" + l.url + ")"
				})
			}
			chapter.Text.En, chapter.Text.Fa = link(chapter.Text.En), link(chapter.Text.Fa)
		}
	}
	if len(laws) > 0 {
		for abbr := range laws {
			if !used[abbr] {
				warnings = append(warnings, fmt.Sprintf("the law %s is in laws.txt, but the chapter \"law-index\" does not name it", abbr))
			}
		}
	}
	slices.Sort(warnings)
	return warnings
}
