import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'
import { sourceViewFit } from '../src/lib/sourceRegion.js'

const source = readFileSync(
  new URL('../src/components/editor/PdfSinglePageViewer.vue', import.meta.url),
  'utf8'
).replace(/\r\n/g, '\n')
const script = source
  .match(/<script setup>\n([\s\S]*?)\n<\/script>/)[1]
  .replace(/^import .* from 'vue'\n/m, '')
  .replace(/^import .* from '@\/[^']+'\n/gm, '')

// Run the actual component setup with Vue reactivity; the browser suite covers
// DOM retention for both the image and canvas paths.
function fixture(t) {
  const props = reactive({
    src: '',
    pageImage: null,
    watermarkUserId: '',
    watermarkProjectId: '',
    pageNumber: 1
  })
  const document = { fullscreenElement: null, addEventListener() {}, removeEventListener() {} }
  const scope = effectScope()
  let unmount
  const bindings = {
    computed,
    sourceViewFit,
    nextTick,
    ref,
    watch,
    document,
    window: {},
    measureBusiness: () => {},
    onMounted: (callback) => callback(),
    onBeforeUnmount: (callback) => {
      unmount = callback
    },
    defineProps: () => props,
    defineEmits: () => () => {},
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    }
  }
  const state = scope.run(() =>
    new Function(
      ...Object.keys(bindings),
      `${script}\nreturn { viewerRef, wrapRef, error, fullscreenError, zoom, rotation, isFullscreen, toggleFullscreen, syncFullscreenState, resetView, startPan, movePan, endPan, canPan, resizeStage }`
    )(...Object.values(bindings))
  )
  const viewer = {}
  state.viewerRef.value = viewer
  t.after(async () => {
    await unmount()
    scope.stop()
  })
  return { ...state, props, document, viewer }
}

test('denied entry keeps the fatal error channel and reading state intact', async (t) => {
  const ui = fixture(t)
  ui.viewer.requestFullscreen = async () => {
    throw new Error('denied')
  }
  ui.zoom.value = 1.5
  ui.rotation.value = 90
  const originalWrap = { scrollTop: 90, scrollLeft: 12 }
  ui.wrapRef.value = originalWrap
  await ui.toggleFullscreen()
  assert.match(ui.fullscreenError.value, /未允许进入全屏.*重试/)
  assert.equal(ui.error.value, '')
  assert.equal(ui.zoom.value, 1.5)
  assert.equal(ui.rotation.value, 90)
  assert.equal(ui.wrapRef.value.scrollTop, 90)
  assert.equal(ui.wrapRef.value.scrollLeft, 12)
})

test('unavailable fullscreen API reports a recoverable notice', async (t) => {
  const ui = fixture(t)
  await ui.toggleFullscreen()
  assert.match(ui.fullscreenError.value, /未允许进入全屏/)
  assert.equal(ui.error.value, '')
})

test('entry and exit retries clear the notice without clearing a fatal PDF error', async (t) => {
  const ui = fixture(t)
  ui.error.value = 'PDF 加载失败'
  ui.fullscreenError.value = 'previous attempt'
  ui.viewer.requestFullscreen = async () => {
    assert.equal(ui.fullscreenError.value, '')
    ui.document.fullscreenElement = ui.viewerRef.value
    ui.syncFullscreenState()
  }
  await ui.toggleFullscreen()
  assert.equal(ui.isFullscreen.value, true)
  assert.equal(ui.fullscreenError.value, '')
  ui.document.exitFullscreen = async () => {
    throw new Error('denied')
  }
  await ui.toggleFullscreen()
  assert.match(ui.fullscreenError.value, /未允许退出全屏.*重试/)
  assert.equal(ui.isFullscreen.value, true)
  ui.document.exitFullscreen = async () => {
    assert.equal(ui.fullscreenError.value, '')
    ui.document.fullscreenElement = null
    ui.syncFullscreenState()
  }
  await ui.toggleFullscreen()
  assert.equal(ui.isFullscreen.value, false)
  assert.equal(ui.fullscreenError.value, '')
  assert.equal(ui.error.value, 'PDF 加载失败')
})

test('loading a new source clears the fullscreen notice', async (t) => {
  const ui = fixture(t)
  ui.fullscreenError.value = 'previous attempt'
  ui.props.pageImage = { width: 100, height: 200 }
  ui.props.src = 'blob:new-source'
  await nextTick()
  assert.equal(ui.fullscreenError.value, '')
})

test('a late rejection from the previous source cannot restore its notice', async (t) => {
  const ui = fixture(t)
  let reject
  ui.viewer.requestFullscreen = () =>
    new Promise((_resolve, rejectRequest) => {
      reject = rejectRequest
    })
  const pending = ui.toggleFullscreen()
  ui.props.pageImage = { width: 100, height: 200 }
  ui.props.src = 'blob:new-source'
  await nextTick()
  reject(new Error('old fullscreen request'))
  await pending
  assert.equal(ui.fullscreenError.value, '')
  assert.equal(ui.error.value, '')
})

test('image page replacement retains the fullscreen viewer, zoom and rotation', async (t) => {
  const ui = fixture(t)
  ui.document.fullscreenElement = ui.viewerRef.value
  ui.syncFullscreenState()
  ui.zoom.value = 1.5
  ui.rotation.value = 90
  for (const page of [2, 1]) {
    ui.props.src = 'blob:page-' + page
    ui.props.pageImage = { width: 100, height: 200 }
    ui.props.pageNumber = page
    await nextTick()
    assert.equal(ui.isFullscreen.value, true)
    assert.equal(ui.zoom.value, 1.5)
    assert.equal(ui.rotation.value, 90)
  }
  await ui.resetView()
  assert.equal(ui.zoom.value, 1)
  assert.equal(ui.rotation.value, 90)
})

test('only a primary mouse drag on an overflowing page pans it', async (t) => {
  const ui = fixture(t)
  const wrap = {
    clientWidth: 116,
    clientHeight: 116,
    scrollTop: 50,
    scrollLeft: 60,
    focus() {},
    setPointerCapture() {},
    hasPointerCapture: () => true,
    releasePointerCapture() {}
  }
  ui.wrapRef.value = wrap
  ui.props.pageImage = { width: 100, height: 250 }
  ui.props.src = 'blob:page'
  await nextTick()
  await nextTick()
  const event = {
    currentTarget: wrap,
    target: {},
    button: 0,
    pointerId: 1,
    clientX: 100,
    clientY: 100,
    preventDefault() {}
  }
  for (const type of ['touch', 'pen', 'mouse']) {
    ui.startPan({ ...event, pointerType: type })
    ui.movePan({ ...event, clientX: 75, clientY: 80 })
    assert.equal(wrap.scrollTop, type === 'mouse' ? 70 : 50)
    assert.equal(wrap.scrollLeft, type === 'mouse' ? 85 : 60)
    ui.endPan(event)
  }
  ui.movePan({ ...event, clientX: 20, clientY: 20 })
  assert.equal(wrap.scrollLeft, 85)
})

test('height-only viewport changes update panning even when the fitted page dimensions stay equal', (t) => {
  const ui = fixture(t)
  ui.wrapRef.value = { clientWidth: 116, clientHeight: 216 }
  ui.resizeStage(100, 200, null)
  assert.equal(ui.canPan.value, false)
  ui.wrapRef.value.clientHeight = 150
  ui.resizeStage(100, 200, null)
  assert.equal(ui.canPan.value, true)
  ui.wrapRef.value.clientHeight = 240
  ui.resizeStage(100, 200, null)
  assert.equal(ui.canPan.value, false)
})
