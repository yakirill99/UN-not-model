import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import { actionSpace, option } from '../test/actions'
import { foreign, me, observation, ownCity } from '../test/observation'
import OrdersForm from './OrdersForm'

vi.mock('../api/client', () => ({
  api: { PUT: vi.fn() },
  errorMessage: (e: { detail?: string } | undefined) => e?.detail ?? 'Ошибка запроса',
  orderErrors: (e: unknown) =>
    e &&
    typeof e === 'object' &&
    'errors' in e &&
    Array.isArray((e as { errors: unknown[] }).errors)
      ? (e as { errors: { action: string; target?: string | null; reason: string }[] }).errors
      : [],
}))
const PUT = vi.mocked(api.PUT)

/** Russia with two cities, the USA with one — matches the ids in actionSpace(). */
const OBS = observation({
  me: me({ cities: [ownCity(), ownCity({ id: 'spb', name: 'Петербург' })] }),
  others: [
    foreign({
      cities: [
        { id: 'nyc', name: 'Нью-Йорк', destroyed: false, life_level: 6000 },
        { id: 'la', name: 'Лос-Анджелес', destroyed: false, life_level: 5000 },
      ],
    }),
  ],
})

function setup(space = actionSpace(), onSubmitted = vi.fn()) {
  render(<OrdersForm gameId="g1" space={space} observation={OBS} onSubmitted={onSubmitted} />)
  return onSubmitted
}

const submitButton = () => screen.getByRole('button', { name: 'Отправить приказы' })
const body = () => PUT.mock.calls[0][1]!.body

