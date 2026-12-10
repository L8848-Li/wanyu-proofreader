<template>
  <section class="localization" aria-label="扫描原文批量定位">
    <header class="localization-heading">
      <AppIcon name="scan-lines" class="app-icon--section" />
      <div>
        <h5>扫描原文批量定位</h5>
        <p class="text-sm text-muted">
          按 CSV 的物理页码，在《{{ file.original_filename || file.file }}》中匹配词头与释义。
        </p>
      </div>
    </header>
    <fieldset :disabled="busy || accessLost" class="source-fields">
      <AppField v-for="field in fields" :key="field.key" :label="field.label">
        <select v-if="columns.length" v-model="mapping[field.key]" class="form-control">
          <option value="">选择 CSV 列</option>
          <option v-for="name in columns" :key="name" :value="name">{{ name }}</option>
        </select>
        <input
          v-else
          v-model.trim="mapping[field.key]"
          class="form-control"
          placeholder="输入 CSV 列名"
        />
      </AppField>
      <AppField label="定位范围">
        <select v-model="scope" class="form-control">
          <option value="batch">本批全部物理页</option>
          <option value="page">指定一个物理页</option>
        </select>
      </AppField>
      <AppField v-if="scope === 'page'" label="试定位的 PDF 物理页码">
        <input
          v-model.number="samplePage"
          type="number"
          min="1"
          :max="file.page_count"
          step="1"
          class="form-control"
        />
      </AppField>
      <div class="source-verification">
        <label>
          <input v-model="verified" type="checkbox" />
          <span>已抽查本批 PDF 的栏位、阅读顺序和跨行释义，允许完整且唯一的匹配默认显示局部</span>
        </label>
        <p class="text-sm text-muted">未勾选时，校对员可在整页上核对候选框。</p>
      </div>
    </fieldset>
    <AppButton
      variant="primary"
      :disabled="!canStart"
      :loading="busy"
      loading-label="正在定位"
      @click="start"
    >
      <AppIcon name="scan-lines" />
      {{
        scope === 'page'
          ? '只定位这一页'
          : error && cursor
            ? '从中断页继续定位'
            : '确认 PDF 与页码，批量定位'
      }}
    </AppButton>
    <div v-if="busy || totals.pages" class="localization-result" role="status">
      <p>
        <strong>{{ busy ? '正在定位' : complete ? '定位完成' : '定位已暂停' }}</strong>
        <span class="text-sm text-muted"
          >已处理 {{ totals.pages }} 页、{{ totals.entries }} 条</span
        >
      </p>
      <dl class="result-counts">
        <div>
          <dt>默认局部</dt>
          <dd>{{ totals.localized }} <small>条</small></dd>
        </div>
        <div>
          <dt>整页有候选</dt>
          <dd>{{ totals.candidates }} <small>条</small></dd>
        </div>
        <div>
          <dt>无可靠框</dt>
          <dd>{{ totals.fallback }} <small>条</small></dd>
        </div>
      </dl>
    </div>
    <p v-if="accessLost || error" class="alert alert-error" role="alert">
      {{ accessLost ? '已失去项目管理权限。' : error }}
    </p>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import AppButton from '@/components/AppButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppField from '@/components/AppField.vue'
import { useProtectedPageScope } from '@/composables/useProtectedPageScope'
import { locateCsvPage } from '@/services/sourceLocalizationService'
import { getPbMessage } from '@/utils/pbErrors'

