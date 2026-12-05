import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  checkPracticeRow,
  openPracticeProgress,
  newPracticeState,
  practiceFields,
  practiceLessons,
  restorePracticeField,
  submitPracticeRow
} from '../src/lib/firstProjectPractice.js'

function memoryStorage() {
  const records = new Map()
  return {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value)
  }
}

test('downloadable CSV has one original row per PDF page, including its empty final field', () => {
  const csv = readFileSync(
    new URL('../public/examples/first-project/entries.csv', import.meta.url),
    'utf8'
  )
  const lines = csv.trim().split(/\r?\n/)
  assert.deepEqual(lines, [
    ['PDF页码', ...practiceFields].join(','),
    ...practiceLessons.map(({ page, original }) =>
      [page, ...practiceFields.map((field) => original[field])].join(',')
    )
  ])
})

test('only the headword needs correction; claim and source confirmation precede submission', () => {
  const state = newPracticeState()
  const row = state.rows[0]
  assert.deepEqual(checkPracticeRow(0, row), { changed: [], mismatches: ['词条'] })
  assert.equal(submitPracticeRow(state, 0, true), false)
  state.claimed[0] = true
  assert.equal(submitPracticeRow(state, 0, true), false)
  row.词条 = '竹篮'
  row.释义 = '用竹条编成的篮。'
  assert.deepEqual(checkPracticeRow(0, row), { changed: ['词条', '释义'], mismatches: ['释义'] })
  row.释义 = practiceLessons[0].original.释义
  assert.equal(submitPracticeRow(state, 0, false), false)
  assert.equal(submitPracticeRow(state, 0, true), true)
  assert.equal(state.submitted[0], true)
})

test('the pitch exercise checks both superscript code points and their order', () => {
  const state = newPracticeState()
  state.claimed[1] = true
  for (const value of ['ki53', 'ki⁵3', 'ki5³', 'ki³⁵']) {
    state.rows[1].记音 = value
    assert.deepEqual(checkPracticeRow(1, state.rows[1]).mismatches, ['记音'])
    assert.equal(submitPracticeRow(state, 1, true), false)
  }
  state.rows[1].记音 = 'ki⁵³'
  assert.deepEqual(checkPracticeRow(1, state.rows[1]), { changed: ['记音'], mismatches: [] })
  assert.equal(submitPracticeRow(state, 1, true), true)
})

test('the source blank is a value: restoring it leaves no changes to submit', () => {
  const state = newPracticeState()
  state.claimed[2] = true
  restorePracticeField(state, 2, '释义')
  assert.equal(state.restoredBlank, false)
  assert.equal(submitPracticeRow(state, 2, true), false)
  for (const value of ['空白', ' ']) {
    state.rows[2].释义 = value
    assert.deepEqual(checkPracticeRow(2, state.rows[2]).mismatches, ['释义'])
  }
  restorePracticeField(state, 2, '释义')
  assert.equal(state.restoredBlank, true)
  assert.deepEqual(checkPracticeRow(2, state.rows[2]), { changed: [], mismatches: [] })
  assert.equal(submitPracticeRow(state, 2, true), true)
})

test('refresh restores drafts, selected task and submissions only for the current identity', async () => {
  const storage = memoryStorage()
  const state = newPracticeState()
  state.index = 1
  state.claimed[0] = state.claimed[1] = true
  state.rows[0].词条 = '竹篮'
  submitPracticeRow(state, 0, true)
  state.rows[1].记音 = 'ki⁵'
  const reader = () => openPracticeProgress(storage, 'reader-A')
  const guest = () => openPracticeProgress(storage, null)
  assert.equal((await reader().save(state)).status, 'saved')
  assert.deepEqual(reader().initial, state)
  assert.deepEqual(openPracticeProgress(storage, 'reader-B').initial, newPracticeState())
  assert.deepEqual(guest().initial, newPracticeState())
  await guest().save(state)
  assert.deepEqual(openPracticeProgress(storage, '').initial, state)
  assert.deepEqual(openPracticeProgress(storage, 'guest').initial, newPracticeState())
  await guest().save(newPracticeState())
  assert.deepEqual(guest().initial, newPracticeState())
  assert.deepEqual(reader().initial, state)
})

test('all lessons can be completed and restarted repeatedly on the same account', async () => {
  const storage = memoryStorage()
  for (let round = 0; round < 3; round++) {
    const tab = openPracticeProgress(storage, 'reader')
    const state = tab.initial
    assert.deepEqual(state, newPracticeState())
    practiceLessons.forEach(({ source }, index) => {
      state.claimed[index] = true
      Object.assign(state.rows[index], source)
      if (index === 2) {
        state.rows[index].释义 = '试填'
        restorePracticeField(state, index, '释义')
      }
      assert.equal(submitPracticeRow(state, index, true), true)
    })
    await tab.save(state)
    assert.deepEqual(openPracticeProgress(storage, 'reader').initial.submitted, [true, true, true])
    await tab.save(newPracticeState())
  }
})

test('corrupt and unavailable browser storage keep an in-memory lesson usable', async () => {
  const state = newPracticeState()
  assert.deepEqual(openPracticeProgress({ getItem: () => '{bad' }, null).initial, state)
  const malformed = { ...state, index: 99, rows: [null], submitted: [true] }
  assert.deepEqual(
    openPracticeProgress({ getItem: () => JSON.stringify(malformed) }, null).initial,
    state
  )
  const failingStorage = {
    getItem() {
      throw new Error('disabled')
    },
    setItem() {
      throw new Error('disabled')
    }
  }
  assert.deepEqual(openPracticeProgress(failingStorage, 'reader').initial, state)
  assert.equal(
    (await openPracticeProgress(failingStorage, 'reader').save(state)).status,
    'unavailable'
  )
  assert.equal((await openPracticeProgress(null, null).save(state)).status, 'unavailable')
})

test('an old tab cannot undo another tab’s submission or bring back a reset round', async () => {
  const storage = memoryStorage()
  const first = openPracticeProgress(storage, null)
  const second = openPracticeProgress(storage, null)
  const submitted = first.initial
  submitted.claimed[0] = true
  submitted.rows[0].词条 = '竹篮'
  assert.equal(submitPracticeRow(submitted, 0, true), true)
  assert.equal((await first.save(submitted)).status, 'saved')

  second.initial.index = 1
  assert.deepEqual(await second.save(second.initial), { status: 'conflict', state: submitted })
  assert.equal(second.refresh(), null)

  assert.equal((await second.save(newPracticeState())).status, 'saved')
  assert.deepEqual(await first.save(submitted), { status: 'conflict', state: newPracticeState() })
  assert.deepEqual(openPracticeProgress(storage, null).initial, newPracticeState())
})

test('queued input from a prior round is discarded after a storage event', async () => {
  const storage = memoryStorage()
  let resume
  const locks = {
    request: (_, write) =>
      new Promise((resolve) => {
        resume = () => resolve(write())
      })
  }
  const old = openPracticeProgress(storage, 'reader', locks)
  const other = openPracticeProgress(storage, 'reader', null)
  old.initial.claimed[0] = true
  const queued = old.save(old.initial)
  await other.save(newPracticeState())
  assert.deepEqual(old.refresh(), newPracticeState())
  resume()
  assert.equal((await queued).status, 'superseded')
  assert.deepEqual(openPracticeProgress(storage, 'reader').initial, newPracticeState())
})
