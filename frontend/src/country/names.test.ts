import { describe, expect, it } from 'vitest'
import { observation, foreign, me, ownCity } from '../test/observation'
import { nameOf, namesOf } from './names'

describe('names', () => {
  it('an id without a name shows as is; a missing id shows as empty', () => {
    expect(nameOf({ usa: 'США' }, 'usa')).toBe('США')
    expect(nameOf({ usa: 'США' }, 'mars')).toBe('mars')
    expect(nameOf({}, null)).toBe('')
    expect(nameOf({}, undefined)).toBe('')
  })

  it('namesOf maps my country, my cities and the foreign ones', () => {
    const obs = observation({
      me: me({ cities: [ownCity(), ownCity({ id: 'spb', name: 'Петербург' })] }),
      others: [
        foreign({ cities: [{ id: 'nyc', name: 'Нью-Йорк', destroyed: false, life_level: 6000 }] }),
      ],
    })
    const names = namesOf(obs)
    expect(names['russia']).toBe('Россия')
    expect(names['moscow']).toBe('Москва')
    expect(names['spb']).toBe('Петербург')
    expect(names['usa']).toBe('США')
    expect(names['nyc']).toBe('Нью-Йорк')
  })

  it('foreignPrefix qualifies foreign cities — the strike form needs it', () => {
    const obs = observation({
      others: [
        foreign({ cities: [{ id: 'nyc', name: 'Нью-Йорк', destroyed: false, life_level: 6000 }] }),
      ],
    })
    const names = namesOf(obs, { foreignPrefix: true })
    expect(names['nyc']).toBe('США · Нью-Йорк')
    // My own cities stay unprefixed everywhere.
    expect(names['moscow']).toBe('Москва')
  })
})
