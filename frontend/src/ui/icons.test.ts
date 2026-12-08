/** The «чёрные квадраты» guard (репорт 2026-12-08, п.7): every icon name the
    UI asks for must exist as a file in public/icons — a missing file renders a
    dead <img> (an empty dark box on a dark theme). Icon falls back on error,
    but the whole point of the icon set is «no emoji squares». The test walks
    the sources and the directory; dynamic prefixes (medal-<place>) count as
    satisfied when any file shares the prefix. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', '..')

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'public') continue
    const p = join(dir, name)
    let isDir = false
    try {
      readdirSync(p)
      isDir = true
    } catch {
      isDir = false
    }
    if (isDir) out.push(...sourceFiles(p))
    else if (/\.(ts|tsx)$/.test(name) && !name.includes('.test.')) out.push(p)
  }
  return out
}

function usedIconNames(): Set<string> {
  const used = new Set<string>()
  for (const f of sourceFiles(join(ROOT, 'src'))) {
    const t = readFileSync(f, 'utf8')
    for (const m of t.matchAll(/icon: '([a-z_0-9-]+)'/g)) used.add(m[1])
    for (const m of t.matchAll(/iconUrl\('([a-z_0-9-]+)'\)/g)) used.add(m[1])
    for (const m of t.matchAll(/<Icon name='([a-z_0-9-]+)'/g)) used.add(m[1])
    for (const m of t.matchAll(/<Icon name="([a-z_0-9-]+)"/g)) used.add(m[1])
  }
  return used
}

const have = () =>
  new Set(readdirSync(join(ROOT, 'public', 'icons')).map((f) => f.replace(/\.svg$/, '')))

describe('the icon set', () => {
  it('has a file for every icon name the UI uses (no dead img boxes)', () => {
    const files = have()
    const missing = [...usedIconNames()].filter(
      (n) => !files.has(n) && ![...files].some((f) => f.startsWith(`${n}-`)),
    )
    expect(missing).toEqual([])
  })

  it('no icon paints a full near-black fill with no light sibling (black square)', () => {
    for (const f of readdirSync(join(ROOT, 'public', 'icons'))) {
      const svg = readFileSync(join(ROOT, 'public', 'icons', f), 'utf8')
      const lums = [...svg.matchAll(/fill="#([0-9a-fA-F]{6})"/g)].map((m) => {
        const h = m[1]
        return (
          (parseInt(h.slice(0, 2), 16) +
            parseInt(h.slice(2, 4), 16) +
            parseInt(h.slice(4, 6), 16)) /
          3
        )
      })
      if (!lums.length) continue
      const darkest = Math.min(...lums)
      const lightest = Math.max(...lums)
      if (darkest < 60) {
        expect(
          lightest > 140,
          `${f} paints only dark (${lums.join(', ')}) — it reads as a black square on dark surfaces`,
        ).toBe(true)
      }
    }
  })
})
