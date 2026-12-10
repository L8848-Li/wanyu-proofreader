const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')
const { installReviewRoutes } = require('./reviewFixture.cjs')

async function fillLogin(page) {
  await page.getByLabel('昵称或邮箱', { exact: true }).fill('motion-fixture')
  await page.getByLabel('密码', { exact: true }).fill('MotionFixture123!')
}

async function checkProjectPdfFullscreen(page) {
  const pdf = Buffer.from(
    (await fs.readFile(path.join(__dirname, '../fixtures/review-pdf.base64'), 'utf8')).trim(),
    'base64'
  )
  const project = 'project1'
  const auth = {
    token: `fixture.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64')}.fixture`,
    record: { id: 'frame-fixture', role: 'user', name: '合成管理员' }
  }
  await installReviewRoutes(page)
  await page.addInitScript(
    (auth) => localStorage.setItem('pocketbase_auth', JSON.stringify(auth)),
    auth
  )
  await page.route('**/api/collections/users/auth-refresh', (route) =>
    route.fulfill({ json: auth })
  )
  await page.route('**/api/fangji/access-context', (route) =>
    route.fulfill({ json: { managedProjectIds: [project], proofreadingProjectIds: [] } })
  )
  await page.route(`**/api/fangji/projects/${project}`, (route) =>
    route.fulfill({ json: { id: project, name: '合成项目', capabilities: { canManage: true } } })
  )
  await page.route('**/api/collections/project_files/records?*', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'file1',
            collectionName: 'project_files',
            project,
            file: 'synthetic.pdf',
            page_count: 2,
            status: 'ready',
            is_primary: true
          }
        ]
      }
    })
  )
  await page.route('**/api/files/token', (route) => route.fulfill({ json: { token: 'fixture' } }))
  await page.route('**/api/files/project_files/file1/synthetic.pdf?*', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: pdf })
  )
  await page.goto(
    `${process.env.REVIEW_BASE_URL}/admin/projects/${project}?section=materials&view=import&method=pdf`
  )
  const frame = page.locator('.page-frame')
  await frame.locator('.trail-gold').evaluate(async (el) => {
    const [animation] = el.getAnimations()
    await animation.finished
  })
  await page.getByRole('button', { name: '预览原文', exact: true }).click()
  const viewer = page.locator('.pdf-viewer')
  await viewer.locator('.pdf-canvas').waitFor()
  await viewer.getByText('显示选项', { exact: true }).click()
  await viewer.getByRole('button', { name: '全屏', exact: true }).click()
  await page.waitForFunction(() =>
    document.fullscreenElement?.matches('.pdf-viewer:has(> .page-frame--fullscreen)')
  )
  assert.equal(await frame.count(), 1, 'one frame in fullscreen')
  assert.equal(
    await frame.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
    'the fullscreen frame is static'
  )

  await viewer.getByRole('button', { name: '退出全屏', exact: true }).click()
  await page.waitForFunction(
    () => !document.fullscreenElement && document.querySelector('.framed-page > .page-frame')
  )
  assert.equal(await frame.count(), 1, 'one frame after exiting fullscreen')
  assert.equal(
    await frame.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
    'exiting fullscreen stays static'
  )

  await page.getByRole('link', { name: '工作台', exact: true }).click()
  await page.waitForURL('**/workspace')
  assert.equal(await frame.locator('.trail-gold').evaluate((el) => el.getAnimations().length), 1)
  console.log('PASS: project PDF fullscreen preserves one static frame on entry and exit')
  await checkSharedNavigation(page)
}

