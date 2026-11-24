import { describe, expect, it } from 'vitest'
import { roundCharacter } from './character'

/** A news event as the engine returns it — only the fields the analyzer reads. */
const ev = (type: string, extra: Record<string, unknown> = {}) =>
  ({ type, round: 1, ...extra }) as never

describe('roundCharacter · the character of a round (#6)', () => {
  it('one strike makes the round warlike, with the counts in the reason', () => {
    const c = roundCharacter([ev('nuclear_strike'), ev('city_destroyed')])
    expect(c.id).toBe('war')
    expect(c.title).toBe('Воинственный раунд')
    expect(c.reason).toContain('ядерных ударов 2')
  })

  it('shields join the warlike reason when raised', () => {
    const c = roundCharacter([ev('nuclear_strike'), ev('shield_built'), ev('shield_built')])
    expect(c.id).toBe('war')
    expect(c.reason).toContain('щитов поднято 2')
  })

  it('bomb production is an arms race, sanctions plus bombs too', () => {
    expect(roundCharacter([ev('bombs_produced'), ev('bombs_produced')]).id).toBe('arms')
    expect(roundCharacter([ev('bombs_produced'), ev('sanction_applied')]).id).toBe('arms')
    // Technology alone is not an arms race yet.
    expect(roundCharacter([ev('tech_developed')]).id).not.toBe('arms')
  })

  it('many sanctions read as a cold war', () => {
    const c = roundCharacter([ev('sanction_applied'), ev('sanction_applied')])
    expect(c.id).toBe('coldwar')
    expect(c.title).toBe('Холодная война')
    expect(c.reason).toContain('санкций наложено 2')
  })

  it('aid without sanctions is diplomacy', () => {
    const c = roundCharacter([ev('aid_transferred'), ev('city_invested')])
    expect(c.id).toBe('diplomat')
    expect(c.reason).toContain('помощи передано 1')
  })

  it('eco programmes make a green round', () => {
    expect(roundCharacter([ev('ecology_changed'), ev('ecology_changed')]).id).toBe('green')
  })

  it('investments make an economic round, a social programme too', () => {
    expect(roundCharacter([ev('city_invested'), ev('city_invested')]).id).toBe('econ')
    expect(roundCharacter([ev('social_program')]).id).toBe('econ')
  })

  it('an empty round stays quiet', () => {
    const c = roundCharacter([])
    expect(c.id).toBe('quiet')
    expect(c.title).toBe('Тихий раунд')
  })

  it('war outranks everything', () => {
    const c = roundCharacter([
      ev('nuclear_strike'),
      ev('aid_transferred'),
      ev('city_invested'),
      ev('ecology_changed'),
    ])
    expect(c.id).toBe('war')
  })
})
