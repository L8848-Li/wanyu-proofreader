<template>
  <div class="framed-page">
    <Teleport :to="fullscreenElement || 'body'" :disabled="!fullscreenElement">
      <div
        :key="route.path"
        ref="frame"
        class="page-frame"
        :class="{ 'page-frame--fullscreen': fullscreenElement }"
        aria-hidden="true"
      >
        <svg class="frame-rails" width="100%" height="100%" fill="none" focusable="false">
          <defs>
            <linearGradient id="page-frame-metal" x2="100%" y2="68%">
              <stop stop-color="var(--podium-green)" />
              <stop offset=".28" stop-color="var(--frame-brass)" />
              <stop offset=".45" stop-color="var(--podium-gold)" />
              <stop offset=".62" stop-color="var(--frame-brass)" />
              <stop offset="1" stop-color="var(--podium-green)" />
            </linearGradient>
          </defs>
          <rect class="frame-rim" />
          <g class="frame-braid">
            <path v-for="(curve, index) in curves" :key="index" :d="curve" />
          </g>
          <g v-if="animateFrame && curves.length" class="frame-trail">
            <path :d="curves[0]" pathLength="100" class="trail-gold" />
            <path :d="curves[0]" pathLength="100" class="trail-tip trail-tip--gold" />
            <g class="trail-return">
              <path :d="curves[curves.length - 1]" pathLength="100" class="trail-jade" />
              <path :d="curves[curves.length - 1]" pathLength="100" class="trail-tip" />
            </g>
          </g>
        </svg>
      </div>
    </Teleport>
    <slot />
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { pageFrameCurves } from '@/lib/pageFrameCurves'
import { isImmersiveRoute } from '@/lib/workbenchNavigation'

const route = useRoute()
const fullscreenElement = shallowRef(null)
const skipFrameTrail = shallowRef(false)
const animateFrame = computed(
  () =>
    !skipFrameTrail.value &&
    Boolean(route.name) &&
    !isImmersiveRoute(route) &&
    route.name !== 'FirstProjectPractice'
)
watch(
  () => route.path,
  () => {
    skipFrameTrail.value = Boolean(fullscreenElement.value)
  }
)

// A native fullscreen viewer paints above the document, including its modal layers.
function syncFullscreen() {
  fullscreenElement.value = document.fullscreenElement
  // Moving the SVG can restart its CSS animation. Suppress it until the next route entry.
  if (fullscreenElement.value) skipFrameTrail.value = true
}
onMounted(() => {
  syncFullscreen()
  document.addEventListener('fullscreenchange', syncFullscreen)
})
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen))

const frame = shallowRef(null)
const size = shallowRef({ width: 0, height: 0 })
watch(frame, (element, _, onCleanup) => {
  if (!element) return
  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    size.value = { width, height }
  })
  observer.observe(element)
  onCleanup(() => observer.disconnect())
})
const curves = computed(() => {
  const { width, height } = size.value
  return pageFrameCurves(width, height, width <= 560 || isImmersiveRoute(route))
})
</script>

<style scoped>
.framed-page {
  position: relative;
  display: flow-root;
  min-width: 0;
  min-height: 100svh;
}

.app-shell .framed-page {
  min-height: calc(100svh - var(--shell-header));
}

.app-shell--immersive .framed-page {
  min-height: 0;
}

.app-shell--immersive .page-frame {
  inset: 0;
}

.page-frame {
  --frame-brass: #a78245;
  --frame-amber: #d39a43;
  --frame-jade: #52af98;
  --frame-glint: #fff2cd;
  position: absolute;
  inset: var(--space-2);
  z-index: var(--z-page-frame);
  border-radius: var(--radius-panel);
  pointer-events: none;
}

.page-frame.page-frame--fullscreen {
  position: fixed;
  inset: 0;
}

.frame-rails {
  display: block;
}

.frame-rim {
  x: 1px;
  y: 1px;
  width: calc(100% - 2px);
  height: calc(100% - 2px);
  rx: 12px;
  stroke: url(#page-frame-metal);
  stroke-width: 1.5px;
}

.frame-braid {
  stroke: url(#page-frame-metal);
  stroke-width: 0.85px;
}

.frame-trail {
  display: none;
}

@media (prefers-reduced-motion: no-preference) {
  .frame-trail path {
    animation: frame-circuit 4.6s ease-in-out both;
  }

  .frame-trail {
    --trail-start: 0px;
    display: block;
    stroke-linecap: round;
  }

  .trail-tip--gold {
    --trail-start: -3.75px;
  }

  .trail-return path {
    --trail-start: -45px;
    animation-direction: reverse;
  }

  .trail-gold,
  .trail-jade {
    stroke: var(--frame-amber);
    stroke-width: 2.7px;
    stroke-dasharray: 5 95;
  }

  .trail-jade {
    stroke: var(--frame-jade);
    stroke-dasharray: 3 97;
  }

  .trail-tip {
    stroke: var(--frame-glint);
    stroke-width: 1.4px;
    stroke-dasharray: 1.25 98.75;
  }

  @keyframes frame-circuit {
    0% {
      stroke-dashoffset: var(--trail-start);
      opacity: 0;
    }
    10%,
    88% {
      opacity: 1;
    }
    100% {
      stroke-dashoffset: calc(var(--trail-start) - 100px);
      opacity: 0;
    }
  }
}

@media (max-width: 560px) {
  .page-frame {
    inset-inline: var(--space-1);
  }
}

@media (forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce) {
  .page-frame {
    border: 1px solid var(--line);
  }

  .frame-rails {
    display: none;
  }
}
</style>
