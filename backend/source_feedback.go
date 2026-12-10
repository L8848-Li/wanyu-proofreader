package main

import (
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"fangji/backend/ocrengine"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type sourceFeedbackForm struct {
	Kind          string                `json:"kind"`
	Note          string                `json:"note"`
	CurrentRect   *ocrengine.SourceRect `json:"currentRect"`
	SuggestedRect *ocrengine.SourceRect `json:"suggestedRect"`
}

// These values refer to the original view, even after the project changes files.
type feedbackSnapshot struct {
	sourceFeedbackForm
	EntryID      string                `json:"entryId"`
	EntryLabel   string                `json:"entryLabel"`
	PageNumber   int                   `json:"pageNumber"`
	FileID       string                `json:"fileId"`
	FileVersion  string                `json:"fileVersion"`
	PhysicalPage int                   `json:"physicalPage"`
	PDFKey       string                `json:"pdfKey"`
	ImageKey     string                `json:"imageKey"`
	SharedRect   *ocrengine.SourceRect `json:"sharedRect"`
	Basis        string                `json:"basis"`
}

func (s *importService) registerSourceFeedback() {
	s.app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/fangji/pages/{pageId}/source-feedback", s.submitSourceFeedback).Bind(apis.BodyLimit(16*1024), apis.RequireAuth("users"))
		e.Router.GET("/api/fangji/projects/{projectId}/source-feedback", s.listSourceFeedback).Bind(apis.RequireAuth("users"))
		e.Router.POST("/api/fangji/projects/{projectId}/source-feedback/{feedbackId}", s.reviewSourceFeedback).Bind(apis.BodyLimit(4096), apis.RequireAuth("users"))
		return e.Next()
	})
}

func feedbackEntryLabel(page *core.Record) string {
	label := page.GetString("ocr_text")
	if label == "" {
		label = page.GetString("ocr_row_json")
	}
	length := 0
	for i := range label {
		if length == 240 {
			return label[:i]
		}
		length++
	}
	return label
}

func currentFeedbackSnapshot(page, file *core.Record, start, end int) feedbackSnapshot {
	pdfKey := describePDF(file, start, end, time.Now()).Key
	value := feedbackSnapshot{
		EntryID: page.Id, EntryLabel: feedbackEntryLabel(page), PageNumber: page.GetInt("page_number"),
		FileID: file.Id, FileVersion: file.GetString("file_hash"), PhysicalPage: start,
		PDFKey: pdfKey, ImageKey: pdfCacheKey(imageSourceKey(file), strconv.Itoa(start)),
	}
	region := entrySourceRegion(page, file, start, pdfKey)
	if region != nil {
		value.SharedRect = region.Rect
	}
	value.Basis = sourceFeedbackBasis(page, pdfKey, region)
	return value
}

func requireFeedbackLease(tx core.App, c *core.RequestEvent, page *core.Record, token string) error {
	auth, err := tx.FindRecordById("users", c.Auth.Id)
	if err != nil || auth.TokenKey() != c.Auth.TokenKey() || auth.GetBool("must_change_password") {
		return apis.NewForbiddenError("登录状态已变化，请重新登录。", nil)
	}
	project := page.GetString("project")
	members, err := tx.CountRecords("project_memberships", dbx.HashExp{"project": project, "user": auth.Id, "role": "proofreader"})
	if err != nil {
		return err
	}
	status := page.GetString("status")
	if members == 0 || page.GetString("proofreader") != auth.Id || (status != "claimed" && status != "proofreading") {
		return apis.NewForbiddenError("请在当前领取的任务中反馈定位。", nil)
	}
	lease, err := tx.FindFirstRecordByFilter("task_leases", "page={:page} && holder={:user} && project={:project}", dbx.Params{"page": page.Id, "user": auth.Id, "project": project})
	if err != nil || !lease.GetDateTime("expires_at").Time().After(time.Now()) ||
		len(token) < 32 || len(token) > 200 || subtle.ConstantTimeCompare([]byte(lease.GetString("token_hash")), []byte(sourceDigest(token))) != 1 {
		return apis.NewForbiddenError("任务租约已失效，请重新领取。", nil)
	}
	return nil
}

