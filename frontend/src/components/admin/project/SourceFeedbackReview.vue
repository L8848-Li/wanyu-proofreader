<template>
  <section class="card project-section feedback-review" aria-labelledby="source-feedback-heading">
    <header class="feedback-heading">
      <h3 id="source-feedback-heading">
        <AppIcon name="annotation" class="app-icon--section" />原文定位反馈
      </h3>
      <AppButton v-if="!accessLost" size="sm" variant="ghost" :disabled="busy" @click="load(0)">
        <AppIcon name="refresh" />刷新待核对反馈
      </AppButton>
    </header>
    <p v-if="accessLost" class="alert alert-error" role="alert">已失去项目管理权限。</p>
    <template v-else>
      <p v-if="message" class="alert alert-success" role="status">{{ message }}</p>
      <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
      <AppStatusPanel v-if="busy && !items.length" state="pending" message="正在读取反馈…" />
      <AppStatusPanel
        v-else-if="!items.length && !error"
        state="empty"
        reason="none"
        message="暂无待核对反馈。"
      />
      <ul v-else-if="items.length" class="feedback-list">
        <li v-for="item in items" :key="item.id" :class="{ 'is-open': selected?.id === item.id }">
          <div class="feedback-row">
            <div class="feedback-summary">
              <div class="feedback-meta">
                <strong class="feedback-kind">{{ kinds[item.kind] || item.kind }}</strong>
                <span
                  >条目 {{ item.pageNumber || item.entryId }} · PDF 物理第
                  {{ item.physicalPage }} 页</span
                >
              </div>
              <p v-if="item.entryLabel" class="feedback-entry">{{ item.entryLabel }}</p>
              <p v-if="item.note" class="feedback-note">{{ item.note }}</p>
            </div>
            <AppButton
              size="sm"
              :disabled="busy"
              :aria-expanded="selected?.id === item.id"
              @click="selected?.id === item.id ? close() : open(item)"
            >
              {{ selected?.id === item.id ? '收起原文' : '核对原文' }}
              <AppIcon :name="selected?.id === item.id ? 'chevron-up' : 'chevron'" />
            </AppButton>
          </div>
          <div v-if="selected?.id === item.id" class="feedback-detail">
            <AppStatusPanel
              v-if="loadingPreview"
              state="pending"
              message="正在读取反馈所用的 PDF…"
            />
            <AppStatusPanel
              v-if="previewError"
              state="error"
              :message="previewError"
              retry-label="重新读取原文"
              @retry="open(item)"
            />
            <div v-if="url" class="feedback-preview">
              <div class="feedback-tools">
                <p class="feedback-file">
                  <AppIcon name="draft" />
                  <span>{{ fileName }} · PDF 物理第 {{ item.physicalPage }} 页</span>
                </p>
                <div class="feedback-views" role="group" aria-label="核对位置">
                  <AppButton
                    v-for="option in views"
                    :key="option.key"
                    size="sm"
                    :variant="view === option.key ? 'primary' : 'ghost'"
                    :aria-pressed="view === option.key"
                    @click="view = option.key"
                    >{{ option.label }}</AppButton
                  >
                </div>
              </div>
              <div class="feedback-viewer">
                <PdfSinglePageViewer
                  :src="url"
                  :page-number="item.physicalPage"
                  :source-region="region"
                  :watermark-user-id="userId"
                  :watermark-project-id="projectId"
                  retry-enabled
                  @retry="open(item)"
                  @page-rendered="painted = $event"
                  @preview-error="painted = null"
                  @show-full-page="view = 'full'"
                />
              </div>
            </div>
            <div class="feedback-decision">
              <p v-if="item.suggestedRect && url && !canAccept" class="text-sm text-muted">
                请查看建议框，核对后可采纳。
              </p>
              <div class="feedback-actions">
                <AppButton
                  v-if="item.suggestedRect"
                  variant="primary"
                  :disabled="busy || !canAccept"
                  @click="decide('accept')"
                >
                  <AppIcon name="frame-check" />采纳建议框
                </AppButton>
                <AppButton :disabled="busy" @click="decide('dismiss')"
                  >已核对，保留共享定位</AppButton
                >
              </div>
            </div>
          </div>
        </li>
      </ul>
      <div v-if="offset || hasMore" class="feedback-actions">
        <AppButton size="sm" :disabled="busy || !offset" @click="load(Math.max(0, offset - limit))"
          >上一页</AppButton
        >
        <AppButton size="sm" :disabled="busy || !hasMore" @click="load(offset + limit)"
          >下一页</AppButton
        >
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppButton from '@/components/AppButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppStatusPanel from '@/components/AppStatusPanel.vue'
import PdfSinglePageViewer from '@/components/editor/PdfSinglePageViewer.vue'
import { useProtectedPageScope } from '@/composables/useProtectedPageScope'
import { fetchProjectPdfPreview, getProjectFile } from '@/services/projectFilesService'
import { listSourceFeedback, reviewSourceFeedback } from '@/services/sourceLocalizationService'
import { currentUserId } from '@/services/authService'
import { getPbMessage } from '@/utils/pbErrors'

