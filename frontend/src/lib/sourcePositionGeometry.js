// Display coordinates include any extra rotation chosen in the viewer. Stored
// boxes refer to the rendered CropBox at the PDF's intrinsic orientation.
export function displayPoint({ x, y }, rotation) {
  switch (rotation) {
    case 90:
      return { x: 1 - y, y: x }
    case 180:
      return { x: 1 - x, y: 1 - y }
    case 270:
      return { x: y, y: 1 - x }
    default:
      return { x, y }
  }
}

export function sourcePoint(point, rotation) {
  return displayPoint(point, (360 - rotation) % 360)
}

function between(first, last) {
  return {
    x: Math.min(first.x, last.x),
    y: Math.min(first.y, last.y),
    width: Math.abs(last.x - first.x),
    height: Math.abs(last.y - first.y)
  }
}

export function boundsRect(rect, transform) {
  return between(transform(rect), transform({ x: rect.x + rect.width, y: rect.y + rect.height }))
}

export function resizeDisplayRect(rect, edge, start, end, rotation) {
  if (!edge) return between(sourcePoint(start, rotation), sourcePoint(end, rotation))
  const bounds = boundsRect(rect, (point) => displayPoint(point, rotation))
  const first = { x: bounds.x, y: bounds.y }
  const last = { x: bounds.x + bounds.width, y: bounds.y + bounds.height }
  if (edge === 'left') first.x = Math.min(end.x, last.x)
  if (edge === 'top') first.y = Math.min(end.y, last.y)
  if (edge === 'right') last.x = Math.max(end.x, first.x)
  if (edge === 'bottom') last.y = Math.max(end.y, first.y)
  return between(sourcePoint(first, rotation), sourcePoint(last, rotation))
}
