<template>
  <nav class="project-hub-tabs section-tabs" aria-label="项目视图">
    <RouterLink
      to="/projects?view=mine"
      :class="{ 'is-active': active === 'mine' }"
      :aria-current="active === 'mine' ? 'page' : undefined"
      >我的项目<span
        v-if="active === 'mine'"
        v-shared-element="'ink-directory'"
        class="section-tabs__ink"
        aria-hidden="true"
      ></span
    ></RouterLink>
    <RouterLink
      to="/projects?view=discover"
      :class="{ 'is-active': active === 'discover' }"
      :aria-current="active === 'discover' ? 'page' : undefined"
      >可加入<span
        v-if="active === 'discover'"
        v-shared-element="'ink-directory'"
        class="section-tabs__ink"
        aria-hidden="true"
      ></span
    ></RouterLink>
    <RouterLink
      v-if="auth.isPlatformAdmin || auth.hasManagedProjects"
      to="/admin"
      :class="{ 'is-active': active === 'managed' }"
      :aria-current="active === 'managed' ? 'page' : undefined"
      >项目管理<span
        v-if="active === 'managed'"
        v-shared-element="'ink-directory'"
        class="section-tabs__ink"
        aria-hidden="true"
      ></span
    ></RouterLink>
    <RouterLink to="/learn/first-project">新手校对练习</RouterLink>
  </nav>
</template>
<script setup>
import { vSharedElement } from '@/lib/sharedMotion'
import { RouterLink } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
defineProps({ active: { type: String, default: 'mine' } })
const auth = useAuthStore()
</script>
