import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type GameInfo, type RosterPreview } from '../api/client'
import { fakeSession, HOST, renderWithSession } from '../test/session'
import NewGamePage from './NewGamePage'

vi.mock('../api/client', () => ({
  api: { POST: vi.fn() },
  errorMessage: (e: { detail?: string } | undefined) => e?.detail ?? 'Ошибка запроса',
}))
const POST = vi.mocked(api.POST)

/** 40 стран в трёх регионах: пропорции, как в world40.yaml. */
const WORLD: { country_id: string; name: string; region: string }[] = [
  ...Array.from({ length: 8 }, (_, i) => ({
    country_id: `eu${i}`,
    name: `Европа${i}`,
    region: 'europe',
  })),
  ...Array.from({ length: 4 }, (_, i) => ({
    country_id: `as${i}`,
    name: `Азия${i}`,
    region: 'asia',
  })),
  ...Array.from({ length: 3 }, (_, i) => ({
    country_id: `af${i}`,
    name: `Африка${i}`,
    region: 'africa',
  })),
  ...Array.from({ length: 25 }, (_, i) => ({
    country_id: `x${i}`,
    name: `Прочая${i}`,
    region: 'world',
  })),
]

/** Превью на N мест: пропорциональный срез каталога сверху. */
const previewOf = (count: number): RosterPreview => ({
  scenario_id: 'world40',
  count,
  slots: WORLD.slice(0, count),
  by_region: {},
  pool: WORLD.slice(count),
})

const CREATED: GameInfo = {
  id: 'g1',
  title: 'Тест',
  current_round: 1,
  rounds_total: 6,
  scenario_id: 'equal',
  rules_version: '1.0.0',
  mode: 'live',
  phase: 'orders',
  status: 'active',
  seed: 7,
  host_code: 'HOST-AAAAAA',
  players: [
    { country_id: 'russia', name: 'Россия', kind: 'human', join_code: 'RUS-BBBBBB', joined: false },
    { country_id: 'dprk', name: 'КНДР', kind: 'bot', join_code: null, joined: false },
  ],
}

function setup(join = vi.fn().mockResolvedValue(HOST)) {
  return renderWithSession(<Route path="/new" element={<NewGamePage />} />, {
    at: '/new',
    session: fakeSession({ join }),
  })
}

const location = () => screen.getByTestId('location').textContent

