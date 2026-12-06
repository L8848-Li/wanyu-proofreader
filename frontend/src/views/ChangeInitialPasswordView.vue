<template>
  <AuthLayout
    title="首次登录，请修改密码"
    description="初始密码只用于本次登录。设置自己的密码后才能领取或提交校对任务。"
  >
    <form @submit.prevent="submit">
      <AppField label="当前初始密码">
        <input
          v-model="form.currentPassword"
          type="password"
          class="form-control"
          autocomplete="current-password"
          required
        />
      </AppField>
      <AppField label="新密码">
        <input
          v-model="form.newPassword"
          type="password"
          class="form-control"
          autocomplete="new-password"
          minlength="10"
          maxlength="71"
          required
        />
        <small class="text-muted"
          >10–71 个字符，UTF-8 编码不超过 72 字节。请勿继续使用初始密码。</small
        >
      </AppField>
      <AppField label="确认新密码">
        <input
          v-model="form.newPasswordConfirm"
          type="password"
          class="form-control"
          autocomplete="new-password"
          minlength="10"
          maxlength="71"
          required
        />
      </AppField>
      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <AppButton
        type="submit"
        variant="primary"
        class="btn-block btn-lg"
        :disabled="!canSubmit"
        :loading="saving"
        loading-label="正在更新…"
        >更新密码并重新登录</AppButton
      >
    </form>
  </AuthLayout>
</template>

<script setup>
import AppField from '@/components/AppField.vue'
import AuthLayout from '@/components/AuthLayout.vue'
import AppButton from '@/components/AppButton.vue'
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { changeInitialPassword } from '@/services/authService'
import { useAuthStore } from '@/stores/auth'
import { getPbMessage } from '@/utils/pbErrors'

const router = useRouter()
const auth = useAuthStore()
const saving = ref(false)
const error = ref('')
const form = reactive({ currentPassword: '', newPassword: '', newPasswordConfirm: '' })
const canSubmit = computed(
  () =>
    form.currentPassword &&
    form.newPassword.length >= 10 &&
    form.newPassword === form.newPasswordConfirm
)

async function submit() {
  if (!canSubmit.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    await changeInitialPassword(form)
    auth.logout()
    await router.replace({ path: '/login', query: { passwordChanged: '1' } })
  } catch (e) {
    error.value = getPbMessage(e, '密码更新失败，请检查当前密码后重试。')
  } finally {
    saving.value = false
  }
}
</script>
