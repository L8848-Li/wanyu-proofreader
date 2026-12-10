import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boundsRect,
  displayPoint,
  sourcePoint,
  resizeDisplayRect
} from '../src/lib/sourcePositionGeometry.js'
import { matchingSourceRegion } from '../src/lib/sourceRegion.js'

test('editing on the rotated visible page produces normalized source coordinates', () => {
  const rect = { x: 0.125, y: 0.25, width: 0.5, height: 0.125 }
  for (const angle of [0, 90, 180, 270]) {
    const rotated = boundsRect(rect, (point) => displayPoint(point, angle))
    const last = { x: rotated.x + rotated.width, y: rotated.y + rotated.height }
    assert.deepEqual(resizeDisplayRect(null, null, last, rotated, angle), rect)
    const extended = resizeDisplayRect(rect, 'bottom', last, { ...last, y: last.y + 0.125 }, angle)
    assert.deepEqual(
      boundsRect(extended, (point) => displayPoint(point, angle)),
      {
        ...rotated,
        height: rotated.height + 0.125
      }
    )
    assert.deepEqual(sourcePoint(displayPoint(last, angle), angle), last)
  }
})

test('an ambiguous descriptor keeps candidates only on the matching task, page and asset', () => {
  const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }
  const descriptor = {
    entryId: 'second',
    physicalPage: 5,
    assetKey: 'version1',
    candidates: [rect, { ...rect, width: 1.5 }]
  }
  const match = matchingSourceRegion(descriptor, 'second', 5, 'version1')
  assert.equal(match.rect, null)
  assert.deepEqual(match.candidates, [rect])
  for (const args of [
    ['first', 5, 'version1'],
    ['second', 6, 'version1'],
    ['second', 5, 'replacement']
  ])
    assert.equal(matchingSourceRegion(descriptor, ...args), null)
})
