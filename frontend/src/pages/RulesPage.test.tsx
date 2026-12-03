import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import RulesPage from './RulesPage'
import WhereAmI from '../test/WhereAmI'
import rulesV1 from '../rules/rules-v1.0.json'
import rulesV2 from '../rules/rules-v2.0.json'

// vi.mock is hoisted to the top level: a later edition may add an action the
// display order has never heard of; the leftover branch must keep it visible
// instead of silently dropping it from the table. The second injected action
// carries every limit field at once — the human line must spell them all out.
vi.mock('../rules/rules-v2.0.json', async (importOriginal) => {
  const real = (await importOriginal()) as typeof rulesV2
  const v2 = structuredClone(real)
  ;(v2.actions as Record<string, unknown>).teleport = {
    title: 'Организовать телепорт',
    cost: 100,
    effect: { development: 5 },
  }
  ;(v2.actions as Record<string, unknown>).civil_drill = {
    title: 'Учения гражданской обороны',
    cost: 0,
    max_per_round: 2,
    max_per_city_per_round: 1,
    max_per_target_city_per_round: 1,
    min_amount: 50,
    once_per_game: true,
    target: 'own_city',
    usable: 'next_round',
    active: 'same_round',
    duration_rounds: 3,
  }
  return { default: v2 }
})

describe('RulesPage', () => {
  it('shows the rules version and the numbers the engine enforces', () => {
    const { container } = render(
      <MemoryRouter>
        <RulesPage />
      </MemoryRouter>,
    )
    const text = container.textContent ?? ''
    expect(text).toContain(`Версия ${rulesV1.version}`)
    // The income line spells the real coefficients out.
    expect(text).toContain(`${rulesV1.income.k_development} × развитие`)
    expect(text).toContain(`${rulesV1.income.k_ecology} ×`)
  })

  it('lists every player action with its price from the YAML', () => {
    render(
      <MemoryRouter>
        <RulesPage />
      </MemoryRouter>,
    )
    expect(screen.getByText('Произвести ядерные бомбы')).toBeTruthy()
    expect(screen.getByText('Наложить экономические санкции')).toBeTruthy()
    // Sanctions and strikes are free; invest and bomb cost the same 150 $.
    expect(screen.getAllByText('бесплатно').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText(`${rulesV1.actions.bomb.cost} $`).length).toBeGreaterThanOrEqual(2)
  })

  it('walks the round pipeline in the engine order', () => {
    render(
      <MemoryRouter>
        <RulesPage />
      </MemoryRouter>,
    )
    const steps = [...document.querySelectorAll('.facts ol li, ol.facts li')]
    expect(steps.length).toBe(rulesV1.pipeline.length)
    expect(steps[0].textContent).toContain('бюджет')
  })

  it('without a version parameter shows the base edition', () => {
    const { container } = render(
      <MemoryRouter>
        <RulesPage />
      </MemoryRouter>,
    )
    const text = container.textContent ?? ''
    expect(text).toContain('Правила 1.0')
    expect(text).not.toContain('Черты стран')
    expect(text).toContain('Приз за юмор')
  })

  it('?v=2.0 pulls the second edition with its sections — «версия подтягивалась»', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/rules?v=2.0']}>
        <RulesPage />
      </MemoryRouter>,
    )
    const text = container.textContent ?? ''
    expect(text).toContain(`Версия ${rulesV2.version}`)
    expect(text).toContain('Устойчивость и смена власти')
    expect(text).toContain('Инвестиционный рейтинг и частный капитал')
    expect(text).toContain('Черты стран')
    expect(text).toContain('Мобилизационная экономика')
    // v1-only facts do not appear under v2.
    expect(text).not.toContain('Приз за юмор +')
  })

  it('spells every limit of an action in one human line (D9)', () => {
    render(
      <MemoryRouter initialEntries={['/rules?v=2.0']}>
        <RulesPage />
      </MemoryRouter>,
    )
    const row = screen.getByText('Учения гражданской обороны').closest('tr')
    const line = row?.textContent ?? ''
    // cost 0 reads as «бесплатно», each limit gets its own clause.
    expect(line).toContain('бесплатно')
    expect(line).toContain('до 2 за раунд')
    expect(line).toContain('до 1 на город')
    expect(line).toContain('шаг 50 $')
    expect(line).toContain('один раз за игру')
    expect(line).toContain('на свои города')
    expect(line).toContain('вступает в дело со следующего раунда')
    expect(line).toContain('работает уже в этом раунде')
    expect(line).toContain('держится 3 раунд(а)')
  })
})

describe('RulesPage · back', () => {
  function mount(initial: string[]) {
    return render(
      <MemoryRouter initialEntries={initial} initialIndex={initial.length - 1}>
        <Routes>
          <Route path="/rules" element={<RulesPage />} />
          <Route path="*" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('goes back in history when there is one', async () => {
    const realHistory = window.history
    Object.defineProperty(window, 'history', { value: { length: 2 }, configurable: true })
    try {
      mount(['/play/g1', '/rules'])
      await userEvent.click(screen.getByRole('button', { name: '← Назад' }))
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/play/g1'))
    } finally {
      Object.defineProperty(window, 'history', { value: realHistory, configurable: true })
    }
  })

  it('a frozen history (a fresh tab) leads to the front door', async () => {
    const realHistory = window.history
    Object.defineProperty(window, 'history', { value: { length: 1 }, configurable: true })
    try {
      mount(['/rules'])
      await userEvent.click(screen.getByRole('button', { name: '← Назад' }))
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'))
    } finally {
      Object.defineProperty(window, 'history', { value: realHistory, configurable: true })
    }
  })
})

describe('RulesPage · v2 edition', () => {
  function mountV2() {
    return render(
      <MemoryRouter initialEntries={['/rules?v=2.0']}>
        <Routes>
          <Route path="/rules" element={<RulesPage />} />
          <Route path="*" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('the ?v=2.0 page shows the second edition: traits, stability, rating', () => {
    const { container } = mountV2()
    const text = container.textContent ?? ''
    expect(text).toContain('Правила 2.0')
    expect(text).toContain(`Версия ${rulesV2.version}`)
    // v1-only fact stays out; v2 blocks come in.
    expect(text).not.toContain('вторая редакция доступна')
    expect(text).toContain('Устойчивость')
    expect(text).toContain('Инвестиционный рейтинг')
    // The traits table lists every delegation.
    expect(text).toContain('Черты стран')
    expect(text).toContain('Ресурсная держава')
    expect(text).toContain('Мобилизационная экономика')
  })

  it('v2 action limits read in one line each', () => {
    const { container } = mountV2()
    const text = container.textContent ?? ''
    expect(text).toContain('нужна Разработать ядерную технологию') // bomb requires
    expect(text).toContain('до 3 за раунд') // bomb cap
    expect(text).toContain('вступает в дело со следующего раунда') // usable
    expect(text).toContain('один раз за игру') // nuclear_tech
    expect(text).toContain('до 1 на город цели') // strike per target city
    expect(text).toContain('шаг 50 $') // aid step
    expect(text).toContain('Социальная программа') // v2-only action
  })
  it('a future action unknown to the display order still lands in the table', () => {
    // The vi.mock above plants `teleport` into the v2 book: an action this
    // page's display order has never heard of. It must still show up in the
    // actions table (after the known ones), not be silently dropped.
    const { container } = render(
      <MemoryRouter initialEntries={['/rules?v=2.0']}>
        <RulesPage />
      </MemoryRouter>,
    )
    expect(container.textContent).toContain('Организовать телепорт')
    expect(container.textContent).toContain('Социальная программа')
  })
})
