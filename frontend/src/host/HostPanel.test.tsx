import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type RoundStatus } from '../api/client'
import { gameInfo, hostStatus } from '../test/host'
import HostPanel from './HostPanel'

vi.mock('../api/client', () => ({
  api: { POST: vi.fn() },
  errorMessage: (e: { detail?: string } | undefined) => e?.detail ?? 'Ошибка запроса',
}))
const POST = vi.mocked(api.POST)

const RESULT = {
  round: 1,
  events: 12,
  next_round: 2,
  finished: false,
  standings: [
    ['usa', 6000],
    ['russia', 4567],
  ] as [string, number][],
}

function setup(over: { game?: ReturnType<typeof gameInfo>; status?: RoundStatus | null } = {}) {
  const onChanged = vi.fn()
  render(
    <HostPanel
      gameId="g1"
      game={over.game ?? gameInfo()}
      status={over.status === undefined ? hostStatus() : over.status}
      onChanged={onChanged}
    />,
  )
  return onChanged
}

// D4.4: кнопка опасного действия сначала открывает подтверждение
async function clickResolve(label: string) {
  await userEvent.click(screen.getByRole('button', { name: label }))
  await userEvent.click(screen.getByRole('button', { name: 'Подвести итоги' }))
}

describe('HostPanel', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    POST.mockResolvedValue({ data: RESULT } as never)
  })

  it('shows the round, the phase and how many teams are ready', () => {
    setup()
    expect(screen.getByText('1')).toBeTruthy()
    expect(screen.getByText('/ 6')).toBeTruthy()
    expect(screen.getByText('приём приказов')).toBeTruthy()
    expect(screen.getByText('приём приказов')).toBeTruthy()
    expect(screen.getByText(/Приказы отправили 0 из 2/)).toBeTruthy()
    // A short evening party needs no timing lecture.
    expect(screen.queryByText(/час/)).toBeNull()
  })

  it('a long party states how long it runs (v2.1 sprint 3)', () => {
    setup({ game: gameInfo({ rounds_total: 20, current_round: 7 }) })
    expect(screen.getByText('7')).toBeTruthy()
    expect(screen.getByText('/ 20')).toBeTruthy()
    expect(screen.getByText(/≈ 4–5 часов/)).toBeTruthy()
  })

  it('offers to resolve without waiting for everyone', () => {
    setup()
    expect(screen.getByText(/можно подвести итоги и без них/)).toBeTruthy()
  })

  it('drops the hint once every human has submitted', () => {
    setup({ status: hostStatus({ submitted: { russia: true, usa: true, dprk: true } }) })
    expect(screen.getByText('Приказы отправили 2 из 2')).toBeTruthy()
    expect(screen.queryByText(/без них/)).toBeNull()
  })

  it('resolves the round the host sees, not the one the server may have moved to', async () => {
    setup({ game: gameInfo({ current_round: 3 }), status: hostStatus({ round: 3 }) })
    await clickResolve('Подвести итоги раунда 3')
    expect(POST).toHaveBeenCalledWith('/api/games/{game_id}/rounds/{number}/resolve', {
      params: { path: { game_id: 'g1', number: 3 } },
    })
  })

  it('reports the result and the standings', async () => {
    const onChanged = setup()
    await clickResolve('Подвести итоги раунда 1')
    expect(await screen.findByText(/Раунд 1 завершён: событий 12/)).toBeTruthy()
    expect(screen.getByText(/Следующий раунд — 2/)).toBeTruthy()
    expect(screen.getByText('60.00 %')).toBeTruthy()
    expect(onChanged).toHaveBeenCalledOnce()
  })

  it('says when the last round is over instead of promising the next one', async () => {
    POST.mockResolvedValue({
      data: { ...RESULT, round: 6, next_round: null, finished: true },
    } as never)
    setup({ game: gameInfo({ current_round: 6 }), status: hostStatus({ round: 6 }) })
    await clickResolve('Подвести итоги раунда 6')
    expect(await screen.findByText(/Это был последний раунд/)).toBeTruthy()
    expect(screen.queryByText(/Следующий раунд/)).toBeNull()
  })

  it('locks the button while resolving, so one click cannot resolve twice', async () => {
    let resolve!: (v: unknown) => void
    POST.mockReturnValue(new Promise((r) => (resolve = r)) as never)
    setup()
    await clickResolve('Подвести итоги раунда 1')
    expect(screen.getByRole('button', { name: 'Подводим итоги…' })).toHaveProperty('disabled', true)
    resolve({ data: RESULT })
    await waitFor(() => expect(screen.getByText(/Раунд 1 завершён/)).toBeTruthy())
  })

  it('shows the conflict when the round was already resolved elsewhere', async () => {
    POST.mockResolvedValue({
      data: undefined,
      error: { detail: 'round 1 is already resolved; current round is 2' },
    } as never)
    const onChanged = setup()
    await clickResolve('Подвести итоги раунда 1')
    expect((await screen.findByRole('alert')).textContent).toBe(
      'round 1 is already resolved; current round is 2',
    )
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('hides the button while the engine is resolving', () => {
    setup({ status: hostStatus({ phase: 'resolving' }) })
    expect(screen.queryByRole('button', { name: /Подвести итоги/ })).toBeNull()
    expect(screen.getByText('Итоги уже подводятся, обновите страницу.')).toBeTruthy()
  })

  it('hides the button for good once the game is finished', () => {
    setup({ game: gameInfo({ phase: 'done' }), status: hostStatus({ phase: 'done' }) })
    expect(screen.getByText('Игра завершена.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Подвести итоги/ })).toBeNull()
  })

  it('falls back to the game phase when the round status is unknown', () => {
    setup({ status: null })
    expect(screen.getByText('приём приказов')).toBeTruthy()
    expect(screen.getByText('Итоги уже подводятся, обновите страницу.')).toBeTruthy()
  })

  it('awards the laugh prize for the current round', async () => {
    const onChanged = setup()
    await userEvent.click(within(screen.getByText(/Россия/).closest('tr')!).getByRole('button'))
    expect(POST).toHaveBeenCalledWith('/api/games/{game_id}/rounds/{number}/laugh', {
      params: { path: { game_id: 'g1', number: 1 }, query: { country_id: 'russia' } },
    })
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
  })

  it('sends an empty query to take the prize back', async () => {
    setup({ status: hostStatus({ laugh_winner: 'russia' }) })
    await userEvent.click(screen.getByRole('button', { name: 'Снять' }))
    expect(POST).toHaveBeenCalledWith('/api/games/{game_id}/rounds/{number}/laugh', {
      params: { path: { game_id: 'g1', number: 1 }, query: {} },
    })
  })

  it('reports a failed prize award', async () => {
    POST.mockResolvedValue({ data: undefined, error: { detail: 'no country atlantis' } } as never)
    const onChanged = setup()
    await userEvent.click(within(screen.getByText(/Россия/).closest('tr')!).getByRole('button'))
    expect((await screen.findByRole('alert')).textContent).toBe('no country atlantis')
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe('HostPanel · the event card (v2.1)', () => {
  const CARD = {
    id: 'oil_shock',
    emoji: '🛢️',
    title: 'Нефтяной шок',
    description: 'Россия и Иран +150$, остальные −100$',
    replaced: false,
  }

  it('shows the card with the veto button while it is fresh', () => {
    setup({ status: hostStatus({ event: CARD }) })
    expect(screen.getByText(/Событие раунда:/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Другое событие (случайно)' })).toBeTruthy()
  })

  it('re-draws the card from its own stream', async () => {
    POST.mockResolvedValue({ data: undefined } as never)
    const onChanged = setup({ status: hostStatus({ event: CARD }) })
    await userEvent.click(screen.getByRole('button', { name: 'Другое событие (случайно)' }))
    expect(POST).toHaveBeenCalledWith('/api/games/{game_id}/event/replace', {
      params: { path: { game_id: 'g1' } },
    })
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
  })

  it('a failed re-draw reports the reason and keeps the old card', async () => {
    POST.mockResolvedValue({ error: { detail: 'уже израсходовано' } } as never)
    const onChanged = setup({ status: hostStatus({ event: CARD }) })
    await userEvent.click(screen.getByRole('button', { name: 'Другое событие (случайно)' }))
    expect((await screen.findByRole('alert')).textContent).toBe('уже израсходовано')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('hides the veto once the card is replaced', () => {
    setup({ status: hostStatus({ event: { ...CARD, replaced: true } }) })
    expect(screen.getByText(/карта заменена/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Другое событие (случайно)' })).toBeNull()
  })

  it('no card, no veto: the panel stays as in v2.0', () => {
    setup({ status: hostStatus({ event: null }) })
    expect(screen.queryByText(/Событие раунда:/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Другое событие (случайно)' })).toBeNull()
  })

  it('no deck in the status, no manual picker (v1/v2.0 games)', () => {
    setup({ status: hostStatus({ event: CARD, deck: [] }) })
    expect(screen.queryByLabelText(/Событие вручную/)).toBeNull()
  })

  it('the host puts ANY deck card on the table (репорт 2026-12-08, п.6)', async () => {
    POST.mockResolvedValue({ data: undefined } as never)
    const onChanged = setup({
      status: hostStatus({
        event: CARD,
        deck: [CARD, { ...CARD, id: 'pandemic', emoji: '🦠', title: 'Пандемия' }],
      }),
    })
    const select = screen.getByLabelText(/Событие вручную/) as HTMLSelectElement
    await userEvent.selectOptions(select, 'pandemic')
    expect(POST).toHaveBeenCalledWith('/api/games/{game_id}/event/choose', {
      params: { path: { game_id: 'g1' } },
      body: { card_id: 'pandemic' },
    })
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
  })

  it('clearing the picker returns the round to the automatic draw', async () => {
    POST.mockResolvedValue({ data: undefined } as never)
    setup({
      status: hostStatus({
        event: CARD,
        event_choice: 'pandemic',
        deck: [CARD, { ...CARD, id: 'pandemic', title: 'Пандемия' }],
      }),
    })
    const select = screen.getByLabelText(/Событие вручную/) as HTMLSelectElement
    expect(select.value).toBe('pandemic')
    await userEvent.selectOptions(select, '')
    expect(POST).toHaveBeenCalledWith('/api/games/{game_id}/event/choose', {
      params: { path: { game_id: 'g1' } },
      body: { card_id: null },
    })
  })

  it('a failed pick reports the reason and keeps the selection', async () => {
    POST.mockResolvedValue({ error: { detail: 'карта не из колоды' } } as never)
    const onChanged = setup({
      status: hostStatus({
        event: CARD,
        deck: [CARD, { ...CARD, id: 'pandemic', title: 'Пандемия' }],
      }),
    })
    await userEvent.selectOptions(screen.getByLabelText(/Событие вручную/), 'pandemic')
    expect((await screen.findByRole('alert')).textContent).toBe('карта не из колоды')
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe('HostPanel · журнал партии', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    POST.mockResolvedValue({ data: RESULT } as never)
  })

  it('the host can download the whole game log as a file', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['{}'])),
    })
    vi.stubGlobal('fetch', fetchMock)
    const click = vi.fn()
    const realCreate = document.createElement.bind(document)
    const createSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tag: string) =>
        tag === 'a' ? ({ click } as unknown as HTMLElement) : realCreate(tag),
      )
    const url = URL as { createObjectURL?: unknown; revokeObjectURL?: unknown }
    url.createObjectURL = vi.fn().mockReturnValue('blob:log')
    url.revokeObjectURL = vi.fn()
    try {
      setup()
      await userEvent.click(screen.getByRole('button', { name: 'Скачать лог партии' }))
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith('/api/games/g1/export', {
          credentials: 'include',
          headers: { accept: 'application/json' },
        }),
      )
      expect(click).toHaveBeenCalled()
    } finally {
      createSpy.mockRestore()
      vi.unstubAllGlobals()
      delete url.createObjectURL
      delete url.revokeObjectURL
    }
  })
})

describe('HostPanel · v2 pick label', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    POST.mockResolvedValue({ data: RESULT } as never)
  })

  it('a v2 game calls the public vote «Харизма раунда»', () => {
    setup({ game: gameInfo({ rules_version: '2.0.0' }) })
    expect(screen.getAllByRole('button', { name: 'Харизма раунда' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Приз за юмор' })).toBeNull()
  })
})
