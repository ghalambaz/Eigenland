package book

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func TestBook(t *testing.T) {
	files, err := BuiltIn()
	if err != nil {
		t.Fatal(err)
	}
	b, warnings, err := Read(files) // b = book
	if err != nil || len(warnings) > 0 {
		t.Fatal(err, strings.Join(warnings, "\n"))
	}
	chapters := 0
	for _, part := range b.Parts {
		for _, c := range part.Chapters { // c = chapter
			chapters++
			if c.Keys == "" {
				t.Errorf("%s: no words for the search", c.ID)
			}
		}
	}
	if chapters < 40 || len(b.Words) < 70 || b.Checked == "" {
		t.Errorf("%d chapters, %d words, checked %q", chapters, len(b.Words), b.Checked)
	}
	if text := b.English(); !strings.Contains(text, `<chapter id="kfw"`) || strings.Contains(text, "=== fa") || strings.Contains(text, "{") {
		t.Error("bad text for the AI")
	}
}

func pack(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var out bytes.Buffer
	w := zip.NewWriter(&out) // w = writer
	for name, text := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		f.Write([]byte(text))
	}
	w.Close()
	return out.Bytes()
}

func TestZip(t *testing.T) {
	files, err := BuiltIn()
	if err != nil {
		t.Fatal(err)
	}
	body, err := files.Zip()
	if err != nil {
		t.Fatal(err)
	}
	// Download and upload without a change must give the same book.
	back, err := Unzip(body)
	if err != nil {
		t.Fatal(err)
	}
	delete(files, howTo)
	if len(back) != len(files) {
		t.Fatal(len(back), len(files))
	}
	for name, text := range files {
		if back[name] != text {
			t.Errorf("%s is different after the way through the zip", name)
		}
	}

	// A zip from Windows and macOS, with other line ends and extra files.
	good := map[string]string{
		"my book/01-a.md": "\ufeffpart: A | B | C\r\n\r\n# my-plan\r\nde: D\r\nen: E\r\nfa: F\r\n\r\nText [[words]]\r\n- one\r\n\r\n=== fa\r\n\r\nمتن\r\n- یک\r\n\r\n" +
			"# words\r\nde: D\r\nen: E\r\nfa: F\r\n\r\nText\r\n\r\n=== fa\r\n\r\nمتن\r\n",
		"my book/words.txt": "a | b | c\r\n\r\n", "my book/checked.txt": "2027-01-15\r\n",
		"__MACOSX/my book/._01-a.md": "x", "my book/photo.jpg": "x", "my book/how-to.txt": "x",
	}
	read := func(change func(map[string]string)) (*Book, []string, error) {
		t.Helper()
		files := map[string]string{}
		for name, text := range good {
			files[name] = text
		}
		change(files)
		unpacked, err := Unzip(pack(t, files))
		if err != nil {
			return nil, nil, err
		}
		return Read(unpacked)
	}
	b, warnings, err := read(func(map[string]string) {})
	if err != nil || len(warnings) != 0 || b.Checked != "2027-01-15" || len(b.Parts[0].Chapters) != 2 || b.Parts[0].Chapters[0].Text.En != "Text [[words]]\n- one" {
		t.Fatalf("%v %v %+v", err, warnings, b)
	}
	replace := func(name, old, new string) func(map[string]string) {
		return func(files map[string]string) { files[name] = strings.Replace(files[name], old, new, 1) }
	}
	if _, warnings, err := read(replace("my book/01-a.md", "- یک", "")); err != nil || len(warnings) != 1 || !strings.Contains(warnings[0], "1 in English, 0 in Farsi") {
		t.Fatal(err, warnings)
	}
	// Words with a line under them: a known word is fine, an unknown word is a warning.
	for text, want := range map[string]int{"{A}": 0, "{the first letter = a}": 0, "{x = Zebra}": 1} {
		_, warnings, err := read(func(files map[string]string) {
			files["my book/01-a.md"] = strings.ReplaceAll(files["my book/01-a.md"], "Text", text)
		})
		if err != nil || len(warnings) != want*2 {
			t.Fatal(text, err, warnings)
		}
	}
	if got := plain("The {land value = Bodenrichtwert} and {GRZ}."); got != "The land value (Bodenrichtwert) and GRZ." {
		t.Error(got)
	}
	for want, change := range map[string]func(map[string]string){
		"unknown chapter \"wrong\"": replace("my book/01-a.md", "[[words]]", "[[wrong]]"),
		"has no Farsi text":         replace("my book/01-a.md", "=== fa", "fa"),
		"used twice":                replace("my book/01-a.md", "# words", "# my-plan"),
		"must stay":                 replace("my book/01-a.md", "# my-plan", "# plan"),
		"unknown line":              replace("my book/01-a.md", "de: D", "dd: D"),
		"a title is missing":        replace("my book/01-a.md", "de: D\r\n", ""),
		"https://":                  replace("my book/01-a.md", "de: D", "source: X | javascript:alert(1)\r\nde: D"),
		"a date like":               replace("my book/checked.txt", "2027-01-15", "today"),
		"words.txt: need German":    replace("my book/words.txt", "| c", ""),
		"words.txt is missing":      func(files map[string]string) { delete(files, "my book/words.txt") },
		"no parts of the book":      func(files map[string]string) { delete(files, "my book/01-a.md") },
		"twice":                     func(files map[string]string) { files["other/01-a.md"] = "x" },
		"UTF-8":                     replace("my book/01-a.md", "Text", "\xff\xfe"),
		"larger than 2 MB":          func(files map[string]string) { files["02-b.md"] = strings.Repeat("x", 3<<20) },
	} {
		if _, _, err := read(change); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("want %q, got %v", want, err)
		}
	}
	if _, err := Unzip([]byte("hello")); err == nil {
		t.Error("this is no zip")
	}
}

