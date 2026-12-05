<template>
  <span class="page-jump">
    <input
      class="form-control"
      type="text"
      inputmode="numeric"
      :aria-label="label"
      :value="draft ?? page"
      :disabled="busy"
      @input="draft = $event.target.value"
      @keydown.enter.prevent="jump"
    />
    <button type="button" :class="buttonClass" :disabled="busy" @click="jump">跳转</button>
  </span>
</template>

<script setup>
import { ref, watch } from 'vue'
const props = defineProps({
  page: { type: Number, required: true },
  totalPages: { type: Number, required: true },
  busy: Boolean,
  label: { type: String, required: true },
  buttonClass: { type: String, default: 'btn btn-secondary' }
})
const emit = defineEmits(['change'])
const draft = ref(null)
watch([() => props.page, () => props.totalPages], () => {
  draft.value = null
})
function jump() {
  if (props.busy) return
  const text = String(draft.value ?? '').trim()
  draft.value = null
  if (!/^-?\d+$/.test(text) || props.totalPages < 1) return
  const target = Math.min(props.totalPages, Math.max(1, Number(text)))
  if (target !== props.page) emit('change', target)
}
</script>

<style scoped>
.page-jump {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}
.page-jump .form-control {
  width: 4.5rem;
}
</style>