describe('OrdersForm', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    PUT.mockResolvedValue({ data: undefined, error: undefined } as never)
  })

  it('refuses to send an empty order', () => {
    setup()
    expect(submitButton()).toHaveProperty('disabled', true)
  })

  it('renders exactly ONE submit button (репорт 2026-12-03: команды видели две)', () => {
    const { container } = render(
      <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
    )
    // Проверка на уровне DOM, не a11y-дерева: прошлый дубль прятался
    // aria-hidden и потому тестами не ловился, хотя на экране висел.
    expect(container.querySelectorAll('button[type="submit"]')).toHaveLength(1)
  })

  it('names every action with its price from the rules', () => {
    setup()
    expect(screen.getByText(/Инвестировать в развитие города/)).toBeTruthy()
    expect(screen.getByText('150 $')).toBeTruthy()
    expect(screen.getByText(/Запустить экологическую программу/)).toBeTruthy()
    expect(screen.getByText('200 $')).toBeTruthy()
  })

  it('shows own cities by name and foreign cities with their country', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          strike: option({
            ...actionSpace().actions.strike,
            available: true,
            reason: null,
            targets: ['nyc'],
            max_count: 1,
          }),
        },
      }),
    )
    expect(screen.getAllByText('Москва').length).toBeGreaterThan(0)
    expect(screen.getByText('США, Нью-Йорк')).toBeTruthy()
  })

  it('counts spending as the player picks targets', async () => {
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()
  })

  it('blocks submission over budget and says by how much', async () => {
    setup(actionSpace({ budget: 200 }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Петербург' })[0])
    expect(screen.getByText(/Расходы превышают бюджет на 100 \$/)).toBeTruthy()
    expect(submitButton()).toHaveProperty('disabled', true)
  })

  it('sends exactly what the player filled in', async () => {
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(screen.getByRole('button', { name: 'Добавить программу' }))
    await userEvent.click(screen.getByLabelText('Разработать в этом раунде'))
    await userEvent.click(submitButton())

    expect(PUT).toHaveBeenCalledWith('/api/games/{game_id}/orders', {
      params: { path: { game_id: 'g1' } },
      body: {
        invest: ['moscow', 'moscow'],
        eco_programs: 1,
        nuclear_tech: true,
        bombs: 0,
        strikes: [],
        shields: [],
        sanctions: [],
        aid: {},
        social_program: false,
        resolution: null,
        resolution_target: null,
        resolution_vote: null,
      },
    })
  })

  it('sends shields, sanctions and aid', async () => {
    setup()
    const shield = screen.getByText(/Построить ядерный щит/).closest('section')!
    await userEvent.click(within(shield).getByLabelText('Петербург'))
    const sanction = screen.getByText(/Наложить экономические санкции/).closest('section')!
    await userEvent.click(within(sanction).getByLabelText('США'))
    const aid = screen.getByText(/Материальная помощь/).closest('section')!
    await userEvent.click(within(aid).getByRole('button', { name: 'Добавить помощь США' }))
    await userEvent.click(submitButton())

    expect(body()).toMatchObject({ shields: ['spb'], sanctions: ['usa'], aid: { usa: 50 } })
  })

  it('moves aid in fifty-dollar steps and stops at the budget', async () => {
    setup(actionSpace({ budget: 80 }))
    const aid = screen.getByText(/Материальная помощь/).closest('section')!
    const plus = within(aid).getByRole('button', { name: 'Добавить помощь США' })
    const minus = within(aid).getByRole('button', { name: 'Убрать помощь США' })

    await userEvent.click(plus)
    expect(screen.getByText(/Потрачено 50 \$ из/)).toBeTruthy()
    expect(minus).toHaveProperty('disabled', false)

    // 50 + 50 would overshoot the 80 $ left, so the second click lands on 80.
    await userEvent.click(plus)
    expect(screen.getByText(/Потрачено 80 \$ из/)).toBeTruthy()
    expect(plus).toHaveProperty('disabled', true)
    expect(submitButton()).toHaveProperty('disabled', false)

    await userEvent.click(minus)
    expect(screen.getByText(/Потрачено 30 \$ из/)).toBeTruthy()
  })

  it('confirms a successful submission and tells the player it can be replaced', async () => {
    const onSubmitted = setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())
    expect(
      await screen.findByText('Принято — ждём остальных. Можно переотправить до конца раунда.'),
    ).toBeTruthy()
    expect(onSubmitted).toHaveBeenCalledOnce()
  })

  it('drops the confirmation once the draft changes again', async () => {
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())
    await screen.findByText(/Принято — ждём остальных/)
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Петербург' })[0])
    expect(screen.queryByText(/Принято — ждём остальных/)).toBeNull()
  })

  it('shows "Отправляем…" while the request is in flight', async () => {
    let resolve!: (v: unknown) => void
    PUT.mockReturnValue(new Promise((r) => (resolve = r)) as never)
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())
    expect(screen.getByRole('button', { name: 'Отправляем…' })).toHaveProperty('disabled', true)
    resolve({ error: undefined })
    await waitFor(() => expect(screen.getByText(/Принято — ждём остальных/)).toBeTruthy())
  })

  it('puts a rejection from the engine under the action it belongs to', async () => {
    PUT.mockResolvedValue({
      error: {
        detail: 'orders rejected',
        errors: [{ action: 'invest', target: 'moscow', reason: 'limit_exceeded' }],
      },
    } as never)
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())

    const invest = screen.getByText(/Инвестировать/).closest('section')!
    expect(within(invest).getByRole('alert').textContent).toBe('Москва, превышен лимит на раунд')
  })

  it('joins several rejections of one action', async () => {
    PUT.mockResolvedValue({
      error: {
        errors: [
          { action: 'aid', target: 'usa', reason: 'below_minimum' },
          { action: 'aid', reason: 'limit_exceeded' },
        ],
      },
    } as never)
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())

    const aid = screen.getByText(/Материальная помощь/).closest('section')!
    expect(within(aid).getByRole('alert').textContent).toBe(
      'США, сумма меньше минимальной; превышен лимит на раунд',
    )
  })

  it('falls back to the plain message when the error carries no errors[]', async () => {
    PUT.mockResolvedValue({ error: { detail: 'orders are closed: phase is resolving' } } as never)
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())
    expect((await screen.findByRole('alert')).textContent).toBe(
      'orders are closed: phase is resolving',
    )
  })

  it('clears previous rejections on the next attempt', async () => {
    PUT.mockResolvedValueOnce({
      error: { errors: [{ action: 'invest', reason: 'limit_exceeded' }] },
    } as never).mockResolvedValueOnce({ error: undefined } as never)
    setup()
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())
    await screen.findByRole('alert')
    await userEvent.click(submitButton())
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('greys out an action the engine blocked and hides its controls', () => {
    setup()
    const bomb = screen.getByText(/Произвести ядерные бомбы/).closest('section')!
    expect(bomb.className).toContain('off')
    expect(screen.getByText('нужна ядерная технология')).toBeTruthy()
    expect(within(bomb).queryByRole('spinbutton')).toBeNull()
  })

  it('shows the per-round cap on bombs', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          bomb: option({ ...actionSpace().actions.bomb, available: true, reason: null }),
        },
      }),
    )
    expect(screen.getByText(/Бомбы 0 из 3/)).toBeTruthy()
  })

  it('skips an action the rules do not define at all', () => {
    const space = actionSpace()
    delete (space.actions as Record<string, unknown>).aid
    setup(space)
    expect(screen.queryByText(/Материальная помощь/)).toBeNull()
  })

  it('steps bombs only via buttons and never below zero', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          bomb: option({ ...actionSpace().actions.bomb, available: true, reason: null }),
        },
      }),
    )
    const minus = screen.getByRole('button', { name: 'Убрать бомбу' })
    expect(minus).toHaveProperty('disabled', true)
    const plus = screen.getByRole('button', { name: 'Добавить бомбу' })
    fireEvent.click(plus)
    fireEvent.click(plus)
    expect(screen.getByText(/Потрачено 300 \$ из/)).toBeTruthy()
    fireEvent.click(minus)
    fireEvent.click(minus)
    expect(screen.getByText(/Потрачено 0 \$ из/)).toBeTruthy()
    expect(minus).toHaveProperty('disabled', true)
  })

  it('names an unknown target id instead of hiding the rejection', async () => {
    PUT.mockResolvedValue({
      error: { errors: [{ action: 'strike', target: 'atlantis', reason: 'invalid_target' }] },
    } as never)
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          strike: option({
            ...actionSpace().actions.strike,
            available: true,
            reason: null,
            targets: ['nyc'],
            max_count: 1,
          }),
        },
      }),
    )
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])
    await userEvent.click(submitButton())
    const strike = screen.getByText(/Нанести ядерный удар/).closest('section')!
    expect(within(strike).getByRole('alert').textContent).toBe('atlantis, недопустимая цель')
  })

  it('renders an aid field with no targets at all', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          aid: option({ ...actionSpace().actions.aid, targets: null }),
        },
      }),
    )
    const aid = screen.getByText(/Материальная помощь/).closest('section')!
    expect(within(aid).queryAllByRole('button')).toHaveLength(0)
  })

  it('renders toggles with no targets at all', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          shield: option({ ...actionSpace().actions.shield, targets: null }),
        },
      }),
    )
    const shield = screen.getByText(/Построить ядерный щит/).closest('section')!
    expect(within(shield).queryAllByRole('checkbox')).toHaveLength(0)
  })

  it('steps eco programs only via buttons and never below zero', () => {
    setup()
    const minus = screen.getByRole('button', { name: 'Убрать программу' })
    expect(minus).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: 'Добавить программу' }))
    expect(screen.getByText(/Потрачено 200 \$ из/)).toBeTruthy()
    fireEvent.click(minus)
    expect(screen.getByText(/Потрачено 0 \$ из/)).toBeTruthy()
    expect(minus).toHaveProperty('disabled', true)
  })

  it('leaves the bomb field uncapped when the rules set no per-round limit', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          bomb: option({
            ...actionSpace().actions.bomb,
            available: true,
            reason: null,
            max_count: null,
          }),
        },
      }),
    )
    expect(screen.getByText(/лимита нет/)).toBeTruthy()
    // Without a cap the plus button keeps working past any count.
    expect(screen.getByRole('button', { name: 'Добавить бомбу' })).toHaveProperty('disabled', false)
  })

  it('stops the bomb stepper at the per-round cap', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          bomb: option({ ...actionSpace().actions.bomb, available: true, reason: null }),
        },
      }),
    )
    const plus = screen.getByRole('button', { name: 'Добавить бомбу' })
    fireEvent.click(plus)
    fireEvent.click(plus)
    fireEvent.click(plus)
    expect(screen.getByText(/Бомбы 3 из 3/)).toBeTruthy()
    expect(plus).toHaveProperty('disabled', true)
    expect(screen.getByText(/Потрачено 450 \$ из/)).toBeTruthy()
  })
})

