import { describe, expect, it } from 'vitest'
import { event, playedLog } from '../test/log'
import { names } from './core'
import { feed, filterKinds, KINDS } from './feed'

const NAMES = {
  russia: 'Россия',
  usa: 'США',
  'usa-1': 'Вашингтон',
  'russia-1': 'Москва',
  'russia-2': 'Петербург',
}
const line = (e: ReturnType<typeof event>) => feed([e], NAMES)[0]

describe('feed', () => {
  it('reads newest first, so the latest round is on top of the screen', () => {
    const entries = feed(
      [
        event({ type: 'tech_developed', actor: 'russia', round: 1, tech: 'nuclear' }),
        event({ type: 'shield_built', target: 'russia-1', round: 2 }),
      ],
      NAMES,
    )
    expect(entries.map((e) => e.round)).toEqual([2, 1])
  })

  it('gives every entry a stable key', () => {
    const entries = feed(playedLog().rounds![1].events, NAMES)
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length)
  })

  it('leaves out the bookkeeping nobody needs on a projector', () => {
    const noise = [
      event({
        type: 'budget_spent',
        actor: 'russia',
        action: 'invest',
        amount: 150,
        budget_after: 1,
      }),
      event({ type: 'income_credited', actor: 'russia', amount: 200, budget_after: 201 }),
      event({ type: 'life_level_computed', actor: 'russia', life_level: 5000 }),
      event({ type: 'order_rejected', actor: 'russia', action: 'strike', reason: 'no_bombs' }),
      // One per country per round: it would bury the events that matter.
      event({
        type: 'round_ended',
        actor: 'russia',
        budget_after: 1,
        bombs_released: 0,
        aid_credited: 0,
      }),
    ]
    expect(feed(noise, NAMES)).toEqual([])
  })

  // A v2 rule set may add events this build has never heard of: skip, never crash.
  it('ignores an event type it has no words for', () => {
    const unknown = { ...event({ type: 'shield_built' }), type: 'teleportation_invented' }
    expect(feed([unknown as never], NAMES)).toEqual([])
  })
})

describe('feed · what the room may learn', () => {
  // The whole game turns on not knowing who struck. The host's /events names the
  // actor; this feed goes on a projector, so it must not.
  it('never names the author of a strike', () => {
    const e = line(
      event({ type: 'nuclear_strike', actor: 'russia', target: 'usa-1', outcome: 'destroyed' }),
    )
    expect(e.text).toBe('Ядерный удар по Вашингтон, город разрушен')
    expect(e.text).not.toContain('Россия')
  })

  it.each([
    ['absorbed', 'щит поглотил удар'],
    ['destroyed', 'город разрушен'],
    ['already_destroyed', 'город уже был разрушен'],
  ] as const)('tells the outcome %s', (outcome, expected) => {
    expect(line(event({ type: 'nuclear_strike', target: 'usa-1', outcome })).text).toContain(
      expected,
    )
  })

  it('names the destroyed city without naming the attacker', () => {
    const e = line(
      event({ type: 'city_destroyed', actor: 'russia', target: 'usa-1', cause: 'nuclear_strike' }),
    )
    expect(e.text).toBe('Город Вашингтон разрушен')
  })

  // Sanctions are public by the rules — the victim is told who imposed them.
  it('names the country that imposed sanctions, because the rules make it public', () => {
    const e = line(event({ type: 'sanction_applied', actor: 'usa', target: 'russia', delta: 5 }))
    expect(e.text).toBe('США ввела санкции против Россия, развитие −5')
  })

  it('names both sides of an aid transfer', () => {
    const e = line(event({ type: 'aid_transferred', actor: 'usa', target: 'russia', amount: 300 }))
    expect(e.text).toContain('США')
    expect(e.text).toContain('Россия')
  })

  it('spells the world event card and its effect for the projector (v2.1)', () => {
    const reveal = line(
      event({
        type: 'event_card_revealed',
        card_id: 'oil_shock',
        emoji: '🛢️',
        title: 'Нефтяной шок',
      }),
    )
    expect(reveal.text).toBe('Событие раунда: «Нефтяной шок»')
    const replaced = line(
      event({
        type: 'event_card_revealed',
        card_id: 'oil_shock',
        emoji: '🛢️',
        title: 'Нефтяной шок',
        replaced: true,
      }),
    )
    expect(replaced.text).toContain('карта заменена')

    const effect = line(
      event({
        type: 'event_card_effect',
        card_id: 'oil_shock',
        target: 'russia',
        delta: -300,
      }),
    )
    expect(effect.text).toBe('«Нефтяной шок»: Россия −300')
    const gain = line(
      event({ type: 'event_card_effect', card_id: 'oil_shock', target: 'usa', delta: 150 }),
    )
    expect(gain.text).toBe('«Нефтяной шок»: США +150')
  })

  it('folds one card effect over many countries into ONE headline (репорт 2026-12-03)', () => {
    // financial_crisis бьёт по 11 странам: было 11 строк
    // «Событие «financial_crisis»: Румыния −5», стала одна.
    const effects = [
      'rou',
      'hun',
      'aut',
      'che',
      'bel',
      'ned',
      'gre',
      'esp',
      'ita',
      'fin',
      'nor',
    ].map((target) =>
      event({ type: 'event_card_effect', card_id: 'financial_crisis', target, delta: -5 }),
    )
    const out = feed(effects, { rou: 'Румыния', hun: 'Венгрия', aut: 'Австрия', che: 'Швейцария' })
    const card = out.filter((e) => e.text.includes('Финансовый кризис'))
    expect(card).toHaveLength(1)
    expect(card[0].text).toContain('−5')
    expect(card[0].text).toContain('Румыния, Венгрия, Австрия, Швейцария')
    expect(card[0].text).toContain('и ещё 7')
    expect(out.every((e) => !e.text.includes('financial_crisis'))).toBe(true)
  })
})

