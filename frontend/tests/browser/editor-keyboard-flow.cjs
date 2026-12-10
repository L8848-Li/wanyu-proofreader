const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const { chromium } = require('playwright')
const { installReviewRoutes } = require('./reviewFixture.cjs')
const base = process.env.REVIEW_BASE_URL || 'http://127.0.0.1:5286'
const output =
  process.env.EDITOR_KEYBOARD_OUTPUT ||
  path.resolve(__dirname, '../../../output/playwright/backlog-editor/editor-keyboard')
const row = { 字词: '测试', 读音: 'tɛ', 释义: '演示材料' }
const record = (id) => ({
  id,
  project: 'project1',
  page_number: id === 'page1' ? 1 : 2,
  pdf_page: 5,
  status: 'in_progress',
  ocr_row_json: JSON.stringify(row)
})
async function visibleFocus(page) {
  assert.equal(
    await page.evaluate(() => {
      const el = document.activeElement
      const box = el?.getBoundingClientRect()
      if (el === document.body) return true
      return box?.width > 0 && box?.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }),
    true
  )
}
async function checkBatchReturn(page, trigger, dialog) {
  const items = ['queued1', 'queued2'].map((pageId) => ({
    pageId,
    reason: 'text_mismatch',
    basis: '合成队列依据'
  }))
  const queueKey = 'fangji:return-queue:v1:fixture-user'
  await page.evaluate(
    ([key, queue]) => localStorage.setItem(key, JSON.stringify(queue)),
    [queueKey, items]
  )
  const attempts = []
  let finishBatch
  const pending = new Promise((resolve) => {
    finishBatch = resolve
  })
  await page.route('**/pages/queued*/return-to-source', async (route) => {
    const pageId = new URL(route.request().url()).pathname.split('/').at(-2)
    const payload = route.request().postDataJSON()
    assert.deepEqual(payload, { reason: 'text_mismatch', basis: '合成队列依据' })
    attempts.push(pageId)
    if (attempts.length === 1) await pending
    if (attempts.length === 2)
      return route.fulfill({ status: 503, json: { message: '退回暂时不可用' } })
    return route.fulfill({ json: { returned: true } })
  })
  await trigger.press('Enter')
  const batch = dialog.getByRole('button', { name: '全部退回' })
  await batch.press('Enter')
  await dialog.getByRole('status').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await dialog.isVisible(), true)
  assert.equal(await batch.isDisabled(), true)
  finishBatch()
  await dialog.locator('[data-return-error]').waitFor()
  await page.waitForFunction(() => document.activeElement.textContent.trim() === '全部退回')
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), queueKey)
  assert.deepEqual(await stored(), [items[1]])
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await stored(), [])
  assert.deepEqual(attempts, ['queued1', 'queued2', 'queued2'])
}

