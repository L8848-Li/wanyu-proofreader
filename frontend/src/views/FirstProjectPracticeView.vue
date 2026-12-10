<template>
  <main :key="identity" class="container page first-practice">
    <RouterLink :to="auth.isLoggedIn ? '/workspace' : '/login'" class="practice-back">
      <AppIcon name="back" />{{ auth.isLoggedIn ? '返回工作台' : '返回万语校坊登录页' }}
    </RouterLink>
    <header class="practice-heading">
      <div>
        <h1>校对你的第一条词条</h1>
        <p>领取一条练习，对照同页原文修改字段，再检查并提交。本机保存进度，随时可以从头重练。</p>
      </div>
      <div class="practice-progress">
        <span
          >已提交 <strong>{{ completed }} / {{ practiceLessons.length }}</strong> 条</span
        >
        <progress :value="completed" :max="practiceLessons.length" aria-label="练习完成进度" />
      </div>
    </header>

    <nav class="practice-lessons" aria-label="练习条目">
      <button
        v-for="(item, i) in practiceLessons"
        :key="item.page"
        type="button"
        class="practice-lesson"
        :aria-current="i === state.index ? 'step' : undefined"
        @click="selectLesson(i)"
      >
        <strong>{{ item.title }}</strong>
        <span>{{
          state.submitted[i] ? '已提交 · 可回看' : state.claimed[i] ? '进行中' : '可领取'
        }}</span>
      </button>
    </nav>
    <section :key="lesson.page" class="practice-task" aria-labelledby="practice-task-title">
      <header class="practice-instruction">
        <div>
          <h2 id="practice-task-title" ref="taskHeading" tabindex="-1">{{ lesson.title }}</h2>
          <p>{{ lesson.instruction }}</p>
        </div>
        <AppButton v-if="!claimed" variant="primary" @click="claim">领取练习</AppButton>
      </header>
      <div v-if="claimed" class="practice-columns">
        <details class="practice-source" open>
          <summary><AppIcon name="source" />对照原文 · 第 {{ lesson.page }} 页</summary>
          <div class="practice-manuscript">
            <h3>原文</h3>
            <dl>
              <div v-for="field in practiceFields" :key="field">
                <dt>{{ field }}</dt>
                <dd><AppFieldValue :value="lesson.source[field]" empty-label="（原文留空）" /></dd>
              </div>
            </dl>
          </div>
          <a
            :href="`/examples/first-project/source.pdf#page=${lesson.page}`"
            target="_blank"
            rel="noopener"
          >
            在新标签页打开原文 PDF
          </a>
        </details>
        <div>
          <div
            v-if="submitted"
            class="practice-result"
            role="status"
            ref="resultPanel"
            tabindex="-1"
          >
            <strong>{{
              completed === practiceLessons.length ? '三条练习全部完成' : '本条练习已提交'
            }}</strong>
            <p>下方可回看本条的校对结果和导入文本。</p>
            <AppButton v-if="nextIndex >= 0" variant="primary" @click="selectLesson(nextIndex)">
              继续下一条
            </AppButton>
            <RouterLink
              v-else
              :to="
                auth.isLoggedIn
                  ? '/projects?view=discover'
                  : '/login?redirect=%2Fprojects%3Fview%3Ddiscover'
              "
              class="btn btn-secondary"
            >
              {{ auth.isLoggedIn ? '浏览可加入的项目' : '登录并浏览可加入的项目' }}
            </RouterLink>
            <AppButton
              v-if="completed === practiceLessons.length"
              variant="ghost"
              class="practice-like"
              :aria-pressed="liked"
              @click="liked = !liked"
            >
              <AppIcon name="heart" />给自己点个赞
            </AppButton>
          </div>
          <div class="proofread-fields">
            <ProofreadFieldCard
              v-for="(field, i) in practiceFields"
              :key="field"
              :header="field"
              :index="i"
              :original-value="lesson.original[field]"
              :model-value="row[field]"
              :active="activeField === field && !submitted"
              :changed="row[field] !== lesson.original[field]"
              :own-review="submitted"
              :read-only="submitted"
              @update:model-value="edit(field, $event)"
              @activate="activeField = field"
              @restore="restore(field)"
            >
              <template #finding>
                <p v-if="mismatches.includes(field)" class="practice-field-hint">
                  {{ hints[field] }}
                </p>
              </template>
            </ProofreadFieldCard>
          </div>
          <form v-if="!submitted" class="practice-submit" @submit.prevent="review">
            <p
              v-if="feedback"
              ref="feedbackPanel"
              class="alert alert-error"
              role="alert"
              tabindex="-1"
            >
              {{ feedback }}
            </p>
            <AppButton type="submit" variant="primary">检查并提交</AppButton>
          </form>
        </div>
      </div>
      <p v-else class="practice-pending">
        领取后将打开第
        {{ lesson.page }} 页原文和校对字段。练习使用虚构材料，每位学习者都有自己的任务。
      </p>
    </section>

    <footer class="practice-footer">
      <span v-if="saveFailed" role="alert"
        >浏览器未能保存进度。仍可在本页完成练习，离开后进度可能丢失。</span
      >
      <span v-else-if="updatedElsewhere" role="status">已同步其他标签页的练习进度。</span>
      <span v-else>{{
        auth.isLoggedIn ? '本浏览器按账号保存练习进度。' : '当前使用本浏览器的访客进度。'
      }}</span>
      <AppButton variant="ghost" @click="resetOpen = true"
        ><AppIcon name="refresh" />从头重练</AppButton
      >
    </footer>

    <ProofreadSubmitDialog
      v-model:source-checked="sourceChecked"
      practice
      :reviewing-submission="reviewOpen"
      :page-number="lesson.page"
      :changed-fields="checkPracticeRow(state.index, row).changed"
      @close="reviewOpen = false"
      @submit="submit"
    />
    <ConfirmDialog
      :open="resetOpen"
      title-id="practice-reset-title"
      confirm-label="确认从头重练"
      cancel-label="保留进度"
      @close="resetOpen = false"
      @confirm="reset"
    >
      <h2 id="practice-reset-title">重新开始三条练习？</h2>
      <p>将清除你本轮的练习草稿和提交记录，三条练习都会恢复为可领取。</p>
    </ConfirmDialog>
  </main>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '@/components/AppButton.vue'
