<template>
  <main class="container page">
    <div class="flex items-center justify-between mb-6">
      <div>
        <h1 class="compact-page-title">个人中心</h1>
        <p class="text-sm text-muted mt-1">管理个人资料，查看校对参与情况与当前排行</p>
        <RouterLink class="text-sm" to="/contributions">贡献排行榜与显示设置</RouterLink>
      </div>
      <button class="btn btn-secondary btn-sm" @click="loadStats" :disabled="loading">
        {{ loading ? '刷新中...' : '刷新' }}
      </button>
    </div>

    <section class="card mb-6" aria-labelledby="profile-details-title">
      <h3 id="profile-details-title" class="card-title">个人资料</h3>
      <UserAvatar :user="auth.user" class="profile-avatar" />
      <form @submit.prevent="saveProfile">
        <AppField
          ><template #label>昵称（唯一，可用于登录）</template>
          <input
            id="profile-name"
            v-model="profile.name"
            class="form-control"
            autocomplete="nickname"
            required
            :disabled="savingProfile"
          />
        </AppField>
        <p class="text-sm text-muted mb-4">
          邮箱：{{ auth.user?.email || '尚未设置' }}
          <RouterLink to="/account/security">账户安全与本机草稿</RouterLink>
        </p>
        <div v-if="profileError" class="alert alert-error mb-4" role="alert">
          {{ profileError }}
        </div>
        <div v-if="profileSuccess" class="alert alert-success mb-4" role="status">
          {{ profileSuccess }}
        </div>
        <button
          type="submit"
          class="btn btn-primary"
          :disabled="savingProfile || !profile.name.trim()"
        >
          {{ savingProfile ? '保存中...' : '保存资料' }}
        </button>
      </form>
    </section>

    <section class="card mb-6" aria-labelledby="research-notice-profile-title">
      <h3 id="research-notice-profile-title" class="card-title">研究用途</h3>
      <p class="text-sm text-muted mb-4">{{ researchBody }}</p>
      <p v-if="researchChoiceLabel">
        当前选择：{{ researchChoiceLabel }}。可以改口，旧的选择会保留。
      </p>
      <p v-else class="text-sm text-muted mb-4">
        还没有选择。第一次提交校对前需要在编辑器里选择一次。
      </p>
      <div v-if="researchError" class="alert alert-error mb-4" role="alert">
        {{ researchError }}
      </div>
      <div v-if="researchSaved" class="alert alert-success mb-4" role="status">
        {{ researchSaved }}
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="researchSaving"
          @click="reviseResearchNotice('opt_out')"
        >
          退出研究，继续校对
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="researchSaving"
          @click="reviseResearchNotice('participate')"
        >
          同意用于研究
        </button>
      </div>
    </section>

    <section class="card mb-6" aria-labelledby="onboarding-title">
      <h3 id="onboarding-title" class="card-title">新手引导</h3>
      <p class="text-sm text-muted mb-4">
        第一次进入校对编辑器时会看到分步说明。跳过或完成后不会再自动弹出。
      </p>
      <button type="button" class="btn btn-secondary" @click="replayOnboarding">
        重看新手引导
      </button>
    </section>

    <div v-if="error" class="alert alert-error mb-4" role="alert">
      <p>{{ error }}</p>
      <p v-if="stats" class="text-sm">下方保留上次成功加载的统计，可能不是最新结果。</p>
      <p v-else class="text-sm">暂时无法显示统计；这不代表你的校对记录为零。</p>
      <button class="btn btn-secondary btn-sm mt-3" :disabled="loading" @click="loadStats">
        重试统计
      </button>
    </div>
    <div v-if="loading && !stats" class="text-muted" role="status">正在加载统计…</div>

    <section class="profile-hero mb-6">
      <div>
        <div class="text-sm text-muted">账户名称</div>
        <div class="profile-name">{{ displayName }}</div>
      </div>
      <div v-if="stats" class="profile-rank">
        <span>流程匹配率排行</span>
        <strong>{{ rankLabel(stats.matchRank) }}</strong>
      </div>
      <div v-if="stats" class="profile-rank">
        <span>校对提交次数排行</span>
        <strong>{{ rankLabel(stats.proofreadRank) }}</strong>
      </div>
    </section>

    <section v-if="stats" class="profile-stats" aria-label="校对统计">
      <div class="stat-card">
        <div class="stat-value">{{ stats.projectCount }}</div>
        <div class="stat-label">参加项目数</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ stats.proofreadCount }}</div>
        <div class="stat-label">校对提交次数</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ matchLabel }}</div>
        <div class="stat-label">
          流程匹配率（{{ stats.matchedCount }}/{{ stats.workflowEvaluatedCount }} 次）
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ stats.adoptedFieldCount }}</div>
        <div class="stat-label">最终采用的字段数（不代表来源正确）</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ accuracyLabel }}</div>
        <div class="stat-label">来源字段正确率（已明确判断 {{ stats.evaluatedCount }} 字段）</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">
          {{ stats.fieldCorrectCount }} / {{ stats.fieldIncorrectCount }}
        </div>
        <div class="stat-label">已判正确／错误字段 · 未核实 {{ stats.fieldUnverifiedCount }}</div>
      </div>
    </section>
    <p v-if="stats" class="text-sm text-muted">
      全部字段均已判定的整条记录：正确 {{ stats.rowCorrectCount }}、错误
      {{ stats.rowIncorrectCount }}；其余
      {{ stats.rowUnverifiedCount }} 条未形成整条来源判断。流程匹配与采用情况不作为独立来源验证。
    </p>

    <section v-if="providers.length" class="card mt-6">
      <div class="card-title">统一身份绑定</div>
      <p class="profile-note mb-4">
        绑定后可以使用外部账号登录万语校坊。登录或绑定时会尝试补齐昵称、邮箱和头像，保留你已填写的资料。同步的邮箱仍需验证；资料服务暂时不可用不影响登录。
      </p>
      <div class="identity-list">
        <div v-for="provider in providers" :key="provider.id" class="identity-card">
          <div class="identity-heading">
            <strong>{{ provider.name }}</strong>
            <span class="identity-state" :class="{ bound: provider.bound }">{{
              provider.bound ? '已绑定' : '未绑定'
            }}</span>
          </div>
          <template v-if="!provider.bound">
            <div class="identity-fields">
              <input
                v-model.trim="credentials[provider.id].identity"
                class="form-control"
                type="text"
                :placeholder="`${provider.name}账号`"
                :aria-label="`${provider.name}账号`"
                autocomplete="username"
                :disabled="bindingProvider === provider.id"
              />
              <input
                v-model="credentials[provider.id].password"
                class="form-control"
                type="password"
                placeholder="密码"
                :aria-label="`${provider.name}密码`"
                autocomplete="current-password"
                :disabled="bindingProvider === provider.id"
              />
              <button
                class="btn btn-primary"
                :disabled="bindingProvider === provider.id || !canBind(provider.id)"
                @click="bindProvider(provider)"
              >
                {{ bindingProvider === provider.id ? '验证中...' : '验证并绑定' }}
              </button>
            </div>
            <div v-if="bindingError[provider.id]" class="alert alert-error mt-3" role="alert">
              {{ bindingError[provider.id] }}
            </div>
          </template>
        </div>
      </div>
    </section>

    <div class="card mt-6">
      <div class="card-title">排行说明</div>
      <div class="profile-note">
        一致率按已完成系统比对的校对尝试计算；仍在等待其他独立结果的提交暂不进入分母。不一致记录会永久保留并计入统计。
      </div>
    </div>
  </main>
