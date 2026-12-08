package main

import (
	"encoding/json"
	"errors"
	"fmt"

	"fangji/backend/tone"
)

// Resolve the declaration against the uploaded header. Header order gives the
// same import identity regardless of the order in which boxes were selected.
type csvToneColumns struct {
	names   []string
	indexes []int
}

func resolveCSVToneColumns(raw string, headers []string, pdfIndex int) (csvToneColumns, error) {
	var columns csvToneColumns
	if raw == "" {
		return columns, nil
	}
	var names []string
	if len(raw) > maxCSVInspectionBytes || json.Unmarshal([]byte(raw), &names) != nil || names == nil {
		return columns, errors.New("调值列设置无效，请重新选择。")
	}
	selected := make(map[string]bool, len(names))
	for _, name := range names {
		selected[name] = true
	}
	for i, name := range headers {
		if !selected[name] {
			continue
		}
		if i == pdfIndex {
			return columns, errors.New("PDF 物理页码列不能作为调值列。")
		}
		columns.names = append(columns.names, name)
		columns.indexes = append(columns.indexes, i)
		delete(selected, name)
	}
	if len(selected) != 0 {
		return columns, fmt.Errorf("有 %d 个调值列不在 CSV 表头中，请重新选择。", len(selected))
	}
	return columns, nil
}

func (columns csvToneColumns) apply(values []string) int {
	changed := 0
	for _, i := range columns.indexes {
		if i < len(values) {
			if raised := tone.RaiseNumericCell(values[i]); raised != values[i] {
				values[i] = raised
				changed++
			}
		}
	}
	return changed
}
