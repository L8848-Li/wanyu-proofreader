package main

import (
	"context"
	"os/exec"
	"strings"
	"testing"

	"fangji/backend/ocrengine"
)

func sampleScanRow(text string, x, y, w, h float64) ocrengine.Row {
	conf := 95.0
	return ocrengine.Row{Cells: []ocrengine.Cell{{Text: text, Confidence: &conf, Status: "needs_review", Source: "tesseract", BBox: [4]float64{x, y, w, h}}}}
}
func sampleScanEntries() []scanEntry {
	return []scanEntry{{"食", "吃饭", "", ""}, {"食", "供人日常食用的各种食物", "", ""}, {"衣", "穿在身上的衣服", "", ""}, {"住", "生活的地方", "", ""}, {"行", "出门走路", "", ""}}
}
func TestScanHomographsAndColumns(t *testing.T) {
	entries := sampleScanEntries()
	rows := []ocrengine.Row{
		sampleScanRow("食：吃饭", .07, .10, .13, .04), sampleScanRow("衣：穿在身上的衣服", .56, .10, .3, .04),
		sampleScanRow("食：供人日常食用的", .07, .24, .26, .04), sampleScanRow("住：生活的地方", .56, .24, .23, .04),
		sampleScanRow("各种食物", .13, .30, .12, .04), sampleScanRow("行：出门走路", .56, .44, .22, .04),
	}
	testSecondScanMatch(t, matchScanEntries(entries, rows, true)[1])
	if m := matchScanEntries(entries, rows, false)[1]; m.rect != nil || len(m.candidates) != 2 {
		t.Fatal("unverified layout must offer both candidates on full page", m)
	}
	if m := matchScanEntries(entries, rows[:4], true)[1]; m.rect != nil || len(m.candidates) != 2 {
		t.Fatal("missing last line was certified", m)
	}
	if m := matchScanEntries([]scanEntry{{"食", "饭", "", ""}}, rows, true)[0]; m.rect != nil {
		t.Fatal("suffix of an unrelated gloss was certified")
	}
	if m := matchScanEntries(append(entries, entries[1]), rows, true)[1]; m.rect != nil {
		t.Fatal("repeated identical CSV sense certified")
	}
	if m := matchScanEntries([]scanEntry{{"粥", "饭", "", ""}}, rows, true)[0]; m.rect != nil || len(m.candidates) != 0 {
		t.Fatal("unmatched entry has region")
	}
	twin := sampleScanRow("食 吃饭", .07, .70, .15, .04)
	low := 25.0
	twin.Cells[0].Confidence = &low
	if m := matchScanEntries(entries, append(rows, twin), true)[0]; m.rect != nil {
		t.Fatal("a second exact gloss with low confidence still makes the match ambiguous")
	}

}
func TestScanPrintedHeadWithReading(t *testing.T) {
	entries := []scanEntry{{"食", "供人用餐", "siʔ", ""}, {"衣", "穿戴", "i", ""}}
	for _, head := range []string{"【食】", "[食]", "食]"} {
		rows := []ocrengine.Row{sampleScanRow(head+" siʔ:供人用餐", .08, .2, .35, .035)}
		if m := matchScanEntries(entries, rows, true)[0]; m.rect == nil {
			t.Fatalf("printed head and reading lost: %s", head)
		}
	}
	rows := []ocrengine.Row{sampleScanRow("[食]", .08, .2, .045, .035), sampleScanRow("siʔ", .15, .2, .04, .035), sampleScanRow("供人", .23, .2, .11, .035), sampleScanRow("用餐", .23, .26, .11, .035), sampleScanRow("[衣] i 穿戴", .56, .2, .22, .035)}
	if m := matchScanEntries(entries, rows, true)[0]; m.rect == nil || m.rect.X+m.rect.Width > .35 || m.rect.Y+m.rect.Height < .295 {
		t.Fatalf("same row's separated fields and continuation: %+v", m)
	}
}
func TestScanSameBaselineDoesNotCrossColumn(t *testing.T) {
	entries := []scanEntry{{"食", "吃饭", "si", ""}, {"衣", "穿戴", "", ""}}
	rows := []ocrengine.Row{
		sampleScanRow("[食]si", .30, .20, .15, .035),
		sampleScanRow("吃饭", .55, .20, .12, .035), // Right-column continuation, not a headword anchor.
		sampleScanRow("[衣]穿戴", .55, .30, .21, .035),
	}
	m := matchScanEntries(entries, rows, true)[0]
	if m.rect != nil || len(m.candidates) != 1 || m.candidates[0].X+m.candidates[0].Width >= .55 {
		t.Fatalf("right-column text must not enter the candidate or enable a shared default: %+v", m)
	}
	rows = append(rows, sampleScanRow("吃饭", .33, .25, .10, .035))
	m = matchScanEntries(entries, rows, true)[0]
	if m.rect == nil || m.rect.X+m.rect.Width >= .55 || m.rect.Y+m.rect.Height < .285 {
		t.Fatalf("the same-column continuation should still yield a complete local crop: %+v", m)
	}
}