func TestKeepOrder(t *testing.T) {
	got := keepOrder("شرط (§ 7b EStG) و {بند = § 7b}\n```\nnach § 34\n```")
	if want := "شرط (\u200e§ 7b EStG) و {بند = § 7b}\n```\nnach § 34\n```"; got != want {
		t.Errorf("%q", got)
	}
}

func TestLawLinks(t *testing.T) {
	b, err := Load() // b = book
	if err != nil {
		t.Fatal(err)
	}
	var flat Chapter
	for _, part := range b.Parts {
		for _, c := range part.Chapters { // c = chapter
			if c.ID == "law-flat" {
				flat = c
			}
		}
	}
	// Both languages get the same links. Farsi has an invisible sign before "§".
	for _, want := range []string{"[§ 5 WEG](https://www.gesetze-im-internet.de/woeigg/__5.html)", "[WEG](https://www.gesetze-im-internet.de/woeigg/)"} {
		if !strings.Contains(flat.Text.En, want) || !strings.Contains(strings.ReplaceAll(flat.Text.Fa, "\u200e", ""), want) {
			t.Errorf("link %s is missing", want)
		}
	}
	if strings.Contains(flat.Text.En, "[§ 5 WEG]") && !strings.Contains(flat.Text.En, "](https://") {
		t.Error("a law mark was not changed into a link")
	}
	// The AI gets the text without addresses, and the state law has one address for all marks.
	if text := b.English(); strings.Contains(text, "](https://") || !strings.Contains(text, "§ 5 WEG") {
		t.Error("bad law text for the AI")
	}
	laws, err := parseLaws("HBauO | https://example.org/law | a | b | c\nBGB | https://example.org/bgb/ | a | b | c\n")
	if err != nil || laws["HBauO"].url != "https://example.org/law" {
		t.Fatal(err, laws)
	}
	if _, err := parseLaws("BGB | http://example.org | a | b | c\n"); err == nil {
		t.Error("an address without https:// must be refused")
	}
}
