import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import { actionSpace, roundStatus } from '../test/actions'
import { gameInfo } from '../test/host'
import { foreign, me, observation, ownCity } from '../test/observation'
import { fakeSession, PLAYER, renderWithSession } from '../test/session'
import PlayPage from './PlayPage'
import RulesPage from './RulesPage'

vi.mock('../api/client', () => ({
  api: { GET: vi.fn(), PUT: vi.fn() },
  errorMessage: (e: { detail?: string } | undefined) => e?.detail ?? 'Ошибка запроса',
  orderErrors: () => [],
}))
const GET = vi.mocked(api.GET)

const OBS = observation({
  me: me({ cities: [ownCity(), ownCity({ id: 'spb', name: 'Петербург' })] }),
  others: [foreign()],
})

/** The page fires observation, action-space and round in parallel — answer by path. */
function answer(responses: {
  observation?: unknown
  space?: unknown
  round?: unknown
  observationError?: unknown
  events?: unknown
}) {
  GET.mockImplementation((path: string) => {
    if (path.endsWith('/observation')) {
      return Promise.resolve({
        data: responses.observationError ? undefined : (responses.observation ?? OBS),
        error: responses.observationError,
      }) as never
    }
    if (path.endsWith('/action-space')) {
      return Promise.resolve({ data: responses.space ?? actionSpace() }) as never
    }
    if (path.endsWith('/events')) {
      return Promise.resolve({ data: responses.events ?? [] }) as never
    }
    return Promise.resolve({ data: responses.round ?? roundStatus() }) as never
  })
}

function renderPage(at = '/play/g1') {
  return renderWithSession(
    <>
      <Route path="/play/:gameId" element={<PlayPage />} />
      <Route path="/rules" element={<RulesPage />} />
    </>,
    {
      at,
      session: fakeSession({ principal: PLAYER }),
    },
  )
}