describe('feed · wording', () => {
  it.each([
    [
      { type: 'city_invested', target: 'russia-1', development_before: 60, development_after: 75 },
      'Москва развитие 60 % → 75 %',
    ],
    [
      { type: 'tech_developed', actor: 'russia', tech: 'nuclear' },
      'Россия освоила ядерную технологию',
    ],
    [
      { type: 'bombs_produced', actor: 'russia', count: 2, bombs_pending_after: 2 },
      'Россия произвела бомб 2',
    ],
    [{ type: 'shield_built', target: 'russia-1' }, 'Москва под ядерным щитом'],
    [
      { type: 'laugh_awarded', target: 'russia', bonus: 20, laugh_after: 20 },
      'Приз за юмор у Россия',
    ],
  ])('describes %o', (payload, expected) => {
    expect(line(event(payload as never)).text).toBe(expected)
  })

  it('shows the sign and the cause of an ecology change', () => {
    const down = line(
      event({ type: 'ecology_changed', cause: 'bomb_production', delta: -15, ecology_after: 85 }),
    )
    expect(down).toMatchObject({ icon: 'cloud', text: 'Экология -15 → 85 %' })

    const up = line(
      event({ type: 'ecology_changed', cause: 'eco_program', delta: 30, ecology_after: 100 }),
    )
    expect(up).toMatchObject({ icon: 'eco_program', text: 'Экология +30 → 100 %' })
  })

  it('falls back to the raw id when a name is unknown', () => {
    expect(line(event({ type: 'shield_built', target: 'atlantis' })).text).toBe(
      'atlantis под ядерным щитом',
    )
  })

  it('writes a dash rather than inventing a name for a missing actor', () => {
    expect(line(event({ type: 'tech_developed', actor: null, tech: 'nuclear' })).text).toBe(
      '— освоила ядерную технологию',
    )
  })
})

