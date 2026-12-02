import { describe, expect, it } from 'vitest'
import { describeEvent, describeGroup, type AnyEvent } from './news'

const base = { round: 3, schema_version: 1, actor: null, target: null }
const ev = <T extends AnyEvent['type']>(type: T, rest: object): AnyEvent =>
  ({ ...base, type, ...rest }) as AnyEvent

const NAMES = { usa: 'США', iran: 'Иран', 'rus-1': 'Москва' }
const group = (events: AnyEvent[]) => ({ key: 'test', events })

describe('describeEvent · v2 wording', () => {
  it('explains why stability moved (GAME_RULES_2.md 17)', () => {
    const text = describeEvent(
      ev('stability_changed', {
        target: 'usa',
        value_before: 60,
        value_after: 52,
        dynamics: -3,
        level_effect: -2,
        shocks: -1,
        actions: 2,
      }),
      NAMES,
    )
    expect(text).toBe(
      'Устойчивость США 60 → 52 (динамика −3, уровень жизни −2, потрясения −1, действия +2)',
    )
  })

  it('a stability change with no parts carries no parentheses', () => {
    expect(
      describeEvent(
        ev('stability_changed', { target: 'usa', value_before: 60, value_after: 61 }),
        NAMES,
      ),
    ).toBe('Устойчивость США 60 → 61')
  })

  it('a power change and the rating read in the player words', () => {
    expect(describeEvent(ev('power_changed', { target: 'usa', stability_reset: 50 }), NAMES)).toBe(
      'Смена власти в США, бюджет урезан вдвое, устойчивость сброшена до 50',
    )
    expect(
      describeEvent(ev('rating_updated', { target: 'usa', level: 'A', score: 85 }), NAMES),
    ).toBe('Рейтинг США A (85 баллов)')
    expect(
      describeEvent(ev('rating_updated', { target: 'usa', level: 'B', score: 21 }), NAMES),
    ).toBe('Рейтинг США B (21 балл)')
    expect(
      describeEvent(ev('rating_updated', { target: 'usa', level: 'B', score: 2 }), NAMES),
    ).toBe('Рейтинг США B (2 балла)')
  })

  it('the climate thresholds read differently per level', () => {
    expect(
      describeEvent(
        ev('climate_threshold', {
          target: 'usa',
          level: 'unstable',
          development_delta: -8,
          stability_delta: 0,
        }),
        NAMES,
      ),
    ).toBe('Климатическая нестабильность, США теряет 8 п.п. развития')
    expect(
      describeEvent(
        ev('climate_threshold', { level: 'collapse', stability_delta: -10, development_delta: 0 }),
      ),
    ).toBe('Экологический коллапс, частный капитал исчез, устойчивость всех стран −10')
    expect(
      describeEvent(
        ev('climate_threshold', { level: 'warming', stability_delta: -15, development_delta: 0 }),
      ),
    ).toBe('Климатическая катастрофа, устойчивость всех стран −15, доходы −20 %')
  })

  it('private investments and the round footer', () => {
    expect(
      describeEvent(
        ev('private_investments_credited', { amount: 1200, budget_after: 3400 }),
        NAMES,
      ),
    ).toContain('1\u202f200')
    expect(
      describeEvent(
        ev('round_ended', { budget_after: 900, bombs_released: 2, aid_credited: 300 }),
        NAMES,
      ),
    ).toContain('бомб освобождено 2')
  })

  it('a moved resolution reads with the engine wording and the target', () => {
    // The arrow form reads the dictionary name as is — no genitives by design.
    expect(
      describeEvent(
        ev('resolution_moved', { actor: 'usa', target: 'iran', resolution: 'sanctions_regime' }),
        NAMES,
      ),
    ).toBe('США выдвинула резолюцию «Режим санкций» против Иран')
    // An id without a dictionary shows as is: no hiding facts.
    expect(
      describeEvent(ev('resolution_moved', { actor: 'usa', resolution: 'custom_idea' }), NAMES),
    ).toBe('США выдвинула резолюцию «custom_idea»')
  })

  it('a decided resolution: adopted, vetoed, or short of votes', () => {
    expect(
      describeEvent(
        ev('resolution_decided', {
          resolution: 'moratorium',
          adopted: true,
          votes_for: ['usa', 'iran', 'russia'],
          votes_against: ['france'],
          abstentions: ['dprk'],
        }),
        NAMES,
      ),
    ).toBe('Резолюция «Мораторий на ядерное оружие» принята, за 3, против 1, воздержались 1')
    expect(
      describeEvent(
        ev('resolution_decided', { resolution: 'eco_fund', adopted: false, veto_by: 'usa' }),
        NAMES,
      ),
    ).toBe('Резолюция «Экологический фонд» отклонена, вето США')
    expect(
      describeEvent(ev('resolution_decided', { resolution: 'eco_fund', adopted: false }), NAMES),
    ).toBe('Резолюция «Экологический фонд» отклонена, меньше трёх голосов «за»')
  })

  it('a broken moratorium names the breaker, effects name the collector', () => {
    expect(describeEvent(ev('resolution_broken', { breaker: 'usa' }), NAMES)).toBe(
      'США нарушила мораторий ООН, −20 рейтинга, −5 устойчивости',
    )
    expect(
      describeEvent(
        ev('resolution_effects', { resolution: 'eco_fund', target: 'iran', amount: 500 }),
        NAMES,
      ),
    ).toBe('Резолюция «Экологический фонд» исполнена, Иран, собрано 500 $')
  })

  it('a strike without an author stays impersonal, all outcomes read', () => {
    expect(
      describeEvent(ev('nuclear_strike', { target: 'rus-1', outcome: 'absorbed' }), NAMES),
    ).toBe('Нанесён ядерный удар по Москва, щит поглотил удар')
    expect(
      describeEvent(ev('nuclear_strike', { target: 'rus-1', outcome: 'already_destroyed' }), NAMES),
    ).toContain('город уже был разрушен')
    expect(
      describeEvent(
        ev('nuclear_strike', { actor: 'usa', target: 'iran', outcome: 'destroyed' }),
        NAMES,
      ),
    ).toBe('США нанёс ядерный удар по Иран, город разрушен')
  })
})

