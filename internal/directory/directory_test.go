package directory

import "testing"

func TestLoad(t *testing.T) {
	d, err := Load() // d = directory
	if err != nil {
		t.Fatal(err)
	}
	if len(d.Companies) < 100 || len(d.Works) < 15 || d.Checked == "" {
		t.Fatalf("%d companies, %d works, checked %q", len(d.Companies), len(d.Works), d.Checked)
	}
	for _, s := range d.Sections { // s = section
		found := 0
		for _, c := range d.Companies { // c = company
			if c.Section == s.ID {
				found++
			}
		}
		if found == 0 {
			t.Errorf("section %s has no company", s.ID)
		}
	}
}

func TestRating(t *testing.T) {
	price := func(from int) *Price { return &Price{From: from} }
	for _, test := range []struct {
		name           string
		c              Company // c = company
		builds         bool
		total, reviews int // 0 = no rating
	}{
		{"two reviews and a low price", Company{Reviews: []Review{{Mark: "very good"}, {Points: 80}}, Price: price(2000)}, true, 84, 85}, // 0.7*85 + 0.3*80
		{"no price counts like a middle price", Company{Reviews: []Review{{Mark: "very good"}}}, true, 78, 90},                           // 0.7*90 + 0.3*50
		{"a service has no price part", Company{Reviews: []Review{{Stars: 4.6}}}, false, 90, 90},
		{"marks from 1 to 5", Company{Reviews: []Review{{Grade: 2}}}, false, 75, 75},
		{"too few people", Company{Reviews: []Review{{Stars: 1, Count: 4}}}, false, 0, 0},
		{"no review", Company{Price: price(2000)}, true, 0, 0},
	} {
		test.c.rate(test.builds)
		got := test.c.Rating
		if got == nil {
			got = &Rating{}
		}
		if got.Total != test.total || got.Reviews != test.reviews {
			t.Errorf("%s: %+v", test.name, *got)
		}
	}
	for from, want := range map[int]int{1800: 1, 2000: 2, 2550: 3, 2900: 4, 3300: 5} {
		if got := (Company{Price: price(from)}).level(); got != want {
			t.Errorf("€%d: level %d, want %d", from, got, want)
		}
	}
}
