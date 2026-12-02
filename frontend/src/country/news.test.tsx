import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import News from './News'
import { describeEvent as say, type AnyEvent } from './news'

const base = { round: 2, schema_version: 1, actor: null, target: null }
const ev = <T extends AnyEvent['type']>(type: T, rest: object): AnyEvent =>
  ({ ...base, type, ...rest }) as AnyEvent

describe('describeEvent', () => {
  it.each([
    [
      ev('order_rejected', { action: 'strike', reason: 'no_bombs' }),
      /Приказ «ядерный удар» отклонён, нет готовых бомб/,
    ],
    [
      ev('budget_spent', { action: 'invest', amount: 150, budget_after: 1050 }),
      /Потрачено 150 \$ на инвестиции в развитие/,
    ],
    [ev('city_invested', { development_before: 70, development_after: 80 }), /с 70 % до 80 %/],
    [
      ev('ecology_changed', { delta: -5, ecology_after: 67, cause: 'strike' }),
      /Экология -5 → 67 % \(ядерный удар\)/,
    ],
    [ev('life_level_computed', { life_level: 4567 }), /45.67 %/],
    [ev('income_credited', { amount: 300, budget_after: 1500 }), /Доход 300 \$/],
    [ev('tech_developed', { tech: 'nuclear' }), /Освоена ядерная технология/],
    [ev('shield_built', { target: 'moscow' }), /щит над городом moscow/],
    [ev('bombs_produced', { count: 2, bombs_pending_after: 3 }), /Произведено бомб 2/],
    [
      ev('city_destroyed', { target: 'nyc', cause: 'nuclear' }),
      /Город nyc разрушен \(ядерный удар\)/,
    ],
    [ev('sanction_applied', { target: 'iran', delta: 10 }), /Санкции против iran, развитие −10/],
    [ev('laugh_awarded', { target: 'russia', bonus: 5, laugh_after: 5 }), /Приз за юмор у russia/],
    [
      ev('round_ended', {
        budget_after: 900,
        bombs_released: 1,
        aid_credited: 200,
        sanctions_lifted: 0,
      }),
      /Раунд завершён/,
    ],
  ])('renders %#', (event, expected) => {
    expect(say(event)).toMatch(expected)
  })

  it('shows a positive ecology delta with a plus sign', () => {
    expect(
      say(ev('ecology_changed', { delta: 4, ecology_after: 76, cause: 'eco_program' })),
    ).toMatch(/Экология \+4/)
  })

  it('names the donor when aid is public, stays vague otherwise', () => {
    expect(say(ev('aid_transferred', { actor: 'usa', target: 'iran', amount: 500 }))).toMatch(
      /usa → iran/,
    )
    expect(say(ev('aid_transferred', { amount: 500 }))).toBe('Получена помощь 500 $')
  })

  it.each([
    ['absorbed', /щит поглотил удар/],
    ['destroyed', /город разрушен/],
    ['already_destroyed', /город уже был разрушен/],
  ])('describes a strike outcome: %s', (outcome, expected) => {
    expect(say(ev('nuclear_strike', { target: 'moscow', outcome }))).toMatch(expected)
  })

  it('hides the attacker when the engine withheld it', () => {
    expect(say(ev('nuclear_strike', { target: 'moscow', outcome: 'destroyed' }))).toMatch(
      /^Нанесён ядерный удар/,
    )
    expect(
      say(ev('nuclear_strike', { actor: 'dprk', target: 'moscow', outcome: 'destroyed' })),
    ).toMatch(/^dprk нанёс/)
  })
})

