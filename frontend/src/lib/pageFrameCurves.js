// Each knot gives the position along the edge, the depth of the fold, and its
// signed half-width. A change of sign crosses the strands like a twisted ribbon.
const edges = [
  [
    [0.16, 0.59, 0.4],
    [0.36, 0.14, -0.09],
    [0.66, 0.48, -0.34],
    [0.85, 0.14, 0.08]
  ],
  [
    [0.2, 0.16, -0.1],
    [0.44, 0.52, 0.35],
    [0.68, 0.15, -0.08],
    [0.84, 0.36, -0.25]
  ],
  [
    [0.11, 0.35, 0.24],
    [0.31, 0.14, -0.08],
    [0.57, 0.6, -0.4],
    [0.79, 0.17, 0.1]
  ],
  [
    [0.18, 0.52, -0.34],
    [0.41, 0.16, 0.1],
    [0.71, 0.44, 0.31],
    [0.9, 0.14, -0.08]
  ]
]

export function pageFrameCurves(width, height, compact) {
  if (width < 1 || height < 1) return []
  const depth = Math.min(compact ? 8 : 16, width / 24, height / 24)
  const turn = Math.min(compact ? 17 : 32, width / 8, height / 8)
  // Local coordinates run clockwise along each edge, with positive y inward.
  const project = [
    (x, y) => [x, y],
    (x, y) => [width - y, x],
    (x, y) => [width - x, height - y],
    (x, y) => [y, height - x]
  ]

  return Array.from({ length: 5 }, (_, index) => {
    const strand = (index - 2) / 2
    const inset = 2 + (1 + strand) * depth * 0.13
    const radius = turn * (1 + strand * 0.32)
    let path = `M ${radius},${inset}`
    edges.forEach((knots, side) => {
      const length = side % 2 === 0 ? width : height
      const point = project[side]
      const next = project[(side + 1) % 4]
      let x = radius
      let y = inset
      for (const [position, fold, spread] of [...knots, [1, 0, 0]]) {
        const endX = radius + position * (length - 2 * radius)
        const endY = position === 1 ? inset : 2 + depth * (fold + strand * spread)
        const handle = (endX - x) * 0.46
        path += ` C ${point(x + handle, y)} ${point(endX - handle, endY)} ${point(endX, endY)}`
        x = endX
        y = endY
      }
      path += ` C ${point(length - radius * 0.36, inset)} ${next(radius * 0.36, inset)} ${next(radius, inset)}`
    })
    return path + ' Z'
  })
}
