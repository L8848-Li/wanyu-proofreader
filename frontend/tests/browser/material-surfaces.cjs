const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')

const base = process.env.REVIEW_BASE_URL || 'http://localhost:5173'
const output = path.resolve(__dirname, '../../../output/playwright/material-surfaces')

async function main() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
  try {
    const page = await browser.newPage()
    await page.goto(base + '/login')
    const card = page.locator('.auth-card')
    await card.waitFor()
    await page.evaluate(() => document.fonts.ready)
    const account = page.getByLabel('昵称或邮箱', { exact: true })
    assert.match(await card.evaluate((el) => getComputedStyle(el).backgroundImage), /gradient/)
    assert.equal(await account.evaluate((el) => getComputedStyle(el).backgroundImage), 'none')
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width > 390 ? 900 : 844 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.screenshot({ path: path.join(output, `login-${width}.png`) })
    }

    const cdp = await page.context().newCDPSession(page)
    for (const [name, value] of [
      ['prefers-reduced-transparency', 'reduce'],
      ['prefers-contrast', 'more'],
      ['forced-colors', 'active']
    ]) {
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name, value }] })
      assert.ok(await page.evaluate((query) => matchMedia(query).matches, `(${name}: ${value})`))
      const surface = await card.evaluate((el) => {
        const style = getComputedStyle(el)
        return {
          background: style.backgroundColor,
          images: [style.backgroundImage, getComputedStyle(document.body).backgroundImage],
          filter: style.backdropFilter,
          shadow: style.boxShadow
        }
      })
      assert.match(surface.background, /^rgb\(/, name)
      for (const images of surface.images) assert.doesNotMatch(images, /gradient|url\(/, name)
      assert.equal(surface.filter, 'none', name)
      assert.equal(surface.shadow, 'none', name)
      await account.focus()
      assert.equal(await account.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid', name)
    }
    console.log('PASS glass materials: desktop/mobile, opaque media fallbacks and input focus')
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