import AppFieldValue from '@/components/AppFieldValue.vue'
import AppIcon from '@/components/AppIcon.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import ProofreadFieldCard from '@/components/editor/ProofreadFieldCard.vue'
import ProofreadSubmitDialog from '@/components/editor/ProofreadSubmitDialog.vue'
import {
  checkPracticeRow,
  openPracticeProgress,
  newPracticeState,
  practiceFields,
  practiceLessons,
  restorePracticeField,
  submitPracticeRow
} from '@/lib/firstProjectPractice'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const identity = computed(() => (auth.isLoggedIn ? auth.user?.id || null : null))
const state = ref(newPracticeState())
const sourceChecked = ref(false)
const activeField = ref('')
const attempted = ref(false)
const reviewOpen = ref(false)
const resetOpen = ref(false)
const saveFailed = ref(false)
const taskHeading = ref(null)
const resultPanel = ref(null)
const liked = ref(false)
const feedbackPanel = ref(null)
const lesson = computed(() => practiceLessons[state.value.index])
const row = computed(() => state.value.rows[state.value.index])
const submitted = computed(() => state.value.submitted[state.value.index])
const claimed = computed(() => state.value.claimed[state.value.index])
const completed = computed(() => state.value.submitted.filter(Boolean).length)
watch([identity, completed], () => {
  liked.value = false
})
const nextIndex = computed(() => {
  const later = state.value.submitted.findIndex((done, i) => !done && i > state.value.index)
  return later >= 0 ? later : state.value.submitted.indexOf(false)
})
const mismatches = computed(() =>
  attempted.value && !submitted.value
    ? checkPracticeRow(state.value.index, row.value).mismatches
    : []
)
const feedback = computed(() => {
  if (!attempted.value) return ''
  if (lesson.value.page === 3 && !state.value.restoredBlank)
    return '请先在释义里试写一个字，再点「恢复导入值」，体验怎样恢复原来的空栏。'
  if (mismatches.value.length) return `请再核对${mismatches.value.join('、')}，修改后重新提交。`
  return ''
})
const hints = {
  词条: '对照原文的词条，逐字检查字形。',
  记音: '逐个核对记音字符和调值。原文用上标时，可选中整段调值数字后点「调值转上标」。',
  释义: '逐字核对释义。若原文留空，请清空输入框。'
}

function browserStorage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function clearFeedback() {
  reviewOpen.value = false
  sourceChecked.value = false
  attempted.value = false
  activeField.value = ''
}

const updatedElsewhere = ref(false)
let progress

function showSyncedState(latest) {
  state.value = latest
  clearFeedback()
  resetOpen.value = false
  saveFailed.value = false
  updatedElsewhere.value = true
}

watch(
  identity,
  (id, _, onCleanup) => {
    const storage = browserStorage()
    progress = openPracticeProgress(storage, id)
    state.value = progress.initial
    clearFeedback()
    resetOpen.value = false
    saveFailed.value = false
    updatedElsewhere.value = false
    const sync = (event) => {
      if (event.storageArea !== storage || (event.key !== null && event.key !== progress.key))
        return
      const latest = progress.refresh()
      if (latest) showSyncedState(latest)
    }
    window.addEventListener('storage', sync)
    onCleanup(() => window.removeEventListener('storage', sync))
  },
  { immediate: true, flush: 'sync' }
)

async function persist() {
  const session = progress
  updatedElsewhere.value = false
  const result = await session.save(state.value)
  if (session !== progress || result.status === 'superseded') return
  if (result.status === 'conflict') showSyncedState(result.state)
  else saveFailed.value = result.status === 'unavailable'
}

