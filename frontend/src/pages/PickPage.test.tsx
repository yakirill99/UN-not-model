import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import PickPage from './PickPage'

/** The hall's picker (репорт 2026-12-08, п.3+5): scan → tap your country → in. */

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, api: { GET: vi.fn() } }
})

const TEAMS = [
  { id: 'russia', name: 'Россия', code: 'RUS-L75WVG' },
  { id: 'usa', name: 'США', code: 'USA-N4FTJ7' },
]

function setup(at = '/pick/HALL-OK') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/pick/:token" element={<PickPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => vi.mocked(api.GET).mockReset())

describe('PickPage', () => {
  it('lists every joinable team as a deep link with the code prefilled', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: TEAMS, error: undefined } as never)
    setup()
    expect(await screen.findByText('Россия')).toBeTruthy()
    const link = screen.getByRole('link', { name: /Россия/ }) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/?code=RUS-L75WVG')
    expect(screen.getByRole('link', { name: /США/ })).toBeTruthy()
  })

  it('an unknown token reports the error, bots never appear', async () => {
    vi.mocked(api.GET).mockResolvedValue({
      data: undefined,
      error: { detail: 'hall not found' },
    } as never)
    setup()
    expect(await screen.findByText('hall not found')).toBeTruthy()
  })

  it('a game with no human teams says so instead of an empty grid', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: [], error: undefined } as never)
    setup()
    expect(await screen.findByText(/нет команд с кодами входа/)).toBeTruthy()
  })
})
