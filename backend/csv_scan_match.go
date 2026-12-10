package main

import (
	"math"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"fangji/backend/ocrengine"
)

type scanEntry struct{ head, definition, readings, regions string }
type scanLine struct {
	text     string
	rect     ocrengine.SourceRect
	reliable bool
	next     int
	right    int
}
type scanCandidate struct {
	rect     ocrengine.SourceRect
	matched  bool // every character of the CSV definition was found
	complete bool
	order    int
}
type scanMatch struct {
	candidates []ocrengine.SourceRect
	rect       *ocrengine.SourceRect
}

func compactScanText(s string) string { return strings.Join(strings.Fields(s), "") }

func scanLines(rows []ocrengine.Row) []scanLine {
	var lines []scanLine
	for _, row := range rows {
		for _, cell := range row.Cells {
			b := cell.BBox
			rect := ocrengine.SourceRect{X: b[0], Y: b[1], Width: b[2], Height: b[3]}
			text := compactScanText(cell.Text)
			if !validSourceRect(&rect) || text == "" || cell.Source != "tesseract" {
				continue
			}
			lines = append(lines, scanLine{text: text, rect: rect, next: -1, right: -1, reliable: cell.Confidence != nil && *cell.Confidence >= 70 && cell.Status != "abstained"})
		}
	}
	sort.SliceStable(lines, func(i, j int) bool { return lines[i].rect.Y < lines[j].rect.Y })
	// Precompute the nearest continuation in the same column. Interleaved
	// rows from other columns are common and must never enlarge the box.
	for i := range lines {
		a := lines[i].rect
		// A dictionary can also set its head, reading, and gloss in separate
		// fragments on the same baseline. Keep their immediate neighbor only.
		gap := 0.12
		for j, other := range lines {
			b := other.rect
			dx := b.X - (a.X + a.Width)
			if dx < 0 || dx >= gap || b.X <= a.X {
				continue
			}
			if min(a.Y+a.Height, b.Y+b.Height)-max(a.Y, b.Y) >= 0.65*min(a.Height, b.Height) {
				lines[i].right = j
				gap = dx
			}
		}
		for j := i + 1; j < len(lines); j++ {
			b := lines[j].rect
			if b.Y-(a.Y+a.Height) > 2*a.Height {
				break
			}
			overlap := min(a.X+a.Width, b.X+b.Width) - max(a.X, b.X)
			if b.Y >= a.Y+a.Height*0.7 && overlap >= 0.25*min(a.Width, b.Width) {
				lines[i].next = j
				break
			}
		}
	}
	return lines
}

func unionScanBox(a, b ocrengine.SourceRect) ocrengine.SourceRect {
	x, y := min(a.X, b.X), min(a.Y, b.Y)
	return ocrengine.SourceRect{X: x, Y: y, Width: max(a.X+a.Width, b.X+b.Width) - x, Height: max(a.Y+a.Height, b.Y+b.Height) - y}
}
func paddedScanBox(r ocrengine.SourceRect, lineHeight float64) ocrengine.SourceRect {
	dx, dy := min(0.007, lineHeight*0.4), min(0.005, lineHeight*0.3)
	x, y := max(0, r.X-dx), max(0, r.Y-dy)
	return ocrengine.SourceRect{X: x, Y: y, Width: min(1, r.X+r.Width+dx) - x, Height: min(1, r.Y+r.Height+dy) - y}
}

// Strip paired printed headword markers before testing CSV text. A missing
// opening bracket is common in scans; a lone closing bracket still delimits
// the head. Keep unrecognized marked words as boundaries for continuations.
func printedScanHead(text string) (head, tail string, marked bool) {
	open, size := utf8.DecodeRuneInString(text)
	pairs := map[rune]rune{'【': '】', '[': ']', '［': '］', '〔': '〕', '〖': '〗'}
	if close, ok := pairs[open]; ok {
		if h, rest, ok := strings.Cut(text[size:], string(close)); ok && h != "" {
			return h, rest, true
		}
	}
	if i := strings.IndexAny(text, "】]］"); i > 0 {
		h := text[:i]
		if utf8.RuneCountInString(h) <= 16 && !strings.ContainsAny(h, "[［【(（：:") {
			_, n := utf8.DecodeRuneInString(text[i:])
			return h, text[i+n:], true
		}
	}
	return "", text, false
}

// A gloss suffix alone is insufficient. Its preceding material must consist
// of printed separators or phonetic values actually present in this CSV row.
func scanReadingText(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsPunct(r) || unicode.IsSpace(r) {
			return -1
		}
		return unicode.ToLower(r)
	}, s)
}
func (e scanEntry) hasReading(raw string) bool {
	value := scanReadingText(raw)
	return value == "" || strings.Contains(e.readings, value)
}