</template>

<script setup>
import AppField from '@/components/AppField.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import { computed, inject, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import {
  bindExternalIdentity,
  currentUserId,
  listExternalProviders,
  updateProfile
} from '@/services/authService'
import { getProofreaderProfileStats } from '@/services/proofreaderStatsService'
import { RESEARCH_NOTICE_COPY } from '@/lib/researchNoticeCopy'
import { chooseResearchNotice, getResearchNotice } from '@/services/researchNoticeService'
import { formatPbError, getPbMessage } from '@/utils/pbErrors'

const auth = useAuthStore()
const route = useRoute(),
  router = useRouter()
const profile = reactive({ name: auth.user?.name || '', email: auth.user?.email || '' })
const savingProfile = ref(false)
const profileError = ref('')
const profileSuccess = ref('')

async function saveProfile() {
  if (savingProfile.value) return
  profileError.value = ''
  profileSuccess.value = ''
  if (!profile.name.trim() || Array.from(profile.name.trim()).length > 255) {
    profileError.value = '昵称不能为空且不能超过 255 个字符'
    return
  }
  savingProfile.value = true
  try {
    const record = await updateProfile({ name: profile.name.trim() })
    profile.name = record.name || ''
    profile.email = record.email || ''
    profileSuccess.value = '个人资料已保存'
  } catch (e) {
    profileError.value = formatPbError('保存个人资料失败', e)
  } finally {
    savingProfile.value = false
  }
}

const loading = ref(false)
const error = ref('')
const providers = ref([])
const credentials = reactive({})
const bindingProvider = ref('')
const bindingError = reactive({})
const stats = ref(null)
const onboardingRef = inject('proofreaderOnboarding', ref(null))
watch(
  () => route.query.guide,
  async (requested) => {
    if (!requested) return
    await nextTick()
    onboardingRef.value?.reopen()
    const { guide, ...query } = route.query
    void guide
    await router.replace({ path: route.path, query })
  },
  { immediate: true }
)
const researchBody = RESEARCH_NOTICE_COPY.body
const researchNotice = ref(null)
const researchSaving = ref(false)
const researchError = ref('')
const researchSaved = ref('')
const researchChoiceLabel = computed(() => {
  const choice = researchNotice.value?.choice
  if (choice === 'participate') return RESEARCH_NOTICE_COPY.participateLabel
  if (choice === 'opt_out') return RESEARCH_NOTICE_COPY.optOutLabel
  return ''
})

