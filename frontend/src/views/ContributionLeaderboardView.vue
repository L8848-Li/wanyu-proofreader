<template>
  <main class="container page contribution-page">
    <header class="mb-6">
      <h1 class="compact-page-title">贡献排行榜</h1>
      <p class="text-sm text-muted mt-1">
        汇总正式项目的校对贡献。按校对总词条数排名，词条数相同时按被采纳次数排名。
      </p>
    </header>

    <AppStatusPanel
      v-if="accessLost"
      state="error"
      message="登录状态已变化，请重新打开贡献排行榜。"
    />
    <section v-if="!accessLost" class="card mb-6" aria-labelledby="contribution-visibility-title">
      <div class="visibility-controls">
        <div>
          <h2 id="contribution-visibility-title" class="card-title">我的显示方式</h2>
          <p id="contribution-visibility-note" class="text-sm text-muted">
            默认匿名。选择公开后，已登录的用户可在榜单上看到你的昵称。
          </p>
        </div>
        <form v-if="visibility" class="visibility-form" @submit.prevent="saveVisibility">
          <label for="contribution-visibility" class="sr-only">榜单显示方式</label>
          <select
            id="contribution-visibility"
            v-model="selectedVisibility"
            class="form-control"
            aria-describedby="contribution-visibility-note"
            :disabled="savingVisibility"
          >
            <option value="anonymous">匿名显示</option>
            <option value="public">公开昵称</option>
          </select>
          <AppButton
            type="submit"
            :disabled="selectedVisibility === visibility"
            :loading="savingVisibility"
            loading-label="保存中"
          >
            保存
          </AppButton>
        </form>
      </div>
      <AppStatusPanel
        v-if="visibilityLoadError"
        class="mt-3"
        state="error"
        :message="visibilityLoadError"
        retry-label="重试"
        @retry="loadVisibility"
      />
      <AppStatusPanel
        v-else-if="loadingVisibility"
        class="mt-3"
        state="pending"
        message="正在读取显示方式…"
      />
      <p v-if="visibilitySaveError" class="alert alert-error mt-3" role="alert">
        {{ visibilitySaveError }}
      </p>
      <p
        v-else-if="savedVisibility && selectedVisibility === visibility"
        class="text-sm mt-3"
        role="status"
      >
        已保存显示方式。
      </p>
    </section>

    <section v-if="!accessLost" aria-label="校对贡献">
      <AppStatusPanel
        v-if="boardError"
        class="mb-4"
        state="error"
        title="排行榜暂时无法加载"
        retry-label="重试榜单"
        @retry="loadPage(requestedPage)"
      >
        <p>{{ boardError }}</p>
        <p v-if="board" class="text-sm">下方为上次加载的榜单。</p>
      </AppStatusPanel>
      <AppStatusPanel v-if="loadingBoard && !board" state="pending" message="正在加载贡献排行榜…" />
      <template v-if="board">
        <p v-if="loadingBoard" class="sr-only" role="status">正在更新排行榜…</p>
        <AppDataTable
          v-if="board.items.length"
          class="card contribution-table"
          label="贡献排行"
          :aria-busy="loadingBoard || undefined"
        >
          <template #head>
            <tr>
              <th scope="col" class="contribution-rank">排名</th>
              <th scope="col">校对员</th>
              <th scope="col" class="contribution-number">校对总<wbr />词条数</th>
              <th scope="col" class="contribution-number">被采纳<wbr />次数</th>
            </tr>
          </template>
          <tr
            v-for="(entry, index) in board.items"
            :key="index"
            :data-podium="entry.rank <= 3 ? entry.rank : undefined"
          >
            <td class="contribution-rank">
              <template v-if="entry.rank <= 3">
                <ContributionRankWaves :rank="entry.rank" />
                <span class="podium-numeral">{{ String(entry.rank).padStart(2, '0') }}</span>
              </template>
              <span v-else-if="entry.rank <= 10" class="rank-ink">{{ entry.rank }}</span>
              <template v-else>{{ entry.rank }}</template>
            </td>
            <th scope="row" class="contribution-name">
              {{
                (entry.isMe && visibility === 'anonymous' ? '' : entry.displayName) || '匿名校对员'
              }}
              <span v-if="entry.isMe" class="text-sm text-muted">（你）</span>
            </th>
            <td class="contribution-number">{{ counts.format(entry.proofreadEntryCount) }}</td>
            <td class="contribution-number">{{ counts.format(entry.adoptedCount) }}</td>
          </tr>
        </AppDataTable>
        <AppStatusPanel
          v-else
          state="empty"
          reason="none"
          :message="
            board.page === 1 ? '已有正式校对提交后，校对员会出现在榜单上。' : '这一页暂无贡献记录。'
          "
        />
        <AppPagination
          v-if="board.page > 1 || board.hasNext"
          :page="board.page"
          :has-next="board.hasNext"
          :busy="loadingBoard"
          label="贡献榜分页"
          @change="loadPage"
        />
      </template>
      <p class="text-sm text-muted mt-4">
        同一人多次提交同一词条计为一条。系统一致通过，或仲裁与复核时至少一个字段被最终采纳，均按词条计一次。
      </p>
    </section>
  </main>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import AppButton from '@/components/AppButton.vue'
