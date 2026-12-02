import { screen } from '@testing-library/react'
import { Route } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import { renderWithSession } from '../test/session'
import HallPage from './HallPage'

/** The projector screen (design D7): read-only board keyed by ?t=<hall_token>. */

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, api: { GET: vi.fn() } }
})

const hallView = {
  title: 'Демо-партия',
  round: 2,
  rounds_total: 6,
  phase: 'orders',
  status: 'running',
  ecology: 85,
  join_code: 'RUS-Y5RTT2',
  countries: [
    { id: 'france', name: 'Франция', life: 6723, budget: 1068 },
    { id: 'russia', name: 'Россия', life: 6558, budget: 2408 },
    { id: 'usa', name: 'США', life: 5032, budget: 2298 },
    { id: 'iran', name: 'Иран', life: 5362, budget: 823 },
    { id: 'dprk', name: 'КНДР', life: 4210, budget: 555 },
  ],
}

function mockGet(payload: unknown, status = 200) {
  vi.mocked(api.GET).mockResolvedValue({
    data: payload,
    error: undefined,
    response: { status } as never,
  })
}

function setup(at: string) {
  return renderWithSession(<Route path="/hall/:gameId" element={<HallPage />} />, { at })
}

beforeEach(() => vi.mocked(api.GET).mockReset())
afterEach(() => {
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('data-surface')
})

describe('HallPage', () => {
  it('shows the closed state without a token', async () => {
    setup('/hall/abc')
    expect(await screen.findByText('Зал закрыт')).toBeTruthy()
    expect(screen.getByText('Ведущий не выдал ссылку на экран зала.')).toBeTruthy()
    // No API call happens without a token: the screen stays quiet.
    expect(api.GET).not.toHaveBeenCalled()
  })

  it('shows the closed state on an unknown token (404), not a login redirect', async () => {
    mockGet(null, 404)
    setup('/hall/abc?t=HALL-NOPE')
    expect(
      await screen.findByText('Ссылка недействительна — попросите ведущего выдать новую.'),
    ).toBeTruthy()
  })

  it('renders the board: round, phase, five columns, QR and the join code', async () => {
    mockGet(hallView)
    setup('/hall/g1?t=HALL-OK')
    // The main question: which round is the room in.
    expect(await screen.findByText('2')).toBeTruthy()
    expect(screen.getByText('/ 6')).toBeTruthy()
    expect(screen.getByText('идёт раунд')).toBeTruthy()
    expect(screen.getByText('Экология мира 85 %')).toBeTruthy()
    // Five columns by delegation (SURFACES §5).
    expect(screen.getByText('Франция')).toBeTruthy()
    expect(screen.getByText('Россия')).toBeTruthy()
    expect(screen.getByText('КНДР')).toBeTruthy()
    // The live entrance: the QR image URL carries the token; the SHORT CODE is shown.
    const qr = screen.getByAltText('QR-код для входа в игру') as HTMLImageElement
    expect(qr.src).toContain('/api/hall/HALL-OK/qr.svg')
    expect(screen.getByText('RUS-Y5RTT2')).toBeTruthy()
  })

  it('forces the dark theme and the hall surface on mount, restores both on unmount', async () => {
    mockGet(hallView)
    const { unmount } = setup('/hall/g1?t=HALL-OK')
    await screen.findByText('Франция')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.getAttribute('data-surface')).toBe('hall')
    unmount()
    expect(document.documentElement.getAttribute('data-theme')).toBe(null)
    expect(document.documentElement.getAttribute('data-surface')).toBe(null)
  })
})