async function checkSharedNavigation(page) {
  const sample = {
    id: 'project1',
    name: '闽语田野手记',
    description: '合成练习材料',
    capabilities: { isMember: true, canManage: true }
  }
  await page.route('**/api/fangji/projects?scope=*', (route) => route.fulfill({ json: [sample] }))
  await page.route('**/api/fangji/projects/project1', (route) => route.fulfill({ json: sample }))
  await page.addInitScript(() => {
    window.travels = []
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args)
      if (animation.id === 'shared-travel')
        window.travels.push({
          text: this.textContent.trim(),
          duration: animation.effect.getTiming().duration,
          start: animation.effect.getKeyframes()[0].transform
        })
      return animation
    }
  })
  await page.goto(process.env.REVIEW_BASE_URL + '/projects?view=mine')
  const manage = page.getByRole('link', { name: '管理项目', exact: true })
  await manage.waitFor()
  await manage.click()
  await page.getByRole('heading', { name: sample.name }).waitFor()
  await page.waitForFunction((name) => window.travels.some((t) => t.text === name), sample.name)
  await page.goBack()
  await manage.waitFor()
  await page.waitForFunction(
    (name) => window.travels.filter((t) => t.text === name).length === 2,
    sample.name
  )
  const tab = page.getByRole('navigation', { name: '项目视图' })
  await tab.getByRole('link', { name: '可加入', exact: true }).click()
  await page.waitForFunction(() => window.travels.some((t) => !t.text && t.duration === 360))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tab.getByRole('link', { name: '我的项目' }).click()
  await manage.click()
  await page.getByRole('heading', { name: sample.name }).waitFor()
  assert.equal(await page.evaluate(() => window.travels.length), 3)
  assert.equal(await page.locator('body > [inert].motion-title').count(), 0)
  await page.goBack()
  await manage.waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // A second navigation must discard the old geometry, even if the first
  // destination is still waiting for its own project response.
  let release
  const blocked = new Promise((resolve) => {
    release = resolve
  })
  await page.route('**/api/fangji/projects/project1', async (route) => {
    await blocked
    await route.fulfill({ json: sample })
  })
  const requested = page.waitForRequest('**/api/fangji/projects/project1')
  await manage.click()
  await requested
  await page.goBack()
  release()
  await manage.waitFor()
  const count = await page.evaluate(() => window.travels.length)
  assert.equal(count, 3, 'interrupted project request has no shared title')

  await page.route('**/api/fangji/projects/project1', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 950))
    await route.fulfill({ json: sample })
  })
  await manage.click()
  await page.getByRole('heading', { name: sample.name }).waitFor()
  assert.equal(
    await page.evaluate(() => window.travels.length),
    count,
    'a slow heading appears in place'
  )
  console.log(
    'PASS: project titles travel in both directions, directory tabs share their underline, reduced motion is immediate'
  )
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' })
    await page.addInitScript(() => {
      // Keep the actual browser animations observable even on a slow CI runner.
      window.routeEntries = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (...args) {
        const entry = animate.apply(this, args)
        if (entry.id === 'route-entry') window.routeEntries.push(entry)
        return entry
      }
    })
    await page.goto(process.env.REVIEW_BASE_URL + '/login')
    const frame = page.locator('.page-frame')
    await page.getByRole('heading', { name: '登录', exact: true }).waitFor()
    const loginFrame = await frame.elementHandle()
    const travel = await frame.locator('.trail-gold').evaluate((el) => {
      const [animation] = el.getAnimations()
      animation.pause()
      animation.currentTime = 0
      const start = parseFloat(getComputedStyle(el).strokeDashoffset)
      animation.currentTime = animation.effect.getTiming().duration / 2
      const middle = parseFloat(getComputedStyle(el).strokeDashoffset)
      animation.play()
      return Math.abs(middle - start)
    })
    assert.ok(travel > 40, 'the highlight travels around the frame')
    const login = page.getByRole('button', { name: '登录', exact: true })
    await login.hover()
    assert.ok(await login.isDisabled())
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    await fillLogin(page)
    const label = login.locator('.app-button__content')
    await login.hover()
    await label.evaluate((el) =>
      Promise.all(el.getAnimations().map((animation) => animation.finished))
    )
    assert.equal(await label.evaluate((el) => getComputedStyle(el).translate), '0px -1px')
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    await page.mouse.down()
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('button[type=submit] .app-button__content'))
          .translate === '0px 1px'
    )
    await page.mouse.move(0, 0)
    await page.mouse.up()
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('button[type=submit] .app-button__content'))
          .translate === 'none'
    )

    await page.getByRole('link', { name: '立即注册' }).click()
    await page.waitForFunction(() =>
      window.routeEntries.some((a) => a.effect.target.matches('.auth-content'))
    )
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content')
    assert.equal(await loginFrame.evaluate((el) => el.isConnected), false)
    assert.equal(await frame.count(), 1)
    await page.evaluate(() => {
      const animation = window.routeEntries.at(-1)
      animation.pause()
      animation.currentTime = animation.effect.getTiming().duration / 3
    })
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'registration-entry.png') })
    await page.evaluate(() => window.routeEntries.at(-1).play())

    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await frame.locator('.frame-trail').evaluate((el) => getComputedStyle(el).display),
      'none'
    )
    const before = await page.evaluate(() => window.routeEntries.length)
    await page.getByRole('link', { name: '直接登录' }).click()
    await login.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content')
    await fillLogin(page)
    await login.hover()
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    assert.equal(await label.evaluate((el) => getComputedStyle(el).translate), 'none')
    assert.equal(await page.evaluate(() => window.routeEntries.length), before)

    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto(process.env.REVIEW_BASE_URL + '/learn/first-project')
    await page.getByRole('heading', { name: '校对你的第一条词条' }).waitFor()
    assert.equal(await frame.locator('.frame-trail').count(), 0)
    await page.getByRole('button', { name: '从头重练' }).click()
    await page.getByRole('dialog').waitFor()
    const layerOrder = await frame.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const x = box.left + 3
      const y = Math.min(innerHeight / 2, box.bottom - 16)
      const underneath = document.elementFromPoint(x, y)?.closest('.modal-backdrop')
      // Temporarily include the decorative layer in hit testing to check paint order.
      el.style.pointerEvents = 'auto'
      const onTop = el.contains(document.elementFromPoint(x, y))
      el.style.removeProperty('pointer-events')
      return { passesThrough: Boolean(underneath), onTop }
    })
    assert.deepEqual(layerOrder, { passesThrough: true, onTop: true })
    await page.getByRole('button', { name: '保留进度' }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.goto(process.env.REVIEW_BASE_URL + '/tests/fixtures/reka-controls.html')
    const compact = page.getByRole('button', { name: '保存', exact: true })
    const compactElement = await compact.elementHandle()
    await compact.hover()
    await page.waitForFunction((el) => Number(getComputedStyle(el).scale) > 1.02, compactElement)
    await page.mouse.down()
    await page.waitForFunction((el) => Number(getComputedStyle(el).scale) < 0.99, compactElement)
    await page.mouse.move(0, 0)
    await page.mouse.up()
    await page.waitForFunction((el) => getComputedStyle(el).scale === 'none', compactElement)

    const touch = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 }
    })
    await touch.goto(process.env.REVIEW_BASE_URL + '/register')
    const register = touch.getByRole('button', { name: '注册', exact: true })
    await register.tap()
    assert.equal(await register.evaluate((el) => getComputedStyle(el).scale), 'none')
    console.log('PASS: route entry, landmark focus, mouse hover/reset, reduced motion and touch')

    await checkProjectPdfFullscreen(await browser.newPage({ reducedMotion: 'no-preference' }))
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
