const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')

const base = process.env.REVIEW_BASE_URL || 'http://localhost:5173'
const output = path.resolve(__dirname, '../../../output/playwright/material-surfaces')

// These classes have opaque fills, so their computed sRGB pairs can be measured directly.
async function checkTextContrast(page, scheme) {
  const samples = await page.evaluate(() => {
    const classes = [
      'btn-primary',
      'btn-success',
      'btn-warn',
      'btn-danger',
      'form-control',
      'alert-success',
      'alert-warning',
      'alert-error',
      'alert-info',
      'badge-pending',
      'badge-claimed',
      'badge-proofreading',
      'badge-proofread',
      'badge-arbitration',
      'badge-reviewing',
      'badge-approved',
      'badge-rejected'
    ]
    const probe = document.body.appendChild(document.createElement('span'))
    const samples = classes.map((name) => {
      probe.className = name
      const { color, backgroundColor } = getComputedStyle(probe)
      return { name, color, backgroundColor }
    })
    probe.remove()
    return samples
  })
  function luminance(rgb) {
    assert.match(rgb, /^rgb\(/, 'expected opaque sRGB')
    const [r, g, b] = rgb
      .match(/\d+/g)
      .map(Number)
      .map((n) => n / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const { name, color, backgroundColor } of samples) {
    const a = luminance(color)
    const b = luminance(backgroundColor)
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    assert.ok(ratio >= 4.5, `${scheme} ${name}: ${ratio.toFixed(2)}:1`)
  }
}

async function main() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(base + '/login')
    const card = page.locator('.auth-card')
    await card.waitFor()
    await page.evaluate(() => document.fonts.ready)
    const account = page.getByLabel('昵称或邮箱', { exact: true })
    assert.match(await card.evaluate((el) => getComputedStyle(el).backgroundImage), /gradient/)
    assert.equal(await account.evaluate((el) => getComputedStyle(el).backgroundImage), 'none')
    const cdp = await page.context().newCDPSession(page)
    for (const scheme of ['light', 'dark']) {
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: scheme }]
      })
      assert.equal(
        await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
        scheme
      )
      const canvasImage = await page.evaluate(() => getComputedStyle(document.body).backgroundImage)
      if (scheme === 'light') {
        const fiberUrl = canvasImage.match(/^url\("([^"]+)"\)/)?.[1]
        assert.ok(fiberUrl, 'Light canvas has a fiber tile')
        await page.evaluate(async (url) => {
          const tile = new Image()
          tile.src = url
          await tile.decode()
        }, fiberUrl)
      } else {
        assert.doesNotMatch(canvasImage, /url\(/, 'Dark canvas omits the fiber tile')
      }
      await checkTextContrast(page, scheme)
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: width > 390 ? 900 : 844 })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await page.screenshot({
          animations: 'disabled',
          path: path.join(output, `login-${scheme}-${width}.png`)
        })
      }

      for (const [name, value] of [
        ['prefers-reduced-transparency', 'reduce'],
        ['prefers-contrast', 'more'],
        ['forced-colors', 'active']
      ]) {
        await cdp.send('Emulation.setEmulatedMedia', {
          features: [
            { name: 'prefers-color-scheme', value: scheme },
            { name, value }
          ]
        })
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
        assert.equal(
          await account.evaluate((el) => getComputedStyle(el).outlineStyle),
          'solid',
          name
        )
      }
    }
    console.log(
      'PASS light/dark materials, text contrast, desktop/mobile, opaque fallbacks and input focus'
    )
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
