// Textarea selections count CRLF as one UTF-16 unit and expose bare CR as LF.
export function textareaValue(raw) {
  return String(raw ?? '').replace(/\r\n?/g, '\n')
}

export function rawTextareaOffset(raw, offset) {
  let index = offset
  for (const match of raw.matchAll(/\r\n/g)) {
    if (match.index >= index) break
    index++
  }
  return index
}

export function insertTextAtSelection(currentValue, insertedText, start, end = start) {
  const raw = String(currentValue ?? '')
  const text = String(insertedText ?? '')
  const length = textareaValue(raw).length
  const from = Number.isInteger(start) ? Math.max(0, Math.min(length, start)) : length
  const to = Number.isInteger(end) ? Math.max(from, Math.min(length, end)) : from
  return {
    value:
      raw.slice(0, rawTextareaOffset(raw, from)) + text + raw.slice(rawTextareaOffset(raw, to)),
    cursor: from + textareaValue(text).length
  }
}

// Native Undo can group several edits. Keep only the replaced spans, so a
// restored newline recovers its original spelling even when the selection
// removed it entirely. Most fields contain only LF and need no edit history.
export function createTextareaInputModel() {
  const undo = []
  const redo = []
  let lastRaw
  return function readInput(currentValue, next, event) {
    const raw = String(currentValue ?? '')
    if (raw !== lastRaw) {
      undo.length = 0
      redo.length = 0
    }
    if (!raw.includes('\r') && !undo.length && !redo.length) return next

    const undoing = event?.inputType === 'historyUndo'
    const redoing = event?.inputType === 'historyRedo'
    if (undoing || redoing) {
      const from = undoing ? undo : redo
      const to = undoing ? redo : undo
      let candidate = raw
      for (let i = from.length - 1; i >= 0; i--) {
        const { offset, removed, inserted } = from[i]
        const previous = undoing ? removed : inserted
        const replaced = undoing ? inserted : removed
        candidate =
          candidate.slice(0, offset) + previous + candidate.slice(offset + replaced.length)
        if (textareaValue(candidate) === next) {
          while (from.length > i) to.push(from.pop())
          lastRaw = candidate
          return candidate
        }
      }
      // The browser may also have edits made before this field was mounted.
      undo.length = 0
      redo.length = 0
    }
    const before = textareaValue(raw)
    const end = event?.target?.selectionEnd ?? next.length
    // A native Enter inserts one LF even when the input event has no data.
    const insertedText = event?.data ?? (event?.inputType === 'insertLineBreak' ? '\n' : '')
    const start = Math.max(0, end - textareaValue(insertedText).length)
    let prefix = 0
    while (prefix < start && prefix < before.length && before[prefix] === next[prefix]) prefix++
    let suffix = 0
    while (
      suffix < next.length - end &&
      suffix < before.length - prefix &&
      before[before.length - suffix - 1] === next[next.length - suffix - 1]
    )
      suffix++
    const offset = rawTextareaOffset(raw, prefix)
    const stop = rawTextareaOffset(raw, before.length - suffix)
    const removed = raw.slice(offset, stop)
    let inserted = next.slice(prefix, next.length - suffix)
    // Keep Enter separate from a preceding bare CR, which would absorb a new LF.
    if (
      event?.inputType === 'insertLineBreak' &&
      raw[offset - 1] === '\r' &&
      inserted.startsWith('\n')
    ) {
      inserted = '\r' + inserted
    }
    lastRaw = raw.slice(0, offset) + inserted + raw.slice(stop)
    if (lastRaw !== raw) {
      undo.push({ offset, removed, inserted })
      redo.length = 0
    }
    return lastRaw
  }
}

// insertText dispatches a native input event that updates v-model and preserves Undo.
// Callers retain their model-only fallback for browsers without the editing command.
export function insertTextareaText(element, text, start, end) {
  if (!element || element.readOnly || element.disabled || element.composing) return false
  const document = element.ownerDocument
  if (!document?.execCommand) return false
  const from = Number.isInteger(start) ? start : element.value.length
  element.focus({ preventScroll: true })
  element.setSelectionRange(from, Number.isInteger(end) ? end : from)
  try {
    return document.execCommand('insertText', false, text)
  } catch {
    return false
  }
}
