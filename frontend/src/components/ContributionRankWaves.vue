<template>
  <svg
    class="rank-waves"
    viewBox="0 0 840 86"
    preserveAspectRatio="none"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <g class="rank-weave">
      <path v-for="curve in filaments[rank]" :key="curve" :d="curve" class="filament" />
      <g v-if="rank < 3" class="rank-trails">
        <path :d="curves[6]" pathLength="100" />
        <path v-if="rank === 1" :d="curves[12]" pathLength="100" />
        <path v-if="rank === 1" :d="curves[20]" pathLength="100" />
      </g>
    </g>
  </svg>
</template>

<script>
// Interpolate the two edges of a twisted sheet; the trails follow its actual folds.
const curves = Array.from({ length: 24 }, (_, index) => {
  const t = index / 23
  return `M -20 ${78 - 24 * t}
    C 92 ${156 - 38 * t} 168 ${-48 + 34 * t} 277 ${30 + 46 * t}
    S 425 ${145 - 144 * t} 509 ${48 - 28 * t}
    S 668 ${-80 + 130 * t} 860 ${38 - 62 * t}`
})
const filaments = {
  1: curves,
  2: curves.filter((_, index) => index % 2 === 0),
  3: curves.filter((_, index) => index % 4 === 0)
}
</script>

<script setup>
defineProps({ rank: { type: Number, required: true } })
</script>

<style scoped>
.rank-waves {
  position: absolute;
  inset: 0;
  z-index: var(--z-backdrop);
  width: 100%;
  height: 100%;
  pointer-events: none;
  mask-image: linear-gradient(100deg, transparent 7%, black 36% 69%, transparent 98%);
}

.filament {
  stroke: var(--rank-metal);
  stroke-width: 0.7;
  opacity: 0.32;
}

[data-podium='1'] .filament {
  opacity: 0.65;
}

[data-podium='2'] .rank-weave {
  transform: translate(840px, 15px) scale(-1, 0.8);
}

[data-podium='3'] .rank-weave {
  transform: translateY(54px) scaleY(0.5);
}

.rank-trails {
  display: none;
}

@media (prefers-reduced-motion: no-preference) {
  [data-podium='1'] .rank-weave {
    transform-origin: center;
    animation: rank-silk-unfold 4.6s ease-in-out;
  }

  @keyframes rank-silk-unfold {
    0%,
    100% {
      transform: none;
    }
    52% {
      transform: translateY(-6%) skewX(-5deg) scaleY(0.64);
    }
  }

  .rank-trails {
    display: inline;
    stroke: var(--rank-flare);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-dasharray: 6 116;
  }

  .rank-trails path {
    animation: rank-light-travel 2.2s cubic-bezier(0.35, 0, 0.6, 1) both;
  }

  [data-podium='1'] .rank-trails path {
    animation-iteration-count: 2;
    filter: drop-shadow(0 0 2px var(--rank-metal));
  }

  .rank-trails path:nth-child(2) {
    animation-delay: 0.13s;
  }

  .rank-trails path:nth-child(3) {
    animation-delay: 0.27s;
  }

  @keyframes rank-light-travel {
    from {
      stroke-dashoffset: 8;
    }
    to {
      stroke-dashoffset: -103;
    }
  }
}

@media (max-width: 560px) {
  .rank-waves {
    mask-image: linear-gradient(95deg, transparent 4%, black 28%, transparent 80%);
    opacity: 0.65;
  }
}

@media (forced-colors: active), (prefers-contrast: more) {
  .rank-waves {
    display: none;
  }
}
</style>