async function checkRawLineEndings(browser, admin) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const raw = '甲\r\n乙\n丙\r丁'
  const imported = { ...row, 读音: raw }
  const task = { ...record('page1'), ocr_row_json: JSON.stringify(imported) }
  await installReviewRoutes(page)
  await page.route('**/pages/page1/task', (route) => route.fulfill({ json: task }))
  await page.route('**/pages/page1/claim', (route) =>
    route.fulfill({
      json: { ...task, leaseToken: 'synthetic-crlf-lease', leaseExpiresAt: '2099-01-01T00:00:00Z' }
    })
  )
  await page.route('**/pages/page1/arbitration', (route) =>
    route.fulfill({
      json: {
        page: task,
        mode: 'arbitration',
        attempts: [
          { id: 'a', pass_no: 1, row_json: JSON.stringify(imported) },
          { id: 'b', pass_no: 2, row_json: JSON.stringify({ ...row, 读音: '另' }) }
        ]
      }
    })
  )
  await page.route('**/source-judgments', (route) => route.fulfill({ json: { judgments: [] } }))
  await page.goto(base + '/tests/fixtures/review.html' + (admin ? '?admin' : ''))
  const input = page.getByRole('textbox', { name: admin ? '读音的最终仲裁结果' : '读音 校对结果' })
  await input.waitFor()
  assert.equal(await input.inputValue(), '甲\n乙\n丙\n丁')
  await page.getByRole('button', { name: '字符键盘', exact: true }).click()
  const key = page.getByRole('button', { name: '插入字符 ɑ', exact: true })
  async function assertSaved(expected) {
    if (admin) {
      const payload = page.waitForRequest(
        (r) => r.url().endsWith('/source-judgments') && r.method() === 'POST'
      )
      await page.getByRole('button', { name: '保存判断与进度' }).click()
      assert.equal((await payload).postDataJSON().row.读音, expected)
      await page.waitForFunction(
        () =>
          ![...document.querySelectorAll('button')].find(
            (b) => b.textContent.trim() === '保存判断与进度'
          )?.disabled
      )
    } else {
      await input.press('ControlOrMeta+s')
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('fangji:task-draft:v1:fixture-user:page1'))
      )
      // Undo to the exact source removes a now-redundant local draft.
      if (expected === raw) assert.equal(saved, null)
      else assert.equal(saved?.row?.读音, expected)
    }
  }
  await input.focus()
  await input.evaluate((el) => el.setSelectionRange(1, 1))
  await input.press('Enter')
  const withLineBreak = '甲\n\r\n乙\n丙\r丁'
  await assertSaved(withLineBreak)
  await input.press('ControlOrMeta+z')
  await assertSaved(raw)
  await input.press('ControlOrMeta+Shift+z')
  await assertSaved(withLineBreak)
  await input.press('ControlOrMeta+z')
  await assertSaved(raw)

  await input.focus()
  await input.evaluate((el) => el.setSelectionRange(6, 6))
  await input.press('Enter')
  const afterBareCR = '甲\r\n乙\n丙\r\r\n丁'
  const displayWithBreak = '甲\n乙\n丙\n\n丁'
  assert.equal(await input.inputValue(), displayWithBreak)
  await assertSaved(afterBareCR)
  await input.press('ControlOrMeta+z')
  assert.equal(await input.inputValue(), '甲\n乙\n丙\n丁')
  await assertSaved(raw)
  await input.press('ControlOrMeta+Shift+z')
  assert.equal(await input.inputValue(), displayWithBreak)
  await assertSaved(afterBareCR)
  await input.press('ControlOrMeta+z')
  await assertSaved(raw)

  for (const [start, end, expected] of [
    [3, 3, '甲\r\n乙ɑ\n丙\r丁'],
    [1, 4, '甲ɑ丙\r丁']
  ]) {
    await input.focus()
    await input.evaluate(
      (el, [a, b]) => {
        el.setSelectionRange(a, b)
        el.dispatchEvent(new Event('select'))
      },
      [start, end]
    )
    await key.click()
    await assertSaved(expected)
    await input.press('ControlOrMeta+z')
    await assertSaved(raw)
    await input.press('ControlOrMeta+Shift+z')
    await assertSaved(expected)
    await input.press('ControlOrMeta+z')
    await assertSaved(raw)
  }
  await page.evaluate(() => {
    document.execCommand = () => false
  })
  await input.focus()
  await input.evaluate((el) => {
    el.setSelectionRange(3, 3)
    el.dispatchEvent(new Event('select'))
  })
  await key.click()
  await assertSaved('甲\r\n乙ɑ\n丙\r丁')
  assert.equal(await input.evaluate((el) => el.selectionEnd), 4)
  await page.close()
}

