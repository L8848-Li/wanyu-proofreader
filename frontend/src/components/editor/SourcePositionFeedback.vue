<template>
  <button v-if="!editing" type="button" class="pdf-tool" @click="open">定位反馈</button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="position-dialog"
      aria-labelledby="source-position-title"
      :aria-modal="opened || undefined"
      :role="opened ? 'dialog' : undefined"
      @close="opened = false"
      @cancel="saving && $event.preventDefault()"
      @keydown.stop
    >
      <form @submit.prevent="submit">
        <h3 id="source-position-title">原文定位反馈</h3>
        <p>第 {{ physicalPage }} 物理页 · 管理员核对后可更新共享定位。</p>
        <label
          >问题类型
          <select v-model="kind" class="form-control" required>
            <option disabled value="">请选择</option>
            <option value="wrong_entry">框错条目</option>
            <option value="incomplete">框不完整</option>
            <option value="missing">完全漏框</option>
            <option value="wrong_page">页码有误</option>
          </select>
        </label>
        <label
          >说明（选填）
          <textarea v-model="note" class="form-control" rows="2" maxlength="1000"></textarea>
        </label>
        <label v-if="suggestion" class="position-attach">
          <input v-model="attach" type="checkbox" /> 附上我的建议框
        </label>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="saving" @click="edit">
          {{ suggestion || currentRect ? '调整定位框' : '手画定位框' }}
        </button>
        <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
        <div class="position-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="saving"
            @click="dialog.close()"
          >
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
  dialog.value.showModal()
}
function edit() {
  resumingRepair = true
  dialog.value.close()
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
    dialog.value.close()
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
.position-dialog {
  width: min(27rem, 92vw);
  max-height: 90dvh;
  overflow: auto;
  margin: auto;
  padding: var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  color: var(--ink);
  background: var(--surface);
}
.position-dialog::backdrop {
  background: var(--pdf-mask);
}
.position-dialog form,
.position-dialog label {
  display: grid;
  gap: var(--space-1);
}
.position-dialog form {
  gap: var(--space-3);
}
.position-dialog h3,
.position-dialog p {
  margin: 0;
}
.position-dialog .position-attach,
.position-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.position-actions {
  justify-content: flex-end;
}
</style>
