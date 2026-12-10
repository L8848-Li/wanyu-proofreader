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
    <path
      v-if="washes[name]"
      :d="washes[name]"
      fill="currentColor"
      fill-opacity=".14"
      stroke="none"
    />
    <path :d="paths[name] || paths.project" />
  </svg>
</template>
<script setup>
defineProps({ name: { type: String, default: 'project' } })
// Each tint sits behind its outline so the same glyph also works in monochrome.
const washes = {
  source: 'M12 6Q8 3 3 4v14q5-1 9 2Z',
  table: 'M4 5h16v5H4zM4 10h5v10H4z',
  'text-extract': 'M5 4h9l4 4v2H5z',
  'archive-box': 'M3 5h18v5H3z',
  'scan-lines': 'M6 8h12v8H6z',
  annotation: 'M4 5h16v11H9l-5 4z',
  'frame-edit': 'm10 19 1-4 8-8 3 3-8 8z',
  'zoom-in': 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
  'zoom-out': 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z'
}
const frameCorners =
  'M8 4H5a1 1 0 0 0-1 1v3m12-4h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3m8 0h3a1 1 0 0 0 1-1v-3'
const zoomLens = 'M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15 15l5.5 5.5M7.5 10h5'
const paths = {
  keyboard:
    'M3 5h18v14H3V5Zm3 3h.01M10 8h.01M14 8h.01M18 8h.01M6 11h.01M10 11h.01M14 11h.01M18 11h.01M7 15h10',
  search: 'M21 21l-5-5m2-6a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  chevron: 'm6.5 9.5 5.5 5 5.5-5',
  'chevron-up': 'm6.5 14.5 5.5-5 5.5 5',
  'chevron-left': 'm14.5 6-6 6 6 6',
  'chevron-right': 'm9.5 6 6 6-6 6',
  'zoom-in': zoomLens + 'M10 7.5v5',
  'zoom-out': zoomLens,
  'fit-width': 'M3 5v14M21 5v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3',
  'scan-lines': frameCorners + 'M7.5 9h9m-9 3h9m-9 3h5',
  'frame-check': frameCorners + 'M7.5 12l3.2 3.2 6-6.6',
  'frame-edit':
    'M8 4H5a1 1 0 0 0-1 1v3m12-4h3a1 1 0 0 1 1 1M4 16v3a1 1 0 0 0 1 1h3m2-1 1-4 7.4-7.4a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L14 18l-4 1Zm6.7-9.7 3 3',
  annotation:
    'M6 4.5h12a2.5 2.5 0 0 1 2.5 2.5v7.5A2.5 2.5 0 0 1 18 17h-7l-6 4v-4.2a2.5 2.5 0 0 1-1.5-2.3V7A2.5 2.5 0 0 1 6 4.5ZM7.5 9h9m-9 4H13',
  'line-add': 'M4 6h16M4 11h10M4 16h6m7-3v7m-3.5-3.5h7',
  table:
    'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm-2 6h16m-16 5h16M9.5 10v10',
  'text-extract':
    'M10 20H6a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 6 4h8l4 4v3M14 4v4h4M8 10h3m-3 4h3m2 3h8m-3-3 3 3-3 3',
  'archive-box':
    'M4 4.5h16a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1ZM5 9.5v9a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-9M9 12.5v2h6v-2',
  workspace:
    'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16m3-11h6m-6 4h4',
  pencil: 'm4 16-.8 4.8L8 20l12-12a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16Zm0 0 4 4M14 6l4 4',
  draft: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 12h6m-6 4h4',
  key: 'M14.5 3.5a5 5 0 0 0-4.6 7L3 17.4V21h4v-3h3v-2.4l2.6-2.6a5 5 0 1 0 1.9-9.5ZM16 7.5h.01',
  task: 'M8 5H5v16h14V5h-3M8 3h8v4H8V3Zm0 9 2 2 5-5M8 18h8',
  project: 'M3 7V4h7l2 3h9v13H3V7Z',
  ranking: 'M3 13h6v7H3zm6-9h6v16H9zm6 5h6v11h-6',
  source: 'M12 6Q8 3.2 3 4.3v14.2q5-1.2 9 1.5 4-2.7 9-1.5V4.3Q16 3.2 12 6Zm0 0v14M6.5 8.4l2.5.7',
  settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M9 15v6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  back: 'M19 12H5m5-5-5 5 5 5',
  plus: 'M12 5v14M5 12h14',
  help: 'M9 8a3 3 0 0 1 6 0c0 2-3 2-3 5m0 4h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
  alert: 'M12 3 2 21h20L12 3Zm0 6v5m0 3h.01',
  refresh: 'M19.5 9a7.8 7.8 0 1 0 .2 5.5M20 4.5V9h-4.5',
  heart:
    'M20.2 5.8a5.2 5.2 0 0 0-7.4 0L12 6.6l-.8-.8a5.2 5.2 0 1 0-7.4 7.4L12 21l8.2-7.8a5.2 5.2 0 0 0 0-7.4Z',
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
  border-radius: var(--radius-mark);
  background: var(--primary-light);
  color: var(--primary);
}
</style>
