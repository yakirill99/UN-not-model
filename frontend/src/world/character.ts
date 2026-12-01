import type { Schemas } from '../api/client'

type AnyEvent = NonNullable<Schemas['Observation']['news']>[number]

/**
 * The CHARACTER of a round (#6 of the feedback): one word that tells the room
 * what the round FELT like — «Воинственный», «Экологический», «Тихий».
 *
 * The word is a PUBLIC broadcast: the playtest caught two machines showing two
 * different characters for one round. The cause: the analyzer counted PRIVATE
 * event types (bomb production, investments, aid, sanctions a third country
 * never hears about) — every viewer's filtered feed then added up to its own
 * word. The fix is in the input, not the arithmetic: only event types that
 * `visible_events` delivers to EVERYONE identically (observe.py) are counted.
 * Private types are deliberately absent — a shared word cannot be built from
 * data only one country may see.
 *
 * v2 rounds gained two public dramas of their own: a climate threshold and a
 * power change — both belong in the round's character.
 */

export type RoundCharacter = {
  id: string
  title: string
  emoji: string
  /** Why the round earned the word — shown under the title. */
  reason: string
}

export function roundCharacter(events: AnyEvent[]): RoundCharacter {
  const count = (type: string) => events.filter((e) => e.type === type).length
  const strikes = count('nuclear_strike') + count('city_destroyed')
  const eco = count('ecology_changed')
  const thresholds = count('climate_threshold')
  const powers = count('power_changed')

  // War outranks everything else: one strike colours the whole round.
  if (strikes > 0)
    return {
      id: 'war',
      title: 'Воинственный раунд',
      emoji: '💥',
      reason: `ядерных ударов ${strikes}`,
    }
  // A government fell: the room must hear it in the round's headline.
  if (powers > 0)
    return {
      id: 'turnover',
      title: 'Смена власти',
      emoji: '⚫',
      reason: `правительств сменилось ${powers}`,
    }
  // The planet crossed a climate line — that is the round's story.
  if (thresholds > 0)
    return {
      id: 'climate',
      title: 'Климатический раунд',
      emoji: '🌪️',
      reason: 'климатический порог пройден',
    }
  if (eco >= 2)
    return {
      id: 'green',
      title: 'Экологический раунд',
      emoji: '🌱',
      reason: `экопрограмм запущено ${eco}`,
    }
  return {
    id: 'quiet',
    title: 'Тихий раунд',
    emoji: '🕊️',
    reason: 'без громких событий',
  }
}
