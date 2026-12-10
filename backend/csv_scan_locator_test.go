package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"fangji/backend/ocrengine"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
)

func TestCSVScanPageSharesRecognitionAndPreservesRows(t *testing.T) {
	app := newAssistVisibilityApp(t)
	_, owner, first := newAssistVisibilityFixture(t, app)
	project := first.GetString("project")
	raw, err := os.ReadFile("ocrengine/testdata/two-headwords.pdf")
	if err != nil {
		t.Fatal(err)
	}
	pdf, err := filesystem.NewFileFromBytes(raw, "scan.pdf")
	if err != nil {
		t.Fatal(err)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(raw))
	files, _ := app.FindCollectionByNameOrId("project_files")
	file := core.NewRecord(files)
	file.Set("project", project)
	file.Set("status", "ready")
	file.Set("file", pdf)
	// This ready upload predates byte-level file versions.
	file.Set("page_count", 2)
	if err := app.Save(file); err != nil {
		t.Fatal(err)
	}
	jobs, _ := app.FindCollectionByNameOrId("import_jobs")
	job := core.NewRecord(jobs)
	job.Set("project", project)
	job.Set("project_file", file.Id)
	job.Set("status", "completed")
	job.Set("mode", "skip_invalid")
	if err := app.SaveNoValidate(job); err != nil {
		t.Fatal(err)
	}
	seed := func(number, physical int, row string) *core.Record {
		t.Helper()
		page := first
		if number > 1 {
			page = core.NewRecord(first.Collection())
		}
		page.Set("project", project)
		page.Set("import_job", job.Id)
		page.Set("project_file", file.Id)
		page.Set("page_number", number)
		page.Set("pdf_page", physical)
		page.Set("status", "pending")
		page.Set("ocr_row_json", row)
		if err := app.Save(page); err != nil {
			t.Fatal(err)
		}
		return page
	}
	seed(1, 1, `{"词头":"食","释义":"吃饭","音标":"ã"}`)
	secondOriginal := `{"词头":"食","释义":"供人日常食用的各种食物","音标":" á "}`
	second := seed(2, 1, secondOriginal)
	seed(3, 2, `{"词头":"粥","释义":"稀饭"}`)
	calls := 0
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		b, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/v1/locate-scan" || !bytes.Equal(b, raw) {
			t.Error("incorrect worker path or version")
		}
		json.NewEncoder(w).Encode(ocrengine.Result{Page: 1, Engine: ocrengine.ScanLocatorEngine, SourceSHA256: digest, Rows: []ocrengine.Row{
			sampleScanRow("食 吃饭", .08, .10, .15, .03), sampleScanRow("食 供人日常食用的", .08, .25, .30, .03), sampleScanRow("各种食物", .12, .30, .15, .03),
		}})
	}))
	defer worker.Close()
	t.Setenv(ocrEngineEnv, "true")
	t.Setenv("OCR_WORKER_URL", worker.URL)
	t.Setenv("OCR_WORKER_TOKEN", strings.Repeat("s", 32))
	service := newImportService(app.(*pocketbase.PocketBase))
	defer service.imageCancel()
	service.registerOCR()
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	if err = app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	token, _ := owner.NewAuthToken()
	post := func(options csvScanRequest, auth string) *httptest.ResponseRecorder {
		body, _ := json.Marshal(options)
		req := httptest.NewRequest("POST", "/api/fangji/projects/"+project+"/source-regions/locate", bytes.NewReader(body))
		req.Header.Set("Authorization", auth)
		req.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		return response
	}
	options := csvScanRequest{ImportJobID: job.Id, FileID: file.Id, HeadwordField: "词头", DefinitionField: "释义", LayoutVerified: true}
	if r := post(options, ""); r.Code != 401 {
		t.Fatalf("anonymous: %d", r.Code)
	}
	unbound, err := app.FindRecordById("project_files", file.Id)
	if err != nil || unbound.GetString("file_hash") != "" {
		t.Fatalf("unauthorized request changed the legacy file version: %v", err)
	}
	r := post(options, token)
	if r.Code != 200 {
		t.Fatalf("locate %d: %s", r.Code, r.Body)
	}
	file, err = app.FindRecordById("project_files", file.Id)
	if err != nil || file.GetString("file_hash") != digest {
		t.Fatalf("legacy file was not bound to its stored PDF bytes: %v", err)
	}
	var summary csvScanSummary
	if json.Unmarshal(r.Body.Bytes(), &summary) != nil || summary.Total != 2 || summary.Localized != 2 || summary.PhysicalPage != 1 || summary.NextPage == nil || *summary.NextPage != 2 || calls != 1 {
		t.Fatalf("shared page recognition: %+v calls=%d", summary, calls)
	}
	readSecond := func() *core.Record {
		page, err := app.FindRecordById("pages", second.Id)
		if err != nil {
			t.Fatal(err)
		}
		return page
	}
	page := readSecond()
	if page.GetString("ocr_row_json") != secondOriginal || page.GetString("ocr_cells_json") != "" {
		t.Fatal("localization changed original CSV fields")
	}
	got := entrySourceRegion(page, file, 1, "authorized-full-page-key")
	if got == nil || got.Rect == nil || len(got.Candidates) != 2 || got.Rect.Y < .2 || got.Rect.Y+got.Rect.Height < .33 {
		t.Fatalf("wrong projected rect: %+v", got)
	}
	if r = post(options, token); r.Code != 200 || calls != 1 {
		t.Fatalf("restart retransmitted the source PDF: %d calls=%d", r.Code, calls)
	}
	before := page.GetString("scan_source_regions_json")
	options.LayoutVerified = false // changing the configuration must miss the checkpoint
	digest = strings.Repeat("b", 64)
	if r = post(options, token); r.Code != 409 || readSecond().GetString("scan_source_regions_json") != before {
		t.Fatalf("source version conflict overwrote prior result: %d", r.Code)
	}
}
