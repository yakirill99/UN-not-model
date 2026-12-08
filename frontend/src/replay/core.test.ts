/** The replay's pure core: journal file → playback facts (репорт 2026-12-08, п.8). */
import { describe, expect, it } from 'vitest'
import type { CountryOrders } from '../api/client'
import { playedLog, record, state } from '../test/log'
import {
  countryAt,
  diagnose,
  finalStandings,
  hostText,
  namesOf,
  ordersText,
  parseLog,
  statesOf,
} from './core'

describe('parseLog', () => {
  it('accepts the journal the host downloads', () => {
    const parsed = parseLog(JSON.stringify(playedLog()))
    expect(parsed.ok).toBe(true)
    expect(statesOf(parsed.log!)).toHaveLength(3)
    // a clean journal of this build: no errors or warnings, only the info line
    expect(parsed.problems.filter((p) => p.level !== 'info')).toEqual([])
  })

  it('a broken file is a diagnostics panel, not a crash', () => {
    const parsed = parseLog('<party><round n="1"/></party>')
    expect(parsed.ok).toBe(false)
    expect(parsed.log).toBeNull()
    expect(parsed.problems[0].level).toBe('error')
    expect(parsed.problems[0].what).toMatch(/JSON/)
  })

  it('a JSON without the initial state or rounds is incomplete, not silent', () => {
    const parsed = parseLog('{"hello":1}')
    expect(parsed.ok).toBe(false)
    expect(parsed.problems.some((p) => p.what.match(/initial_state|rounds/))).toBe(true)
    const noRounds = playedLog()
    noRounds.rounds = [] as typeof noRounds.rounds
    // rounds may be empty (a game that never resolved) — that is still valid
    expect(parseLog(JSON.stringify(noRounds)).ok).toBe(true)
  })

  it('the compatibility markers travel with the file', () => {
    const log = playedLog()
    log.app_version = 'v0.6.0-3-gdeadbeef'
    const parsed = parseLog(JSON.stringify(log))
    expect(parsed.problems.some((p) => p.what.includes('v0.6.0-3-gdeadbeef'))).toBe(true)
  })
})

describe('diagnose (репорт 2026-12-08, п.4)', () => {
  it('an unknown schema version is a warning, not a crash', () => {
    const log = playedLog()
    log.log_schema_version = 99
    const problems = diagnose(log)
    expect(problems.some((p) => p.level === 'warn' && p.what.match(/Схема журнала 99/))).toBe(true)
  })

  it('a missing state_after stops the playback and names the round', () => {
    const log = playedLog()
    const broken = log.rounds![1]!
    broken.state_after = undefined as unknown as typeof broken.state_after
    const problems = diagnose(log)
    const err = problems.find((p) => p.level === 'error' && p.round === 2)
    expect(err?.what).toMatch(/остановится на раунде 1/)
  })

  it('a round gap and missing orders are named', () => {
    const log = playedLog()
    // rounds 1 and 3, no round 2 — the gap must be named, not smoothed over
    log.rounds = [log.rounds![0]!, { ...log.rounds![1]!, round: 3 }]
    log.rounds[1]!.orders = undefined as unknown as (typeof log.rounds)[1]['orders']
    const problems = diagnose(log)
    expect(problems.some((p) => p.what.match(/нет раунда 2/))).toBe(true)
    expect(problems.some((p) => p.round === 3 && p.what.match(/приказы/))).toBe(true)
  })

  it('unknown event types are listed, never dropped silently', () => {
    const log = playedLog()
    const first = log.rounds![0]!
    first.events = [
      { type: 'budget_spent', round: 1 },
      { type: 'quantum_foo', round: 1 },
      { type: 'quantum_foo', round: 1 },
    ] as typeof first.events
    const problems = diagnose(log)
    expect(problems.some((p) => p.what.match(/«quantum_foo» \(2 шт\.\)/))).toBe(true)
    expect(problems.some((p) => p.what.match(/budget_spent/))).toBe(false)
  })

  it('a country drift between rounds is a warning with the ids', () => {
    const log = playedLog()
    log.rounds![0]!.state_after.countries = log.rounds![0]!.state_after.countries.slice(1)
    const problems = diagnose(log)
    expect(problems.some((p) => p.what.match(/исчезли: russia/))).toBe(true)
  })
})