func (s *importService) submitSourceFeedback(c *core.RequestEvent) error {
	var request struct {
		sourceFeedbackForm
		LeaseToken    string `json:"leaseToken"`
		AssetKey      string `json:"assetKey"`
		FeedbackBasis string `json:"feedbackBasis"`
		PhysicalPage  int    `json:"physicalPage"`
	}
	if err := c.BindBody(&request); err != nil {
		return apis.NewBadRequestError("无法读取定位反馈。", err)
	}
	switch request.Kind {
	case "wrong_entry", "incomplete", "missing", "wrong_page":
	default:
		return apis.NewBadRequestError("请选择定位问题类型。", nil)
	}
	request.Note = strings.TrimSpace(request.Note)
	if utf8.RuneCountInString(request.Note) > 1000 ||
		(request.CurrentRect != nil && !validSourceRect(request.CurrentRect)) || (request.SuggestedRect != nil && !validSourceRect(request.SuggestedRect)) {
		return apis.NewBadRequestError("说明最多 1000 字，定位框应在当前原文页内。", nil)
	}

	var feedbackID string
	err := s.app.RunInTransaction(func(tx core.App) error {
		page, err := tx.FindRecordById("pages", c.Request.PathValue("pageId"))
		if err != nil {
			return apis.NewNotFoundError("条目不存在。", err)
		}
		if err = requireFeedbackLease(tx, c, page, request.LeaseToken); err != nil {
			return err
		}
		file, start, end, err := resolvePageFile(tx, page)
		if err != nil {
			return err
		}
		snapshot := currentFeedbackSnapshot(page, file, start, end)
		if request.PhysicalPage != start || request.FeedbackBasis != snapshot.Basis ||
			(request.AssetKey != snapshot.PDFKey && request.AssetKey != snapshot.ImageKey) {
			return apis.NewApiError(http.StatusConflict, "原文或共享定位已更新，请重新打开本条后反馈。", nil)
		}
		if request.SuggestedRect != nil && !contentHashOK(snapshot.FileVersion) {
			return apis.NewApiError(http.StatusUnprocessableEntity, "历史 PDF 的版本尚未确认。可先发送不附建议框的反馈，或请管理员对该批次运行原文定位，再重新打开本条。", nil)
		}
		snapshot.sourceFeedbackForm = request.sourceFeedbackForm
		raw, err := json.Marshal(snapshot)
		if err != nil {
			return err
		}
		key := pdfCacheKey(c.Auth.Id, string(raw))
		prior, err := tx.FindFirstRecordByFilter("source_region_feedback", "submission_key={:key} && status='pending'", dbx.Params{"key": key})
		if err == nil {
			feedbackID = prior.Id
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		col, err := tx.FindCollectionByNameOrId("source_region_feedback")
		if err != nil {
			return err
		}
		record := core.NewRecord(col)
		record.Set("project", page.GetString("project"))
		record.Set("page", page.Id)
		record.Set("reporter", c.Auth.Id)
		record.Set("submission_key", key)
		record.Set("snapshot_json", string(raw))
		record.Set("status", "pending")
		if err = tx.Save(record); err != nil {
			return err
		}
		feedbackID = record.Id
		return nil
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, map[string]string{"id": feedbackID, "status": "pending"})
}

type sourceFeedbackItem struct {
	feedbackSnapshot
	ID      string `json:"id"`
	Status  string `json:"status"`
	Created string `json:"created"`
}

func (s *importService) listSourceFeedback(c *core.RequestEvent) error {
	project := c.Request.PathValue("projectId")
	query := c.Request.URL.Query()
	limit := pageArgument(query.Get("limit"), 25, 100)
	offset := pageArgument(query.Get("offset"), 0, 100000000)
	items := make([]sourceFeedbackItem, 0, limit)
	var more bool
	err := withRecordReadSnapshot(c.Request.Context(), s.app, func(reader recordReader) error {
		if _, _, err := requireProjectManagerInApp(reader, c, project); err != nil {
			return err
		}
		rows, err := reader.FindRecordsByFilter("source_region_feedback", "project={:project} && status='pending'", "-created,-id", limit+1, offset, dbx.Params{"project": project})
		if err != nil {
			return err
		}
		more = len(rows) > limit
		for _, row := range rows[:min(len(rows), limit)] {
			item := sourceFeedbackItem{ID: row.Id, Status: row.GetString("status"), Created: row.GetString("created")}
			if err = json.Unmarshal([]byte(row.GetString("snapshot_json")), &item.feedbackSnapshot); err != nil {
				return err
			}
			items = append(items, item)
		}
		return nil
	})
	if err != nil {
		return err
	}
	c.Response.Header().Set("Cache-Control", "private, no-store")
	return c.JSON(http.StatusOK, map[string]any{"items": items, "hasMore": more})
}

func (s *importService) reviewSourceFeedback(c *core.RequestEvent) error {
	project := c.Request.PathValue("projectId")
	var request struct {
		Decision string `json:"decision"`
	}
	if err := c.BindBody(&request); err != nil || (request.Decision != "accept" && request.Decision != "dismiss") {
		return apis.NewBadRequestError("请选择采纳或已阅。", err)
	}
	status := "dismissed"
	if request.Decision == "accept" {
		status = "accepted"
	}
	err := s.app.RunInTransaction(func(tx core.App) error {
		auth, _, err := requireProjectManagerInApp(tx, c, project)
		if err != nil {
			return err
		}
		record, err := tx.FindRecordById("source_region_feedback", c.Request.PathValue("feedbackId"))
		if err != nil || record.GetString("project") != project {
			return apis.NewNotFoundError("找不到该项目的定位反馈。", nil)
		}
		if record.GetString("status") == status {
			return nil
		}
		if record.GetString("status") != "pending" {
			return apis.NewApiError(http.StatusConflict, "该反馈已处理。", nil)
		}
		if status == "accepted" {
			if err = applyFeedbackRegion(tx, record); err != nil {
				return err
			}
		}
		record.Set("status", status)
		record.Set("reviewer", auth.Id)
		return tx.Save(record)
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, map[string]string{"status": status})
}

func applyFeedbackRegion(tx core.App, feedback *core.Record) error {
	var snapshot feedbackSnapshot
	if err := json.Unmarshal([]byte(feedback.GetString("snapshot_json")), &snapshot); err != nil {
		return err
	}
	if !validSourceRect(snapshot.SuggestedRect) {
		return apis.NewBadRequestError("该反馈没有可采纳的建议框。", nil)
	}
	page, err := tx.FindRecordById("pages", feedback.GetString("page"))
	if err != nil || page.GetString("project") != feedback.GetString("project") {
		return apis.NewNotFoundError("原条目已移除。", nil)
	}
	file, start, end, err := resolvePageFile(tx, page)
	if err != nil {
		return err
	}
	current := currentFeedbackSnapshot(page, file, start, end)
	if current.Basis != snapshot.Basis || current.EntryID != snapshot.EntryID || current.FileID != snapshot.FileID || current.PhysicalPage != snapshot.PhysicalPage || len(current.FileVersion) != 64 {
		return apis.NewApiError(http.StatusConflict, "原文、页码或共享定位已变化，请重新核对。", nil)
	}
	accepted := newEntrySourceRegions(page, file, start)
	accepted.Rect = snapshot.SuggestedRect
	data, err := json.Marshal(accepted)
	if err != nil {
		return err
	}
	page.Set("reviewed_source_region_json", string(data))
	return tx.Save(page)
}
