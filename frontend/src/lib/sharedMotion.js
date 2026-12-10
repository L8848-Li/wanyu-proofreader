// Capture geometry only. The destination supplies its own authorized content,
// even when the project heading arrives in a later render.
const origins = new Map()
const flights = new Map()
const motionQuery = '(prefers-reduced-motion: no-preference)'

export function visibleBox(element) {
  if (!element || !window.matchMedia(motionQuery).matches) return null
  const box = element.getBoundingClientRect()
  return box.width &&
    box.height &&
    box.bottom > 0 &&
    box.right > 0 &&
    box.top < innerHeight &&
    box.left < innerWidth
    ? box
    : null
}

export function moveSharedElement(origin, target) {
  flights.get(target)?.()
  const end = visibleBox(target)
  if (!origin || !end || !target.animate) return
  const dx = origin.left - end.left,
    dy = origin.top - end.top
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(origin.width - end.width) < 2) return

  // The destination stays in layout and keeps its focus and hit target. A
  // presentation-only twin can cross scrolling tables or a native dialog rim.
  const styles = getComputedStyle(target)
  const twin = target.cloneNode(true)
  twin.removeAttribute('data-motion-key')
  twin.setAttribute('aria-hidden', 'true')
  twin.setAttribute('inert', '')
  Object.assign(twin.style, {
    position: 'fixed',
    inset: 'auto',
    top: end.top + 'px',
    left: end.left + 'px',
    width: end.width + 'px',
    height: end.height + 'px',
    margin: '0',
    pointerEvents: 'none',
    zIndex: 'var(--z-modal)',
    color: styles.color,
    backgroundColor: styles.backgroundColor,
    borderRadius: styles.borderRadius,
    font: styles.font,
    lineHeight: styles.lineHeight,
    letterSpacing: styles.letterSpacing,
    transformOrigin: 'top left',
    display: 'block'
  })
  const layer = target.closest('dialog[open]') || document.body
  layer.append(twin)
  const timing = {
    duration: parseFloat(styles.getPropertyValue('--motion-shared')),
    easing: styles.getPropertyValue('--ease-travel').trim()
  }
  const travel = twin.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${origin.width / end.width}, ${origin.height / end.height})`
      },
      { transform: 'none' }
    ],
    { ...timing, id: 'shared-travel' }
  )
  const hidden = target.animate([{ opacity: 0 }, { opacity: 0 }], { ...timing, fill: 'both' })
  const preference = window.matchMedia(motionQuery)
  const finish = () => {
    travel.onfinish = travel.oncancel = null
    hidden.cancel()
    travel.cancel()
    twin.remove()
    flights.delete(target)
    window.removeEventListener('scroll', finish, true)
    window.removeEventListener('resize', finish)
    preference.removeEventListener('change', finish)
  }
  flights.set(target, finish)
  travel.onfinish = travel.oncancel = finish
  window.addEventListener('scroll', finish, true)
  window.addEventListener('resize', finish)
  preference.addEventListener('change', finish)
}

export function captureSharedRoute(to, from, motion) {
  origins.clear()
  for (const finish of flights.values()) finish()
  if (!motion || !window.matchMedia(motionQuery).matches) return
  const detail = [to, from].find((route) => route.name === 'ProjectDetail')
  function remember(element) {
    const box = visibleBox(element)
    if (box) origins.set(element.dataset.motionKey, { box, at: performance.now() })
  }
  if (detail && to.path !== from.path) {
    remember(
      document.querySelector(
        '[data-motion-key="' + CSS.escape('project-' + detail.params.id) + '"]'
      )
    )
  }
  for (const ink of document.querySelectorAll('.section-tabs__ink[data-motion-key]')) remember(ink)
}

function arrive(element, { value }) {
  if (!value) {
    delete element.dataset.motionKey
    return
  }
  element.dataset.motionKey = value
  const origin = origins.get(value)
  if (!origin) return
  origins.delete(value)
  // A slow fetch should reveal the heading in its final reading position.
  if (performance.now() - origin.at < 750) moveSharedElement(origin.box, element)
}

export const vSharedElement = {
  mounted: arrive,
  updated: arrive,
  beforeUnmount(element) {
    flights.get(element)?.()
  }
}