const props = defineProps({ projectId: { type: String, required: true } })
const userId = currentUserId()
const kinds = {
  wrong_entry: '框错条目',
  incomplete: '框不完整',
  missing: '完全漏框',
  wrong_page: '页码有误'
}
const limit = 20
const items = ref([])
const offset = ref(0)
const hasMore = ref(false)
const selected = ref(null)
const view = ref('full')
const views = computed(() =>
  [
    { key: 'full', label: '整页' },
    { key: 'currentRect', label: '反馈时的位置' },
    { key: 'sharedRect', label: '反馈时的共享框' },
    { key: 'suggestedRect', label: '建议框' }
  ].filter((option) => option.key === 'full' || selected.value?.[option.key])
)
const region = computed(() => {
  const rect = selected.value?.[view.value]
  return rect
    ? { rect, entryId: selected.value.entryId, physicalPage: selected.value.physicalPage }
    : null
})
const url = ref('')
const painted = ref(null)
const canAccept = computed(() => {
  const item = selected.value
  const frame = painted.value
  return Boolean(
    item?.suggestedRect &&
    view.value === 'suggestedRect' &&
    frame?.rect &&
    frame.src === url.value &&
    frame.page === item.physicalPage &&
    ['x', 'y', 'width', 'height'].every((key) => frame.rect[key] === item.suggestedRect[key])
  )
})
const fileName = ref('')
const busy = ref(false)
const loadingPreview = ref(false)
const previewError = ref('')
const error = ref('')
const message = ref('')
const { capture, cancel, invalidate, accessLost } = useProtectedPageScope(() => {
  items.value = []
  clearPreview()
  error.value = ''
  message.value = ''
})
function clearPreview() {
  selected.value = null
  painted.value = null
  view.value = 'full'
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
  fileName.value = ''
  previewError.value = ''
  loadingPreview.value = false
}
function close() {
  cancel()
  clearPreview()
}
async function load(start) {
  close()
  busy.value = true
  error.value = ''
  const request = capture()
  try {
    let result = await listSourceFeedback(props.projectId, start, limit, request.signal)
    if (start && !result.items.length && request.isCurrent()) {
      start = 0
      result = await listSourceFeedback(props.projectId, start, limit, request.signal)
    }
    if (!request.isCurrent()) return
    items.value = result.items
    offset.value = start
    hasMore.value = result.hasMore
  } catch (cause) {
    if (request.isCurrent() && !invalidate(cause, request)) {
      error.value = getPbMessage(cause, '读取反馈失败，请刷新重试。')
    }
  } finally {
    if (request.isCurrent()) busy.value = false
    request.finish()
  }
}
async function open(item) {
  close()
  selected.value = item
  message.value = ''
  error.value = ''
  loadingPreview.value = true
  const request = capture()
  try {
    if (!item.fileVersion) throw new Error('提交反馈时尚未确认 PDF 版本，可核对说明后标记已处理。')
    const file = await getProjectFile(item.fileId, { signal: request.signal })
    if (
      file.project !== props.projectId ||
      file.file_hash !== item.fileVersion ||
      file.status !== 'ready' ||
      item.physicalPage > file.page_count
    ) {
      throw new Error('反馈绑定的文件版本或页码已变更。')
    }
    const blob = await fetchProjectPdfPreview(file, { signal: request.signal })
    if (!request.isCurrent()) return
    url.value = URL.createObjectURL(blob)
    fileName.value = file.original_filename || file.file
  } catch (cause) {
    if (request.isCurrent() && !invalidate(cause, request))
      previewError.value = getPbMessage(cause, '无法读取反馈对应的 PDF。')
  } finally {
    if (request.isCurrent()) loadingPreview.value = false
    request.finish()
  }
}
async function decide(decision) {
  if (!selected.value || busy.value || (decision === 'accept' && !canAccept.value)) return
  const request = capture()
  busy.value = true
  error.value = ''
  try {
    await reviewSourceFeedback(props.projectId, selected.value.id, decision, request.signal)
    if (!request.isCurrent()) return
    message.value = decision === 'accept' ? '已更新此条目的共享定位。' : '已处理反馈，保留原定位。'
    await load(offset.value)
  } catch (cause) {
    if (request.isCurrent() && !invalidate(cause, request))
      error.value = getPbMessage(cause, '处理失败，请刷新后重新核对。')
  } finally {
    if (request.isCurrent()) busy.value = false
    request.finish()
  }
}
onMounted(() => load(0))
onBeforeUnmount(clearPreview)
</script>