async function selectLesson(index) {
  if (index !== state.value.index) {
    state.value.index = index
    clearFeedback()
    persist()
  }
  await nextTick()
  taskHeading.value?.focus()
}

function claim() {
  state.value.claimed[state.value.index] = true
  clearFeedback()
  persist()
  nextTick(() => taskHeading.value?.focus())
}

function edit(field, value) {
  if (!claimed.value || submitted.value || row.value[field] === value) return
  row.value[field] = value
  sourceChecked.value = false
  persist()
}

function restore(field) {
  if (!claimed.value || submitted.value) return
  restorePracticeField(state.value, state.value.index, field)
  sourceChecked.value = false
  persist()
}

async function review() {
  attempted.value = true
  if (feedback.value) {
    await nextTick()
    feedbackPanel.value?.focus()
    return
  }
  sourceChecked.value = false
  reviewOpen.value = true
}

async function submit() {
  if (!reviewOpen.value || !submitPracticeRow(state.value, state.value.index, sourceChecked.value))
    return
  reviewOpen.value = false
  persist()
  await nextTick()
  resultPanel.value?.focus()
}

function reset() {
  resetOpen.value = false
  state.value = newPracticeState()
  clearFeedback()
  persist()
  nextTick(() => taskHeading.value?.focus())
}
</script>

<style scoped>
.first-practice {
  max-width: 64rem;
  padding-inline: var(--space-5);
}
.practice-back,
.practice-source summary {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.practice-back {
  min-height: var(--control-height-touch);
}
.practice-heading,
.practice-instruction,
.practice-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-4);
}
.practice-heading {
  margin: var(--space-4) 0 var(--space-5);
}
.practice-heading h1,
.practice-instruction h2 {
  font-family: var(--font-display);
}
.practice-heading p,
.practice-instruction p,
.practice-result p {
  margin: var(--space-2) 0 0;
}
.practice-progress {
  display: grid;
  gap: var(--space-1);
  white-space: nowrap;
}
.practice-progress progress {
  width: 9rem;
  height: 0.55rem;
  accent-color: var(--primary);
}
.practice-lessons {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
}
.practice-lesson {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-3);
  text-align: left;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  font: inherit;
  color: var(--ink);
  cursor: pointer;
}
.practice-lesson[aria-current] {
  border-color: var(--primary);
  background: var(--primary-light);
}
.practice-lesson span,
.practice-footer {
  color: var(--gray-600);
  font-size: var(--text-sm);
}
.practice-task {
  margin-block: var(--space-4);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
}
.practice-instruction,
.practice-pending,
.practice-columns {
  padding: var(--space-5);
}
.practice-instruction {
  border-bottom: 1px solid var(--line);
}
.practice-instruction .btn {
  flex: none;
}
.practice-pending {
  margin: 0;
  color: var(--gray-600);
}
.practice-columns {
  display: grid;
  align-items: start;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: var(--space-5);
}
.practice-source {
  padding: var(--space-4);
  background: var(--paper-quiet);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.practice-source summary {
  display: list-item;
  min-height: 2rem;
  cursor: pointer;
  font-weight: 700;
}
.practice-source summary svg {
  vertical-align: middle;
  margin-inline: var(--space-1);
}
.practice-source > a {
  display: inline-block;
  padding-block: var(--space-2);
  text-decoration: underline;
}
.practice-manuscript {
  margin-top: var(--space-2);
  padding: var(--space-4);
  background: var(--surface);
  border: 1px solid var(--line);
}
.practice-manuscript h3 {
  margin: 0;
  font-family: var(--font-display);
}
.practice-manuscript dl {
  margin: 0;
}
.practice-manuscript dl > div {
  border-top: 1px solid var(--line);
  padding-top: var(--space-2);
  margin-top: var(--space-3);
}
.practice-manuscript dt {
  color: var(--gray-600);
  font-size: var(--text-sm);
}
.practice-manuscript dd {
  margin: 0;
  font-size: var(--text-entry);
}
.practice-field-hint {
  color: var(--danger-ink);
  margin: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
}
.practice-submit {
  display: grid;
  justify-items: start;
  gap: var(--space-3);
  padding-block-start: var(--space-4);
}
.practice-submit .alert {
  margin: 0;
}
.practice-result {
  padding: var(--space-3);
  margin-bottom: var(--space-4);
  background: var(--success-bg);
  border: 1px solid var(--success-border);
  border-radius: var(--radius);
}
.practice-result .btn {
  margin-top: var(--space-3);
}
@media (max-width: 720px) {
  .practice-heading,
  .practice-instruction {
    align-items: flex-start;
    flex-direction: column;
  }
  .practice-progress {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .practice-lessons {
    grid-template-columns: 1fr;
  }
  .practice-lesson {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .practice-columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .practice-columns,
  .practice-instruction,
  .practice-pending {
    padding: var(--space-3);
  }
  .practice-footer {
    flex-wrap: wrap;
  }
}
</style>