import ContributionRankWaves from '@/components/ContributionRankWaves.vue'
import AppDataTable from '@/components/AppDataTable.vue'
import AppPagination from '@/components/AppPagination.vue'
import AppStatusPanel from '@/components/AppStatusPanel.vue'
import { useAsyncResource } from '@/composables/useAsyncResource'
import { useProtectedPageScope } from '@/composables/useProtectedPageScope'
import {
  getContributionLeaderboard,
  getContributionVisibility,
  updateContributionVisibility
} from '@/services/contributionLeaderboardService'
import { getPbMessage } from '@/utils/pbErrors'

const counts = new Intl.NumberFormat('zh-CN')
const requestedPage = ref(1)
const {
  data: board,
  pending: loadingBoard,
  error: boardError,
  cancel: cancelBoard,
  reload: reloadBoard
} = useAsyncResource(({ signal }, page) => getContributionLeaderboard(page, signal), {
  formatError: (error) => getPbMessage(error, '请稍后重试。')
})
const {
  pending: loadingVisibility,
  error: visibilityLoadError,
  cancel: cancelVisibility,
  reload: reloadVisibility
} = useAsyncResource(({ signal }) => getContributionVisibility(signal), {
  formatError: (error) => getPbMessage(error, '显示方式暂时无法加载。')
})
const visibility = ref('')
const selectedVisibility = ref('')
const savingVisibility = ref(false)
const savedVisibility = ref(false)
const visibilitySaveError = ref('')
const scope = useProtectedPageScope(() => {
  cancelBoard()
  cancelVisibility()
  board.value = null
  visibility.value = selectedVisibility.value = ''
  savingVisibility.value = savedVisibility.value = false
  visibilitySaveError.value = ''
})
const { accessLost } = scope

async function loadPage(page) {
  if (accessLost.value) return
  requestedPage.value = page
  const result = await reloadBoard(page)
  if (result.error) scope.invalidate(result.error)
}

async function loadVisibility() {
  if (accessLost.value) return
  const result = await reloadVisibility()
  if (result.ok && !accessLost.value)
    visibility.value = selectedVisibility.value = result.data.visibility
  else if (result.error) scope.invalidate(result.error)
}

