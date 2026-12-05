import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { effectScope, reactive, ref, watch, nextTick } from 'vue'

const component = readFileSync(new URL('../src/components/PageJump.vue', import.meta.url), 'utf8')
const script = component
  .split('<script setup>')[1]
  .split('</script>')[0]
  .replace(/^import .*$/m, '')
test('page jump clamps integer input, ignores malformed or busy input and follows external page changes', async () => {
  const props = reactive({ page: 2, totalPages: 800, busy: false })
  const changes = []
  const scope = effectScope()
  const { draft, jump } = scope.run(() =>
    new Function('defineProps', 'defineEmits', 'ref', 'watch', script + '\nreturn {draft,jump}')(
      () => props,
      () => (_, target) => changes.push(target),
      ref,
      watch
    )
  )
  try {
    for (const text of ['230', '999', '-2', '', 'oops', '2.5', '2']) {
      draft.value = text
      jump()
      assert.equal(draft.value, null)
    }
    assert.deepEqual(changes, [230, 800, 1])
    props.busy = true
    draft.value = '55'
    jump()
    assert.equal(changes.length, 3)
    props.page = 30
    await nextTick()
    assert.equal(draft.value, null)
  } finally {
    scope.stop()
  }
})
