import type { Schemas } from '../api/client'

type AnyEvent = NonNullable<Schemas['Observation']['news']>[number]

/**
 * The CHARACTER of a round (#6 of the feedback): one word that tells the room
 * what the round FELT like — «Воинственный», «Экономический», «Дипломатический»
 * and friends. Computed from the round's public events: strikes, sanctions and
 * shields make a warlike round; investments and eco programmes a builder's one;
 * aid and sanctions-free deals a diplomatic one. The same analyzer runs for
 * every participant and the host, so everyone sees the same word.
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
  const bombs = count('bombs_produced')
  const tech = count('tech_developed')
  const sanctions = count('sanction_applied')
  const shields = count('shield_built')
  const invests = count('city_invested')
  const eco = count('ecology_changed')
  const aid = count('aid_transferred')
  const social = count('social_program')

  // War outranks everything else: one strike colours the whole round.
  if (strikes > 0)
    return {
      id: 'war',
      title: 'Воинственный раунд',
      emoji: '💥',
      reason: `ядерных ударов ${strikes}${shields ? `, щитов поднято ${shields}` : ''}`,
    }
  if (bombs >= 2 || (bombs > 0 && sanctions > 0))
    return {
      id: 'arms',
      title: 'Гонка вооружений',
      emoji: '☢️',
      reason: `бомб в производстве ${bombs}${tech ? ', технология освоена' : ''}`,
    }
  if (sanctions >= 2)
    return {
      id: 'coldwar',
      title: 'Холодная война',
      emoji: '🥶',
      reason: `санкций наложено ${sanctions}`,
    }
  if (aid > 0 && sanctions === 0 && strikes === 0)
    return {
      id: 'diplomat',
      title: 'Дипломатический раунд',
      emoji: '🤝',
      reason: `помощи передано ${aid}${invests ? `, инвестиций ${invests}` : ''}`,
    }
  if (eco >= 2)
    return {
      id: 'green',
      title: 'Экологический раунд',
      emoji: '🌱',
      reason: `экопрограмм запущено ${eco}`,
    }
  if (invests >= 2 || social > 0)
    return {
      id: 'econ',
      title: 'Экономический раунд',
      emoji: '📈',
      reason: `инвестиций ${invests}${social ? `, социальная программа запущена` : ''}`,
    }
  return {
    id: 'quiet',
    title: 'Тихий раунд',
    emoji: '🕊️',
    reason: 'без громких событий',
  }
}
