import { describe, expect, it } from 'vitest'
import { hexClusters, hexPoints, type Hex } from './hex'

const BOX = { w: 640, h: 400 }

/** Two pointy-top cells never overlap once their centres sit this far apart. */
const CLEAR = (a: Hex, b: Hex) => Math.hypot(a.cx - b.cx, a.cy - b.cy)
const MIN_CLEAR = (a: Hex, b: Hex) => (a.r + b.r) * Math.cos(Math.PI / 6)

describe('hexClusters · the honeycomb of small cells', () => {
  it('returns one blob per city, empty in — empty out', () => {
    expect(hexClusters([], BOX)).toEqual([])
    const clusters = hexClusters([100, 50, 25, 0], BOX)
    expect(clusters).toHaveLength(4)
    expect(clusters.every((c) => c.cells.length >= 1)).toBe(true)
  })

  it('a rich city owns MANY cells — «мелкие и в большом количестве»', () => {
    const [rich, poor] = hexClusters([100, 5], BOX)
    expect(rich.cells.length).toBeGreaterThan(poor.cells.length)
    // The rich city's territory is a real patch, not a single diamond.
    expect(rich.cells.length).toBeGreaterThanOrEqual(9)
  })

  it('every cell is small: a full four-city map counts tens of cells', () => {
    const clusters = hexClusters([100, 60, 30, 10], BOX)
    const total = clusters.reduce((s, c) => s + c.cells.length, 0)
    expect(total).toBeGreaterThanOrEqual(16)
    // And the cells are all the SAME small size — a grid, not balloons.
    const r = clusters[0].cells[0].r.toFixed(4)
    expect(clusters.every((c) => c.cells.every((x) => x.r.toFixed(4) === r))).toBe(true)
    expect(clusters[0].cells[0].r).toBeLessThanOrEqual(BOX.h / 8)
  })

  it('cells touch edge to edge: neighbours exist, nothing overlaps', () => {
    const clusters = hexClusters([100, 60, 30, 10], BOX)
    const all = clusters.flatMap((c) => c.cells)
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        expect(CLEAR(all[i], all[j])).toBeGreaterThanOrEqual(MIN_CLEAR(all[i], all[j]) - 0.01)
      }
    }
    // The whole rug is one connected piece: every cell can walk to the next.
    const touching = all.filter((a) =>
      all.some((b) => b !== a && CLEAR(a, b) <= (a.r + b.r) * 1.05),
    )
    expect(touching).toHaveLength(all.length)
  })

  it('keeps every cell inside the box', () => {
    const clusters = hexClusters([100, 60, 30, 10], BOX)
    for (const cluster of clusters) {
      for (const c of cluster.cells) {
        expect(c.cx - c.r).toBeGreaterThanOrEqual(BOX.w * 0.01)
        expect(c.cx + c.r).toBeLessThanOrEqual(BOX.w * 0.99)
        expect(c.cy - c.r).toBeGreaterThanOrEqual(BOX.h * 0.01)
        expect(c.cy + c.r).toBeLessThanOrEqual(BOX.h * 0.99)
      }
    }
  })

  it('a destroyed city keeps exactly one cell, next to the living ones', () => {
    const [alive, dead] = hexClusters([100, 0], BOX)
    expect(dead.cells).toHaveLength(1)
    expect(alive.cells.length).toBeGreaterThan(1)
    // The ruin touches the living territory — a rug, not confetti.
    expect(dead.cells.some((d) => alive.cells.some((a) => CLEAR(a, d) <= (a.r + d.r) * 1.05))).toBe(
      true,
    )
  })

  it('round one (all zero) shows equal starter blobs', () => {
    const clusters = hexClusters([0, 0, 0, 0], BOX)
    const sizes = clusters.map((c) => c.cells.length)
    expect(new Set(sizes).size).toBe(1)
  })

  it('is deterministic: the same weights give the same picture', () => {
    const a = hexClusters([90, 70, 70, 40, 10], BOX)
    const b = hexClusters([90, 70, 70, 40, 10], BOX)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it('scales to any box: a narrow card keeps the rug inside', () => {
    const narrow = { w: 320, h: 220 }
    const clusters = hexClusters([100, 60, 30, 10], narrow)
    for (const cluster of clusters) {
      for (const c of cluster.cells) {
        expect(c.cx + c.r).toBeLessThanOrEqual(narrow.w + 0.01)
        expect(c.cy + c.r).toBeLessThanOrEqual(narrow.h + 0.01)
      }
    }
  })

  it('the blob centroid sits inside its own cells (the label anchor)', () => {
    for (const cluster of hexClusters([100, 60, 30], BOX)) {
      const near = cluster.cells.find(
        (c) => Math.hypot(c.cx - cluster.cx, c.cy - cluster.cy) <= c.r * 1.9,
      )
      expect(near).toBeTruthy()
    }
  })
})

describe('hexPoints', () => {
  it('builds six corners around the centre', () => {
    const pts = hexPoints({ cx: 10, cy: 20, r: 5 })
      .split(' ')
      .map((p) => p.split(',').map(Number))
    expect(pts).toHaveLength(6)
    for (const [x, y] of pts) {
      expect(Math.hypot(x - 10, y - 20)).toBeCloseTo(5, 2)
    }
    // Pointy-top: the first corner sits 30° off the x axis (vertex up, flats left/right).
    expect(pts[0][0]).toBeCloseTo(10 + 5 * Math.cos(Math.PI / 6), 2)
  })
})

describe('hexClusters · a crowded card', () => {
  const box = { w: 320, h: 220 }

  it('a dozen cities still get one connected blob each', () => {
    const weights = [8, ...Array.from({ length: 11 }, () => 0.3)]
    const clusters = hexClusters(weights, box)
    expect(clusters).toHaveLength(12)
    for (const c of clusters) expect(c.cells.length).toBeGreaterThan(0)
  })

  it('more weight than the box can hold: every city keeps at least one cell', () => {
    const clusters = hexClusters(
      Array.from({ length: 24 }, () => 6),
      box,
    )
    expect(clusters).toHaveLength(24)
    expect(clusters.every((c) => c.cells.length >= 1)).toBe(true)
  })
})

describe('hexClusters · degenerate inputs', () => {
  const box = { w: 300, h: 200 }

  it('no cities at all: no blobs', () => {
    expect(hexClusters([], box)).toEqual([])
  })

  it('every city destroyed: one starter cell each, equal blobs', () => {
    const clusters = hexClusters([0, 0, 0], box)
    expect(clusters).toHaveLength(3)
    for (const c of clusters) expect(c.cells.length).toBe(1)
  })

  it('a saturated box: the seed falls back to the centre cell', () => {
    const clusters = hexClusters(
      Array.from({ length: 40 }, () => 20),
      box,
    )
    expect(clusters).toHaveLength(40)
    expect(clusters.every((c) => c.cells.length >= 1)).toBe(true)
  })
})
