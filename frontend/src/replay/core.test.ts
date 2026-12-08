/** The replay's pure core: journal file → playback facts (репорт 2026-12-08, п.8). */
import { describe, expect, it } from 'vitest'
import type { CountryOrders } from '../api/client'
import { playedLog, record, state } from '../test/log'
import {
  countryAt,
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
    if (parsed.ok) expect(statesOf(parsed.log)).toHaveLength(3)
  })

  it('a broken file is a human error, not a crash', () => {
    const parsed = parseLog('<party><round n="1"/></party>')
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.error).toMatch(/не файл журнала/)
  })

  it('a JSON without the initial state or rounds is incomplete', () => {
    expect(parseLog('{"hello":1}').ok).toBe(false)
    const noRounds = playedLog()
    noRounds.rounds = [] as typeof noRounds.rounds
    // rounds may be empty (a game that never resolved) — that is still valid
    expect(parseLog(JSON.stringify(noRounds)).ok).toBe(true)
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