describe('OrdersForm when the action space changes under it', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    PUT.mockResolvedValue({ data: undefined, error: undefined } as never)
  })

  const alreadyOwned = () =>
    actionSpace({
      actions: {
        ...actionSpace().actions,
        nuclear_tech: option({
          ...actionSpace().actions.nuclear_tech,
          available: false,
          reason: 'already_owned',
        }),
      },
    })

  // The reported bug: the technology was developed last round, its checkbox is hidden,
  // and the tick left in the draft kept charging 500$ so orders could never be sent.
  it('drops a technology the player developed, so orders can be sent again', async () => {
    const { rerender } = render(
      <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
    )
    await userEvent.click(screen.getByLabelText('Разработать в этом раунде'))
    expect(screen.getByText(/Потрачено 500 \$ из/)).toBeTruthy()

    rerender(
      <OrdersForm gameId="g1" space={alreadyOwned()} observation={OBS} onSubmitted={vi.fn()} />,
    )

    expect(screen.getByText(/Потрачено 0 \$ из/)).toBeTruthy()
    expect(screen.getByText('уже есть')).toBeTruthy()
    expect(submitButton()).toHaveProperty('disabled', true)

    // And a fresh pick is sendable: the draft is empty, not stuck.
    const shield = screen.getByText(/Построить ядерный щит/).closest('section')!
    await userEvent.click(within(shield).getByLabelText('Москва'))
    expect(submitButton()).toHaveProperty('disabled', false)
  })

  it('sends nothing the rules dropped', async () => {
    const { rerender } = render(
      <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
    )
    await userEvent.click(screen.getByLabelText('Разработать в этом раунде'))
    const shield = screen.getByText(/Построить ядерный щит/).closest('section')!
    await userEvent.click(within(shield).getByLabelText('Москва'))

    rerender(
      <OrdersForm gameId="g1" space={alreadyOwned()} observation={OBS} onSubmitted={vi.fn()} />,
    )
    await userEvent.click(submitButton())

    expect(body()).toMatchObject({ nuclear_tech: false, shields: ['moscow'] })
  })

  it('drops bombs the engine stops offering', async () => {
    const withBombs = actionSpace({
      actions: {
        ...actionSpace().actions,
        bomb: option({ ...actionSpace().actions.bomb, available: true, reason: null }),
      },
    })
    const { rerender } = render(
      <OrdersForm gameId="g1" space={withBombs} observation={OBS} onSubmitted={vi.fn()} />,
    )
    const plus = screen.getByRole('button', { name: 'Добавить бомбу' })
    fireEvent.click(plus)
    fireEvent.click(plus)
    expect(screen.getByText(/Потрачено 300 \$ из/)).toBeTruthy()

    rerender(
      <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
    )

    expect(screen.getByText(/Потрачено 0 \$ из/)).toBeTruthy()
    expect(screen.getByText('нужна ядерная технология')).toBeTruthy()
  })

  it('drops a target that is gone from the new targets list', async () => {
    const { rerender } = render(
      <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
    )
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Петербург' })[0])
    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()

    rerender(
      <OrdersForm
        gameId="g1"
        space={actionSpace({
          actions: {
            ...actionSpace().actions,
            invest: option({ ...actionSpace().actions.invest, targets: ['moscow'] }),
          },
        })}
        observation={OBS}
        onSubmitted={vi.fn()}
      />,
    )

    expect(screen.getByText(/Потрачено 0 \$ из/)).toBeTruthy()
  })

  it('keeps the draft when the new space allows it', async () => {
    const { rerender } = render(
      <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
    )
    await userEvent.click(screen.getAllByRole('button', { name: 'Добавить Москва' })[0])

    rerender(
      <OrdersForm
        gameId="g1"
        space={actionSpace({ budget: 2000 })}
        observation={OBS}
        onSubmitted={vi.fn()}
      />,
    )

    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()
  })

  it('clamps the bomb draft when the cap drops under it', () => {
    const wide = actionSpace({
      actions: {
        ...actionSpace().actions,
        bomb: option({ ...actionSpace().actions.bomb, available: true, reason: null }),
      },
    })
    const { rerender } = render(
      <OrdersForm gameId="g1" space={wide} observation={OBS} onSubmitted={vi.fn()} />,
    )
    const plus = screen.getByRole('button', { name: 'Добавить бомбу' })
    fireEvent.click(plus)
    fireEvent.click(plus)
    fireEvent.click(plus)
    expect(screen.getByText(/Потрачено 450 \$ из/)).toBeTruthy()

    rerender(
      <OrdersForm
        gameId="g1"
        space={actionSpace({
          actions: {
            ...actionSpace().actions,
            bomb: option({
              ...actionSpace().actions.bomb,
              available: true,
              reason: null,
              max_count: 1,
            }),
          },
        })}
        observation={OBS}
        onSubmitted={vi.fn()}
      />,
    )

    expect(screen.getByText(/Потрачено 150 \$ из/)).toBeTruthy()
    expect(screen.getByText(/Бомбы 1 из 1/)).toBeTruthy()
  })

  describe('OrdersForm · v2 extras', () => {
    beforeEach(() => {
      vi.resetAllMocks()
      PUT.mockResolvedValue({ data: {} } as never)
    })

    const v2Space = () => {
      const base = actionSpace()
      return actionSpace({
        un: true,
        actions: {
          ...base.actions,
          social_program: option({
            id: 'social_program',
            cost: 300,
            ui: { title: 'Запустить социальную программу', emoji: '🏠', description: '' },
          }),
        },
      })
    }

    it('a v2 space with «un» renders the Security Council panel on the same form', () => {
      setup(v2Space())
      expect(screen.getByRole('region', { name: 'Совет Безопасности ООН' })).toBeTruthy()
      // v1 space: no panel.
      const { container } = render(
        <OrdersForm gameId="g1" space={actionSpace()} observation={OBS} onSubmitted={vi.fn()} />,
      )
      expect(container.querySelector('.un-panel')).toBeNull()
    })

    it('the social programme is a plain checkbox and rides in the draft', async () => {
      const onSubmitted = vi.fn()
      setup(v2Space(), onSubmitted)
      const box = screen.getByRole('checkbox', {
        name: 'Запустить в этом раунде',
      }) as HTMLInputElement
      expect(box.checked).toBe(false)
      await userEvent.click(box)
      expect(box.checked).toBe(true)
    })
  })
})

