package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	pdfapi "github.com/pdfcpu/pdfcpu/pkg/api"
	pdfmodel "github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	pdftypes "github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

func (s *importService) registerPDFPreview() {
	stop := make(chan struct{})
	s.app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error { close(stop); return e.Next() })
	s.app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.GET("/api/fangji/pages/{pageId}/pdf", s.taskPDF).Bind(apis.RequireAuth("users"))
		e.Router.GET("/api/fangji/pages/{pageId}/pdf/descriptor", s.taskPDFDescriptor).Bind(apis.RequireAuth("users"))
		e.Router.GET("/api/fangji/pages/{pageId}/images/{number}/{kind}", s.taskPageImage).Bind(apis.RequireAuth("users"))
		go func() {
			ticker := time.NewTicker(time.Minute)
			defer ticker.Stop()
			for {
				select {
				case <-stop:
					return
				case now := <-ticker.C:
					pdfCacheMu.Lock()
					cleanupPDFCache(s.pdfCacheDir(), now, 0)
					pdfCacheMu.Unlock()
				}
			}
		}()
		return e.Next()
	})
	s.app.OnFileDownloadRequest("project_files").BindFunc(func(e *core.FileDownloadRequestEvent) error {
		e.Response.Header().Set("Cache-Control", "private, no-store")
		return e.Next()
	})
}

func (s *importService) resolveTaskPDF(c *core.RequestEvent) (*core.Record, int, int, error) {
	auth := c.Auth
	if auth == nil || auth.GetBool("must_change_password") {
		return nil, 0, 0, apis.NewForbiddenError("请先登录并完成初始密码修改。", nil)
	}
	page, err := s.app.FindRecordById("pages", c.Request.PathValue("pageId"))
	if err != nil {
		return nil, 0, 0, apis.NewNotFoundError("条目不存在。", nil)
	}
	projectID := page.GetString("project")
	if _, _, err := s.requireProjectManager(c, projectID); err != nil {
		members, lookupErr := s.app.FindRecordsByFilter("project_memberships", fmt.Sprintf(`project = %q && user = %q && role = "proofreader"`, projectID, auth.Id), "", 1, 0)
		isProofreader := lookupErr == nil && len(members) > 0
		status := page.GetString("status")
		active := isProofreader && page.GetString("proofreader") == auth.Id && (status == "claimed" || status == "proofreading")
		switch {
		case active:
			leases, leaseErr := s.app.FindRecordsByFilter("task_leases", fmt.Sprintf(`page = %q && holder = %q`, page.Id, auth.Id), "", 1, 0)
			if leaseErr != nil || len(leases) == 0 || !leases[0].GetDateTime("expires_at").Time().After(time.Now()) {
				return nil, 0, 0, apis.NewForbiddenError("任务租约已失效，请重新领取。", nil)
			}
		case isProofreader && s.ownCurrentProofread(page, auth.Id):
			// 本人当前轮已提交的只读回看可以对照原文。不领租约，也不放开他人或旧轮。
		default:
			return nil, 0, 0, apis.NewForbiddenError("只能查看当前分配给你的任务 PDF。", nil)
		}
	}
	return resolvePageFile(s.app, page)
}

func taskPhysicalPage(page *core.Record) int {
	if physical := page.GetInt("pdf_page"); physical > 0 {
		return physical
	}
	return page.GetInt("page_number")
}

func resolvePageFile(app recordReader, page *core.Record) (*core.Record, int, int, error) {
	projectID := page.GetString("project")
	var file *core.Record
	var err error
	if id := page.GetString("project_file"); id != "" {
		file, err = app.FindRecordById("project_files", id)
	} else {
		files, lookupErr := app.FindRecordsByFilter("project_files", fmt.Sprintf(`project = %q && status = "ready" && is_primary = true`, projectID), "-created", 1, 0)
		err = lookupErr
		if len(files) > 0 {
			file = files[0]
		}
	}
	if err != nil || file == nil || file.GetString("project") != projectID || file.GetString("status") != "ready" {
		return nil, 0, 0, apis.NewNotFoundError("没有可预览的 PDF。", nil)
	}
	start := taskPhysicalPage(page)
	count := file.GetInt("page_count")
	if start < 1 || start > count {
		return nil, 0, 0, apis.NewBadRequestError("任务 PDF 页码超出文件范围。", nil)
	}
	end := start + 1
	if end > count {
		end = count
	}
	return file, start, end, nil
}

func (s *importService) ownCurrentProofread(page *core.Record, userID string) bool {
	round := page.GetInt("proofread_round")
	if round < 1 {
		round = 1
	}
	attempts, err := s.app.FindRecordsByFilter(
		"proofreading_attempts",
		fmt.Sprintf(`page = %q && round = %d && proofreader = %q && kind = "proofread"`, page.Id, round, userID),
		"",
		1,
		0,
	)
	return err == nil && len(attempts) > 0
}

type pdfPreviewDescriptor struct {
	SourceRegion  *sourceRegion `json:"sourceRegion"`
	FeedbackBasis string        `json:"feedbackBasis,omitempty"`
	Key           string        `json:"key"`
	Start         int           `json:"start"`
	End           int           `json:"end"`
	Total         int           `json:"total"`
	ExpiresAt     time.Time     `json:"expiresAt"`
}

func pdfPreviewExpiry(now time.Time) time.Time {
	return now.UTC().Truncate(time.Second).Add(pdfPreviewTTL)
}