async function saveVisibility() {
  if (accessLost.value || savingVisibility.value || selectedVisibility.value === visibility.value)
    return
  const request = scope.capture()
  savingVisibility.value = true
  savedVisibility.value = false
  visibilitySaveError.value = ''
  try {
    const result = await updateContributionVisibility(selectedVisibility.value, request.signal)
    if (!request.isCurrent()) return
    visibility.value = selectedVisibility.value = result.visibility
    savedVisibility.value = true
    void loadPage(requestedPage.value)
  } catch (error) {
    if (request.isCurrent() && !scope.invalidate(error, request)) {
      visibilitySaveError.value = getPbMessage(error, '保存显示方式失败，请重试。')
    }
  } finally {
    if (request.isCurrent()) savingVisibility.value = false
    request.finish()
  }
}

onMounted(() => {
  void loadPage(1)
  void loadVisibility()
})
</script>

<style scoped>
.container.contribution-page {
  padding-block: var(--space-6);
}

.visibility-controls,
.visibility-form {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.visibility-controls {
  justify-content: space-between;
  flex-wrap: wrap;
}

.visibility-form .form-control {
  width: auto;
}

.contribution-table {
  padding: var(--space-2);
  color: var(--gray-900);
}

.contribution-rank {
  width: 5.75rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

/* The dark champion banner keeps its inks in both page themes. */
[data-podium='1'] {
  --rank-ground: var(--podium-green);
  --rank-wash: #1f5648;
  --rank-metal: var(--podium-gold);
  --rank-type: #fff6dc;
  --rank-flare: #fff0bb;
  --rank-size: 2.9rem;
}

[data-podium='2'] {
  --rank-ground: var(--info-bg);
  --rank-wash: color-mix(in srgb, var(--info-border) 58%, var(--info-bg));
  --rank-metal: var(--info-ink);
  --rank-type: var(--info-ink-deep);
  --rank-flare: var(--info-ink);
  --rank-size: 2.25rem;
}

[data-podium='3'] {
  --rank-ground: var(--warn-hot-bg);
  --rank-wash: color-mix(in srgb, var(--warn-hot-border) 48%, var(--warn-hot-bg));
  --rank-metal: var(--warn-hot-ink);
  --rank-type: var(--warn-hot-ink-deep);
  --rank-size: 1.95rem;
}

[data-podium] {
  position: relative;
  isolation: isolate;
  background: linear-gradient(
    105deg,
    var(--rank-ground) 18%,
    var(--rank-wash) 62%,
    var(--rank-ground)
  );
}

[data-podium] > :is(th, td) {
  background: transparent;
  color: var(--rank-type);
  border-bottom: 2px solid var(--surface);
}

[data-podium] > .contribution-rank {
  box-shadow: inset 3px 0 var(--rank-metal);
}

.podium-numeral {
  display: inline-block;
  font: italic 700 var(--rank-size) / 1 var(--font-display);
  letter-spacing: -0.07em;
  color: var(--rank-metal);
}

[data-podium='1'] .contribution-name {
  font-size: var(--text-lg);
}

[data-podium] .contribution-name .text-muted {
  color: inherit;
  font-weight: 400;
}

.rank-ink {
  color: var(--primary);
  font-weight: 700;
}

@media (forced-colors: active) {
  .podium-numeral {
    color: CanvasText;
  }
}

.contribution-number {
  width: 8rem;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.contribution-name {
  background: transparent;
  color: var(--gray-900);
  font-size: inherit;
  overflow-wrap: anywhere;
  text-transform: none;
  letter-spacing: normal;
}

@media (max-width: 560px) {
  .contribution-table :deep(table) {
    table-layout: fixed;
  }

  .contribution-table th,
  .contribution-table td {
    padding-inline: var(--space-2);
    overflow-wrap: anywhere;
  }

  .contribution-table .contribution-rank {
    width: 3.25rem;
    padding-inline: var(--space-1);
  }

  .podium-numeral {
    font-size: calc(var(--rank-size) * 0.78);
  }

  .contribution-number {
    width: 25%;
  }

  .contribution-table th.contribution-number {
    overflow-wrap: normal;
    word-break: keep-all;
  }
}
</style>
