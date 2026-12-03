import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeToggle } from './ThemeToggle'

const KEY = 'arena-theme'
const META = 'meta[name="theme-color"]'

function ensureMeta(): Element {
  let meta = document.querySelector(META)
  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    document.head.appendChild(meta)
  }
  return meta
}

beforeEach(() => {
  localStorage.removeItem(KEY)
  document.documentElement.removeAttribute('data-theme')
  ensureMeta().setAttribute('content', '#f4f1e8')
})

afterEach(() => {
  localStorage.removeItem(KEY)
  document.documentElement.removeAttribute('data-theme')
})

describe('ThemeToggle', () => {
  it('starts light and switches to dark on click', async () => {
    render(<ThemeToggle />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    await userEvent.click(screen.getByRole('button', { name: 'Включить тёмную тему' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(KEY)).toBe('dark')
  })

  it('starts dark when the stored choice says so and switches back', async () => {
    localStorage.setItem(KEY, 'dark')
    render(<ThemeToggle />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    await userEvent.click(screen.getByRole('button', { name: 'Включить светлую тему' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem(KEY)).toBe('light')
  })

  it('repaints the mobile browser chrome via the theme-color meta', async () => {
    render(<ThemeToggle />)
    await userEvent.click(screen.getByRole('button', { name: 'Включить тёмную тему' }))
    // D2.7: в jsdom нет CSS-каскада, getComputedStyle('--paper') пуст —
    // useTheme ставит дефолт тёмной бумаги кит-а. В живом браузере
    // значение приходит из tokens.css (data-theme=dark → --paper #10151b).
    expect(document.querySelector(META)?.getAttribute('content')).toBe('#10151b')
    await userEvent.click(screen.getByRole('button', { name: 'Включить светлую тему' }))
    expect(document.querySelector(META)?.getAttribute('content')).toBe('#f4f1e8')
  })
})

describe('ThemeToggle · private mode', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('storage that throws still starts light', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    render(<ThemeToggle />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.querySelector(META)?.getAttribute('content')).toBe('#f4f1e8')
  })
})
