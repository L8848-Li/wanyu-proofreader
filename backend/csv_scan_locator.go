package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"unicode"
	"unicode/utf8"

	"fangji/backend/ocrengine"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type csvScanRequest struct {
	ImportJobID     string `json:"importJobId"`
	FileID          string `json:"fileId"`
	PhysicalPage    int    `json:"physicalPage"`
	HeadwordField   string `json:"headwordField"`
	DefinitionField string `json:"definitionField"`
	LayoutVerified  bool   `json:"layoutVerified"`
}
type csvScanSummary struct {
	PhysicalPage int  `json:"physicalPage"`
	NextPage     *int `json:"nextPage"`
	Total        int  `json:"total"`
	Localized    int  `json:"localized"`
	Candidates   int  `json:"candidates"`
	Fallback     int  `json:"fallback"`
}

func (s *csvScanSummary) count(saved scanSourceRegions) {
	switch {
	case validSourceRect(saved.Rect):
		s.Localized++
	case len(saved.Candidates) > 0:
		s.Candidates++
	default:
		s.Fallback++
	}
}

// Neighbor order, field mappings and the sampled-layout decision all affect
// the result. Resuming an interrupted batch should not resend large PDFs.
func csvScanBatchKey(options csvScanRequest, file *core.Record, pages []*core.Record) string {
	h := sha256.New()
	encoder := json.NewEncoder(h)
	_ = encoder.Encode([]string{ocrengine.ScanLocatorEngine, "csv-scan-match-v4", pdfSourceKey(file)})
	_ = encoder.Encode(options)
	for _, page := range pages {
		_ = encoder.Encode([]string{page.Id, page.GetString("ocr_row_json"), page.GetString("row_headers_json")})
	}
	return hex.EncodeToString(h.Sum(nil))
}
func cachedScanSummary(summary csvScanSummary, key string, pages []*core.Record, file *core.Record) (csvScanSummary, bool) {
	for _, page := range pages {
		var saved scanSourceRegions
		if json.Unmarshal([]byte(page.GetString("scan_source_regions_json")), &saved) != nil || saved.BatchKey != key || saved.EntryID != page.Id ||
			!sourceBindingMatches(saved.Binding, file) || saved.Binding.PhysicalPage != summary.PhysicalPage || saved.RowSHA256 != sourceDigest(page.GetString("ocr_row_json")) {
			return summary, false
		}
		summary.count(saved)
	}
	return summary, true
}

const mappedCSVEntries = "project={:project} && import_job={:job} && project_file={:file} && status!='importing'"

