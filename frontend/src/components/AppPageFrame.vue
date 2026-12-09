<template>
  <div class="framed-page">
    <Teleport :to="fullscreenElement || 'body'" :disabled="!fullscreenElement">
      <div
        :key="route.path"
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
            <g id="page-frame-fold" stroke="var(--frame-brass)" stroke-width=".8">
              <path v-for="fold in folds" :key="fold" :d="fold" />
            </g>
          </defs>
          <rect class="frame-rim" />
          <rect class="frame-hairline" />
          <use href="#page-frame-fold" />
          <g transform="rotate(180)" class="frame-opposite-fold">
            <use href="#page-frame-fold" />
          </g>
          <rect v-if="animateFrame" class="frame-trail" pathLength="100" />
        </svg>
      </div>
    </Teleport>
    <slot />
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { isImmersiveRoute } from '@/lib/workbenchNavigation'

const route = useRoute()
const animateFrame = computed(
  () => Boolean(route.name) && !isImmersiveRoute(route) && route.name !== 'FirstProjectPractice'
)

// A native fullscreen viewer paints above the document, including its modal layers.
const fullscreenElement = shallowRef(null)
function syncFullscreen() {
  fullscreenElement.value = document.fullscreenElement
}
onMounted(() => {
  syncFullscreen()
  document.addEventListener('fullscreenchange', syncFullscreen)
})
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen))

// The corner opens into fine strands where the top rail turns down the side.
const folds = Array.from({ length: 8 }, (_, index) => {
  const t = index / 7
  return `M 3 82 C 3 ${40 - 17 * t}, ${20 - 14 * t} 5, ${55 + 14 * t} ${5 + 6 * t}
    S 140 3, 187 3`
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

.frame-rim,
.frame-trail {
  x: 2.5px;
  y: 2.5px;
  width: calc(100% - 5px);
  height: calc(100% - 5px);
  rx: 12px;
}

.frame-rim {
  stroke: url(#page-frame-metal);
  stroke-width: 4px;
}

.frame-hairline {
  x: 6.5px;
  y: 6.5px;
  width: calc(100% - 13px);
  height: calc(100% - 13px);
  rx: 9px;
  stroke: var(--frame-brass);
  stroke-opacity: 0.55;
}

.frame-opposite-fold {
  transform-origin: center;
}

.frame-trail {
  display: none;
}

@media (prefers-reduced-motion: no-preference) {
  .frame-trail {
    display: block;
    stroke: var(--podium-gold);
    stroke-width: 2.5px;
    stroke-linecap: round;
    stroke-dasharray: 5 45;
    animation: frame-circuit 4.6s ease-in-out both;
  }

  @keyframes frame-circuit {
    0% {
      stroke-dashoffset: 0;
      opacity: 0;
    }
    12%,
    85% {
      opacity: 1;
    }
    100% {
      stroke-dashoffset: -100;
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
