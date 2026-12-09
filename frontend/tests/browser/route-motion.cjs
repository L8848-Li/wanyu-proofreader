const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright')

async function fillLogin(page) {
  await page.getByLabel('昵称或邮箱', { exact: true }).fill('motion-fixture')
  await page.getByLabel('密码', { exact: true }).fill('MotionFixture123!')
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
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
