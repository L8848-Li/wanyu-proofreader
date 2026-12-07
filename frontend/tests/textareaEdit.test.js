import assert from 'node:assert/strict'
import test from 'node:test'
import { createTextareaInputModel, insertTextAtSelection } from '../src/lib/textareaEdit.js'

test('native grouped undo and redo recover raw line endings across a replaced selection', () => {
  const input = createTextareaInputModel()
  const edit = (raw, next, inputType, caret, data) =>
    input(raw, next, { inputType, data, target: { selectionEnd: caret } })
  const raw = '甲\r\n乙\r丙'
  const first = edit(raw, '甲ɑ乙\n丙', 'insertText', 2, 'ɑ')
  assert.equal(first, '甲ɑ乙\r丙')
  const second = edit(first, '甲ɑŋ乙\n丙', 'insertText', 3, 'ŋ')
  assert.equal(second, '甲ɑŋ乙\r丙')
  assert.equal(edit(second, '甲\n乙\n丙', 'historyUndo', 2), raw)
  assert.equal(edit(raw, '甲ɑŋ乙\n丙', 'historyRedo', 3), second)
  // A different source can have the same visible text and different raw line endings.
  assert.equal(edit('甲ɑŋ乙\r\n丙', '甲\n乙\n丙', 'historyUndo', 2), '甲\n乙\r\n丙')
})

test('native Enter before CRLF preserves the raw line endings through undo and redo', () => {
  const input = createTextareaInputModel()
  const edit = (raw, next, inputType, caret) =>
    input(raw, next, { inputType, data: null, target: { selectionEnd: caret } })
  const raw = 'A\r\nB'
  const inserted = 'A\n\r\nB'
  const next = 'A\n\nB'
  assert.equal(edit(raw, next, 'insertLineBreak', 2), inserted)
  assert.equal(edit(inserted, 'A\nB', 'historyUndo', 1), raw)
  assert.equal(edit(raw, next, 'historyRedo', 2), inserted)
})

test('native Enter after a bare CR adds a distinct break through undo and redo', () => {
  const input = createTextareaInputModel()
  const edit = (raw, next, inputType, caret) =>
    input(raw, next, { inputType, data: null, target: { selectionEnd: caret } })
  const raw = 'A\rB'
  const inserted = 'A\r\r\nB'
  const next = 'A\n\nB'
  assert.equal(edit(raw, next, 'insertLineBreak', 3), inserted)
  assert.equal(edit(inserted, 'A\nB', 'historyUndo', 2), raw)
  assert.equal(edit(raw, next, 'historyRedo', 3), inserted)
})

test('fallback uses UTF-16 textarea offsets across CRLF, bare CR and non-BMP text', () => {
  assert.deepEqual(insertTextAtSelection('甲\r\n𠮷\r乙', 'ɑ', 4, 5), {
    value: '甲\r\n𠮷ɑ乙',
    cursor: 5
  })
  assert.deepEqual(insertTextAtSelection(53, 'ɑ'), { value: '53ɑ', cursor: 3 })
})
