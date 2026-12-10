<template>
  <button
    v-if="!editing"
    ref="trigger"
    type="button"
    class="pdf-tool position-trigger"
    aria-haspopup="dialog"
    @click="open"
  >
    <AppIcon name="annotation" />定位反馈
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="position-dialog"
      aria-labelledby="source-position-title"
      :aria-modal="opened || undefined"
      :role="opened ? 'dialog' : undefined"
      @cancel.prevent="!saving && close()"
      @keydown.stop
    >
      <form @submit.prevent="submit">
        <header class="position-header">
          <AppIcon name="annotation" class="app-icon--section" />
          <div class="position-heading">
            <h3 id="source-position-title">原文定位反馈</h3>
            <p>管理员核对后可更新共享定位。</p>
          </div>
          <span class="position-page">物理第 {{ physicalPage }} 页</span>
        </header>
        <div class="position-fields">
          <label>
            问题类型
            <select v-model="kind" class="form-control" required>
              <option disabled value="">请选择</option>
              <option value="wrong_entry">框错条目</option>
              <option value="incomplete">框不完整</option>
              <option value="missing">完全漏框</option>
              <option value="wrong_page">页码有误</option>
            </select>
          </label>
          <label>
            <span>说明<span class="position-optional">（选填）</span></span>
            <textarea v-model="note" class="form-control" rows="3" maxlength="1000"></textarea>
          </label>
          <div class="position-geometry">
            <label v-if="suggestion" class="position-attach">
              <input v-model="attach" class="motion-switch" role="switch" type="checkbox" />
              附上我的建议框
            </label>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="saving" @click="edit">
              <AppIcon name="frame-edit" />
              {{ suggestion || currentRect ? '调整定位框' : '手画定位框' }}
            </button>
          </div>
          <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
        </div>
        <div class="position-actions">
          <button type="button" class="btn btn-secondary" :disabled="saving" @click="close">
            取消
          </button>
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? '正在发送…' : '发送反馈' }}
          </button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { moveSharedElement, visibleBox } from '@/lib/sharedMotion'
import AppIcon from '@/components/AppIcon.vue'
import { sendSourceFeedback } from '@/services/pagesService'
import { getPbMessage } from '@/utils/pbErrors'

const props = defineProps({
  editing: { type: Boolean, default: false },
  entryId: { type: String, required: true },
  assetKey: { type: String, required: true },
  feedbackBasis: { type: String, required: true },
  physicalPage: { type: Number, required: true },
  leaseToken: { type: String, required: true },
  currentRect: { type: Object, default: null },
  suggestion: { type: Object, default: null }
})
const emit = defineEmits(['edit', 'sent', 'recheck'])
const trigger = ref(null)
const dialog = ref(null)
const opened = ref(false)
const kind = ref('')
const note = ref('')
const attach = ref(false)
const saving = ref(false)
const error = ref('')
let currentRectSnapshot = null
let feedbackBasisSnapshot = ''
let resumingRepair = false
let controller

function open() {
  attach.value = Boolean(props.suggestion)
  if (!resumingRepair) {
    currentRectSnapshot = props.currentRect
    feedbackBasisSnapshot = props.feedbackBasis
  }
  resumingRepair = false
  error.value = ''
  opened.value = true
  const origin = visibleBox(trigger.value?.querySelector('.app-icon'))
  dialog.value.showModal()
  moveSharedElement(origin, dialog.value.querySelector('.position-header .app-icon'))
}
function close() {
  // Release the editor's modal shortcut guard before the browser's queued close event.
  opened.value = false
  const origin = visibleBox(dialog.value.querySelector('.position-header .app-icon'))
  dialog.value.close()
  moveSharedElement(origin, trigger.value?.querySelector('.app-icon'))
}
function edit() {
  resumingRepair = true
  close()
  emit('edit')
}
async function submit() {
  if (!kind.value || saving.value || !dialog.value.open) return
  controller = new AbortController()
  error.value = ''
  saving.value = true
  try {
    await sendSourceFeedback(
      props.entryId,
      {
        assetKey: props.assetKey,
        feedbackBasis: feedbackBasisSnapshot,
        physicalPage: props.physicalPage,
        kind: kind.value,
        leaseToken: props.leaseToken,
        note: note.value.trim(),
        currentRect: currentRectSnapshot,
        suggestedRect: attach.value ? props.suggestion : null
      },
      controller.signal
    )
    if (controller.signal.aborted) return
    close()
    kind.value = note.value = ''
    emit('sent')
  } catch (cause) {
    if (controller.signal.aborted) return
    error.value = getPbMessage(cause, '定位反馈发送失败，请重试。')
    if ([401, 403, 409].includes(cause.status)) emit('recheck', error.value)
  } finally {
    saving.value = false
  }
}
onBeforeUnmount(() => controller?.abort())
</script>

<style scoped>
.position-trigger {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.position-trigger .app-icon,
.position-geometry .app-icon {
  width: 1.1rem;
  height: 1.1rem;
}
.position-dialog {
  width: min(30rem, calc(100% - var(--space-6)));
  max-height: 90dvh;
  overflow: auto;
  margin: auto;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  color: var(--ink);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
}
.position-dialog::backdrop {
  background: var(--overlay);
}
.position-header,
.position-fields,
.position-actions {
  padding: var(--space-4) var(--space-5);
}
.position-header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--space-2);
  border-bottom: 1px solid var(--line);
  background: linear-gradient(120deg, var(--primary-light), var(--surface));
}
.position-geometry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  justify-content: space-between;
}
.position-heading h3 {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-xl);
}
.position-header p,
.position-optional {
  color: var(--ink-muted);
  font-weight: 400;
}
.position-header p {
  margin: var(--space-1) 0 0;
  font-size: var(--text-sm);
}
.position-page {
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--surface);
  font-variant-numeric: tabular-nums;
  color: var(--primary);
  font-size: var(--text-xs);
  white-space: nowrap;
}
.position-fields,
.position-fields > label {
  display: grid;
  gap: var(--space-1);
}
.position-fields {
  gap: var(--space-4);
}
.position-fields > label {
  font-size: var(--text-sm);
  font-weight: 600;
}
.position-fields textarea {
  resize: vertical;
}
.position-geometry {
  padding-block-start: var(--space-3);
  border-block-start: 1px dashed var(--line);
}
.position-attach,
.position-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.position-attach {
  min-height: var(--control-height-sm);
  cursor: pointer;
  font-size: var(--text-sm);
}
.position-attach input {
  accent-color: var(--primary);
}
.position-actions {
  justify-content: flex-end;
  border-top: 1px solid var(--line);
  background: var(--surface-raised);
}
@media (max-width: 430px) {
  .position-header {
    grid-template-columns: auto 1fr;
  }
  .position-page {
    grid-column: 2;
    justify-self: start;
  }
}
@media (max-width: 640px) {
  .position-header,
  .position-fields,
  .position-actions {
    padding: var(--space-3) var(--space-4);
  }
  .position-actions .btn {
    flex: 1;
  }
  .position-dialog .btn,
  .position-attach {
    min-height: var(--control-height-touch);
  }
}
</style>