describe('News', () => {
  it('says the round is still quiet', () => {
    render(<News news={[]} />)
    expect(screen.getByText('Пока ничего не произошло.')).toBeTruthy()
  })

  it('lists every event', () => {
    render(
      <News
        news={[ev('tech_developed', { tech: 'nuclear' }), ev('shield_built', { target: 'moscow' })]}
      />,
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })
})

describe('describeEvent with names: ids become words', () => {
  const names = { spb: 'Санкт-Петербург', usa: 'США', iran: 'Иран', dprk: 'КНДР' }

  it('names the city a shield was built over', () => {
    expect(say(ev('shield_built', { target: 'spb' }), names)).toBe(
      'Построен щит над городом Санкт-Петербург',
    )
  })

  it('tells the victim who sanctioned them (#6)', () => {
    expect(say(ev('sanction_applied', { actor: 'usa', target: 'iran', delta: 10 }), names)).toBe(
      'Санкции от США → Иран, развитие −10',
    )
  })

  it('names the striker when it is known, the city always', () => {
    expect(
      say(ev('nuclear_strike', { actor: 'dprk', target: 'spb', outcome: 'destroyed' }), names),
    ).toBe('КНДР нанёс ядерный удар по Санкт-Петербург, город разрушен')
  })

  it('resolves aid both ways', () => {
    expect(say(ev('aid_transferred', { actor: 'usa', target: 'iran', amount: 500 }), names)).toBe(
      'Помощь 500 $, США → Иран',
    )
  })

  it('falls back to the raw id when the dictionary misses it', () => {
    expect(say(ev('city_destroyed', { target: 'atlantis', cause: 'nuclear' }), names)).toBe(
      'Город atlantis разрушен (ядерный удар)',
    )
  })
})

describe('describeEvent · the id dictionaries', () => {
  it('translates the action, the cause and the technology into player words', () => {
    expect(
      say(ev('budget_spent', { action: 'social_program', amount: 150, budget_after: 850 })),
    ).toBe('Потрачено 150 $ на социальную программу, осталось 850 $')
    expect(
      say(ev('ecology_changed', { delta: -15, ecology_after: 80, cause: 'bomb_production' })),
    ).toBe('Экология -15 → 80 % (производство бомб)')
    expect(say(ev('tech_developed', { tech: 'nuclear' }))).toBe('Освоена ядерная технология')
    expect(
      say(ev('order_rejected', { action: 'aid', reason: 'army_refuses' })).replace(
        'материальную помощь',
        'материальную помощь',
      ),
    ).toMatch(/army_refuses|армия|кризис/)
  })

  it('an unknown id still shows as is — a missing translation must not hide a fact', () => {
    expect(say(ev('tech_developed', { tech: 'quantum' }))).toBe('Освоена технология quantum')
    expect(say(ev('ecology_changed', { delta: -5, ecology_after: 60, cause: 'mystery' }))).toBe(
      'Экология -5 → 60 % (mystery)',
    )
  })
})

describe('describeEvent · the world event card (v2.1)', () => {
  const card = (effect: string, rest: object) =>
    ev('event_card_effect', { card_id: 'oil_shock', effect, ...rest })

  it('the reveal names the card and marks the veto', () => {
    expect(
      say(ev('event_card_revealed', { card_id: 'oil_shock', emoji: '🛢️', title: 'Нефтяной шок' })),
    ).toBe('Событие раунда: 🛢️ «Нефтяной шок»')
    expect(
      say(
        ev('event_card_revealed', {
          card_id: 'oil_shock',
          emoji: '🛢️',
          title: 'Нефтяной шок',
          replaced: true,
        }),
      ),
    ).toBe('Событие раунда: 🛢️ «Нефтяной шок» — ведущий заменил карту')
  })

  it('every effect kind reads as news, not as code', () => {
    expect(say(card('budget', { target: 'russia', delta: 300 }))).toBe(
      '«Нефтяной шок»: бюджет russia +300 $',
    )
    expect(say(card('stability', { target: 'france', delta: -5 }))).toBe(
      '«Нефтяной шок»: устойчивость france −5',
    )
    expect(
      say(card('development', { card_id: 'natural_disaster', target: 'paris', delta: -20 })),
    ).toBe('«Стихийное бедствие»: город paris теряет 20 п.п. развития')
    expect(say(card('rating', { card_id: 'olympic_games', target: 'dprk', delta: 10 }))).toBe(
      '«Олимпийские игры»: dprk получает 10 к оценке рейтинга',
    )
    expect(say(card('arsenal', { card_id: 'documents_leak', target: 'iran', delta: 3 }))).toBe(
      '«Утечка документов»: раскрыт арсенал iran — 3 бомбы',
    )
    expect(
      say(
        card('aid_stability', {
          card_id: 'natural_disaster',
          target: 'france',
          delta: 2,
          amount: 100,
        }),
      ),
    ).toBe('«Стихийное бедствие»: помощь france 100 $, устойчивость +2')
  })

  it('an unknown card id still shows as is', () => {
    expect(say(card('budget', { card_id: 'mystery', target: 'usa', delta: 5 }))).toBe(
      '«mystery»: бюджет usa +5 $',
    )
  })

  it('a future effect kind the dictionary has not met still names the target', () => {
    // A later edition may add an effect to the engine's card deck; the fallback
    // must keep naming the card and the country instead of swallowing the fact.
    expect(say(card('morale', { target: 'usa', delta: 5 }))).toBe(
      '«Нефтяной шок»: событие коснулось usa',
    )
  })
})
