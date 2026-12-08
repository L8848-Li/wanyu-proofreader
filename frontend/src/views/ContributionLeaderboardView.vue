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
          <tr v-for="(entry, index) in board.items" :key="index">
            <td class="contribution-rank">{{ entry.rank }}</td>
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
}

.contribution-rank {
  width: 4.5rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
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
    width: 2.5rem;
    padding-inline: var(--space-1);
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
