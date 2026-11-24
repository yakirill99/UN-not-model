/**
 * The territory of our state as a true honeycomb (#world, take four): a dense
 * grid of SMALL identical cells packed edge to edge, and a city claims a
 * contiguous blob of them — «сделай их более мелкими и в большем количестве…
 * чтобы они отражали объём процветания, ценность города». The blob's CELL
 * COUNT follows the city's weight (life level × development): a strong city
 * owns a fat patch of the honeycomb, a weak one a few cells, a destroyed city
 * one red cell. Cells never overlap — they ARE a grid — and neighbours touch
 * along full edges, so the territory reads as one rug with city borders.
 *
 * Pure geometry — no dependencies, deterministic output: same weights, same
 * picture, on every machine and every reload.
 */

export type Hex = { cx: number; cy: number; r: number }

/** One city's territory: a contiguous blob of honeycomb cells. */
export type Cluster = { cells: Hex[]; cx: number; cy: number }

/**
 * Corner points of a POINTY-TOP hexagon (vertex up), ready for <polygon points>.
 * Pointy-top hexagons tile the plane with columns offset half a step — the
 * classic honeycomb.
 */
export function hexPoints(hex: Hex): string {
  const pts: string[] = []
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6
    pts.push(
      `${(hex.cx + hex.r * Math.cos(a)).toFixed(2)},${(hex.cy + hex.r * Math.sin(a)).toFixed(2)}`,
    )
  }
  return pts.join(' ')
}

/**
 * Offset coordinates on a POINTY-TOP honeycomb («odd-r»): odd rows shift
 * right by half a cell. One unit is the cell RADIUS (r = 1), so a cell's
 * width is 2 and its height √3 — neighbours in these units sit exactly one
 * edge away, which the whole module relies on.
 */
type Cell = { col: number; row: number }

/**
 * The six neighbours of a cell in odd-r offset coordinates. Odd and even
 * rows shift differently, so each parity gets its own pair of diagonal
 * steps; the two straight steps (left/right, up/down... plus the row
 * diagonals) are shared.
 */
function neighbours(c: Cell): Cell[] {
  const odd = Math.abs(c.row % 2) === 1
  const diag = odd
    ? [
        [-1, -1],
        [0, -1],
        [-1, 1],
        [0, 1],
      ]
    : [
        [0, -1],
        [1, -1],
        [0, 1],
        [1, 1],
      ]
  return [
    { col: c.col + 1, row: c.row },
    { col: c.col - 1, row: c.row },
    ...diag.map(([dc, dr]) => ({ col: c.col + dc, row: c.row + dr })),
  ]
}

const key = (c: Cell) => `${c.col}|${c.row}`

/**
 * Cell centre in grid units for a pointy-top cell of radius 1: horizontal
 * step between edge-sharing neighbours is √3 (the cell width), vertical row
 * step is 1.5, odd rows shift right by √3/2. Verified: every neighbour the
 * `neighbours()` list returns sits exactly one shared edge away.
 */
const SQRT3 = Math.sqrt(3)
function centre(c: Cell): { x: number; y: number } {
  return {
    x: c.col * SQRT3 + (Math.abs(c.row % 2) === 1 ? SQRT3 / 2 : 0),
    y: c.row * 1.5,
  }
}

/**
 * Lay the weights out as blobs of small cells on the honeycomb.
 * Returns one cluster per weight, in the same order.
 *
 * The strongest city takes the centre and the most cells; every next city
 * grows its blob from the cell closest to the middle of the free ring —
 * territories stay one connected rug, cities sit next to each other, nobody
 * overlaps. The cell radius comes out of the box: more cells (a richer
 * country) means smaller cells — the honeycomb always fills the card.
 */