describe('describeGroup · folded stories', () => {
  it('one city twice folds into a run with the order count', () => {
    const text = describeGroup(
      group([
        ev('city_invested', {
          actor: 'usa',
          target: 'rus-1',
          development_before: 60,
          development_after: 68,
        }),
        ev('city_invested', {
          actor: 'usa',
          target: 'rus-1',
          development_before: 68,
          development_after: 75,
        }),
      ]),
      NAMES,
    )
    expect(text).toBe('Развитие города выросло с 60 % до 75 % (2 хода)')
  })

  it('different cities are listed side by side', () => {
    const text = describeGroup(
      group([
        ev('city_invested', {
          actor: 'usa',
          target: 'rus-1',
          development_before: 60,
          development_after: 70,
        }),
        ev('city_invested', {
          actor: 'usa',
          target: 'usa',
          development_before: 40,
          development_after: 55,
        }),
      ]),
      NAMES,
    )
    expect(text).toBe('Развитие городов (2), Москва 60 % → 70 %, США 40 % → 55 %')
  })

  it('a story that does not fold stands for the whole group', () => {
    const text = describeGroup(
      group([
        ev('tech_developed', { actor: 'usa', tech: 'nuclear' }),
        ev('tech_developed', { actor: 'iran', tech: 'nuclear' }),
      ]),
      NAMES,
    )
    expect(text).toBe('Освоена ядерная технология (×2)')
  })
})

describe('describeEvent / describeGroup · the missed lines', () => {
  it('charisma reads with the stability it brought', () => {
    expect(
      describeEvent(
        ev('charisma_awarded', { target: 'usa', bonus: 5, stability_after: 65 }),
        NAMES,
      ),
    ).toBe('Харизма раунда у США, +5 к устойчивости (итого 65)')
  })

  it('budget payments fold into one story with the final balance', () => {
    const text = describeGroup(
      group([
        ev('budget_spent', { actor: 'usa', action: 'invest', amount: 150, budget_after: 900 }),
        ev('budget_spent', { actor: 'usa', action: 'invest', amount: 150, budget_after: 750 }),
        ev('budget_spent', { actor: 'usa', action: 'invest', amount: 150, budget_after: 600 }),
      ]),
      NAMES,
    )
    expect(text).toBe('Потрачено 450 $ на инвестиции в развитие, осталось 600 $ (×3)')
  })

  it('shields fold over one country listing the cities', () => {
    const text = describeGroup(
      group([
        ev('shield_built', { actor: 'usa', target: 'moscow' }),
        ev('shield_built', { actor: 'usa', target: 'spb' }),
      ]),
      NAMES,
    )
    expect(text).toBe('Построены щиты над городами moscow, spb (2)')
  })

  it('a strike pair reads one line with the ×2 mark', () => {
    const text = describeGroup(
      group([
        ev('nuclear_strike', { actor: 'usa', target: 'iran', outcome: 'destroyed' }),
        ev('nuclear_strike', { actor: 'usa', target: 'iran', outcome: 'destroyed' }),
      ]),
      NAMES,
    )
    expect(text).toBe('США нанёс ядерный удар по Иран, город разрушен (×2)')
  })
})

describe('describeEvent · the missing wordings', () => {
  it('an unknown rejection reason shows raw', () => {
    expect(
      describeEvent(ev('order_rejected', { action: 'aid', reason: 'mystery_reason' })),
    ).toContain('mystery_reason')
  })

  it('stability explains only the parts that moved', () => {
    const text = describeEvent(
      ev('stability_changed', {
        target: 'usa',
        value_before: 60,
        value_after: 58,
        dynamics: -3,
        actions: 1,
      }),
      NAMES,
    )
    expect(text).toBe('Устойчивость США 60 → 58 (динамика −3, действия +1)')
  })

  it('a resolution executed without a target or money reads plain', () => {
    expect(describeEvent(ev('resolution_effects', { resolution: 'moratorium' }), NAMES)).toBe(
      'Резолюция «Мораторий на ядерное оружие» исполнена',
    )
  })

  it('a city investment without a city id still folds by the empty key', () => {
    const text = describeGroup(
      group([
        ev('city_invested', { actor: 'usa', development_before: 40, development_after: 55 }),
        ev('city_invested', { actor: 'usa', development_before: 55, development_after: 60 }),
      ]),
      NAMES,
    )
    expect(text).toContain('с 40 % до 60 %')
  })
})