async function main() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {})
  })
  const results = []
  try {
    await checkRawLineEndings(browser, false)
    await checkRawLineEndings(browser, true)
    results.push({
      rawLineEndings: true,
      nativeEnterAfterBareCR: true,
      proofreadDraft: true,
      arbitrationPayload: true,
      undoRedo: true,
      unsupportedCommandFallback: true
    })
    const noticePage = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    await installReviewRoutes(noticePage)
    let releaseNotice
    const pendingNotice = new Promise((resolve) => {
      releaseNotice = resolve
    })
    let releaseRecheck
    const pendingRecheck = new Promise((resolve) => {
      releaseRecheck = resolve
    })
    let noticeReads = 0
    await noticePage.route('**/research-notice', async (route) => {
      if (++noticeReads === 1) {
        await pendingNotice
        return route.fulfill({ status: 503, json: { message: '研究用途设置暂不可用' } })
      }
      if (noticeReads === 3) {
        await pendingRecheck
        return route.fulfill({ json: { decided: false } })
      }
      return route.fulfill({ json: { decided: true } })
    })
    await noticePage.goto(base + '/tests/fixtures/review.html')
    const loadingSubmit = noticePage.getByRole('button', { name: '正在读取研究用途设置…' }).first()
    await loadingSubmit.waitFor()
    assert.equal(await loadingSubmit.isDisabled(), true)
    releaseNotice()
    await noticePage.getByRole('button', { name: '重新读取研究用途设置' }).click()
    const readySubmit = noticePage.getByRole('button', { name: '检查并提交', exact: true }).first()
    await readySubmit.waitFor()
    assert.equal(await readySubmit.isEnabled(), true)
    assert.equal(noticeReads, 2)
    await noticePage.route('**/pages/*/submit', (route) =>
      route.fulfill({ status: 409, json: { message: '请重新确认研究用途' } })
    )
    await readySubmit.click()
    const confirm = noticePage.getByRole('dialog')
    await confirm.getByRole('checkbox').check()
    await confirm.getByRole('button', { name: '确认提交', exact: true }).click()
    await loadingSubmit.waitFor()
    assert.equal(await loadingSubmit.isDisabled(), true)
    assert.equal(await noticePage.getByRole('dialog').count(), 0)
    releaseRecheck()
    await noticePage.locator('#research-notice-title').waitFor()
    assert.equal(await noticePage.getByRole('dialog').count(), 1)
    await noticePage.close()

    const arbitration = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    await installReviewRoutes(arbitration)
    await arbitration.goto(base + '/tests/fixtures/review.html?admin')
    await arbitration.getByRole('button', { name: '字符键盘', exact: true }).click()
    const finalValue = arbitration.locator('.arbitration-field textarea').first()
    await finalValue.fill('甲乙')
    await finalValue.evaluate((el) => {
      el.setSelectionRange(1, 1)
      el.dispatchEvent(new Event('select'))
    })
    await arbitration.getByRole('button', { name: '插入字符 ɑ', exact: true }).click()
    assert.equal(await finalValue.inputValue(), '甲ɑ乙')
    await finalValue.press('ControlOrMeta+z')
    assert.equal(await finalValue.inputValue(), '甲乙')
    await finalValue.press('ControlOrMeta+Shift+z')
    assert.equal(await finalValue.inputValue(), '甲ɑ乙')
    await arbitration.close()

    for (const width of [1280, 1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.addInitScript(() => {
        localStorage.clear()
        sessionStorage.clear()
      })
      await installReviewRoutes(page)
      let keyboardRequests = 0
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/keyboards')) keyboardRequests++
      })
      let failPreviousTask = false
      let returns = 0
      let finishFirstReturn
      const firstReturn = new Promise((resolve) => {
        finishFirstReturn = resolve
      })
      await page.route('**/api/fangji/**', async (route) => {
        const url = new URL(route.request().url()).pathname
        if (url.endsWith('/return-to-source')) {
          returns++
          const payload = route.request().postDataJSON()
          assert.equal(payload.reason, 'text_mismatch')
          assert.equal(payload.basis, '合成测试：来源页不对应')
          if (returns === 1) await firstReturn
          return returns === 1
            ? route.fulfill({ status: 503, json: { message: '合成测试：退回暂时不可用' } })
            : route.fulfill({ json: { returned: true } })
        }
        if (url.endsWith('/claim') && returns > 1)
          return route.fulfill({
            json: {
              ...record('page2'),
              leaseToken: 'synthetic-fixture-next-lease-token',
              leaseExpiresAt: '2099-01-01T00:00:00Z'
            }
          })
        if (width === 1440 && returns >= 2 && url.endsWith('/mine'))
          return route.fulfill({ json: [record('page1'), record('page2')] })
        if (failPreviousTask && url.endsWith('/page1/task'))
          return route.fulfill({ status: 503, json: { message: '条目暂不可用' } })
        if (url.endsWith('/page2/task')) return route.fulfill({ json: record('page2') })
        return route.fallback()
      })
      await page.goto(base + '/tests/fixtures/review.html')
      await page.waitForFunction(() => {
        const input = document.querySelector('.proofread-textarea')
        return input && !input.readOnly
      })
      const input = page.locator('.proofread-textarea').first()
      const menu = page.locator('.task-actions-menu > summary')
      await menu.focus()
      await page.keyboard.press('Enter')
      const shortcuts = page.locator('.editor-shortcuts')
      assert.match(await shortcuts.innerText(), /Ctrl\+S 本机草稿/)
      assert.match(await shortcuts.innerText(), /Ctrl\+Enter 检查并提交/)
      assert.doesNotMatch(await shortcuts.innerText(), /Alt\+/)
      assert.equal(
        await page.getByRole('button', { name: '下一条', exact: true }).first().isDisabled(),
        true
      )
      await menu.focus()
      await page.keyboard.press('Enter')
      await input.focus()
      for (const key of ['Tab', 'Shift+Tab'])
        for (let i = 0; i < 10; i++) {
          await page.keyboard.press(key)
          await visibleFocus(page)
        }
      {
        await page.getByRole('button', { name: '字符键盘', exact: true }).focus()
        await page.keyboard.press('Enter')
        if (width === 390) {
          await page.getByRole('button', { name: '钉住', exact: true }).focus()
          await page.keyboard.press('Enter')
        }
      }
      const help = page.getByRole('button', { name: '字符用法与读音说明', exact: true })
      await help.focus()
      await page.keyboard.press('Enter')
      await page.locator('.keyboard-guide-entry').first().waitFor()
      assert.equal(await page.locator('.keyboard-guide-entry').count(), 5)
      await page.keyboard.press('Enter')
      await input.focus()
      await input.evaluate((el) => {
        el.setSelectionRange(1, 1)
        el.dispatchEvent(new Event('select'))
      })
      const key = page.getByRole('button', { name: '插入字符 ɑ', exact: true })
      await key.focus()
      await page.keyboard.press('Enter')
      assert.equal(await input.inputValue(), '测ɑ试')
      await input.press('ControlOrMeta+z')
      assert.equal(await input.inputValue(), '测试')
      await input.press('ControlOrMeta+Shift+z')
      assert.equal(await input.inputValue(), '测ɑ试')
      const search = page.getByRole('searchbox', { name: '搜索字符、名称或码位' })
      assert.equal(await input.evaluate((el) => el === document.activeElement), true)
      await search.fill('U+0251')
      if (width === 390) {
        const nav = page.getByRole('navigation', { name: '字段导航' })
        await nav.getByRole('combobox').selectOption('2')
        await nav.getByRole('button', { name: '总览/提交', exact: true }).focus()
        await page.keyboard.press('Enter')
      }
      const trigger =
        width === 390
          ? page
              .getByRole('navigation', { name: '字段导航' })
              .getByRole('button', { name: '检查并提交', exact: true })
          : page.getByRole('button', { name: '检查并提交', exact: true }).first()
      await trigger.focus()
      await page.keyboard.press('Enter')
      let dialog = page.getByRole('dialog')
      await dialog.waitFor()
      for (const direction of ['Tab', 'Shift+Tab'])
        for (let i = 0; i < 8; i++) {
          await page.keyboard.press(direction)
          assert.equal(await dialog.evaluate((el) => el.contains(document.activeElement)), true)
        }
      await page.screenshot({ path: path.join(output, `${width}-submit-keyboard.png`) })
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await trigger.evaluate((el) => el === document.activeElement), true)
      assert.equal(await input.inputValue(), '测ɑ试')
      {
        const summary = page.locator('.task-actions-menu > summary')
        await summary.focus()
        await page.keyboard.press('Enter')
      }
      const returnTrigger = page.getByRole('button', { name: '退回', exact: true })
      await returnTrigger.focus()
      await page.keyboard.press('Enter')
      dialog = page.getByRole('dialog')
      await dialog.waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await returnTrigger.evaluate((el) => el === document.activeElement), true)
      if (width === 1440) await checkBatchReturn(page, returnTrigger, dialog)
      await returnTrigger.press('Enter')
      await dialog.waitFor()
      await dialog.getByRole('combobox').selectOption('text_mismatch')
      const basis = dialog.getByRole('textbox')
      await basis.fill('合成测试：来源页不对应')
      const confirm = dialog.getByRole('button', { name: '立即退回', exact: true })
      await confirm.focus()
      await page.keyboard.press('Enter')
      await dialog.getByRole('button', { name: '退回中…' }).waitFor()
      await page.keyboard.press('Escape')
      assert.equal(await dialog.isVisible(), true, 'Escape dismissed a pending return')
      // A previous dialog may still be fading out. Target the one accepting input.
      await page
        .locator('.modal-backdrop')
        .filter({ has: dialog })
        .click({ position: { x: 5, y: 5 } })
      assert.equal(await dialog.isVisible(), true, 'backdrop dismissed a pending return')
      assert.equal(await dialog.getByRole('button', { name: '取消' }).isDisabled(), true)
      assert.equal(await basis.isDisabled(), true)
      assert.equal(await dialog.getByRole('combobox').isDisabled(), true)
      assert.equal(await dialog.getByRole('checkbox').isDisabled(), true)
      for (const key of ['Tab', 'Shift+Tab', 'Enter']) {
        await page.keyboard.press(key)
        assert.equal(await dialog.evaluate((el) => el.contains(document.activeElement)), true)
      }
      assert.equal(returns, 1)
      await page.screenshot({ path: path.join(output, `${width}-return-pending.png`) })
      finishFirstReturn()
      await dialog.locator('[data-return-error]').waitFor()
      await page.waitForFunction(
        () => document.querySelector('[role=dialog] button.btn-danger') === document.activeElement
      )
      assert.equal(await basis.inputValue(), '合成测试：来源页不对应')
      assert.equal(await dialog.getByRole('combobox').inputValue(), 'text_mismatch')
      await page.screenshot({ path: path.join(output, `${width}-return-failed.png`) })
      await page.keyboard.press('Enter')
      await page.waitForFunction(() =>
        document.querySelector('#task-panel-title')?.textContent.includes('2')
      )
      assert.equal(returns, 2)
      assert.equal(keyboardRequests, 1)
      assert.equal(await search.inputValue(), 'U+0251')
      await page.screenshot({ path: path.join(output, `${width}-return-next.png`) })
      if (width === 1440) {
        failPreviousTask = true
        await page.keyboard.press('Alt+ArrowLeft')
        await page.getByRole('button', { name: '重试加载任务' }).waitFor()
        assert.equal(await page.getByRole('button', { name: '字符键盘', exact: true }).count(), 0)
      }
      assert.deepEqual(errors, [])
      results.push({
        width,
        tabAndShiftTab: true,
        virtualCharacterViaEnter: true,
        helpViaKeyboard: true,
        submitEscapeRestoresTrigger: true,
        returnPendingStaysOpen: true,
        returnIdleEscapeRestoresTrigger: true,
        returnFailurePreservesInputAndFocus: true,
        returnRetryNext: true,
        unavailableNavigationShortcutHidden: true
      })
      await page.close()
    }
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.addInitScript(() => {
      localStorage.clear()
      sessionStorage.clear()
    })
    await installReviewRoutes(page)
    const writes = []
    let showReviewedNeighbor = false
    await page.route('**/api/fangji/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url())
      if (request.method() !== 'GET') writes.push(url.pathname)
      if (url.pathname.endsWith('/tasks/reviewed') && showReviewedNeighbor)
        return route.fulfill({ json: { items: [record('page1'), record('page2')], total: 2 } })
      if (url.pathname.endsWith('/task'))
        return url.searchParams.get('mode') === 'review'
          ? route.fulfill({
              json: {
                ...record(url.pathname.split('/').at(-2)),
                readonly: true,
                proofread_row_json: JSON.stringify({ ...row, 字词: '本人已提交' })
              }
            })
          : route.fulfill({ status: 403, json: { message: 'active task unavailable' } })
      return route.fallback()
    })
    await page.goto(base + '/tests/fixtures/review.html')
    await page.getByText('回看已提交', { exact: false }).first().waitFor()
    await page.locator('.proofread-textarea').first().waitFor()
    assert.equal(
      await page
        .locator('.proofread-textarea')
        .evaluateAll((inputs) => inputs.every((input) => input.readOnly)),
      true
    )
    const value = await page.locator('.proofread-textarea').first().inputValue()
    assert.equal(value, '本人已提交')
    await page.locator('.task-actions-menu > summary').focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('.editor-shortcuts').count(), 0)
    await page.locator('.proofread-textarea').first().focus()
    await page.keyboard.type('x')
    await page.keyboard.press('ControlOrMeta+s')
    await page.keyboard.press('ControlOrMeta+Enter')
    await page.waitForTimeout(950)
    assert.equal(await page.locator('.proofread-textarea').first().inputValue(), value)
    assert.equal(await page.locator('.ipa-key').count(), 0)
    assert.equal(await page.getByRole('button', { name: '退回', exact: true }).count(), 0)
    assert.equal(await page.getByRole('dialog').count(), 0)
    assert.deepEqual(writes, [])
    await page.screenshot({ path: path.join(output, 'readonly-own-review.png') })
    results.push({
      ownReview: true,
      noWrites: true,
      noLease: true,
      noKeyboard: true,
      immutableText: true,
      unavailableEditingShortcutsHidden: true
    })
    showReviewedNeighbor = true
    await page.reload()
    await page.getByRole('button', { name: '下一条', exact: true }).waitFor()
    await page.waitForFunction(() =>
      document.querySelector('.editor-shortcuts')?.textContent.includes('Alt+→ 下一条')
    )
    assert.doesNotMatch(await page.locator('.editor-shortcuts').innerText(), /Ctrl|Alt\+←/)
    await page.getByRole('button', { name: '查看任务状态详情', exact: true }).click()
    const statusUrl = page.url()
    await page.keyboard.press('Alt+ArrowRight')
    assert.equal(
      page.url(),
      statusUrl,
      'an available neighbor does not navigate behind status details'
    )
    assert.equal(await page.getByRole('dialog').count(), 1)
    assert.match(await page.locator('#task-panel-title').innerText(), /1/)
    assert.deepEqual(writes, [], 'status details do not write or navigate a read-only task')
    await page.keyboard.press('Escape')
    const divider = page.getByRole('separator', { name: '调整原文与编辑区宽度' })
    const sourceWidth = await divider.getAttribute('aria-valuenow')
    await divider.focus()
    await page.keyboard.press('Alt+ArrowRight')
    assert.equal(
      await divider.getAttribute('aria-valuenow'),
      sourceWidth,
      'the neighbor shortcut must not resize the source pane'
    )
    await page.waitForFunction(() =>
      document.querySelector('#task-panel-title')?.textContent.includes('2')
    )
    await page.waitForFunction(() =>
      document.querySelector('.editor-shortcuts')?.textContent.includes('Alt+← 上一条')
    )
    assert.doesNotMatch(await page.locator('.editor-shortcuts').innerText(), /Ctrl|Alt\+→/)
    assert.deepEqual(writes, [])
    results.push({
      ownReviewNavigation: true,
      dividerPreservesNavigationShortcut: true,
      onlyAvailableDirectionShown: true,
      noWrites: true
    })
    await fs.writeFile(
      path.join(output, 'results.json'),
      JSON.stringify({ synthetic: true, results }, null, 2)
    )
    console.log(JSON.stringify(results))
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
