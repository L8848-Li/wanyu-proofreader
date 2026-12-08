<template>
  <main class="auth-container">
    <div class="auth-card">
      <div class="auth-identity">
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
  position: relative;
  min-height: 520px;
  padding: clamp(1.5rem, 3vw, 2.75rem);
  border-radius: var(--radius-card);
  background:
    var(--glass-reeds) right / 13% 100% no-repeat,
    var(--folio-shade),
    var(--canvas-jade) var(--folio-art) center / cover no-repeat;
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
    background-image:
      var(--glass-reeds), linear-gradient(90deg, var(--canvas-jade) 28%, transparent 90%),
      var(--folio-shade), var(--folio-art);
    background-size:
      13% 100%,
      cover,
      cover,
      cover;
    background-position:
      right,
      center,
      center,
      center 56%;
  }
  .auth-content {
    padding: var(--space-5) clamp(0.75rem, 4vw, 1.75rem);
  }
}
@media (forced-colors: active) {
  .auth-identity {
    background-image: none;
  }
}
</style>