describe('OrdersForm · UN panel patching', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    PUT.mockResolvedValue({ data: {} } as never)
  })

  it('choosing a resolution inside the panel lands in the form draft', async () => {
    const base = actionSpace()
    setup(actionSpace({ un: true, actions: { ...base.actions } }))
    const menu = (await screen.findAllByRole('combobox'))[0] as HTMLSelectElement
    await userEvent.selectOptions(menu, 'moratorium')
    expect(menu.value).toBe('moratorium')
    expect(
      screen.getByText('Запрещает производить бомбы и разрабатывать технологию, 2 раунда'),
    ).toBeTruthy()
  })
})

describe('OrdersForm · diminishing investment returns (v2)', () => {
  it('prints the gain each city earns right now when the rules tier it', () => {
    setup(
      actionSpace({
        actions: {
          ...actionSpace().actions,
          invest: option({
            ...actionSpace().actions.invest,
            gain_tiers: [
              { up_to: 100, gain: 15 },
              { up_to: 150, gain: 10 },
              { up_to: null, gain: 5 },
            ],
          }),
        },
      }),
    )
    // The playtest «не заметно, чтобы оно регало»: both fixture cities sit at
    // 70 % development, the first tier applies and the row says so.
    expect(screen.getAllByText(/70 % → \+15/).length).toBe(2)
  })

  it('a developed city reads the second tier, a topped-out one the open tier', () => {
    // The whole point of diminishing returns: the SAME action pays less as the
    // city grows. The row must follow the city into the next bracket.
    const developed = observation({
      me: me({ cities: [ownCity({ development: 105 }), ownCity({ id: 'spb', development: 160 })] }),
      others: [foreign()],
    })
    render(
      <OrdersForm
        gameId="g1"
        space={actionSpace({
          actions: {
            ...actionSpace().actions,
            invest: option({
              ...actionSpace().actions.invest,
              gain_tiers: [
                { up_to: 100, gain: 15 },
                { up_to: 150, gain: 10 },
                { up_to: null, gain: 5 },
              ],
            }),
          },
        })}
        observation={developed}
        onSubmitted={vi.fn()}
      />,
    )
    expect(screen.getByText(/105 % → \+10/)).toBeTruthy()
    expect(screen.getByText(/160 % → \+5/)).toBeTruthy()
  })

  it('a city past every bound tier in a table without an open one shows no note', () => {
    // A rules edition that ends its tiers without the open {up_to: null} row:
    // invest no longer regains anything there, and the row must not promise a gain.
    const developed = observation({
      me: me({ cities: [ownCity({ development: 155 })] }),
      others: [foreign()],
    })
    const { container } = render(
      <OrdersForm
        gameId="g1"
        space={actionSpace({
          actions: {
            ...actionSpace().actions,
            invest: option({
              ...actionSpace().actions.invest,
              gain_tiers: [
                { up_to: 100, gain: 15 },
                { up_to: 150, gain: 10 },
              ],
            }),
          },
        })}
        observation={developed}
        onSubmitted={vi.fn()}
      />,
    )
    expect(/→ \+/.test(container.textContent ?? '')).toBe(false)
  })

  it('shows no gain note in v1 games (no tiers)', () => {
    setup()
    expect(screen.queryByText(/→ \+/)).toBeNull()
  })
})
