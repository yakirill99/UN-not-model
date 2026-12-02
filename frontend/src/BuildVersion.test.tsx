import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BuildVersion } from './BuildVersion'

afterEach(() => vi.unstubAllEnvs())

/* Both the full and the short pill text live in the DOM: which one is visible
   is CSS's decision (media query), so the tests assert the two spans directly. */
function pill(ui: ReactElement) {
  const { container, getByTitle } = render(ui)
  return {
    title: getByTitle(/^Сборка /).getAttribute('title'),
    full: container.querySelector('.bv-full')?.textContent,
    short: container.querySelector('.bv-short')?.textContent,
  }
}

describe('BuildVersion', () => {
  it('renders the baked build version with the commit id in the tooltip', () => {
    vi.stubEnv('VITE_APP_VERSION', 'v0.5.0-38-g77687c1')
    expect(pill(<BuildVersion />)).toEqual({
      title: 'Сборка v0.5.0-38-g77687c1',
      full: 'v0.5.0-38-g77687c1',
      short: 'v0.5.0-38',
    })
  })

  it('an explicit value overrides the baked one', () => {
    const p = pill(<BuildVersion value="v0.5.0-9-gdeadbee-dirty" />)
    expect(p.full).toBe('v0.5.0-9-gdeadbee-dirty')
    expect(p.short).toBe('v0.5.0-9')
  })

  it('a bare semver stays whole in both forms', () => {
    expect(pill(<BuildVersion value="v0.5.0" />)).toMatchObject({
      full: 'v0.5.0',
      short: 'v0.5.0',
    })
  })

  it('a dev server honestly says dev', () => {
    vi.stubEnv('VITE_APP_VERSION', '')
    expect(pill(<BuildVersion />)).toEqual({ title: 'Сборка dev', full: 'dev', short: 'dev' })
  })
})