describe('PlayPage', () => {
  beforeEach(() => vi.resetAllMocks())

  it('loads the country, the action space and the round in one go', async () => {
    answer({})
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Россия' })).toBeTruthy()
    const paths = GET.mock.calls.map((c) => c[0])
    expect(paths).toContain('/api/games/{game_id}/observation')
    expect(paths).toContain('/api/games/{game_id}/action-space')
    expect(paths).toContain('/api/games/{game_id}/round')
    expect(screen.getByText('Раунд 2')).toBeTruthy()
  })

  it('carries the game rules edition to the header link', async () => {
    // The «Правила» button must open the edition the party actually plays
    // (?v=2.0 for a second-edition game) — the version rides the game info.
    // The /rules route is mounted in this test (see renderPage), so the click
    // lands on the real rules page and the edition is assertable directly.
    answer({})
    GET.mockImplementation((path: string) => {
      if (path === '/api/games/{game_id}')
        return Promise.resolve({ data: gameInfo({ rules_version: '2.0.0' }) }) as never
      if (path.endsWith('/observation')) return Promise.resolve({ data: OBS }) as never
      if (path.endsWith('/action-space')) return Promise.resolve({ data: actionSpace() }) as never
      if (path.endsWith('/events')) return Promise.resolve({ data: [] }) as never
      return Promise.resolve({ data: roundStatus() }) as never
    })
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    await userEvent.click(screen.getByRole('button', { name: 'Правила' }))
    // The edition the game plays (2.0.0 → v=2.0) is what the header passed on.
    expect(await screen.findByRole('heading', { name: /Правила 2\.0/ })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /Правила 1\.0/ })).toBeNull()
  })

  it('a rules 2.1 party opens the 2.1 rules, not the 1.0 fallback', async () => {
    // The live bug: a game created with «Правила 2.1» sent ?v=2.1, and the
    // rules page's edition picker only knew '1.0' and '2.0' — every other
    // value silently fell back to the 1.0 book («нажимаешь правила — там
    // описание 1.0»). The click chain is what the test must pin: game info
    // → header link → the edition the rules page actually renders.
    GET.mockImplementation((path: string) => {
      if (path === '/api/games/{game_id}')
        return Promise.resolve({ data: gameInfo({ rules_version: '2.1.0' }) }) as never
      if (path.endsWith('/observation')) return Promise.resolve({ data: OBS }) as never
      if (path.endsWith('/action-space')) return Promise.resolve({ data: actionSpace() }) as never
      if (path.endsWith('/events')) return Promise.resolve({ data: [] }) as never
      return Promise.resolve({ data: roundStatus() }) as never
    })
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    await userEvent.click(screen.getByRole('button', { name: 'Правила' }))
    // The /rules route is mounted in this test (see renderPage): the click
    // lands on the real rules page. The page must answer with the 2.1
    // edition numbers, not 1.0's.
    expect(await screen.findByRole('heading', { name: /Правила 2\.1/ })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /Правила 1\.0/ })).toBeNull()
  })

  it('shows the card and the order form together', async () => {
    answer({})
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Приказы на раунд 1' })).toBeTruthy()
    expect(screen.getAllByText('Москва').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Отправить приказы' })).toBeTruthy()
  })

  it('hides the form and explains the wait once orders are closed', async () => {
    answer({ round: roundStatus({ phase: 'resolving' }) })
    renderPage()
    expect(await screen.findByText(/Приказы закрыты \(resolving\)/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Отправить приказы' })).toBeNull()
  })

  it('says orders are unavailable when the round status itself is missing', async () => {
    answer({ round: undefined })
    GET.mockImplementation((path: string) => {
      if (path.endsWith('/observation')) return Promise.resolve({ data: OBS }) as never
      if (path.endsWith('/action-space')) return Promise.resolve({ data: actionSpace() }) as never
      return Promise.resolve({ data: undefined, error: { detail: 'nope' } }) as never
    })
    renderPage()
    expect(await screen.findByText('Приказы сейчас недоступны.')).toBeTruthy()
  })

  it('warns that a resubmission replaces the accepted orders', async () => {
    answer({ round: roundStatus({ submitted: { russia: true } }) })
    renderPage()
    expect(await screen.findByText(/Приказы на этот раунд уже приняты/)).toBeTruthy()
  })

  it.each([
    [100, 'ok'],
    [50, 'warn'],
    [20, 'bad'],
  ])('colours world ecology %i%% as %s', async (ecology, tone) => {
    answer({ observation: observation({ ecology, me: OBS.me, others: OBS.others }) })
    renderPage()
    const value = await screen.findByText(`${ecology} %`)
    expect(value.className).toBe(tone)
  })

  it('reloads everything on demand', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    GET.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    await waitFor(() => expect(GET).toHaveBeenCalledTimes(4))
  })

  it('disables the refresh button while a reload is in flight', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })

    let resolve!: (v: unknown) => void
    GET.mockImplementation((path: string) => {
      if (path.endsWith('/observation')) return new Promise((r) => (resolve = r)) as never
      if (path.endsWith('/round')) return Promise.resolve({ data: roundStatus() }) as never
      return Promise.resolve({ data: actionSpace() }) as never
    })
    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    expect(screen.getByRole('button', { name: 'Обновляем…' })).toHaveProperty('disabled', true)

    resolve({ data: OBS })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Обновить' })).toBeTruthy())
  })

  it('reports a failed observation and keeps the page usable', async () => {
    answer({ observationError: { detail: 'round is being resolved' } })
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toBe('round is being resolved')
    expect(screen.getByRole('heading', { name: 'Моя страна' })).toBeTruthy()
  })

  it('clears the error once a reload succeeds', async () => {
    answer({ observationError: { detail: 'boom' } })
    const { unmount } = renderPage()
    await screen.findByRole('alert')

    // Without data there is no refresh button, so the player retries by reopening.
    unmount()
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not call the API without a game id', () => {
    answer({})
    renderWithSession(<Route path="/" element={<PlayPage />} />, {
      session: fakeSession({ principal: PLAYER }),
    })
    expect(GET).not.toHaveBeenCalled()
  })

  it('reloads the card after the form reports a successful submission', async () => {
    answer({})
    vi.mocked(api.PUT).mockResolvedValue({ error: undefined } as never)
    renderPage()
    await screen.findByRole('button', { name: 'Отправить приказы' })

    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    GET.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Отправить приказы' }))

    expect(api.PUT).toHaveBeenCalledOnce()
    await waitFor(() => expect(GET).toHaveBeenCalledTimes(4))
  })

  it('keeps the card alive when the action space is gone between rounds', async () => {
    GET.mockImplementation((path: string) => {
      if (path.endsWith('/observation')) return Promise.resolve({ data: OBS }) as never
      if (path.endsWith('/action-space'))
        return Promise.resolve({ data: undefined, error: { detail: 'resolving' } }) as never
      return Promise.resolve({ data: roundStatus() }) as never
    })
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Россия' })).toBeTruthy()
    expect(screen.getByText('Приказы сейчас недоступны.')).toBeTruthy()
  })

  it('splits the screen into four tabs: country, others, news, world', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Приказы на раунд 1' })

    // Страна opens by default: the card and the orders are one screen.
    expect(screen.getByRole('tab', { name: 'Страна' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('heading', { name: 'Другие страны' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Новости раунда' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Карта мира' })).toBeNull()

    await userEvent.click(screen.getByRole('tab', { name: 'Участники' }))
    expect(screen.getByRole('heading', { name: 'Другие страны' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Приказы на раунд 1' })).toBeNull()

    await userEvent.click(screen.getByRole('tab', { name: 'Новости' }))
    expect(screen.getByRole('heading', { name: 'Новости раунда' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Другие страны' })).toBeNull()

    await userEvent.click(screen.getByRole('tab', { name: 'Мир' }))
    expect(screen.getByRole('heading', { name: 'Карта мира' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Новости раунда' })).toBeNull()
  })

  it('hides the inactive panels for real — the «три одинаковые вкладки» regression', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Приказы на раунд 1' })
    expect(document.getElementById('panel-country')?.hidden).toBe(false)
    expect(document.getElementById('panel-others')?.hidden).toBe(true)
    expect(document.getElementById('panel-news')?.hidden).toBe(true)
    expect(document.getElementById('panel-world')?.hidden).toBe(true)

    // .stack sets display:flex, which used to beat the [hidden] attribute:
    // every panel showed its content at once, whatever the tab.
    await userEvent.click(screen.getByRole('tab', { name: 'Участники' }))
    expect(document.getElementById('panel-country')?.hidden).toBe(true)
    expect(document.getElementById('panel-others')?.hidden).toBe(false)
  })

  it('puts the status numbers and the menu into one sticky header', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    const playhead = document.querySelector('.playhead')
    expect(playhead).toBeTruthy()
    expect(playhead?.querySelector('.statusbar')).toBeTruthy()
    expect(playhead?.querySelector('.tabs')).toBeTruthy()
  })

  it('paints the played nation behind the page', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    const bg = document.querySelector('.flag-bg') as HTMLElement | null
    expect(bg).toBeTruthy()
    // The url rides in the --flag custom property: the element itself paints
    // nothing, its two side pseudo-stripes do.
    expect(bg?.style.getPropertyValue('--flag')).toContain('/flags/ru.svg')
  })

  it('keeps the order draft alive while the player peeks at the other tabs', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Приказы на раунд 1' })

    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()

    // A peek at another tab and back: the draft is still there.
    await userEvent.click(screen.getByRole('tab', { name: 'Новости' }))
    await userEvent.click(screen.getByRole('tab', { name: 'Страна' }))
    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()
  })

  it('survives an observation whose news list is absent', async () => {
    const obs = observation({ me: OBS.me, others: OBS.others })
    delete (obs as { news?: unknown }).news
    answer({ observation: obs })
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    await userEvent.click(screen.getByRole('tab', { name: 'Новости' }))
    expect(screen.getByText('Пока ничего не произошло.')).toBeTruthy()
  })
})

describe('PlayPage when the round turns', () => {
  beforeEach(() => vi.resetAllMocks())

  /** The resolved round's public news: two eco programmes — a green round. */
  const RESOLVED_EVENTS = [
    { schema_version: 1, round: 1, type: 'ecology_changed', actor: null, target: null },
    { schema_version: 1, round: 1, type: 'ecology_changed', actor: null, target: null },
  ] as never

  /** Serve round `first`, then round `second` from the next reload onwards. */
  function answerRounds(first: number, second: number) {
    let round = first
    GET.mockImplementation((path: string) => {
      if (path.endsWith('/observation')) {
        return Promise.resolve({ data: { ...OBS, round } }) as never
      }
      if (path.endsWith('/action-space')) {
        return Promise.resolve({ data: actionSpace({ round }) }) as never
      }
      if (path.endsWith('/events')) {
        return Promise.resolve({ data: RESOLVED_EVENTS }) as never
      }
      // The status is fetched last in each batch: flip the round after it.
      const status = { data: roundStatus({ round }) }
      round = second
      return Promise.resolve(status) as never
    })
  }

  it('starts a new form with an empty draft when the round advances', async () => {
    answerRounds(1, 2)
    renderPage()
    await screen.findByRole('button', { name: 'Отправить приказы' })

    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()

    // The next poll sees round 2.
    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Приказы на раунд 2' })).toBeTruthy(),
    )
    expect(screen.getByText(/Потрачено 0 \$ из/)).toBeTruthy()
  })

  it('greets the new round with the staged summary, quiet on first load', async () => {
    answerRounds(1, 2)
    renderPage()
    await screen.findByRole('button', { name: 'Отправить приказы' })
    // The very first load announces nothing: no round has "turned" yet.
    expect(document.querySelector('.round-summary')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    // The theatre: the standings animate in with the round's character (#5, #6).
    await waitFor(() =>
      expect(document.querySelector('.round-summary')?.textContent).toContain('Итоги раунда 1'),
    )
    // The character of the resolved round reads its line — and it is the word
    // for the events fetched for THAT round (the playtest caught a theatre one
    // round behind its own standings).
    expect(document.querySelector('.rs-character')?.textContent).toContain('Экологический')
    // The standings list is on stage.
    expect(document.querySelectorAll('.rs-standings li').length).toBeGreaterThanOrEqual(2)
  })

  it('the theatre folds by itself after 6.2 s — no stale banner over the next round', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      answerRounds(1, 2)
      renderPage()
      await screen.findByRole('button', { name: 'Отправить приказы' })
      await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
      await waitFor(() =>
        expect(document.querySelector('.round-summary')?.textContent).toContain('Итоги раунда 1'),
      )
      // The card dismisses itself: room projection keeps playing, nobody has to
      // click anything away.
      await vi.advanceTimersByTimeAsync(6300)
      await waitFor(() => expect(document.querySelector('.round-summary')).toBeNull())
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('PlayPage · a quiet refresh', () => {
  beforeEach(() => vi.resetAllMocks())

  it('refreshing within the same round shows no theatre', async () => {
    answer({})
    renderPage()
    await screen.findByRole('heading', { name: 'Россия' })
    const afterMount = GET.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    await waitFor(() => expect(GET.mock.calls.length).toBe(afterMount + 4), { timeout: 5000 })
    // Same round: no theatre, no snapshots.
    expect(screen.queryByText(/Итоги раунда/)).toBeNull()
  })
})
