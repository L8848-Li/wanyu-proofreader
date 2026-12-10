<template>
  <svg
    class="app-icon"
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="paths[name] || paths.project" />
  </svg>
</template>
<script setup>
defineProps({ name: { type: String, default: 'project' } })
const frameCorners =
  'M8 3.5H5.5a2 2 0 0 0-2 2V8m12.5-4.5h2.5a2 2 0 0 1 2 2V8M3.5 16v2.5a2 2 0 0 0 2 2H8m8 0h2.5a2 2 0 0 0 2-2V16'
const zoomLens = 'M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15 15l5.5 5.5M7.5 10h5'
const paths = {
  keyboard:
    'M3 5h18v14H3V5Zm3 3h.01M10 8h.01M14 8h.01M18 8h.01M6 11h.01M10 11h.01M14 11h.01M18 11h.01M7 15h10',
  search: 'M21 21l-5-5m2-6a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  chevron: 'm6 9 6 6 6-6',
  'chevron-up': 'm6 15 6-6 6 6',
  'chevron-left': 'm14.5 5.5-6.5 6.5 6.5 6.5',
  'chevron-right': 'm9.5 5.5 6.5 6.5-6.5 6.5',
  'zoom-in': zoomLens + 'M10 7.5v5',
  'zoom-out': zoomLens,
  'scan-lines': frameCorners + 'M7.5 9.5h9m-9 5h6',
  'frame-check': frameCorners + 'M7.5 12l3 3 6-6',
  'frame-edit':
    'M8 3.5H5.5a2 2 0 0 0-2 2V8m12.5-4.5h2.5a2 2 0 0 1 2 2M3.5 15.5v3a2 2 0 0 0 2 2H8m2-.5 1-4 7.2-7.2a1.5 1.5 0 0 1 2.1 0l.9.9a1.5 1.5 0 0 1 0 2.1L14 19l-4 1Zm6.6-9.6 3 3',
  annotation:
    'M6.5 4h11a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-6 3v-3.8a3 3 0 0 1-1-2.2V7a3 3 0 0 1 3-3ZM8 9h8m-8 4h5',
  'line-add': 'M3.5 5.5h17m-17 5.5h10m-10 5.5h6M17 13v8m-4-4h8',
  table:
    'M5.5 4h13a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3.5 9h17m-17 5.5h17M10 9v11',
  'text-extract':
    'M11 20H6a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V10M8 8h6m-6 4h3m2 5h8m-3-3 3 3-3 3',
  'archive-box':
    'M4.5 4.5h15a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1ZM5 9.5v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9m-9.5 4h5',
  workspace:
    'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16m3-11h6m-6 4h4',
  pencil: 'm4 16-.8 4.8L8 20l12-12a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16Zm0 0 4 4M14 6l4 4',
  draft: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 12h6m-6 4h4',
  key: 'M14.5 3.5a5 5 0 0 0-4.6 7L3 17.4V21h4v-3h3v-2.4l2.6-2.6a5 5 0 1 0 1.9-9.5ZM16 7.5h.01',
  task: 'M8 5H5v16h14V5h-3M8 3h8v4H8V3Zm0 9 2 2 5-5M8 18h8',
  project: 'M3 7V4h7l2 3h9v13H3V7Z',
  ranking: 'M3 13h6v7H3zm6-9h6v16H9zm6 5h6v11h-6',
  source: 'M12 5C9 3 6 3 3 4v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1v15',
  settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M9 15v6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  back: 'M19 12H5m5-5-5 5 5 5',
  plus: 'M12 5v14M5 12h14',
  help: 'M9 8a3 3 0 0 1 6 0c0 2-3 2-3 5m0 4h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
  alert: 'M12 3 2 21h20L12 3Zm0 6v5m0 3h.01',
  refresh: 'M20 8a8 8 0 1 0 0 8M20 3v5h-5',
  check: 'm5 12 4 4L19 6'
}
</script>

<style scoped>
.app-icon--section {
  width: 2.125rem;
  height: 2.125rem;
  flex: none;
  padding: var(--space-1);
  border: 1px solid var(--primary-line);
  border-radius: var(--radius-sm);
  background: var(--primary-glow-soft);
  color: var(--primary);
}
</style>
