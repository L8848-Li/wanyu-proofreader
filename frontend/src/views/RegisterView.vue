<template>
  <AuthLayout title="注册新账号">
    <form @submit.prevent="handleRegister">
      <AppField for="register-name" label="昵称（可用于登录）">
        <input
          id="register-name"
          v-model.trim="name"
          type="text"
          class="form-control"
          placeholder="请输入唯一昵称"
          autocomplete="nickname"
          maxlength="255"
          :disabled="loading"
          required
        />
      </AppField>
      <AppField for="register-email" label="邮箱">
        <input
          id="register-email"
          v-model="email"
          type="email"
          class="form-control"
          placeholder="请输入邮箱"
          required
        />
      </AppField>
      <AppField for="register-password" label="密码">
        <input
          id="register-password"
          v-model="password"
          type="password"
          class="form-control"
          placeholder="至少8位"
          required
          minlength="8"
        />
      </AppField>
      <AppField for="register-password-confirm" label="确认密码">
        <input
          id="register-password-confirm"
          v-model="passwordConfirm"
          type="password"
          class="form-control"
          placeholder="再次输入密码"
          required
        />
      </AppField>

      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <div v-if="success" class="alert alert-success" role="status">
        注册成功！正在跳转到登录页...
      </div>

      <AppButton
        type="submit"
        variant="primary"
        class="btn-block btn-lg"
        :loading="loading"
        loading-label="注册中…"
        >注册</AppButton
      >
    </form>

    <p class="text-center mt-4 text-sm text-muted">
      已有账号？
      <RouterLink :to="loginLocation">直接登录</RouterLink>
    </p>
  </AuthLayout>
</template>

<script setup>
import AppField from '@/components/AppField.vue'
import AuthLayout from '@/components/AuthLayout.vue'
import AppButton from '@/components/AppButton.vue'
import { computed, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { checkNicknameAvailable } from '@/services/authService'
import { getPbMessage } from '@/utils/pbErrors'
import { authPageLocation } from '@/lib/authRedirect'

const router = useRouter()
const route = useRoute()
const loginLocation = computed(() => authPageLocation('/login', route.query.redirect))
const auth = useAuthStore()
const name = ref('')
const email = ref('')
const password = ref('')
const passwordConfirm = ref('')
const loading = ref(false)
const error = ref('')
const success = ref(false)
let redirectTimer = null
let viewActive = true

onUnmounted(() => {
  viewActive = false
  if (redirectTimer) clearTimeout(redirectTimer)
})

async function handleRegister() {
  if (loading.value) return
  error.value = ''
  if (!name.value.trim()) {
    error.value = '昵称不能为空'
    return
  }
  if (password.value !== passwordConfirm.value) {
    error.value = '两次输入的密码不一致'
    return
  }
  loading.value = true
  try {
    const { available } = await checkNicknameAvailable(name.value)
    if (!available) {
      error.value = '昵称已被占用，请换一个昵称。'
      return
    }
    await auth.register(email.value, password.value, passwordConfirm.value, name.value)
    if (!viewActive) return
    success.value = true
    redirectTimer = setTimeout(() => router.push(loginLocation.value), 1500)
  } catch (e) {
    error.value = getPbMessage(e, '注册失败，请检查填写的信息')
  } finally {
    loading.value = false
  }
}
</script>