// A sampled dictionary may print pinyin followed by (district)[IPA].
// Certify only balanced groups naming districts declared by the CSV's own
// phonetic columns. Unrecognized Han, broken brackets and OCR noise abstain.
func (e scanEntry) printedReadings(raw string) bool {
	raw = strings.NewReplacer("（", "(", "）", ")", "［", "[", "］", "]").Replace(raw)
	i := strings.IndexByte(raw, '(')
	if i < 0 || e.readings == "" || !phoneticToken(raw[:i]) {
		return false
	}
	raw = raw[i:]
	groups := 0
	for raw != "" {
		if !strings.HasPrefix(raw, "(") {
			return false
		}
		district, rest, ok := strings.Cut(raw[1:], ")")
		if !ok || district == "" || !strings.Contains(e.regions, "|"+district+"|") || !strings.HasPrefix(rest, "[") {
			return false
		}
		reading, rest, ok := strings.Cut(rest[1:], "]")
		if !ok || !phoneticToken(reading) {
			return false
		}
		raw = strings.TrimLeft(rest, "：:,，、;；.")
		groups++
	}
	return groups > 0
}
func phoneticToken(token string) bool {
	if utf8.RuneCountInString(token) > 48 {
		return false
	}
	letters := false
	for _, r := range token {
		switch {
		case unicode.Is(unicode.Latin, r):
			letters = true
		case unicode.IsMark(r), unicode.IsNumber(r), unicode.Is(unicode.Lm, r), strings.ContainsRune("':.ˈˌ-⁻⁺/", r):
		default:
			return false
		}
	}
	return letters
}

func (e scanEntry) matchesGloss(text string) bool {
	prefix, match := strings.CutSuffix(text, e.definition)
	return match && e.hasReading(prefix)
}

func scanCandidateAt(entry scanEntry, start int, lines []scanLine, anchors []bool) scanCandidate {
	line := lines[start]
	result := scanCandidate{rect: paddedScanBox(line.rect, line.rect.Height)}
	if entry.definition == "" {
		return result
	}
	_, text, marked := printedScanHead(line.text)
	if !marked {
		text = strings.TrimPrefix(text, entry.head)
	}
	// Bound horizontal fragments as well as wrapped lines. Tesseract can
	// return an unmarked continuation from the next column on the same baseline.
	columnRight := 1.0
	for j, anchor := range anchors {
		x := lines[j].rect.X
		if anchor && x > line.rect.X+max(.20, line.rect.Width*.65) {
			columnRight = min(columnRight, x)
		}
	}
	inColumn := func(rect ocrengine.SourceRect) bool {
		return rect.X >= line.rect.X-.08 && rect.X+rect.Width <= columnRight+.005
	}
	box, reliable := line.rect, line.reliable
	used := map[int]bool{start: true}
	last := start
	for !entry.matchesGloss(text) {
		next := lines[last].right
		if next < 0 || anchors[next] {
			break
		}
		part := lines[next]
		if !inColumn(part.rect) {
			break
		}
		if !entry.hasReading(part.text) && !strings.HasPrefix(entry.definition, part.text) && !entry.matchesGloss(text+part.text) {
			break
		}
		text += part.text
		box = unionScanBox(box, part.rect)
		reliable = reliable && part.reliable
		used[next] = true
		last = next
		result.rect = paddedScanBox(box, line.rect.Height)
	}
	// When the printed headword has a clear boundary, the following one or
	// more lines can contain readings and dialect labels before the gloss.
	// Explore those lines tentatively, within the same column. Only the
	// certified reading+gloss path below may set a shared default.
	continued := ""
	for i, n := last, 0; n < 24; n++ {
		prefix, exact := strings.CutSuffix(text, entry.definition)
		strict := exact && (entry.hasReading(prefix) || (marked && entry.printedReadings(prefix)))
		if strict || (marked && exact) {
			result.rect = paddedScanBox(box, line.rect.Height)
			result.matched = true
			result.complete = strict && reliable && result.rect.X > 0 && result.rect.Y > 0 && result.rect.X+result.rect.Width < 1 && result.rect.Y+result.rect.Height < 1
			for j, other := range lines {
				r := other.rect
				if !used[j] && min(result.rect.X+result.rect.Width, r.X+r.Width) > max(result.rect.X, r.X) &&
					min(result.rect.Y+result.rect.Height, r.Y+r.Height) > max(result.rect.Y, r.Y) {
					result.complete = false
					break
				}
			}
			return result
		}
		previous := i
		i = lines[i].next
		if i < 0 {
			break
		}
		_, _, nextMarked := printedScanHead(lines[i].text)
		// A continuation can start with a word that is itself a different
		// unmarked CSV head (e.g. 食物 in the gloss of 食). Only cross that
		// tentative anchor when it completes this exact, already-started gloss.
		completesGloss := marked && !nextMarked && len(lines[i].text) < len(entry.definition) && strings.HasSuffix(text+lines[i].text, entry.definition)
		lineAtMargin := math.Abs(lines[i].rect.X-line.rect.X) < .013
		newIndentedEntry := marked && n > 0 && lineAtMargin && lines[previous].rect.X-line.rect.X > .015 &&
			!lines[i].reliable && strings.HasPrefix(lines[i].text, "[") &&
			(strings.Contains(lines[i].text, ")[") || strings.Contains(lines[i].text, "）["))
		if newIndentedEntry || (anchors[i] && !completesGloss) {
			// Two printed heads at the same column margin bound a candidate
			// even when the OCR misspells the gloss. This is a manual choice.
			if marked && n > 0 && math.Abs(lines[i].rect.X-line.rect.X) < .06 {
				result.rect = paddedScanBox(box, line.rect.Height)
			}
			break
		}
		part := lines[i]
		if !inColumn(part.rect) {
			break
		}
		continued += part.text
		followsGloss := strings.Contains(entry.definition, continued)
		if !marked && !followsGloss {
			break
		}
		text += part.text
		box = unionScanBox(box, part.rect)
		reliable = reliable && part.reliable
		used[i] = true
		if followsGloss {
			result.rect = paddedScanBox(box, line.rect.Height)
		}
	}
	return result
}

