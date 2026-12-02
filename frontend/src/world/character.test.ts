import { describe, expect, it } from 'vitest'
import { roundCharacter } from './character'

/** A news event as the engine returns it — only the fields the analyzer reads. */
const ev = (type: string, extra: Record<string, unknown> = {}) =>
  ({ type, round: 1, ...extra }) as never

describe('roundCharacter · the character of a round (#6)', () => {
  it('one strike makes the round warlike, with the count in the reason', () => {
    const c = roundCharacter([ev('nuclear_strike'), ev('city_destroyed')])
    expect(c.id).toBe('war')
    expect(c.title).toBe('Воинственный раунд')
    expect(c.reason).toContain('ядерных ударов 2')
  })

  it('a power change is its own headline (v2)', () => {
    const c = roundCharacter([ev('power_changed'), ev('ecology_changed')])
    expect(c.id).toBe('turnover')
    expect(c.title).toBe('Смена власти')
    expect(c.reason).toContain('правительств сменилось 1')
  })

  it('a climate threshold is its own headline (v2)', () => {
    const c = roundCharacter([ev('climate_threshold'), ev('ecology_changed')])
    expect(c.id).toBe('climate')
    expect(c.title).toBe('Климатический раунд')
  })

  it('eco programmes make a green round', () => {
    expect(roundCharacter([ev('ecology_changed'), ev('ecology_changed')]).id).toBe('green')
  })

  it('an empty round stays quiet', () => {
    const c = roundCharacter([])
    expect(c.id).toBe('quiet')
    expect(c.title).toBe('Тихий раунд')
  })

  it('war outranks everything', () => {
    const c = roundCharacter([
      ev('nuclear_strike'),
      ev('ecology_changed'),
      ev('climate_threshold'),
      ev('power_changed'),
    ])
    expect(c.id).toBe('war')
  })

  // The playtest bug: two machines, two words. Private event types must not
  // move the needle — the same round must read the same everywhere.
  it('private events never change the word', () => {
    const privateNoise = [
      ev('bombs_produced'),
      ev('bombs_produced'),
      ev('tech_developed'),
      ev('city_invested'),
      ev('city_invested'),
      ev('aid_transferred'),
      ev('sanction_applied'),
      ev('shield_built'),
      ev('social_program'),
    ]
    expect(roundCharacter(privateNoise).id).toBe('quiet')
    expect(roundCharacter([...privateNoise, ev('ecology_changed')]).id).toBe('quiet')
    expect(roundCharacter([...privateNoise, ev('ecology_changed'), ev('ecology_changed')]).id).toBe(
      'green',
    )
  })
})