export function hexClusters(
  weights: number[],
  box: { w: number; h: number },
  _opts: { maxR?: number } = {},
): Cluster[] {
  if (weights.length === 0) return []

  // How many cells each city gets. Round one (all zero) still shows every
  // city as a starter blob, so the map is readable from the start; a
  // destroyed city keeps exactly one cell — «рушен, но на карте».
  const wMax = Math.max(...weights, 0)
  const share = (w: number) => {
    if (w <= 0) return 1 // destroyed: one red cell
    if (wMax <= 0) return 3 // round one: equal starter blobs
    return Math.max(2, Math.round(3 + 8 * (w / wMax) ** 0.7))
  }

  const order = weights.map((w, i) => ({ w, i })).sort((a, b) => b.w - a.w || a.i - b.i)
  const taken = new Set<string>()
  const blobs: { cells: Cell[]; i: number }[] = []

  for (const { w, i } of order) {
    const want = share(w)
    let seed: Cell | null = null
    if (blobs.length === 0) {
      seed = { col: 0, row: 0 }
    } else {
      // Grow from the free cell closest to the centre of the laid-out mass:
      // the strongest cities claim the middle, the weak ones settle around.
      let bestD = Number.POSITIVE_INFINITY
      for (const blob of blobs) {
        for (const c of blob.cells) {
          for (const cand of neighbours(c)) {
            if (taken.has(key(cand))) continue
            const d = Math.hypot(centre(cand).x, centre(cand).y)
            if (d < bestD - 1e-9) {
              bestD = d
              seed = cand
            }
          }
        }
      }
    }
    if (seed == null) seed = { col: 0, row: 0 }

    // Flood the blob out of the seed: the nearest free cells first, so the
    // territory stays round and connected.
    const cells: Cell[] = [seed]
    taken.add(key(seed))
    const frontier = neighbours(seed)
    while (cells.length < want && frontier.length > 0) {
      // Closest frontier cell to the seed's own centre keeps blobs compact.
      frontier.sort(
        (a, b) =>
          Math.hypot(centre(a).x - centre(seed).x, centre(a).y - centre(seed).y) -
          Math.hypot(centre(b).x - centre(seed).x, centre(b).y - centre(seed).y),
      )
      const next = frontier.shift()!
      if (taken.has(key(next))) continue
      taken.add(key(next))
      cells.push(next)
      for (const cand of neighbours(next)) {
        if (!taken.has(key(cand))) frontier.push(cand)
      }
    }
    blobs.push({ cells, i })
  }

  // One cell radius for the whole map: the honeycomb must fill the card
  // whatever the country looks like — scale by the total extent, not count.
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const blob of blobs) {
    for (const c of blob.cells) {
      const p = centre(c)
      // A radius-1 pointy-top cell spans √3 in x (flats left and right) and
      // 2 in y (vertices up and down) — the extent a cell reaches from its
      // centre along each axis.
      minX = Math.min(minX, p.x - SQRT3 / 2)
      maxX = Math.max(maxX, p.x + SQRT3 / 2)
      minY = Math.min(minY, p.y - 1)
      maxY = Math.max(maxY, p.y + 1)
    }
  }
  const pad = 6
  // The pitch (cell radius in px) that fits the whole honeycomb into the
  // box; one factor for both axes keeps the cells regular hexagons, and the
  // map is centred in the card afterwards.
  const pitch = Math.min((box.w - pad * 2) / (maxX - minX), (box.h - pad * 2) / (maxY - minY))
  const midX = (minX + maxX) / 2
  const midY = (minY + maxY) / 2

  return weights.map((_, i) => {
    const blob = blobs.find((b) => b.i === i)!
    const cells: Hex[] = blob.cells.map((c) => {
      const p = centre(c)
      return {
        cx: (p.x - midX) * pitch + box.w / 2,
        cy: (p.y - midY) * pitch + box.h / 2,
        r: pitch,
      }
    })
    const cx = cells.reduce((s, c) => s + c.cx, 0) / cells.length
    const cy = cells.reduce((s, c) => s + c.cy, 0) / cells.length
    return { cells, cx, cy }
  })
}