async function loadResearchNotice() {
  try {
    researchNotice.value = await getResearchNotice()
  } catch {
    researchNotice.value = null
  }
}

async function reviseResearchNotice(choice) {
  if (researchSaving.value) return
  researchSaving.value = true
  researchError.value = ''
  researchSaved.value = ''
  try {
    researchNotice.value = await chooseResearchNotice(choice)
    researchSaved.value = '研究用途选择已记下。退出后仍然可以正常领取和提交。'
  } catch (error) {
    researchError.value = getPbMessage(error, '研究用途选择没有记下，请再试一次。')
  } finally {
    researchSaving.value = false
  }
}

const displayName = computed(
  () => auth.user?.name || auth.user?.email || auth.user?.username || '校对员'
)
const accuracyLabel = computed(() =>
  stats.value?.evaluatedCount ? `${stats.value.accuracy}%` : '未核验／不可计算'
)
const matchLabel = computed(() =>
  stats.value?.workflowEvaluatedCount ? `${stats.value.matchRate}%` : '暂无流程匹配结果'
)

onMounted(async () => {
  await Promise.all([loadStats(), loadProviders(), loadResearchNotice()])
})

async function loadProviders() {
  try {
    providers.value = await listExternalProviders()
    for (const provider of providers.value) {
      credentials[provider.id] ||= { identity: '', password: '' }
      bindingError[provider.id] = ''
    }
  } catch {
    providers.value = []
  }
}

function canBind(providerId) {
  const entry = credentials[providerId]
  return Boolean(entry?.identity?.trim() && entry?.password)
}

async function bindProvider(provider) {
  if (!canBind(provider.id) || bindingProvider.value) return
  bindingProvider.value = provider.id
  bindingError[provider.id] = ''
  try {
    const entry = credentials[provider.id]
    const before = { name: auth.user?.name || '', email: auth.user?.email || '' }
    await bindExternalIdentity(provider.id, entry.identity.trim(), entry.password)
    // Refresh untouched fields without discarding an in-progress local edit.
    if (profile.name === before.name) profile.name = auth.user?.name || ''
    if (profile.email === before.email) profile.email = auth.user?.email || ''
    entry.identity = ''
    entry.password = ''
    provider.bound = true
  } catch (e) {
    bindingError[provider.id] = e?.response?.message || '绑定失败，请检查外部账号和密码'
  } finally {
    bindingProvider.value = ''
  }
}

async function loadStats() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const userId = currentUserId(auth.user)
    if (!userId) throw new Error('登录状态已失效，请重新登录')
    stats.value = await getProofreaderProfileStats(userId)
  } catch (e) {
    error.value = formatPbError('统计暂时无法加载', e)
  } finally {
    loading.value = false
  }
}

function rankLabel(rank) {
  return rank ? `第 ${rank} 名` : '暂无'
}

function replayOnboarding() {
  onboardingRef.value?.reopen()
}
</script>

<style scoped>
.profile-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 1rem;
  align-items: center;
  background: var(--surface);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 1.5rem;
}

.profile-name {
  margin-top: 0.35rem;
  font-size: 1.7rem;
  font-weight: 700;
  color: var(--gray-900);
  overflow-wrap: anywhere;
}

.profile-rank {
  min-width: 130px;
  padding: 0.85rem 1rem;
  border: 1px solid var(--gray-200);
  border-radius: var(--radius);
  background: var(--gray-50);
}

.profile-rank span {
  display: block;
  font-size: 0.82rem;
  color: var(--gray-500);
  margin-bottom: 0.25rem;
}

.profile-rank strong {
  font-size: 1.15rem;
  color: var(--primary);
}

.profile-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}

.profile-note {
  color: var(--gray-600);
  line-height: 1.7;
}

.identity-list {
  display: grid;
  gap: 1rem;
}

.identity-card {
  padding: 1rem;
  border: 1px solid var(--gray-200);
  border-radius: var(--radius);
  background: var(--gray-50);
}

.identity-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.identity-state {
  padding: 0.2rem 0.55rem;
  border-radius: var(--radius-pill);
  color: var(--gray-600);
  background: var(--gray-200);
  font-size: 0.78rem;
}

.identity-state.bound {
  color: var(--success-ink-deep);
  background: var(--success-tint);
}

.identity-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 0.75rem;
  margin-top: 1rem;
}

@media (max-width: 900px) {
  .profile-hero,
  .profile-stats {
    grid-template-columns: 1fr;
  }

  .identity-fields {
    grid-template-columns: 1fr;
  }
}
</style>
