package book

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Files are the text files of the book: name -> text.
type Files map[string]string

const (
	maxText  = 2 << 20 // 2 MB for all files together; the book of 2026 has 0.17 MB
	maxFiles = 60
	howTo    = "how-to.txt"
)

var partName = regexp.MustCompile(`^[0-9a-zA-Z][0-9a-zA-Z._-]*\.md$`)

// BuiltIn returns the files that are inside the program.
func BuiltIn() (Files, error) {
	entries, err := embedded.ReadDir("chapters")
	if err != nil {
		return nil, err
	}
	files := Files{}
	for _, entry := range entries {
		text, err := embedded.ReadFile("chapters/" + entry.Name())
		if err != nil {
			return nil, err
		}
		files[entry.Name()] = string(text)
	}
	return files, nil
}

// Zip packs the files for the download, with the explanation how to change them.
func (f Files) Zip() ([]byte, error) {
	help, err := embedded.ReadFile("chapters/" + howTo)
	if err != nil {
		return nil, err
	}
	all := Files{howTo: string(help)}
	for name, text := range f {
		if name != howTo {
			all[name] = text
		}
	}
	names := make([]string, 0, len(all))
	for name := range all {
		names = append(names, name)
	}
	slices.Sort(names)
	var out bytes.Buffer
	w := zip.NewWriter(&out) // w = writer
	for _, name := range names {
		file, err := w.CreateHeader(&zip.FileHeader{Name: "eigenland-book/" + name, Method: zip.Deflate, Modified: time.Now()})
		if err != nil {
			return nil, err
		}
		if _, err := io.WriteString(file, all[name]); err != nil {
			return nil, err
		}
	}
	err = w.Close() // writes the list of contents, so it must come before out.Bytes()
	return out.Bytes(), err
}