<style scoped>
.feedback-review,
.feedback-list,
.feedback-detail {
  display: grid;
  min-width: 0;
  gap: var(--space-3);
}
.feedback-heading,
.feedback-row,
.feedback-tools,
.feedback-meta,
.feedback-actions,
.feedback-views {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.feedback-heading,
.feedback-row,
.feedback-tools {
  justify-content: space-between;
}
.feedback-heading h3 {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  color: var(--ink);
  font: 650 var(--text-entry) / 1.5 var(--font-display);
}
.feedback-review .alert {
  margin: 0;
}
.feedback-list {
  list-style: none;
}
.feedback-list > li {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  overflow-wrap: anywhere;
}
.feedback-list > .is-open {
  border-color: var(--primary-line);
  box-shadow: var(--shadow-sheet);
}
.is-open > .feedback-row {
  border-radius: var(--radius-card) var(--radius-card) 0 0;
  background: linear-gradient(110deg, var(--primary-glow), transparent);
}
.feedback-row {
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
}
.feedback-summary {
  flex: 1 1 14rem;
  min-width: 0;
}
.feedback-meta,
.feedback-file {
  color: var(--ink-muted);
  font-size: var(--text-sm);
}
.feedback-kind {
  padding: var(--space-1) var(--space-2);
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  border-radius: var(--radius-pill);
  color: var(--warn-ink);
  font-size: var(--text-xs);
}
.feedback-entry {
  color: var(--ink);
  margin-block-start: var(--space-2);
  font: 650 var(--text-entry) / 1.5 var(--font-display);
}
.feedback-note {
  margin-block-start: var(--space-1);
  color: var(--ink-muted);
  white-space: pre-line;
}
.feedback-detail {
  padding: var(--space-3);
  border-block-start: 1px solid var(--line-faint);
  border-radius: 0 0 var(--radius-card) var(--radius-card);
  background: var(--paper-quiet);
}
.feedback-preview {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
.feedback-tools {
  padding: var(--space-3);
  border-block-end: 1px solid var(--line);
}
.feedback-file {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--space-2);
}
.feedback-file .app-icon {
  flex: none;
  color: var(--primary);
}
.feedback-views {
  max-width: 100%;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--paper-quiet);
}
.feedback-views .app-button {
  box-shadow: none;
  border-radius: var(--radius-sm);
}
.feedback-views [aria-pressed='true'] {
  font-weight: 700;
}
.feedback-viewer {
  height: min(60vh, 38rem);
}
.feedback-decision {
  padding: var(--space-1) var(--space-1) 0;
}
.feedback-decision .feedback-actions {
  justify-content: flex-end;
}
.feedback-decision p {
  margin-block-end: var(--space-2);
}
@media (max-width: 640px) {
  .feedback-detail {
    padding: var(--space-2);
  }
  .feedback-views .app-button {
    min-height: var(--control-height-touch);
  }
  .feedback-actions > .app-button {
    flex: 1 1 auto;
  }
}
</style>
