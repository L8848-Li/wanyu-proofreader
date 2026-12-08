package main

import (
	"fmt"
	"path/filepath"

	"github.com/dop251/goja"
	"github.com/dop251/goja_nodejs/require"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
)

// Reuse the source-review screen's authoritative completion calculation. In
// particular, source/policy changes can invalidate a basis without setting a
// convenient page flag. Do not replace this with a count of those flags.
func newTodoSourceReview(app recordReader, hooksDir string) (func([]*core.Record) (int, error), error) {
	return newSourceReviewEvaluator[int](app, hooksDir, "countPendingReviews")
}

func newSourceReviewEvaluator[T any](app recordReader, hooksDir, method string) (func([]*core.Record) (T, error), error) {
	if hooksDir == "" {
		hooksDir = filepath.Join(app.DataDir(), "..", "pb_hooks")
	}
	dir, err := filepath.Abs(hooksDir)
	if err != nil {
		return nil, err
	}
	vm := goja.New()
	new(require.Registry).Enable(vm)
	jsvm.BindCore(vm)
	jsvm.BindDbx(vm)
	jsvm.BindSecurity(vm)
	if err = vm.Set("__hooks", dir); err != nil {
		return nil, err
	}
	value, err := vm.RunString(`require(__hooks+"/lib/source_fidelity.js")`)
	if err != nil {
		return nil, err
	}
	evaluate, ok := goja.AssertFunction(value.ToObject(vm).Get(method))
	if !ok {
		return nil, fmt.Errorf("source review evaluator unavailable")
	}
	return func(pages []*core.Record) (T, error) {
		var result T
		value, err := evaluate(goja.Undefined(), vm.ToValue(app), vm.ToValue(pages))
		if err != nil {
			return result, err
		}
		err = vm.ExportTo(value, &result)
		return result, err
	}, nil
}
