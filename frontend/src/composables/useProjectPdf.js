import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { createPdfPreviewCache } from '@/lib/pdfPreviewCache'
import { createPageImageCache } from '@/lib/pageImageCache'
import { matchingSourceRegion, parseSourceRegion } from '@/lib/sourceRegion'
import { missingPdfPageNotice } from '@/lib/proofreadNotices'
import pb from '@/lib/pocketbase'

const MAX_TIMER_DELAY = 2 ** 31 - 1
const PREVIEW_RENEWAL_LEAD = 30_000

export function useProjectPdf(page) {
  const pdfError = ref('')
  const pdfLoading = ref(false)
  const currentPdfPage = ref(1)
  const firstPage = ref(1)
  const lastPage = ref(1)
  const totalPdfPages = ref(0)
  const pdfUrl = ref(null)
  const pdfViewerKey = ref('')
  const pdfAssetKey = ref('')
  const feedbackBasis = ref('')
  const cache = createPdfPreviewCache()
  const imageCache = createPageImageCache()
  const pageImage = ref(null)
  const entryRegion = ref(null)
  const assetRegion = ref(null)
  const imageMode = ref(false)
  let imageGeneration = 0
  let displayedImagePage = 0
  let expiryTimer = null
  let displayedExpiry = 0
  let displayedEntryId = ''
  let currentUser = pb.authStore.record?.id || pb.authStore.model?.id || ''
  const unsubscribe = pb.authStore.onChange((_token, record) => {
    if (!record || record.id !== currentUser) resetPdf()
    currentUser = record?.id || ''
  })
  onBeforeUnmount(() => {
    unsubscribe()
    resetPdf()
  })
  let generation = 0
  let controller = null
  const basePdfPage = computed(
    () => Number(page.value?.pdf_page) || Number(page.value?.page_number) || 1
  )
  const pdfPageWarning = computed(() => missingPdfPageNotice(page.value))
  const allowedPdfPages = computed(() => [firstPage.value, lastPage.value])
  const localPdfPage = computed(() => currentPdfPage.value - firstPage.value + 1)

  function discardPreview() {
    clearTimeout(expiryTimer)
    cache.clear()
    imageCache.clear()
    displayedExpiry = 0
    pdfViewerKey.value = ''
    pdfAssetKey.value = ''
    imageMode.value = false
    displayedImagePage = 0
    displayedEntryId = ''
    entryRegion.value = assetRegion.value = null
    feedbackBasis.value = ''
    pageImage.value = null
    pdfUrl.value = null
  }
  function resetPdf() {
    generation++
    controller?.abort()
    imageGeneration++
    discardPreview()
    pdfError.value = ''
    pdfLoading.value = false
    firstPage.value = lastPage.value = basePdfPage.value
    totalPdfPages.value = 0
    currentPdfPage.value = basePdfPage.value
  }
  function applyDescriptor(descriptor, number) {
    if (pdfAssetKey.value !== descriptor.key) pdfViewerKey.value = descriptor.key
    pdfAssetKey.value = descriptor.key
    firstPage.value = descriptor.start
    lastPage.value = descriptor.end
    totalPdfPages.value = descriptor.total
    currentPdfPage.value = clampPdfPage(number)
  }
  async function fetchPreview(url, options) {
    const response = await fetch(url, options)
    if (response.ok) return response
    const body = await response.json().catch(() => ({}))
    throw Object.assign(new Error(body.message || '加载任务 PDF 失败'), {
      status: response.status
    })
  }
  async function readPdfDescriptor(base, options) {
    const response = await fetchPreview(`${base}/pdf/descriptor`, options)
    return assertValidDescriptor(await response.json())
  }
  async function resolveProjectPdf(forcePdf = false) {
    const pageId = page.value?.id
    if (!pageId) {
      resetPdf()
      return
    }
    const request = ++generation
    const isCurrent = () => request === generation && page.value?.id === pageId
    controller?.abort()
    controller = new AbortController()
    const userId = currentUser
    pdfLoading.value = true
    pdfError.value = ''
    imageMode.value = false
    imageGeneration++
    clearTimeout(expiryTimer)
    if (displayedExpiry && displayedExpiry <= Date.now()) {
      // Keep the hidden viewer mounted for its reading position. Expired
      // URLs must not be reusable while the new authorization is in flight.
      cache.clear()
      imageCache.clear()
    }
    try {
      const base = taskPreviewBase()
      const options = previewRequestOptions()
      let descriptor = await readPdfDescriptor(base, options)
      if (!isCurrent()) return
      if (pdfAssetKey.value && pdfAssetKey.value !== descriptor.key) discardPreview()
      const descriptorRegion = matchingSourceRegion(
        descriptor.sourceRegion,
        pageId,
        descriptor.start,
        descriptor.key
      )
      const previousPage =
        pdfAssetKey.value === descriptor.key ? currentPdfPage.value : descriptor.start
      const openEntryRegion = descriptorRegion && displayedEntryId !== pageId
      const shown = openEntryRegion ? descriptor.start : previousPage
      if (!forcePdf) {
        try {
          const result = await imageCache.load(base, shown, options)
          if (!isCurrent()) return
          const region =
            shown === descriptor.start
              ? matchingSourceRegion(result.sourceRegion, pageId, shown, result.image.assetId)
              : null
          const { image: entry } = result
          // A file can change between the PDF and image descriptor reads.
          // The image asset ID is stable for the same source and physical page.
          if (pageImage.value && pageImage.value.assetId !== entry.assetId) {
            pdfViewerKey.value = `${descriptor.key}:${entry.assetId}`
          }
          applyDescriptor(descriptor, shown)
          cache.clear()
          displayedImagePage = shown
          displayedEntryId = pageId
          entryRegion.value = shown === descriptor.start ? region : descriptorRegion
          assetRegion.value = region
          feedbackBasis.value = shown === descriptor.start ? result.feedbackBasis || '' : ''
          imageMode.value = true
          pageImage.value = entry
          pdfUrl.value = entry.url
          armExpiry(entry)
          preloadNeighbors(shown, options)
          return
        } catch (error) {
          if (error.name === 'AbortError') throw error
          if (!isCurrent()) return
          // If an image request was denied, recheck the protected PDF endpoint
          // before displaying fallback bytes.
          if (error.status === 401 || error.status === 403) cache.clear()
          // Image absence, expiry or rendering failure uses the existing PDF.
        }
      }
      let entry = cache.get(userId, descriptor)
      if (!entry) {
        const response = await fetchPreview(`${base}/pdf`, options)
        const blob = await response.blob()
        if (!isCurrent()) return
        // The download may authorize a newer source version than the descriptor.
        descriptor = assertValidDescriptor({
          key: response.headers.get('X-PDF-Preview-Key'),
          expiresAt: response.headers.get('X-PDF-Expires-At'),
          start: Number(response.headers.get('X-PDF-Start-Page')),
          end: Number(response.headers.get('X-PDF-End-Page')),
          total: Number(response.headers.get('X-PDF-Total-Pages')),
          sourceRegion: parseSourceRegion(response.headers.get('X-PDF-Source-Region')),
          feedbackBasis: response.headers.get('X-PDF-Feedback-Basis')
        })
        entry = cache.put(userId, descriptor, blob)
      }
      const region = matchingSourceRegion(
        descriptor.sourceRegion,
        pageId,
        descriptor.start,
        descriptor.key
      )
      const targetPage =
        pdfAssetKey.value !== descriptor.key || (region && displayedEntryId !== pageId)
          ? descriptor.start
          : previousPage
      applyDescriptor(descriptor, targetPage)
      displayedEntryId = pageId
      entryRegion.value = assetRegion.value = region
      feedbackBasis.value = descriptor.feedbackBasis || ''
      imageCache.clear()
      pageImage.value = null
      pdfUrl.value = entry.url
      armExpiry(entry)
    } catch (error) {
      if (isCurrent() && error.name !== 'AbortError') {
        showPreviewError(error)
      }
    } finally {
      if (isCurrent()) pdfLoading.value = false
    }
  }
  function showPreviewError(error) {
    discardPreview()
    pdfError.value = error.message || '加载任务 PDF 失败'
  }
  function assertValidDescriptor(descriptor) {
    const { key, start, end, total, expiresAt } = descriptor || {}
    if (
      !key ||
      ![start, end, total].every(Number.isInteger) ||
      start < 1 ||
      end < start ||
      total < end ||
      !(Date.parse(expiresAt) > Date.now())
    )
      throw new Error('PDF 预览信息无效，请重新读取原文')
    return descriptor
  }
  function clampPdfPage(value) {
    return Math.max(firstPage.value, Math.min(lastPage.value, Number(value) || firstPage.value))
  }
  function switchPdfPage(delta) {
    currentPdfPage.value = clampPdfPage(currentPdfPage.value + delta)
  }
  function taskPreviewBase() {
    return pb.buildURL(`/api/fangji/pages/${encodeURIComponent(page.value.id)}`)
  }
  function previewRequestOptions() {
    return {
      headers: { Authorization: pb.authStore.token },
      signal: controller.signal,
      cache: 'no-store'
    }
  }
  function scheduleExpiryTimer(at, callback) {
    clearTimeout(expiryTimer)
    expiryTimer = setTimeout(
      () => {
        if (at > Date.now()) scheduleExpiryTimer(at, callback)
        else callback()
      },
      Math.min(MAX_TIMER_DELAY, Math.max(0, at - Date.now()))
    )
  }
  function armExpiry(entry) {
    const expires = entry.expires
    displayedExpiry = expires
    const expire = () => {
      if (page.value?.id === displayedEntryId) void resolveProjectPdf(!imageMode.value)
    }
    const renewAt = Math.max(expires - PREVIEW_RENEWAL_LEAD, Date.now() + 1000)
    scheduleExpiryTimer(Math.min(renewAt, expires), () => {
      if (Date.now() >= expires) return expire()
      // Keep the existing deadline in force during the background request.
      scheduleExpiryTimer(expires, expire)
      void renewDisplayedPreview(entry, expires)
    })
  }
  async function renewDisplayedPreview(entry, expires) {
    const pageId = displayedEntryId
    if (page.value?.id !== pageId) return
    const request = generation
    const imageRequest = imageGeneration
    const imageNumber = displayedImagePage
    const isCurrent = () =>
      request === generation &&
      imageRequest === imageGeneration &&
      page.value?.id === pageId &&
      Date.now() < expires
    let descriptor
    try {
      const base = taskPreviewBase()
      const options = previewRequestOptions()
      descriptor = await readPdfDescriptor(base, options)
      if (!isCurrent()) return
      if (descriptor.key !== pdfAssetKey.value) return resolveProjectPdf(!imageNumber)

      const region = matchingSourceRegion(
        descriptor.sourceRegion,
        pageId,
        descriptor.start,
        descriptor.key
      )
      if (imageNumber) {
        const result = await imageCache.load(base, imageNumber, options, { cachedOnly: true })
        if (!isCurrent()) return
        if (result?.image !== entry) return resolveProjectPdf()
        assetRegion.value =
          imageNumber === descriptor.start
            ? matchingSourceRegion(result.sourceRegion, pageId, imageNumber, entry.assetId)
            : null
        entryRegion.value = imageNumber === descriptor.start ? assetRegion.value : region
        feedbackBasis.value = imageNumber === descriptor.start ? result.feedbackBasis || '' : ''
      } else {
        if (!cache.get(currentUser, descriptor)) return
        entryRegion.value = assetRegion.value = region
        feedbackBasis.value = descriptor.feedbackBasis || ''
      }
      if (entry.expires !== expires) armExpiry(entry)
    } catch (error) {
      if (!isCurrent() || ![400, 401, 403, 404].includes(error.status)) return
      if (descriptor) return resolveProjectPdf()
      showPreviewError(error)
    }
  }
  function preloadNeighbors(number, options) {
    for (const adjacent of [number - 1, number + 1]) {
      if (adjacent >= firstPage.value && adjacent <= lastPage.value) {
        imageCache.load(taskPreviewBase(), adjacent, options).catch(() => {})
      }
    }
  }
  watch(currentPdfPage, async (number) => {
    if (!imageMode.value || number === displayedImagePage) return
    const request = generation
    const pageId = page.value?.id
    const imageRequest = ++imageGeneration
    const isCurrent = () =>
      request === generation && imageRequest === imageGeneration && page.value?.id === pageId
    clearTimeout(expiryTimer)
    pdfLoading.value = true
    displayedImagePage = 0
    assetRegion.value = null
    feedbackBasis.value = ''
    // The workspace masks the old image while authorizing the requested page.
    // Keep the viewer mounted so its fullscreen element and reading controls survive.
    const options = previewRequestOptions()
    try {
      const {
        image: entry,
        sourceRegion,
        feedbackBasis: imageFeedbackBasis
      } = await imageCache.load(taskPreviewBase(), number, options)
      if (!isCurrent()) return
      displayedImagePage = number
      if (number === firstPage.value) {
        const region = matchingSourceRegion(sourceRegion, pageId, number, entry.assetId)
        entryRegion.value = assetRegion.value = region
        feedbackBasis.value = imageFeedbackBasis || ''
      }
      pageImage.value = entry
      pdfUrl.value = entry.url
      armExpiry(entry)
      preloadNeighbors(number, options)
    } catch (error) {
      if (isCurrent() && error.name !== 'AbortError') await resolveProjectPdf(true)
    } finally {
      if (isCurrent()) pdfLoading.value = false
    }
  })
  function retryProjectPdf() {
    if (pdfLoading.value || !page.value?.id) return
    // A manual retry must re-read bytes, including after PDF.js rejected a
    // cached blob. Keep the descriptor identity/reading page so an unchanged
    // source resumes in place; resolveProjectPdf rechecks authorization.
    cache.clear()
    imageCache.clear()
    pageImage.value = null
    pdfUrl.value = null
    return resolveProjectPdf()
  }
  function fallbackToPdf() {
    return resolveProjectPdf(true)
  }
  return {
    pdfLoading,
    pdfError,
    currentPdfPage,
    basePdfPage,
    pdfPageWarning,
    allowedPdfPages,
    pdfUrl,
    pdfViewerKey,
    pdfAssetKey,
    feedbackBasis,
    localPdfPage,
    totalPdfPages,
    pageImage,
    entryRegion,
    assetRegion,
    fallbackToPdf,
    retryProjectPdf,
    resetPdf,
    resolveProjectPdf,
    clampPdfPage,
    switchPdfPage
  }
}