// The asset identity is independent of the viewer and authorization window.
// ExpiresAt still bounds browser reuse; every request must pass resolveTaskPDF.
func describePDF(file *core.Record, start, end int, now time.Time) pdfPreviewDescriptor {
	return pdfPreviewDescriptor{Key: pdfCacheKey("public-pdf-v1", pdfSourceKey(file), fmt.Sprint(start), fmt.Sprint(end)), Start: start, End: end, Total: file.GetInt("page_count"), ExpiresAt: pdfPreviewExpiry(now)}
}
func (s *importService) taskPDFDescriptor(c *core.RequestEvent) error {
	file, start, end, err := s.resolveTaskPDF(c)
	if err != nil {
		return err
	}
	c.Response.Header().Set("Cache-Control", "private, no-store")
	descriptor := describePDF(file, start, end, time.Now())
	descriptor.SourceRegion, descriptor.FeedbackBasis = s.taskSourcePosition(c, file, start, descriptor.Key, descriptor.Key)
	return c.JSON(http.StatusOK, descriptor)
}
func (s *importService) taskPDF(c *core.RequestEvent) error {
	file, start, end, err := s.resolveTaskPDF(c)
	if err != nil {
		return err
	}
	started := time.Now()
	descriptor := describePDF(file, start, end, started)
	descriptor.SourceRegion, descriptor.FeedbackBasis = s.taskSourcePosition(c, file, start, descriptor.Key, descriptor.Key)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	output, err := s.cachedTaskPDFContext(ctx, file, descriptor)
	if err != nil {
		return apis.NewBadRequestError("PDF 分页或水印生成失败，请联系项目管理员。", err)
	}
	logUpload("info", "pdf_preview_access", map[string]any{"user_id": c.Auth.Id, "asset_id": descriptor.Key, "source_key": pdfSourceKey(file)[:12], "page_range": fmt.Sprintf("%d-%d", start, end), "total_ms": time.Since(started).Milliseconds()})
	c.Response.Header().Set("Cache-Control", "private, no-store")
	c.Response.Header().Set("X-Content-Type-Options", "nosniff")
	c.Response.Header().Set("Content-Disposition", `inline; filename="task-preview.pdf"`)
	// Metadata is also available across separately hosted frontend/backend deployments.
	c.Response.Header().Set("Access-Control-Expose-Headers", "X-PDF-Start-Page, X-PDF-End-Page, X-PDF-Total-Pages, X-PDF-Preview-Key, X-PDF-Expires-At, X-PDF-Source-Region, X-PDF-Feedback-Basis")
	c.Response.Header().Set("X-PDF-Feedback-Basis", descriptor.FeedbackBasis)
	regionJSON, _ := json.Marshal(descriptor.SourceRegion)
	c.Response.Header().Set("X-PDF-Source-Region", string(regionJSON))
	c.Response.Header().Set("X-PDF-Start-Page", fmt.Sprint(start))
	c.Response.Header().Set("X-PDF-End-Page", fmt.Sprint(end))
	c.Response.Header().Set("X-PDF-Total-Pages", fmt.Sprint(descriptor.Total))
	c.Response.Header().Set("X-PDF-Preview-Key", descriptor.Key)
	c.Response.Header().Set("X-PDF-Expires-At", descriptor.ExpiresAt.Format(time.RFC3339))
	return c.Blob(http.StatusOK, "application/pdf", output)
}

// buildTaskPDF trims the requested window out of the source and watermarks it.
// This is the documented degradation path: bounded by the two pages a task
// shows, never the whole book.
func buildTaskPDF(reader io.ReadSeeker, start, end int, stamp string, stages *previewStages) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return buildTaskPDFContext(ctx, reader, start, end, stamp, stages)
}
func buildTaskPDFContext(workCtx context.Context, reader io.ReadSeeker, start, end int, stamp string, stages *previewStages) ([]byte, error) {
	if err := workCtx.Err(); err != nil {
		return nil, err
	}
	pdfapi.DisableConfigDir()
	config := pdfmodel.NewDefaultConfiguration()
	config.ValidationMode = pdfmodel.ValidationRelaxed
	var excerpt bytes.Buffer
	extractStart := time.Now()
	err := pdfapi.Trim(workCtx, reader, &excerpt, []string{fmt.Sprintf("%d-%d", start, end)}, config)
	stages.markExtract(extractStart)
	if err != nil {
		return nil, err
	}
	watermarkStart := time.Now()
	output, err := watermarkTaskPDFContext(workCtx, bytes.NewReader(excerpt.Bytes()), stamp)
	stages.markWatermark(watermarkStart)
	return output, err
}

func watermarkTaskPDF(reader io.ReadSeeker, stamp string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return watermarkTaskPDFContext(ctx, reader, stamp)
}
func watermarkTaskPDFContext(workCtx context.Context, reader io.ReadSeeker, stamp string) ([]byte, error) {
	if err := workCtx.Err(); err != nil {
		return nil, err
	}
	var output bytes.Buffer
	watermark, err := pdfapi.TextWatermark(workCtx, stamp, "fontname:Helvetica, points:11, scale:1 abs, rotation:25, opacity:0.18", true, false, pdftypes.POINTS, pdfConfig())
	if err != nil {
		return nil, err
	}
	if err := pdfapi.AddWatermarks(workCtx, reader, &output, nil, watermark, pdfConfig()); err != nil {
		return nil, err
	}
	if err := workCtx.Err(); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}
