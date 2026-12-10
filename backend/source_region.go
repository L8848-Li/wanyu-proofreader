package main

import (
	"crypto/sha256"
	"encoding/json"
	"fangji/backend/ocrengine"
	"fmt"
	"github.com/pocketbase/pocketbase/core"
)

const sourceBindingVersion = "ocr-source-region-v1"

type ocrSourceBinding struct {
	Version      string                  `json:"version"`
	FileID       string                  `json:"fileId"`
	SourceKey    string                  `json:"sourceKey"`
	SHA256       string                  `json:"sha256"`
	PhysicalPage int                     `json:"physicalPage,omitempty"`
	Geometry     *ocrengine.PageGeometry `json:"geometry,omitempty"`
	CellsSHA256  string                  `json:"cellsSha256,omitempty"`
}
type sourceRegion struct {
	EntryID      string                 `json:"entryId"`
	PhysicalPage int                    `json:"physicalPage"`
	AssetKey     string                 `json:"assetKey"`
	Rect         *ocrengine.SourceRect  `json:"rect"`
	Candidates   []ocrengine.SourceRect `json:"candidates,omitempty"`
}

type scanSourceRegions struct {
	BatchKey   string                 `json:"batchKey,omitempty"`
	EntryID    string                 `json:"entryId"`
	RowSHA256  string                 `json:"rowSha256"`
	Binding    ocrSourceBinding       `json:"binding"`
	Candidates []ocrengine.SourceRect `json:"candidates,omitempty"`
	Rect       *ocrengine.SourceRect  `json:"rect,omitempty"`
}

func newEntrySourceRegions(page, file *core.Record, physicalPage int) scanSourceRegions {
	binding := newOCRSourceBinding(file)
	binding.PhysicalPage = physicalPage
	return scanSourceRegions{EntryID: page.Id, RowSHA256: sourceDigest(page.GetString("ocr_row_json")), Binding: binding}
}

func validSourceRect(r *ocrengine.SourceRect) bool {
	return r != nil && r.X >= 0 && r.Y >= 0 && r.Width > 0 && r.Height > 0 &&
		r.X+r.Width <= 1+1e-15 && r.Y+r.Height <= 1+1e-15
}

func sourceDigest(raw string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(raw))) }
func newOCRSourceBinding(file *core.Record) ocrSourceBinding {
	return ocrSourceBinding{Version: sourceBindingVersion, FileID: file.Id, SourceKey: pdfSourceKey(file), SHA256: file.GetString("file_hash")}
}
func encodeSourceBinding(binding ocrSourceBinding) string {
	raw, _ := json.Marshal(binding)
	return string(raw)
}
func sourceBindingMatches(binding ocrSourceBinding, file *core.Record) bool {
	return binding.Version == sourceBindingVersion && binding.FileID == file.Id && binding.SourceKey == pdfSourceKey(file) && len(binding.SHA256) == 64 && binding.SHA256 == file.GetString("file_hash")
}

// Only called after resolveTaskPDF. Use the same entry snapshot for the displayed
// region and feedback precondition, and don't attach either to a neighboring page.
func (s *importService) taskSourcePosition(c *core.RequestEvent, file *core.Record, physicalPage int, assetKey, pdfKey string) (*sourceRegion, string) {
	page, err := s.app.FindRecordById("pages", c.Request.PathValue("pageId"))
	if err != nil || page.GetString("project") != file.GetString("project") || (page.GetString("project_file") != "" && page.GetString("project_file") != file.Id) || taskPhysicalPage(page) != physicalPage {
		return nil, ""
	}
	region := entrySourceRegion(page, file, physicalPage, assetKey)
	return region, sourceFeedbackBasis(page, pdfKey, region)
}

func sourceFeedbackBasis(page *core.Record, pdfKey string, region *sourceRegion) string {
	if region != nil {
		// Image and PDF views authorize the same shared position.
		canonical := *region
		canonical.AssetKey = pdfKey
		region = &canonical
	}
	encoded, _ := json.Marshal(region)
	return pdfCacheKey(pdfKey, string(encoded), page.GetString("ocr_row_json"))
}

func entrySourceRegion(page, file *core.Record, physicalPage int, assetKey string) *sourceRegion {
	if page.GetString("project") != file.GetString("project") || (page.GetString("project_file") != "" && page.GetString("project_file") != file.Id) || taskPhysicalPage(page) != physicalPage {
		return nil
	}
	region := &sourceRegion{EntryID: page.Id, PhysicalPage: physicalPage, AssetKey: assetKey}
	hasScanPosition := false
	// An accepted correction is authoritative, including after another batch scan.
	for _, field := range []string{"reviewed_source_region_json", "scan_source_regions_json"} {
		raw := page.GetString(field)
		if raw == "" {
			continue
		}
		hasScanPosition = true
		var saved scanSourceRegions
		if json.Unmarshal([]byte(raw), &saved) != nil || !sourceBindingMatches(saved.Binding, file) || saved.Binding.PhysicalPage != physicalPage ||
			saved.EntryID != page.Id || saved.RowSHA256 != sourceDigest(page.GetString("ocr_row_json")) {
			continue
		}
		if validSourceRect(saved.Rect) {
			region.Rect = saved.Rect
		}
		for _, candidate := range saved.Candidates {
			if validSourceRect(&candidate) && len(region.Candidates) < 24 {
				region.Candidates = append(region.Candidates, candidate)
			}
		}
		return region
	}
	if hasScanPosition {
		// A stale scan still selects this entry's full page, without reusing its boxes.
		return region
	}
	if page.GetString("project_file") != file.Id || page.GetInt("pdf_page") != physicalPage {
		return nil
	}
	var binding ocrSourceBinding
	if json.Unmarshal([]byte(page.GetString("ocr_source_binding_json")), &binding) != nil || !sourceBindingMatches(binding, file) || binding.PhysicalPage != physicalPage {
		return nil
	}
	raw := page.GetString("ocr_cells_json")
	if binding.CellsSHA256 == "" || binding.CellsSHA256 != sourceDigest(raw) {
		return nil
	}
	var cells []ocrengine.Cell
	if json.Unmarshal([]byte(raw), &cells) != nil {
		return nil
	}
	rect := ocrengine.Region(cells, binding.Geometry)
	if rect == nil {
		return nil
	}
	region.Rect = rect
	return region
}