describe('statesOf / namesOf', () => {
  it('walks the start plus every round', () => {
    const log = playedLog()
    const states = statesOf(log)
    expect(states[0].round).toBe(1)
    expect(states[2].round).toBe(2)
    // страна и города: события говорят городскими id, лог — именами
    expect(namesOf(log)).toEqual({
      russia: 'Россия',
      usa: 'США',
      'russia-1': 'Москва',
      'russia-2': 'Петербург',
      'usa-1': 'Вашингтон',
      'usa-2': 'Нью-Йорк',
    })
  })
})

describe('ordersText', () => {
  const names = { russia: 'Россия', usa: 'США' }
  it('reads the whole form back in human lines', () => {
    const lines = ordersText(
      {
        invest: ['russia-1', 'russia-1', 'russia-2'],
        eco_programs: 2,
        nuclear_tech: true,
        bombs: 3,
        strikes: ['usa-1'],
        shields: ['russia-2'],
        sanctions: ['usa'],
        aid: { usa: 200 },
        social_program: true,
        resolution: 'moratorium',
        resolution_vote: 'for',
      } as CountryOrders,
      names,
    )
    expect(lines).toEqual([
      'Инвестиции: russia-1 ×2, russia-2',
      'Эко-программы: 2',
      'Разработка ядерной технологии',
      'Бомбы: 3',
      'Удары: usa-1',
      'Щиты: russia-2',
      'Санкции против: США',
      'Помощь: США 200 $',
      'Социальная программа',
      'Резолюция ООН: moratorium',
      'Голос в ООН: за',
    ])
  })

  it('an empty form is no lines', () => {
    expect(ordersText({} as CountryOrders, names)).toEqual([])
  })
})

describe('hostText', () => {
  it('the laugh prize, the manual card and the blind re-draw', () => {
    expect(hostText({ laugh_winner: 'russia' }, { russia: 'Россия' })).toEqual([
      'Харизма раунда: Россия',
    ])
    expect(hostText({ event_choice: 'pandemic' }, {})).toEqual(['Событие вручную: «Пандемия»'])
    expect(hostText({ event_replaced: true }, {})).toEqual(['Событие заменено (случайная карта)'])
    expect(hostText(undefined, {})).toEqual([])
  })
})

describe('finalStandings', () => {
  it('v2 sorts by the rating score, best first', () => {
    const log = playedLog()
    log.rules_version = '2.1.0'
    const last = statesOf(log)[2]
    last.countries[0].rating_score = 9000
    last.countries[1].rating_score = 7500
    expect(finalStandings(log).map((r) => r.id)).toEqual(['russia', 'usa'])
    // Москва 70 % + Петербург 50 % → УЖ 60; устойчивость 60 → +12; счёт 72.
    expect(finalStandings(log)[0].score).toBe(72)
  })

  it('v1 sorts by the average life', () => {
    const log = playedLog()
    const final = finalStandings(log)
    expect(final[0].id).toBe('russia') // Москва 70 %, Петербург 50 % → 60 %
    expect(final[0].score).toBe(60)
  })
})

describe('countryAt', () => {
  it('aggregates the situation of one country (life in whole percent)', () => {
    const log = playedLog()
    const c = countryAt(statesOf(log)[2], 'usa', true)
    expect(c).not.toBeNull()
    expect(c!.name).toBe('США')
    expect(c!.bombs).toBe(0)
    expect(c!.shields).toBe(0)
    expect(c!.life).toBe('50 %') // Вашингтон разрушен: остался Нью-Йорк 50/100
    expect(c!.cities.some((x) => x.destroyed)).toBe(true)
  })

  it('a city without survivors reads 0 %, not NaN', () => {
    const proto = state().countries[0]
    if (!proto) throw new Error('fixture must have a country')
    const s = state({
      countries: [
        {
          ...proto,
          id: 'gone',
          cities: [
            {
              id: 'gone-1',
              name: 'Развалины',
              development: 0,
              shield: false,
              destroyed: true,
              life_level: 0,
            },
          ],
        },
      ],
    })
    expect(countryAt(s, 'gone')!.life).toBe('0 %')
  })
})

describe('replay record wiring', () => {
  it('the round record carries the orders and the host clicks', () => {
    const r = record({ round: 1 })
    expect(r.orders?.host?.laugh_winner ?? null).toBeNull()
    expect(r.orders?.orders ?? {}).toEqual({})
  })

  it('city ids in events read as city names in the text log', () => {
    const log = playedLog()
    expect(namesOf(log)['russia-1']).toBe('Москва')
    expect(namesOf(log)['usa-1']).toBe('Вашингтон')
  })
})
