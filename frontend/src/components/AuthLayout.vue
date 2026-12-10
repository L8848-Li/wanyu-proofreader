<template>
  <main class="auth-container">
    <div class="auth-card">
      <div ref="cover" class="auth-identity" @pointermove="tilt" @pointerleave="rest">
        <picture class="auth-art" aria-hidden="true">
          <source media="(max-width: 700px)" srcset="@/assets/river-bridge-banner.webp" />
          <img src="@/assets/river-bridge-print.webp" alt="" width="960" height="1200" />
        </picture>
        <div class="auth-motes" aria-hidden="true"><i v-for="n in 5" :key="n"></i></div>
        <div class="auth-wordmark">
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <div>
            <strong>万语校坊</strong>
            <p>线上方言校对工坊</p>
          </div>
        </div>
      </div>
      <section class="auth-content" :aria-labelledby="titleId">
        <h1 :id="titleId">{{ title }}</h1>
        <p v-if="description" class="auth-description">{{ description }}</p>
        <slot />
      </section>
    </div>
  </main>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'

const cover = ref(null)
let frame = 0
function rest() {
  cancelAnimationFrame(frame)
  cover.value?.style.removeProperty('--folio-x')
  cover.value?.style.removeProperty('--folio-y')
}
function tilt({ clientX, clientY, pointerType }) {
  if (
    pointerType !== 'mouse' ||
    !matchMedia('(min-width: 701px) and (hover: hover) and (prefers-reduced-motion: no-preference)')
      .matches
  )
    return
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const el = cover.value
    if (!el) return
    const box = el.getBoundingClientRect()
    el.style.setProperty('--folio-x', String((clientX - box.left) / box.width - 0.5))
    el.style.setProperty('--folio-y', String((clientY - box.top) / box.height - 0.5))
  })
}
onBeforeUnmount(rest)

defineProps({
  title: { type: String, required: true },
  titleId: { type: String, default: 'auth-title' },
  description: { type: String, default: '' }
})
</script>

<style scoped>
.auth-container {
  display: grid;
  min-height: 100vh;
  min-height: 100svh;
  place-items: center;
  padding: clamp(1rem, 4vw, 4rem);
}
.auth-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.93fr);
  width: min(100%, 960px);
  padding: var(--space-2);
  border: 1px solid var(--glass-edge);
  border-radius: var(--radius-auth);
  background: var(--glass-face);
  box-shadow: var(--shadow-lg);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
}
.auth-identity {
  --folio-x: 0;
  --folio-y: 0;
  position: relative;
  min-height: 520px;
  padding: clamp(1.5rem, 3vw, 2.75rem);
  border-radius: var(--radius-card);
  isolation: isolate;
  overflow: hidden;
  background: var(--canvas-indigo);
}
.auth-art {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.auth-art img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.auth-art::after {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--cover-shade);
}
.auth-identity .auth-wordmark {
  position: relative;
}

.auth-motes {
  display: none;
  pointer-events: none;
  position: absolute;
  inset: 22% 8% 6%;
}
.auth-motes i {
  position: absolute;
  width: 3px;
  height: 3px;
  border-radius: var(--radius-circle);
  background: var(--podium-gold);
  box-shadow: 0 0 5px var(--accent-glow);
  left: 21%;
  top: 44%;
  animation: folio-dust 3.4s ease-in-out both;
}
.auth-motes i:nth-child(2) {
  left: 62%;
  top: 70%;
  animation-delay: 180ms;
}
.auth-motes i:nth-child(3) {
  left: 74%;
  top: 26%;
  animation-delay: 320ms;
}
.auth-motes i:nth-child(4) {
  left: 36%;
  top: 82%;
  animation-delay: 90ms;
}
.auth-motes i:nth-child(5) {
  left: 83%;
  top: 52%;
  animation-delay: 450ms;
}
@keyframes folio-dust {
  0% {
    opacity: 0;
    translate: 0 6px;
  }
  32% {
    opacity: 0.9;
  }
  100% {
    opacity: 0;
    translate: 5px -12px;
  }
}
@media (min-width: 701px) and (prefers-reduced-motion: no-preference) and (forced-colors: none) and (prefers-contrast: no-preference) and (prefers-reduced-transparency: no-preference) {
  .auth-motes {
    display: block;
  }
}
@media (min-width: 701px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .auth-art {
    inset: -3%;
    transform: perspective(800px) rotateX(calc(var(--folio-y, 0) * -2deg))
      rotateY(calc(var(--folio-x, 0) * 3deg))
      translate(calc(var(--folio-x, 0) * -10px), calc(var(--folio-y, 0) * -8px));
    transition: transform var(--motion-slow) var(--ease-out);
  }
}
@media (prefers-reduced-motion: reduce) {
  .auth-art {
    transform: none;
    transition: none;
  }
}
/* A notched cloth bookmark hangs from the illustrated cover. */
.auth-identity::after {
  content: '';
  position: absolute;
  inset-block-start: 0;
  inset-inline-end: 17%;
  width: 14px;
  height: clamp(24px, 4vw, 40px);
  background:
    linear-gradient(to right, transparent 2px, var(--glass-edge) 2px 3px, transparent 3px),
    linear-gradient(to bottom, var(--ink-glow-hover), transparent 35%), var(--accent);
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 84%, 0 100%);
  pointer-events: none;
}
@media (forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce) {
  .auth-identity::after {
    content: none;
  }
}
.auth-wordmark {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  color: var(--ink);
}
.auth-wordmark img {
  flex: 0 0 auto;
}
.auth-wordmark strong {
  font: 700 1.85rem / 1.15 var(--font-display);
  letter-spacing: 0.08em;
}
.auth-wordmark p {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  letter-spacing: 0.12em;
}
.auth-content {
  align-self: center;
  min-width: 0;
  padding: clamp(1.5rem, 4vw, 3.4rem);
}
.auth-content h1 {
  margin-bottom: var(--space-5);
  font-size: var(--text-2xl);
  font-weight: 650;
  line-height: 1.35;
}
.auth-description {
  margin: calc(-1 * var(--space-3)) 0 var(--space-5);
  color: var(--ink-muted);
  line-height: 1.65;
}
.auth-content :deep(.form-control),
.auth-content :deep(.btn-block) {
  min-height: var(--control-height-touch);
}
.auth-content :deep(.btn-block) {
  margin-top: var(--space-2);
}
@media (max-width: 700px) {
  .auth-card {
    max-width: 440px;
    grid-template-columns: minmax(0, 1fr);
  }
  .auth-identity {
    display: flex;
    align-items: center;
    min-height: 108px;
    padding: var(--space-5);
  }
  .auth-art::after {
    background:
      linear-gradient(
        90deg,
        var(--surface-raised) 4rem,
        color-mix(in srgb, var(--surface-raised) 93%, transparent) 12.5rem,
        transparent min(95%, 17.5rem)
      ),
      var(--cover-shade);
  }
  .auth-content {
    padding: var(--space-5) clamp(0.75rem, 4vw, 1.75rem);
  }
}
@media (forced-colors: active) {
  .auth-art {
    display: none;
  }
}
</style>
