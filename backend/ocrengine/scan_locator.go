package ocrengine

import (
	"context"
	"crypto/sha256"
	"fmt"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strconv"
)

const ScanLocatorEngine = "tesseract-cropbox-locator-v1"

// Scan coordinates belong to the displayed (rotated and cropped) raster.
// Unlike PDF text extraction, this needs no conversion from MediaBox points.
// These rows are transient search evidence and never enter the OCR import path.
func LocateScan(ctx context.Context, pdf string, page int, language string) (Result, error) {
	return locateScan(ctx, pdf, page, language, CommandOutput)
}

func locateScan(ctx context.Context, pdf string, page int, language string, run commandRunner) (Result, error) {
	result := Result{Engine: ScanLocatorEngine, Page: page}
	dir, err := os.MkdirTemp("", "source-locator-")
	if err != nil {
		return result, err
	}
	defer os.RemoveAll(dir)
	prefix := filepath.Join(dir, "page")
	number := strconv.Itoa(page)
	if _, err = run(ctx, "pdftoppm", "-f", number, "-l", number, "-singlefile", "-cropbox", "-scale-to", "3500", "-png", pdf, prefix); err != nil {
		return result, err
	}
	frame, err := os.Open(prefix + ".png")
	if err != nil {
		return result, err
	}
	cfg, err := png.DecodeConfig(frame)
	frame.Close()
	if err != nil || cfg.Width < 1 || cfg.Width > 3500 || cfg.Height < 1 || cfg.Height > 3500 {
		return result, fmt.Errorf("invalid scan frame")
	}
	if _, err = run(ctx, "tesseract", prefix+".png", prefix, "-l", language, "--psm", "3", "tsv"); err != nil {
		return result, err
	}
	tsv, err := boundedRead(prefix + ".tsv")
	if err != nil {
		return result, err
	}
	result.Rows, err = scanSegments(tsv, cfg.Width, cfg.Height)
	if err != nil {
		return result, err
	}
	source, err := os.Open(pdf)
	if err != nil {
		return result, err
	}
	defer source.Close()
	hash := sha256.New()
	if _, err = io.Copy(hash, source); err != nil {
		return result, err
	}
	result.SourceSHA256 = fmt.Sprintf("%x", hash.Sum(nil))
	return result, nil
}

// Tesseract sometimes assigns two columns the same line number. Split wide
// gutters before merging words, so a candidate cannot span the gutter.
func scanSegments(tsv string, width, height int) ([]Row, error) {
	rows, err := parseTSV(tsv, true)
	if err != nil {
		return nil, err
	}
	if len(rows) > 2000 {
		return nil, fmt.Errorf("scan exceeds page line budget")
	}
	for _, row := range rows {
		cell := &row.Cells[0]
		b := cell.BBox
		if !(b[0] >= 0 && b[1] >= 0 && b[2] > 0 && b[3] > 0 && b[0]+b[2] <= float64(width) && b[1]+b[3] <= float64(height)) {
			return nil, fmt.Errorf("scan segment outside frame")
		}
		cell.BBox = [4]float64{b[0] / float64(width), b[1] / float64(height), b[2] / float64(width), b[3] / float64(height)}
	}
	return rows, nil
}