func TestScanReadingContinuationIsCandidateOnly(t *testing.T) {
	entries := []scanEntry{{"食", "供人食用的食物", "siʔ", ""}, {"水", "可饮用液体", "sui", ""}}
	rows := []ocrengine.Row{sampleScanRow("[食] si", .1, .12, .35, .025), sampleScanRow("[ʔ]（莆）供人食用的", .1, .16, .35, .025), sampleScanRow("食物", .12, .20, .20, .025), sampleScanRow("[水] 水的释义", .1, .25, .35, .025), sampleScanRow("[水]右栏", .53, .16, .36, .025)}
	m := matchScanEntries(entries, rows, true)[0]
	if m.rect != nil || len(m.candidates) != 1 || m.candidates[0].Y+m.candidates[0].Height < .225 || m.candidates[0].Y+m.candidates[0].Height > .24 || m.candidates[0].X+m.candidates[0].Width > .5 {
		t.Fatalf("uncertain IPA should suggest complete same-column entry only: %+v", m)
	}
}
func TestScanVerifiedDistrictPronunciation(t *testing.T) {
	for _, tc := range []struct {
		prefix string
		safe   bool
	}{
		{"si2（仙）[siʔ²]", true}, {"si2(莆)[si](仙)[siʔ]", true}, {"si2(错)[siʔ]", false}, {"si2(仙)[siʔ", false}, {"si2(仙)[siʔ]别的释义", false}, {"si2(仙)[汉]", false},
	} {
		e := []scanEntry{{"食", "吃饭", "si2siʔ", "|莆田|莆|仙游|仙|"}}
		m := matchScanEntries(e, []ocrengine.Row{sampleScanRow("[食]"+tc.prefix+"吃饭", .1, .2, .35, .035)}, true)[0]
		if (m.rect != nil) != tc.safe {
			t.Errorf("prefix %q trusted=%v, want %v", tc.prefix, m.rect != nil, tc.safe)
		}
	}
}
func TestScanStopsAtLowConfidenceHeadReturningToMargin(t *testing.T) {
	e := []scanEntry{{"食", "未完整识别的释义", "si", ""}}
	rows := []ocrengine.Row{sampleScanRow("[食] si", .12, .10, .36, .025), sampleScanRow("首条末行", .146, .14, .32, .025), sampleScanRow("[abc](x)[ipa]", .119, .18, .365, .025), sampleScanRow("下条释义", .146, .22, .33, .025), sampleScanRow("[另一词]正文", .12, .26, .34, .025)}
	low := 54.0
	rows[2].Cells[0].Confidence = &low
	m := matchScanEntries(e, rows, true)[0]
	if m.rect != nil || len(m.candidates) != 1 || m.candidates[0].Y+m.candidates[0].Height < .165 || m.candidates[0].Y+m.candidates[0].Height > .18 {
		t.Fatalf("candidate includes next unrecognized head: %+v", m)
	}
}
func testSecondScanMatch(t *testing.T, m scanMatch) {
	t.Helper()
	if m.rect == nil || len(m.candidates) != 2 {
		t.Fatalf("lost homograph or default: %+v", m)
	}
	r := m.rect
	if r.X < .04 || r.X > .08 || r.Y < .20 || r.Y > .25 || r.X+r.Width < .32 || r.X+r.Width > .36 || r.Y+r.Height < .335 || r.Y+r.Height > .36 {
		t.Fatalf("second 食 should cover both left-column lines with margin: %+v", *r)
	}
}
func TestScanRealChineseRaster(t *testing.T) {
	for _, tool := range []string{"pdftoppm", "tesseract"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("requires " + tool)
		}
	}
	out, err := exec.Command("tesseract", "--list-langs").Output()
	if err != nil || !strings.Contains(string(out), "chi_sim") {
		t.Skip("requires local Simplified Chinese model")
	}
	for _, page := range []int{1, 2} {
		result, err := ocrengine.LocateScan(context.Background(), "ocrengine/testdata/two-headwords.pdf", page, "chi_sim+eng")
		if err != nil {
			t.Fatal(err)
		}
		if len(result.SourceSHA256) != 64 || result.Page != page {
			t.Fatal("lost PDF binding")
		}
		testSecondScanMatch(t, matchScanEntries(sampleScanEntries(), result.Rows, true)[1])
	}
}
