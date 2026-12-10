<template>
  <svg
    width="100%"
    height="100%"
    class="position-overlay"
    :class="{ 'position-overlay--drawing': mode === 'draw' || mode === 'line' }"
    @pointerdown="start($event)"
    @pointermove="move"
    @pointerup="finish"
    @pointercancel="cancel"
    @lostpointercapture="cancel"
  >
    <foreignObject
      v-for="(candidate, index) in candidates"
      v-show="!mode"
      :key="index"
      v-bind="boxAttributes(candidate)"
    >
      <button
        class="position-candidate"
        type="button"
        :aria-label="`选择候选 ${index + 1}`"
        @pointerdown.stop
        @click.stop="emit('select', candidate)"
      >
        <span aria-hidden="true">{{ index + 1 }}</span>
      </button>
    </foreignObject>
    <foreignObject
      v-if="mode && displayed"
      ref="boundary"
      class="position-boundary"
      v-bind="boxAttributes(displayed)"
    >
      <div class="position-selection">
        <span
          v-for="side in ['top', 'right', 'bottom', 'left']"
          v-show="mode === 'adjust'"
          :key="side"
          class="position-handle"
          :class="`position-handle--${side}`"
          @pointerdown.stop="start($event, side)"
        />
      </div>
    </foreignObject>
  </svg>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import {
  boundsRect,
  displayPoint,
  sourcePoint,
  resizeDisplayRect
} from '@/lib/sourcePositionGeometry'

const props = defineProps({
  candidates: { type: Array, default: () => [] },
  rect: { type: Object, default: null },
  rotation: { type: Number, default: 0 },
  mode: { type: String, default: '' }
})
const emit = defineEmits(['select', 'change'])
const drag = ref(null)
const transient = ref(null)
const boundary = ref(null)
watch(
  () => Boolean(props.mode),
  async (editing) => {
    if (!editing || !props.rect) return
    await nextTick()
    requestAnimationFrame(() => {
      const box = boundary.value?.getBoundingClientRect()
      const scroll = boundary.value?.closest('.pdf-scroll')
      if (!scroll || !box?.height) return
      const viewport = scroll.getBoundingClientRect()
      scroll.scrollTop += box.top + box.height / 2 - viewport.top - viewport.height / 2
      scroll.scrollLeft += box.left + box.width / 2 - viewport.left - viewport.width / 2
    })
  },
  { immediate: true }
)

const displayed = computed(() => transient.value || props.rect)

function boxAttributes(rect) {
  const { x, y, width, height } = boundsRect(rect, (point) => displayPoint(point, props.rotation))
  return {
    x: x * 100 + '%',
    y: y * 100 + '%',
    width: width * 100 + '%',
    height: height * 100 + '%'
  }
}

function pointAt(event, layer) {
  const bounds = layer.getBoundingClientRect()
  const clamp = (value) => Math.max(0, Math.min(1, value))
  return {
    x: clamp((event.clientX - bounds.left) / bounds.width),
    y: clamp((event.clientY - bounds.top) / bounds.height)
  }
}

function start(event, side) {
  if (event.button !== 0 || drag.value || (!side && !['draw', 'line'].includes(props.mode))) return
  event.stopPropagation()
  event.preventDefault()
  const layer = event.currentTarget.closest('.position-overlay')
  const point = pointAt(event, layer)
  if (props.mode === 'line') {
    const { y } = sourcePoint(point, props.rotation)
    const rect = props.rect
    if (!rect || (y >= rect.y && y <= rect.y + rect.height)) return
    const top = Math.min(y, rect.y)
    emit('change', { ...rect, y: top, height: Math.max(rect.y + rect.height, y) - top })
    return
  }
  layer.setPointerCapture(event.pointerId)
  drag.value = { id: event.pointerId, point, side, rotation: props.rotation }
}

function move(event) {
  const state = drag.value
  if (state?.id !== event.pointerId) return
  event.stopPropagation()
  const point = pointAt(event, event.currentTarget)
  transient.value = resizeDisplayRect(props.rect, state.side, state.point, point, state.rotation)
}

function finish(event) {
  if (drag.value?.id !== event.pointerId) return
  move(event)
  if (transient.value && transient.value.width > 0.001 && transient.value.height > 0.001)
    emit('change', transient.value)
  cancel()
}

function cancel() {
  drag.value = null
  transient.value = null
}
</script>

<style scoped>
.position-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.position-overlay--drawing {
  pointer-events: auto;
  touch-action: none;
  cursor: crosshair;
}
.position-boundary {
  overflow: visible;
}
.position-selection,
.position-candidate {
  position: relative;
  width: 100%;
  height: 100%;
  display: block;
  box-sizing: border-box;
  border: 2px solid var(--document-mark);
  background: transparent;
  outline: 1px solid var(--document-paper);
}
.position-candidate {
  border-style: dashed;
  pointer-events: auto;
  cursor: pointer;
  padding: 0;
}
.position-candidate span {
  position: absolute;
  top: 0;
  right: 0;
  display: grid;
  place-items: center;
  min-width: 1.5em;
  padding-inline: 0.2em;
  border-end-start-radius: var(--radius-sm);
  background: var(--document-mark);
  color: var(--document-paper);
  font-size: var(--text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}
.position-candidate:is(:hover, :focus-visible) {
  border-style: solid;
  background: color-mix(in srgb, var(--document-mark) 6%, transparent);
}
.position-candidate:focus-visible {
  outline: 2px solid var(--document-paper);
  outline-offset: -4px;
  box-shadow: inset 0 0 0 4px var(--document-mark);
}
.position-handle {
  position: absolute;
  touch-action: none;
  pointer-events: auto;
}
.position-handle::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(1.4rem, 70%);
  height: 6px;
  border: 1px solid var(--document-paper);
  border-radius: var(--radius-pill);
  background: var(--document-mark);
}
.position-handle--right::after,
.position-handle--left::after {
  width: 6px;
  height: min(1.4rem, 70%);
}
.position-handle--top,
.position-handle--bottom {
  left: 0;
  right: 0;
  height: 12px;
  cursor: ns-resize;
}
.position-handle--top {
  top: -7px;
}
.position-handle--bottom {
  bottom: -7px;
}
.position-handle--right,
.position-handle--left {
  top: 0;
  bottom: 0;
  width: 12px;
  cursor: ew-resize;
}
.position-handle--right {
  right: -7px;
}
.position-handle--left {
  left: -7px;
}
</style>
