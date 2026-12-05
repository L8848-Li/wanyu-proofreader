export const practiceFields = ['词条', '记音', '释义']

export const practiceLessons = [
  {
    page: 1,
    title: '从原文找出错别字',
    instruction: '比较「词条」最后一个字的偏旁，改正后再核对记音和释义。',
    original: { 词条: '竹蓝', 记音: 'la31', 释义: '用竹条编成的篮子。' },
    source: { 词条: '竹篮', 记音: 'la31', 释义: '用竹条编成的篮子。' }
  },
  {
    page: 2,
    title: '把记音里的调值转为上标',
    instruction: '在「记音」中只选中完整的 53，点「调值转上标」，再与原文比较。',
    original: { 词条: '石桥', 记音: 'ki53', 释义: '跨过小溪的桥。' },
    source: { 词条: '石桥', 记音: 'ki⁵³', 释义: '跨过小溪的桥。' }
  },
  {
    page: 3,
    title: '试改一个字段，再恢复空白',
    instruction: '在「释义」里试写一个字，点该栏的「恢复导入值」，再核对原文的空白。',
    original: { 词条: '纸船', 记音: 'zi21', 释义: '' },
    source: { 词条: '纸船', 记音: 'zi21', 释义: '' }
  }
]

export function newPracticeState() {
  return {
    index: 0,
    restoredBlank: false,
    rows: practiceLessons.map((lesson) => ({ ...lesson.original })),
    claimed: practiceLessons.map(() => false),
    submitted: practiceLessons.map(() => false)
  }
}

export function checkPracticeRow(index, row) {
  const { original, source } = practiceLessons[index]
  return {
    changed: practiceFields.filter((field) => row?.[field] !== original[field]),
    mismatches: practiceFields.filter((field) => row?.[field] !== source[field])
  }
}

export function restorePracticeField(state, index, field) {
  if (!state.claimed[index] || state.submitted[index] || !practiceFields.includes(field)) return
  const original = practiceLessons[index].original[field]
  if (index === 2 && field === '释义' && state.rows[index][field] !== original)
    state.restoredBlank = true
  state.rows[index][field] = original
}

export function submitPracticeRow(state, index, sourceChecked) {
  if (!state.claimed[index] || sourceChecked !== true) return false
  if (index === 2 && !state.restoredBlank) return false
  if (checkPracticeRow(index, state.rows[index]).mismatches.length) return false
  state.submitted[index] = true
  return true
}

function decodePracticeState(saved) {
  const state = newPracticeState()
  if (!Array.isArray(saved?.rows)) return state
  state.restoredBlank = saved.claimed?.[2] === true && saved.restoredBlank === true
  if (Number.isInteger(saved.index) && saved.index >= 0 && saved.index < practiceLessons.length)
    state.index = saved.index
  state.rows.forEach((result, index) => {
    const row = saved.rows[index]
    if (!practiceFields.every((field) => typeof row?.[field] === 'string')) return
    for (const field of practiceFields) result[field] = row[field]
    state.claimed[index] = saved.claimed?.[index] === true
    if (saved.submitted?.[index] === true) submitPracticeRow(state, index, true)
  })
  return state
}

// Each open tab remembers the exact record it last read. A delayed input or reset
// must never replace a newer submission or restart from a different tab.
export function openPracticeProgress(storage, userId, locks = globalThis.navigator?.locks) {
  const key =
    'wanyu:first-project-practice:v1:' + (userId ? 'user:' + encodeURIComponent(userId) : 'guest')
  let baseline
  let generation = 0
  let revision = 0

  function update(raw) {
    if (raw === baseline) return null
    baseline = raw
    generation++
    let record
    try {
      record = JSON.parse(raw)
    } catch {
      // An invalid saved record starts a new exercise.
    }
    revision = Number.isSafeInteger(record?.revision) ? record.revision : 0
    return decodePracticeState(record)
  }

  function refresh() {
    try {
      return update(storage?.getItem(key) ?? null)
    } catch {
      return null
    }
  }

  async function save(state) {
    const editGeneration = generation
    // Vue's live state may change before this write acquires the cross-tab lock.
    const snapshot = JSON.stringify(state)
    function write() {
      if (editGeneration !== generation) return { status: 'superseded' }
      const latest = update(storage.getItem(key))
      if (latest) return { status: 'conflict', state: latest }
      // A distinct revision also distinguishes a restarted round with identical rows.
      const record = JSON.stringify({ ...JSON.parse(snapshot), revision: ++revision })
      storage.setItem(key, record)
      baseline = record
      return { status: 'saved' }
    }
    try {
      if (!storage) return { status: 'unavailable' }
      return locks ? await locks.request(key, write) : write()
    } catch {
      return { status: 'unavailable' }
    }
  }

  const initial = refresh() ?? newPracticeState()
  return { key, initial, refresh, save }
}
