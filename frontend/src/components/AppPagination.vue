<template>
  <nav class="admin-pagination" :aria-label="label">
    <button
      type="button"
      :class="buttonClass"
      :disabled="busy || page <= 1"
      @click="$emit('change', page - 1)"
    >
      上一页
    </button>
    <span aria-live="polite"
      ><slot name="position"
        >第 {{ page }}<template v-if="totalPages"> / {{ totalPages }}</template> 页</slot
      ></span
    >
    <button
      type="button"
      :class="buttonClass"
      :disabled="busy || (totalPages ? page >= totalPages : !hasNext)"
      @click="$emit('change', page + 1)"
    >
      下一页
    </button>
    <PageJump
      v-if="totalPages > 2"
      :page="page"
      :total-pages="totalPages"
      :busy="busy"
      :label="`${label}目标页码`"
      :button-class="buttonClass"
      @change="$emit('change', $event)"
    />
  </nav>
</template>
<script setup>
import PageJump from './PageJump.vue'
defineProps({
  page: { type: Number, required: true },
  totalPages: { type: Number, default: 0 },
  hasNext: Boolean,
  busy: Boolean,
  label: { type: String, default: '列表分页' },
  buttonClass: { type: String, default: 'btn btn-secondary' }
})
defineEmits(['change'])
</script>