// Unzip reads an uploaded zip. It takes only the text files of the book and
// ignores everything else, for example the hidden files of macOS.
func Unzip(body []byte) (Files, error) {
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return nil, errors.New("this is not a zip file")
	}
	files, total := Files{}, 0
	for _, entry := range archive.File {
		full := strings.ReplaceAll(entry.Name, `\`, "/") // some Windows programs write "\"
		name := path.Base(full)
		if entry.FileInfo().IsDir() || strings.HasPrefix(full, "__MACOSX/") ||
			!partName.MatchString(name) && name != "words.txt" && name != "checked.txt" && name != "laws.txt" {
			continue
		}
		if _, twice := files[name]; twice {
			return nil, fmt.Errorf("the file %s is in the zip twice", name)
		}
		if len(files) >= maxFiles {
			return nil, errors.New("too many files in the zip")
		}
		reader, err := entry.Open()
		if err != nil {
			return nil, fmt.Errorf("%s is not readable", name)
		}
		// Never trust the size that the zip tells: count while reading.
		text, err := io.ReadAll(io.LimitReader(reader, int64(maxText-total)+1))
		reader.Close()
		if err != nil {
			return nil, fmt.Errorf("%s is not readable", name)
		}
		if total += len(text); total > maxText {
			return nil, errors.New("the book is larger than 2 MB")
		}
		if !utf8.Valid(text) || bytes.IndexByte(text, 0) >= 0 {
			return nil, fmt.Errorf("%s is not saved as UTF-8 text", name)
		}
		files[name] = strings.ReplaceAll(strings.TrimPrefix(string(text), "\ufeff"), "\r\n", "\n")
	}
	return files, nil
}

// Read builds the book from its files and checks it. An error means: this book cannot be
// used. Warnings are small mistakes, for example a list that is shorter in one language.
func Read(files Files) (b *Book, warnings []string, err error) { // b = book
	b = &Book{Checked: strings.TrimSpace(files["checked.txt"])}
	if _, err := time.Parse("2006-01-02", b.Checked); err != nil {
		return nil, nil, errors.New("checked.txt must have a date like 2026-12-29")
	}
	var names []string
	for name := range files {
		if partName.MatchString(name) {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	if len(names) == 0 {
		return nil, nil, errors.New("the zip has no parts of the book (files like 01-start.md)")
	}
	for _, name := range names {
		part, err := parsePart(files[name])
		if err != nil {
			return nil, nil, fmt.Errorf("%s: %w", name, err)
		}
		b.Parts = append(b.Parts, part)
	}
	for line := range strings.Lines(files["words.txt"]) {
		if strings.TrimSpace(line) == "" {
			continue
		}
		title, err := parseTitle(line)
		if err != nil {
			return nil, nil, fmt.Errorf("words.txt: %w", err)
		}
		b.Words = append(b.Words, title)
	}
	if len(b.Words) == 0 {
		return nil, nil, errors.New("words.txt is missing or empty")
	}
	laws, err := parseLaws(files["laws.txt"])
	if err != nil {
		return nil, nil, err
	}
	warnings, err = b.check()
	if err != nil {
		return nil, nil, err
	}
	warnings = append(warnings, b.linkLaws(laws)...)
	return b, warnings, nil
}

var (
	chapterLink = regexp.MustCompile(`\[\[([^\]]*)\]\]`)
	chapterID   = regexp.MustCompile(`^[a-z0-9-]+$`)
	// A word with a line under it: {shown text = German word} or only {German word}.
	// The reader sees the translation from words.txt.
	markedWord = regexp.MustCompile(`\{([^{}=|\n]+?)(?:\s=\s([^{}|\n]+))?\}`)
)

// germanOf returns the German word of one match of markedWord.
func germanOf(match []string) string {
	if match[2] != "" {
		return match[2]
	}
	return match[1]
}

// known has every way to write a word of the dictionary: "Bebauungsplan (B-Plan)" is
// found with "Bebauungsplan (B-Plan)", "Bebauungsplan" and "B-Plan".
func (b *Book) known() map[string]bool {
	all := map[string]bool{}
	for _, w := range b.Words { // w = word
		all[strings.ToLower(w.De)] = true
		for _, part := range strings.FieldsFunc(w.De, func(r rune) bool { return r == '(' || r == ')' || r == ',' }) { // r = rune (one letter)
			all[strings.ToLower(strings.TrimSpace(part))] = true
		}
	}
	return all
}

func (b *Book) check() (warnings []string, err error) {
	ids := map[string]bool{}
	for _, part := range b.Parts {
		for _, c := range part.Chapters { // c = chapter
			switch {
			case !chapterID.MatchString(c.ID):
				return nil, fmt.Errorf("chapter %q: the short name can have only a-z, 0-9 and -", c.ID)
			case ids[c.ID]:
				return nil, fmt.Errorf("chapter %q: this short name is used twice", c.ID)
			case c.Title.De == "" || c.Title.En == "" || c.Title.Fa == "":
				return nil, fmt.Errorf("chapter %q: a title is missing (de, en, fa)", c.ID)
			case c.Text.En == "" || c.Text.Fa == "":
				return nil, fmt.Errorf("chapter %q: the English or the Farsi text is empty", c.ID)
			}
			ids[c.ID] = true
			for _, source := range c.Sources {
				if source.Title == "" || !strings.HasPrefix(source.URL, "https://") {
					return nil, fmt.Errorf("chapter %q: a source needs a name and an address with https://", c.ID)
				}
			}
		}
	}
	if !ids["my-plan"] || !ids["words"] { // the app opens these two itself
		return nil, errors.New(`the chapters "my-plan" and "words" must stay in the book`)
	}
	count := func(text, start string) int { return strings.Count("\n"+text, "\n"+start) }
	words := b.known()
	marks := [][2]string{{"## ", "titles (##)"}, {"|", "table rows"}, {"- ", "list points"}, {"> ", "notes (>)"}, {"```", "copy boxes"}, {"1. ", "step lists"}}
	for _, part := range b.Parts {
		for _, c := range part.Chapters {
			for _, found := range chapterLink.FindAllStringSubmatch(c.Text.En+c.Text.Fa, -1) {
				if !ids[found[1]] {
					return nil, fmt.Errorf("chapter %q: link to an unknown chapter %q", c.ID, found[1])
				}
			}
			missing := map[string]bool{}
			for _, found := range markedWord.FindAllStringSubmatch(c.Text.En+"\n"+c.Text.Fa, -1) {
				if word := germanOf(found); !words[strings.ToLower(word)] && !missing[word] {
					missing[word] = true
					warnings = append(warnings, fmt.Sprintf("chapter %q: the word %q is not in words.txt", c.ID, word))
				}
			}
			for _, mark := range marks {
				if en, fa := count(c.Text.En, mark[0]), count(c.Text.Fa, mark[0]); en != fa {
					warnings = append(warnings, fmt.Sprintf("chapter %q: %s: %d in English, %d in Farsi", c.ID, mark[1], en, fa))
				}
			}
			for _, text := range []string{c.Text.En, c.Text.Fa} {
				cells := 0
				for line := range strings.Lines(text) {
					if !strings.HasPrefix(line, "|") {
						cells = 0
						continue
					}
					if n := strings.Count(line, "|"); cells != 0 && n != cells { // n = number
						warnings = append(warnings, fmt.Sprintf("chapter %q: a table row has another number of cells: %.60s", c.ID, strings.TrimSpace(line)))
					} else {
						cells = n
					}
				}
			}
		}
	}
	return warnings, nil
}