describe('feed · merged stories', () => {
  it('folds a bot investing three times into one line about growth', () => {
    const entries = feed(
      [
        event({
          type: 'city_invested',
          target: 'russia-1',
          development_before: 60,
          development_after: 70,
        }),
        event({
          type: 'city_invested',
          target: 'usa-1',
          development_before: 40,
          development_after: 55,
        }),
        event({
          type: 'city_invested',
          target: 'russia-1',
          development_before: 70,
          development_after: 85,
        }),
      ],
      NAMES,
    )
    expect(entries).toHaveLength(1)
    expect(entries[0].text).toBe('Развитие городов (3), Москва 60 % → 85 %, Вашингтон 40 % → 55 %')
  })

  it('sums repeated aid and bombs, counts off shields over several cities', () => {
    const entries = feed(
      [
        event({ type: 'aid_transferred', actor: 'usa', target: 'russia', amount: 200 }),
        event({ type: 'aid_transferred', actor: 'usa', target: 'russia', amount: 300 }),
        event({ type: 'bombs_produced', actor: 'usa', count: 2, bombs_pending_after: 3 }),
        event({ type: 'bombs_produced', actor: 'usa', count: 1, bombs_pending_after: 4 }),
        event({ type: 'shield_built', target: 'russia-1' }),
        event({ type: 'shield_built', target: 'russia-2' }),
      ],
      NAMES,
    )
    const texts = entries.map((e) => e.text)
    expect(texts).toContain('США передала 500 $ стране Россия (×2)')
    expect(texts).toContain('США произвела бомб 3 (×2)')
    expect(texts).toContain('Под ядерным щитом Москва, Петербург (2 города)')
  })

  it('counts off a repeated strike on the same target', () => {
    const entries = feed(
      [
        event({ type: 'nuclear_strike', target: 'usa-1', outcome: 'absorbed' }),
        event({ type: 'nuclear_strike', target: 'usa-1', outcome: 'absorbed' }),
      ],
      NAMES,
    )
    expect(entries).toHaveLength(1)
    expect(entries[0].text).toBe('Ядерный удар по Вашингтон, щит поглотил удар (×2)')
  })

  it('keeps strikes on different cities as separate headlines', () => {
    const entries = feed(
      [
        event({ type: 'nuclear_strike', target: 'usa-1', outcome: 'destroyed' }),
        event({ type: 'nuclear_strike', target: 'usa-2', outcome: 'destroyed' }),
      ],
      NAMES,
    )
    expect(entries).toHaveLength(2)
  })
})

describe('filterKinds', () => {
  const entries = feed(
    [
      event({
        type: 'city_invested',
        target: 'russia-1',
        development_before: 60,
        development_after: 75,
      }),
      event({ type: 'nuclear_strike', target: 'usa-1', outcome: 'destroyed' }),
      event({ type: 'aid_transferred', actor: 'usa', target: 'russia', amount: 10 }),
    ],
    NAMES,
  )

  it('keeps everything when nothing is selected', () => {
    expect(filterKinds(entries, null)).toHaveLength(3)
  })

  it.each([
    ['build', 1],
    ['war', 1],
    ['deal', 1],
    ['eco', 0],
  ] as const)('shows only the selected kind %s', (kind, expected) => {
    expect(filterKinds(entries, kind)).toHaveLength(expected)
  })
})

describe('KINDS', () => {
  it('covers every kind the feed can produce', () => {
    const produced = new Set(
      feed(
        playedLog().rounds!.flatMap((r) => r.events),
        names(playedLog()),
      ).map((e) => e.kind),
    )
    for (const kind of produced) expect(KINDS.map((k) => k.id)).toContain(kind)
  })
})

describe('feed · city investment runs', () => {
  const invest = (target: string, before: number, after: number) =>
    event({
      type: 'city_invested',
      actor: 'russia',
      target,
      development_before: before,
      development_after: after,
      round: 2,
    })

  it('one city twice folds into a run, different cities list side by side', () => {
    const entries = feed([invest('russia-1', 60, 70), invest('russia-1', 70, 75)], NAMES)
    expect(entries[0].text).toBe('Москва развитие 60 % → 75 % (×2)')
    const multi = feed([invest('russia-1', 60, 70), invest('usa-1', 40, 55)], NAMES)
    expect(multi[0].text).toBe('Развитие городов (2), Москва 60 % → 70 %, Вашингтон 40 % → 55 %')
  })
})