// One request owns exactly one physical page, independent of how many entries
// it contains. A retry replaces that page's automatic suggestions atomically.
func (s *importService) locateCSVPage(c *core.RequestEvent) error {
	project := c.Request.PathValue("projectId")
	if _, _, err := s.requireProjectManager(c, project); err != nil {
		return err
	}
	var options csvScanRequest
	decoder := json.NewDecoder(http.MaxBytesReader(c.Response, c.Request.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&options) != nil || decoder.Decode(new(any)) != io.EOF || options.FileID == "" || options.ImportJobID == "" || options.PhysicalPage < 0 ||
		strings.TrimSpace(options.HeadwordField) == "" || strings.TrimSpace(options.DefinitionField) == "" || options.HeadwordField == options.DefinitionField {
		return apis.NewBadRequestError("请确认导入批次、原 PDF、词头列、释义列和物理页。", nil)
	}
	file, err := validatedScanFile(s.app, project, options)
	if err != nil {
		return err
	}
	params := dbx.Params{"project": project, "job": options.ImportJobID, "file": options.FileID, "page": options.PhysicalPage}
	nextMapped := func(after int) (*int, error) {
		params["after"] = after
		entries, err := s.app.FindRecordsByFilter("pages", mappedCSVEntries+" && pdf_page>{:after}", "pdf_page", 1, 0, params)
		if err != nil || len(entries) == 0 {
			return nil, err
		}
		n := entries[0].GetInt("pdf_page")
		return &n, nil
	}
	if options.PhysicalPage == 0 {
		first, err := nextMapped(0)
		if err != nil {
			return err
		}
		if first == nil {
			return apis.NewBadRequestError("本批没有已关联 PDF 物理页的条目。", nil)
		}
		options.PhysicalPage = *first
		params["page"] = *first
	}
	if options.PhysicalPage > file.GetInt("page_count") {
		return apis.NewBadRequestError("批次物理页超出原 PDF 的页数。", nil)
	}
	readPage := func(app core.App) ([]*core.Record, error) {
		return app.FindRecordsByFilter("pages", mappedCSVEntries+" && pdf_page={:page}", "page_number,id", 2001, 0, params)
	}
	pages, err := readPage(s.app)
	if err != nil {
		return err
	}
	if len(pages) == 0 || len(pages) > 2000 {
		return apis.NewBadRequestError("请选择有 1 至 2000 条 CSV 条目的物理页。", nil)
	}
	if file.GetString("file_hash") == "" {
		file, err = s.bindLegacyScanFile(c, project, options, file)
		if err != nil {
			return err
		}
	}
	binding := newOCRSourceBinding(file)
	next, err := nextMapped(options.PhysicalPage)
	if err != nil {
		return err
	}
	summary := csvScanSummary{PhysicalPage: options.PhysicalPage, NextPage: next, Total: len(pages)}
	key := csvScanBatchKey(options, file, pages)
	if cached, hit := cachedScanSummary(summary, key, pages, file); hit {
		return c.JSON(http.StatusOK, cached)
	}
	entries := make([]scanEntry, len(pages))
	for i, page := range pages {
		var fields map[string]string
		if json.Unmarshal([]byte(page.GetString("ocr_row_json")), &fields) != nil {
			return apis.NewBadRequestError("无法读取本页的 CSV 原始列。", nil)
		}
		head, hasHead := fields[options.HeadwordField]
		def, hasDefinition := fields[options.DefinitionField]
		if !hasHead || !hasDefinition {
			return apis.NewBadRequestError("词头或释义列不在本批 CSV 中。", nil)
		}
		var headers []string
		_ = json.Unmarshal([]byte(page.GetString("row_headers_json")), &headers)
		var readings, regions strings.Builder
		for _, key := range headers {
			k := strings.ToLower(key)
			if key != options.HeadwordField && key != options.DefinitionField && (strings.Contains(k, "拼音") || strings.Contains(k, "音标") || strings.Contains(k, "音读") || strings.Contains(k, "ipa") || k == "pronunciation" || k == "phonetic") {
				readings.WriteString(fields[key])
				// Only a Han place label in front of the phonetic field supplies
				// a known printed district or its one-character abbreviation.
				for _, suffix := range []string{"ipa", "音标", "拼音", "音读"} {
					label, ok := strings.CutSuffix(k, suffix)
					if !ok || label == "" || utf8.RuneCountInString(label) > 4 || strings.IndexFunc(label, func(r rune) bool { return !unicode.Is(unicode.Han, r) }) >= 0 {
						continue
					}
					first, _ := utf8.DecodeRuneInString(label)
					regions.WriteString("|" + label + "|" + string(first) + "|")
				}
			}
		}
		entries[i] = scanEntry{head, def, readings.String(), regions.String()}
	}
	worker, token, configured := configuredOCRWorker()
	if !configured || !strings.EqualFold(strings.TrimSpace(os.Getenv(ocrEngineEnv)), "true") {
		return apis.NewApiError(503, "请先启用本地 OCR worker，再开始定位。", nil)
	}
	client := newOCRHTTPClient()
	defer client.CloseIdleConnections()
	result, err := s.recognizeOCRPage(c.Request.Context(), client, file, worker, "/v1/locate-scan", token, ensureRequestID(c), options.PhysicalPage, "chi_sim+eng")
	if err != nil {
		return apis.NewApiError(503, "扫描页识别失败或 worker 正忙，请重试当前页。", err)
	}
	if result.Engine != ocrengine.ScanLocatorEngine || result.Page != options.PhysicalPage || result.SourceSHA256 != binding.SHA256 || len(result.Rows) > 2000 {
		return apis.NewApiError(409, "识别结果与原 PDF 版本或物理页不符，请重新确认。", nil)
	}
	matches := matchScanEntries(entries, result.Rows, options.LayoutVerified)
	binding.PhysicalPage = options.PhysicalPage
	err = s.app.RunInTransaction(func(tx core.App) error {
		if _, _, err := requireProjectManagerInApp(tx, c, project); err != nil {
			return err
		}
		currentFile, err := validatedScanFile(tx, project, options)
		if err != nil {
			return err
		}
		if !sourceBindingMatches(binding, currentFile) {
			return apis.NewApiError(409, "定位期间原 PDF 版本已变化，请重新确认。", nil)
		}
		current, err := readPage(tx)
		if err != nil {
			return err
		}
		if len(current) != len(pages) {
			return apis.NewApiError(409, "本页条目已变化，请重试。", nil)
		}
		for i, page := range current {
			if page.Id != pages[i].Id || page.GetString("ocr_row_json") != pages[i].GetString("ocr_row_json") ||
				page.GetString("row_headers_json") != pages[i].GetString("row_headers_json") || page.GetString("scan_source_regions_json") != pages[i].GetString("scan_source_regions_json") {
				return apis.NewApiError(409, "本页条目或定位结果已变化，请重试。", nil)
			}
			m := matches[i]
			saved := newEntrySourceRegions(page, currentFile, options.PhysicalPage)
			saved.Candidates, saved.Rect, saved.BatchKey = m.candidates, m.rect, key
			summary.count(saved)
			data, err := json.Marshal(saved)
			if err != nil {
				return err
			}
			if string(data) == page.GetString("scan_source_regions_json") {
				continue
			}
			page.Set("scan_source_regions_json", string(data))
			if err = tx.Save(page); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, summary)
}

func validatedScanFile(app core.App, project string, options csvScanRequest) (*core.Record, error) {
	job, err := app.FindRecordById("import_jobs", options.ImportJobID)
	if err != nil || job.GetString("project") != project || (job.GetString("mode") != "skip_invalid" && job.GetString("mode") != "strict") ||
		(job.GetString("status") != "completed" && job.GetString("status") != "completed_with_errors") || job.GetString("project_file") != options.FileID {
		return nil, apis.NewBadRequestError("请选择已完成且与此 PDF 对应的 CSV 批次。", nil)
	}
	file, err := app.FindRecordById("project_files", options.FileID)
	if err != nil || file.GetString("project") != project || file.GetString("status") != "ready" || (file.GetString("file_hash") != "" && !contentHashOK(file.GetString("file_hash"))) {
		return nil, apis.NewBadRequestError("原 PDF 未就绪或文件版本无效，请核对后重试。", nil)
	}
	return file, nil
}

// Older uploads may have only a PocketBase storage name. Hash them once on an
// explicit manager request, outside the writer transaction.
func (s *importService) bindLegacyScanFile(c *core.RequestEvent, project string, options csvScanRequest, file *core.Record) (*core.Record, error) {
	reader, closeFile, err := s.openRecordFile(file, "file")
	if err != nil {
		return nil, apis.NewBadRequestError("无法读取历史 PDF，请核对文件。", err)
	}
	digest := sha256.New()
	size, err := io.Copy(digest, io.LimitReader(reader, maxPDFBytes+1))
	closeFile()
	if err != nil || size == 0 || size > maxPDFBytes {
		return nil, apis.NewBadRequestError("无法校验历史 PDF，请核对文件大小与内容。", err)
	}
	hash := hex.EncodeToString(digest.Sum(nil))
	var bound *core.Record
	err = s.app.RunInTransaction(func(tx core.App) error {
		if _, _, err := requireProjectManagerInApp(tx, c, project); err != nil {
			return err
		}
		current, err := validatedScanFile(tx, project, options)
		if err != nil {
			return err
		}
		existing := current.GetString("file_hash")
		if current.GetString("file") != file.GetString("file") || current.GetInt("page_count") != file.GetInt("page_count") ||
			(existing != "" && existing != hash) {
			return apis.NewApiError(http.StatusConflict, "校验期间原 PDF 已更新，请重新确认。", nil)
		}
		if existing == "" {
			current.Set("file_hash", hash)
			if err = tx.Save(current); err != nil {
				return err
			}
		}
		bound = current
		return nil
	})
	return bound, err
}

func configuredOCRWorker() (*url.URL, string, bool) {
	worker, err := url.Parse(strings.TrimSpace(os.Getenv("OCR_WORKER_URL")))
	token := os.Getenv("OCR_WORKER_TOKEN")
	return worker, token, err == nil && worker.Scheme == "http" && worker.User == nil && worker.RawQuery == "" && worker.Fragment == "" && len(token) >= 32 && localOCRHost(worker.Hostname())
}
