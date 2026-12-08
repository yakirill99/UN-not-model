import { screen, waitFor } from '@testing-library/react'
import { Route } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import { gameInfo } from '../test/host'
import { fakeSession, HOST, renderWithSession } from '../test/session'
import HostPage from './HostPage'
import TeamPage from './TeamPage'

vi.mock('../api/client', () => ({
  api: { GET: vi.fn(), POST: vi.fn() },
  errorMessage: (e: { detail?: string } | undefined) => e?.detail ?? 'Ошибка запроса',
}))
const GET = vi.mocked(api.GET)

function answer(game: unknown = gameInfo(), error?: unknown) {
  GET.mockImplementation(() => Promise.resolve({ data: error ? undefined : game, error }) as never)
}

describe('TeamPage (п.8: вкладка на команду)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    answer()
  })

  function renderTeam(at = '/host/g1/team/russia') {
    return renderWithSession(
      <Route path="/host/:gameId/team/:countryId" element={<TeamPage />} />,
      { at, session: fakeSession({ principal: HOST }) },
    )
  }

  it('shows the team name, its join code and the QR with the deep link', async () => {
    renderTeam()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Россия' })).toBeTruthy())
    expect(screen.getByText('RUS-L75WVG')).toBeTruthy()
    const qr = screen.getByRole('img', {
      name: /QR-код для входа команды Россия/,
    }) as HTMLImageElement
    expect(qr.getAttribute('src')).toBe('/api/games/g1/teams/russia/qr.svg')
  })

  it('has a back link to the host page', () => {
    renderTeam()
    expect(screen.getByText('← Назад к ведущему').getAttribute('href')).toBe('/host/g1')
  })

  it('says so when the team is not in the game', async () => {
    renderTeam('/host/g1/team/brazil')
    await waitFor(() => expect(screen.getByText(/нет команды brazil/)).toBeTruthy())
  })
})

describe('HostPage · вкладки команд (п.8)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    GET.mockImplementation((path: string) => {
      if (path.endsWith('/round'))
        return Promise.resolve({ data: undefined, error: undefined }) as never
      if (path.endsWith('/log'))
        return Promise.resolve({ data: undefined, error: undefined }) as never
      return Promise.resolve({ data: gameInfo(), error: undefined }) as never
    })
  })

  it('lists every human seat as a card linking to its team tab, bots excluded', async () => {
    renderWithSession(<Route path="/host/:gameId" element={<HostPage />} />, {
      at: '/host/g1',
      session: fakeSession({ principal: HOST }),
    })
    await waitFor(() => expect(screen.getByRole('link', { name: /Россия/ })).toBeTruthy())
    const russia = screen.getByRole('link', { name: /Россия/ }) as HTMLAnchorElement
    expect(russia.getAttribute('href')).toBe('/host/g1/team/russia')
    // Бот сидит в таблице кодов, но карточки-вкладки у него нет.
    expect(screen.queryByRole('link', { name: /КНДР/ })).toBeNull()
  })
})