describe('NewGamePage', () => {
  beforeEach(() => vi.resetAllMocks())

  it('sends the default form: smolny, seed 1, three default bots', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(POST).toHaveBeenCalledWith('/api/games', {
      body: {
        rules: 'v1.0',
        title: '',
        scenario: 'smolny',
        seed: 1,
        mode: 'live',
        bots: [
          { country_id: 'france', bot: 'ecologist' },
          { country_id: 'iran', bot: 'economist' },
          { country_id: 'dprk', bot: 'aggressor' },
        ],
        // The default body carries no overrides: an older API forbids extra
        // rule inputs and would reject every create (see NewGamePage submit).
        overrides: undefined,
      },
    })
    expect(
      (POST.mock.calls[0][1] as { body: { overrides?: unknown } }).body.overrides,
    ).toBeUndefined()
  })

  it('sends every field the host changed', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    await userEvent.type(screen.getByLabelText('Название'), 'Тест')
    await userEvent.selectOptions(screen.getByLabelText('Сценарий'), 'equal')
    const seed = screen.getByLabelText('Seed (для повторяемости)')
    await userEvent.clear(seed)
    await userEvent.type(seed, '7')
    // Rules, scenario, length and the tech-round select come first; the bots follow.
    const [russia, , france] = screen.getAllByRole('combobox').slice(4)
    await userEvent.selectOptions(russia, 'random')
    await userEvent.selectOptions(france, '')
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))

    expect(POST.mock.calls[0][1]).toMatchObject({
      body: {
        title: 'Тест',
        scenario: 'equal',
        seed: 7,
        bots: [
          { country_id: 'russia', bot: 'random' },
          { country_id: 'iran', bot: 'economist' },
          { country_id: 'dprk', bot: 'aggressor' },
        ],
      },
    })
  })

  it('offers the 40-country tournament scenario and sends it (правила 2.1)', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    await userEvent.selectOptions(screen.getByLabelText('Сценарий'), 'world40')
    // The hint explains what a big world means before the host commits.
    expect(screen.getByText(/40 слотов игроков/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(POST.mock.calls.at(-1)?.[1]).toMatchObject({
      body: { scenario: 'world40', bots: expect.any(Array) },
    })
  })

  it('the tech-round select rides to the API as a rules override', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    await userEvent.selectOptions(screen.getByLabelText('Изучать ядерную технологию с раунда'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(POST.mock.calls[0][1]).toMatchObject({
      body: { overrides: { params: { tech_from_round: 3 } } },
    })
  })

  it('the game-length select rides to the API as a rules override (v2.1 sprint 3)', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    // The host reads how long the evening will be before committing.
    expect(screen.getByText(/Партия идёт ≈ 12–15 минут на раунд/)).toBeTruthy()
    await userEvent.selectOptions(screen.getByLabelText('Длина партии'), '20')
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(POST.mock.calls[0][1]).toMatchObject({
      body: { overrides: { params: { rounds: 20 } } },
    })
  })

  it('can create a rules v2 game: the selector feeds the API body', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    await userEvent.selectOptions(screen.getByLabelText('Правила'), 'v2.0')
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(POST.mock.calls[0][1]).toMatchObject({ body: { rules: 'v2.0' } })
  })

  it('can create a rules v2.1 game with the event deck and UN resolutions', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    setup()
    await userEvent.selectOptions(screen.getByLabelText('Правила'), 'v2.1')
    expect(screen.getByText(/колода событий раунда с правом вето ведущего/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(POST.mock.calls[0][1]).toMatchObject({ body: { rules: 'v2.1' } })
  })

  it('shows "Создаём…" while the request is in flight', async () => {
    let resolve!: (v: unknown) => void
    POST.mockReturnValue(new Promise((r) => (resolve = r)) as never)
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(screen.getByRole('button', { name: 'Создаём…' })).toHaveProperty('disabled', true)
    resolve({ data: CREATED })
    expect(await screen.findByRole('heading', { name: 'Игра создана' })).toBeTruthy()
  })

  it('shows the server error and keeps the form', async () => {
    POST.mockResolvedValue({ data: undefined, error: { detail: 'unknown scenario' } } as never)
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect((await screen.findByRole('alert')).textContent).toBe('unknown scenario')
    expect(screen.getByRole('button', { name: 'Создать' })).toHaveProperty('disabled', false)
  })

  it('after creation shows the codes, hides bot codes, enters as host', async () => {
    POST.mockResolvedValue({ data: CREATED } as never)
    const join = vi.fn().mockResolvedValue(HOST)
    setup(join)
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))

    expect(await screen.findByText('HOST-AAAAAA')).toBeTruthy()
    expect(screen.getByText('RUS-BBBBBB')).toBeTruthy()
    expect(screen.getByText('бот')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Войти как ведущий' }))
    expect(join).toHaveBeenCalledWith('HOST-AAAAAA')
    await waitFor(() => expect(location()).toBe('/host/g1'))
  })

  it('"Войти как ведущий" does nothing if the server returned no host code', async () => {
    POST.mockResolvedValue({ data: { ...CREATED, host_code: null } } as never)
    const join = vi.fn()
    setup(join)
    await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Войти как ведущий' }))
    expect(join).not.toHaveBeenCalled()
  })

  it('links back to the join page', () => {
    setup()
    expect(screen.getByRole('link', { name: 'Назад ко входу по коду' }).getAttribute('href')).toBe(
      '/',
    )
  })

  /** Превью отвечает за /preview (по country_count), создание — за /games. */
  function mockWorldApi(created: GameInfo = CREATED) {
    POST.mockImplementation(((path: string, { body }: { body: { country_count?: number } }) =>
      path === '/api/games/preview'
        ? Promise.resolve({ data: previewOf(body.country_count ?? 40) })
        : Promise.resolve({ data: created })) as never)
  }

  describe('подменю «сколько игроков» (правила 2.1)', () => {
    it('loads the 40-seat preview when the host picks the big world', async () => {
      mockWorldApi()
      setup()
      await userEvent.selectOptions(screen.getByLabelText('Сценарий'), 'world40')
      expect(POST).toHaveBeenCalledWith('/api/games/preview', {
        body: { scenario: 'world40', country_count: 40, seed: 1 },
      })
      expect(await screen.findByText('Состав — 40')).toBeTruthy()
    })

    it('picking 10 seats re-previews and submits the edited roster', async () => {
      mockWorldApi()
      setup()
      await userEvent.selectOptions(screen.getByLabelText('Сценарий'), 'world40')
      await screen.findByText('Состав — 40')
      await userEvent.click(screen.getByRole('button', { name: '10' }))
      expect(POST).toHaveBeenCalledWith('/api/games/preview', {
        body: { scenario: 'world40', country_count: 10, seed: 1 },
      })
      expect(await screen.findByText('Состав — 10')).toBeTruthy()
      // Пропорция по регионам подписана под кнопками.
      expect(screen.getByText(/Европа 8 · Азия 2/)).toBeTruthy()

      await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
      expect(POST.mock.calls.at(-1)?.[1]).toMatchObject({
        body: {
          scenario: 'world40',
          country_ids: WORLD.slice(0, 10).map((c) => c.country_id),
          bots: [],
        },
      })
    })

    it('the host can swap a country, set a bot, remove and add seats', async () => {
      mockWorldApi()
      setup()
      await userEvent.selectOptions(screen.getByLabelText('Сценарий'), 'world40')
      await screen.findByText('Состав — 40')
      await userEvent.click(screen.getByRole('button', { name: '10' }))
      await screen.findByText('Состав — 10')

      // Смена страны: первую строку (Европа0) меняем на свободную из пула.
      await userEvent.selectOptions(screen.getByLabelText('Страна участника 1'), 'Прочая0')
      // Тип участника: вторую строку отдаём боту.
      await userEvent.selectOptions(screen.getByLabelText('Тип участника 2'), 'бот: aggressor')
      // Удаляем третью.
      await userEvent.click(screen.getByRole('button', { name: 'Удалить участника 3' }))
      expect(await screen.findByText('Состав — 9')).toBeTruthy()
      // Добавляем новую страну из пула.
      await userEvent.click(screen.getByRole('button', { name: '+ добавить страну' }))
      expect(await screen.findByText('Состав — 10')).toBeTruthy()

      await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
      expect(POST.mock.calls.at(-1)?.[1]).toMatchObject({
        body: {
          country_ids: expect.arrayContaining(['x0', 'eu1']),
          bots: [{ country_id: 'eu1', bot: 'aggressor' }],
        },
      })
      const ids = (POST.mock.calls.at(-1)?.[1] as unknown as { body: { country_ids: string[] } })
        .body.country_ids
      expect(ids).toHaveLength(10)
      // Страны в ростере не повторяются.
      expect(new Set(ids).size).toBe(10)
    })

    it('shows the preview failure without breaking the create', async () => {
      POST.mockImplementation(((path: string) =>
        path === '/api/games/preview'
          ? Promise.resolve({ data: undefined, error: { detail: 'нет такого сценария' } })
          : Promise.resolve({ data: CREATED })) as never)
      setup()
      await userEvent.selectOptions(screen.getByLabelText('Сценарий'), 'world40')
      expect(await screen.findByText('нет такого сценария')).toBeTruthy()
      // Без превью создание не прикладывает country_ids.
      await userEvent.click(screen.getByRole('button', { name: 'Создать' }))
      const body = (POST.mock.calls.at(-1)?.[1] as unknown as { body: Record<string, unknown> })
        .body
      expect(body).not.toHaveProperty('country_ids')
    })
  })
})
