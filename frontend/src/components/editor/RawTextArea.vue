<template>
  <textarea :ref="setElement" v-model="displayValue" @input.capture="rememberInput"></textarea>
</template>

<script setup>
import { computed } from 'vue'
import { createTextareaInputModel, textareaValue } from '@/lib/textareaEdit'

defineProps({ setElement: Function })
const raw = defineModel({ default: '' })
const readInput = createTextareaInputModel()
let inputEvent
function rememberInput(event) {
  inputEvent = event
}
const displayValue = computed({
  get: () => textareaValue(raw.value),
  set: (next) => {
    raw.value = readInput(raw.value, next, inputEvent)
  }
})
</script>