const props = defineProps({
  projectId: { type: String, required: true },
  job: { type: Object, required: true },
  file: { type: Object, required: true },
  firstPage: { type: Number, default: 1 },
  columns: { type: Array, default: () => [] }
})
const fields = [
  { key: 'headwordField', label: '词头列' },
  { key: 'definitionField', label: '释义列' }
]
const mapping = reactive({
  headwordField: props.columns.find((name) => ['词头', '词条', '简体字'].includes(name)) || '',
  definitionField: props.columns.find((name) => ['释义', '解释'].includes(name)) || ''
})
const scope = ref('batch')
const samplePage = ref(props.firstPage || 1)
const verified = ref(false)
const busy = ref(false)
const complete = ref(false)
const cursor = ref(0)
const error = ref('')
const emptyTotals = () => ({ pages: 0, entries: 0, localized: 0, candidates: 0, fallback: 0 })
const totals = ref(emptyTotals())
const { capture, invalidate, accessLost } = useProtectedPageScope(() => {
  busy.value = false
})
const canStart = computed(
  () =>
    !accessLost.value &&
    mapping.headwordField &&
    mapping.definitionField &&
    mapping.headwordField !== mapping.definitionField &&
    (scope.value === 'batch' ||
      (Number.isSafeInteger(samplePage.value) &&
        samplePage.value >= 1 &&
        samplePage.value <= props.file.page_count))
)
function reset() {
  cursor.value = 0
  complete.value = false
  totals.value = emptyTotals()
  error.value = ''
}
watch([mapping, verified, scope, samplePage], reset)
async function start() {
  if (!canStart.value || busy.value) return
  if (complete.value) reset()
  const request = capture()
  busy.value = true
  error.value = ''
  try {
    do {
      const result = await locateCsvPage(
        props.projectId,
        {
          importJobId: props.job.id,
          fileId: props.file.id,
          ...mapping,
          physicalPage: scope.value === 'page' ? samplePage.value : cursor.value,
          layoutVerified: verified.value
        },
        request.signal
      )
      if (!request.isCurrent()) return
      if (
        result.nextPage != null &&
        (!Number.isSafeInteger(result.nextPage) || result.nextPage <= result.physicalPage)
      ) {
        throw new Error('下一物理页无效，请重新核对该批次。')
      }
      totals.value.pages++
      totals.value.entries += result.total
      for (const key of ['localized', 'candidates', 'fallback']) totals.value[key] += result[key]
      cursor.value = scope.value === 'page' ? 0 : (result.nextPage ?? 0)
    } while (cursor.value)
    complete.value = true
  } catch (cause) {
    if (request.isCurrent() && !invalidate(cause, request)) {
      error.value = getPbMessage(cause, '定位未完成，请重试当前页。')
    }
  } finally {
    if (request.isCurrent()) busy.value = false
    request.finish()
  }
}
defineExpose({ busy })
</script>

<style scoped>
.localization {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
  margin-block-start: var(--space-4);
  --localization-inset: clamp(var(--space-3), 2vw, var(--space-5));
  padding: 0 var(--localization-inset) var(--localization-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  overflow-wrap: anywhere;
}
.localization-heading {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
  margin-inline: calc(-1 * var(--localization-inset));
  padding: var(--space-4) var(--localization-inset);
  border-radius: var(--radius-card) var(--radius-card) 0 0;
  border-block-end: 1px solid var(--line-faint);
  background: linear-gradient(110deg, var(--primary-glow), transparent);
}
.localization-heading h5 {
  margin-block-end: var(--space-1);
  font: 650 var(--text-entry) / 1.4 var(--font-display);
  color: var(--ink);
}
.source-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: var(--space-3);
  min-inline-size: 0;
  border: 0;
}
.source-fields > .form-group {
  min-width: 0;
  margin: 0;
}
.source-verification {
  grid-column: 1 / -1;
  padding: var(--space-3);
  border-radius: var(--radius);
  background: var(--paper-quiet);
  border: 1px solid var(--line-faint);
}
.source-verification label {
  display: flex;
  gap: var(--space-2);
  align-items: baseline;
  line-height: 1.6;
  cursor: pointer;
}
.source-verification input {
  flex: none;
  width: 1em;
  accent-color: var(--primary);
}
.source-verification p {
  margin-inline-start: calc(1em + var(--space-2));
  margin-block-start: var(--space-1);
}
.localization > .app-button {
  justify-self: start;
}
.localization-result {
  padding-block-start: var(--space-3);
  border-block-start: 1px solid var(--line);
}
.localization-result p {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}
.result-counts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-block-start: var(--space-3);
  padding: var(--space-3) 0;
  border: 1px solid var(--line-faint);
  border-radius: var(--radius);
  background: var(--paper-quiet);
}
.result-counts > div {
  padding-inline: clamp(var(--space-2), 1.5vw, var(--space-4));
}
.result-counts > div + div {
  border-inline-start: 1px solid var(--line);
}
.result-counts dt {
  color: var(--ink-muted);
  font-size: var(--text-xs);
}
.result-counts dd {
  color: var(--ink);
  margin: var(--space-1) 0 0;
  font: 650 var(--text-xl) / 1.2 var(--font-display);
  font-variant-numeric: tabular-nums;
}
.result-counts small {
  font: 400 var(--text-xs) / 1 var(--font-ui);
  color: var(--ink-muted);
}
.localization .alert {
  margin: 0;
}
</style>
