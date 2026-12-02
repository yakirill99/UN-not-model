import { afterEach, describe, expect, it, vi } from 'vitest'

const TOPO = {
  type: 'Topology',
  objects: {
    countries: {
      type: 'GeometryCollection',
      geometries: [
        { type: 'Polygon', arcs: [[0]], id: '840', properties: { name: 'United States' } },
        { type: 'Polygon', arcs: [[0]], id: '010', properties: { name: 'Antarctica' } },
      ],
    },
  },
  arcs: [
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [0, 0],
    ],
  ],
}

function fetchMock(ok = true) {
  return vi.fn().mockResolvedValue({ ok, status: 500, json: async () => TOPO })
}

afterEach(() => vi.unstubAllGlobals())

describe('loadWorld · the atlas behind the «Мир» map', () => {
  it('fetches the topojson once, converts it, drops Antarctica', async () => {
    const f = fetchMock()
    vi.stubGlobal('fetch', f)
    const { loadWorld } = await import('./worldData')
    const shapes = await loadWorld()
    expect(f).toHaveBeenCalledWith('/geo/countries-50m.json')
    expect(shapes.map((s) => s.id)).toEqual(['840'])
    expect(shapes[0].properties?.name).toBe('United States')
  })

  // The module cache is warm from the successful load above: no fetch again.
  it('the second call rides the cache: one fetch per page load', async () => {
    const f = vi.fn(() => {
      throw new Error('must not refetch')
    })
    vi.stubGlobal('fetch', f)
    const { loadWorld } = await import('./worldData')
    await loadWorld()
    await loadWorld()
    expect(f).not.toHaveBeenCalled()
  })

  it('a broken atlas download throws with the HTTP status', async () => {
    vi.resetModules()
    const f = fetchMock(false)
    vi.stubGlobal('fetch', f)
    const { loadWorld } = await import('./worldData')
    await expect(loadWorld()).rejects.toThrow('world atlas: HTTP 500')
  })
})