// Strong neighboring anchors order the choices shown for ambiguous homographs.
// Order alone never establishes a shared default.
func scanReadingBefore(a, b ocrengine.SourceRect) bool {
	if a.X+a.Width <= b.X {
		return true
	}
	if b.X+b.Width <= a.X {
		return false
	}
	return a.Y < b.Y
}

func matchScanEntries(entries []scanEntry, rows []ocrengine.Row, verified bool) []scanMatch {
	lines := scanLines(rows)
	matches := make([]scanMatch, len(entries))
	pairCount := make(map[[2]string]int)
	heads := make(map[string][]int)
	for i, e := range entries {
		e = scanEntry{compactScanText(e.head), compactScanText(e.definition), scanReadingText(e.readings), e.regions}
		entries[i] = e
		pairCount[[2]string{e.head, e.definition}]++
		if e.head != "" {
			heads[e.head] = nil
		}
	}
	anchors := make([]bool, len(lines))
	markedHeads := make(map[string]bool)
	for _, line := range lines {
		if head, _, ok := printedScanHead(line.text); ok {
			markedHeads[head] = true
		}
	}
	hanBatch := false
	for h := range heads {
		if strings.IndexFunc(h, func(r rune) bool { return unicode.Is(unicode.Han, r) }) >= 0 {
			hanBatch = true
			break
		}
	}
	for i, line := range lines {
		if head, _, marked := printedScanHead(line.text); marked {
			_, known := heads[head]
			// IPA in square brackets often starts a separate physical line.
			// In a Han-headword batch it is reading evidence, not a new entry.
			anchors[i] = known || !hanBatch || strings.IndexFunc(head, func(r rune) bool { return unicode.Is(unicode.Han, r) }) >= 0
			if known {
				heads[head] = append(heads[head], i)
			}
			continue
		}
		longest := ""
		for head := range heads {
			if len(head) > len(longest) && strings.HasPrefix(line.text, head) {
				longest = head
			}
		}
		if longest != "" {
			// On a page that explicitly marks this head, an unmarked longer
			// Chinese word in its gloss is not another headword.
			next, _ := utf8.DecodeRuneInString(strings.TrimPrefix(line.text, longest))
			if markedHeads[longest] && unicode.Is(unicode.Han, next) {
				continue
			}
			heads[longest] = append(heads[longest], i)
			anchors[i] = true
		}
	}
	for i, e := range entries {
		starts := heads[e.head]
		// A page of repeatedly recognized noise cannot establish a location.
		if len(starts) > 24 {
			continue
		}
		var choices []scanCandidate
		matching := 0
		for _, start := range starts {
			c := scanCandidateAt(e, start, lines, anchors)
			if c.matched {
				matching++
			}
			if i > 0 {
				if previous := heads[entries[i-1].head]; len(previous) == 1 && scanReadingBefore(lines[previous[0]].rect, lines[start].rect) {
					c.order++
				}
			}
			if i+1 < len(entries) {
				if next := heads[entries[i+1].head]; len(next) == 1 && scanReadingBefore(lines[start].rect, lines[next[0]].rect) {
					c.order++
				}
			}
			choices = append(choices, c)
		}
		sort.SliceStable(choices, func(i, j int) bool {
			if choices[i].complete != choices[j].complete {
				return choices[i].complete
			}
			if choices[i].matched != choices[j].matched {
				return choices[i].matched
			}
			return choices[i].order > choices[j].order
		})
		for _, c := range choices {
			matches[i].candidates = append(matches[i].candidates, c.rect)
		}
		if verified && matching == 1 && choices[0].complete && pairCount[[2]string{e.head, e.definition}] == 1 {
			matches[i].rect = &matches[i].candidates[0]
		}
	}
	return matches
}
