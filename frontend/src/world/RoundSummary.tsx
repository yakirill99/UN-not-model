import type { Schemas } from '../api/client'
import { lifeLevel } from '../country/format'
import { roundCharacter, type RoundCharacter } from './character'

type AnyEvent = NonNullable<Schemas['Observation']['news']>[number]

/** A standings row: the name and the average life — the public facts. */
type Standing = { name: string; average_life_level: number }

/**
 * The round-transition theatre (#5 and #6 of the feedback): when the host
 * resolves a round, EVERY participant sees the same staged summary — the
 * standings list animates in, the previous round's character («Воинственный»,
 * «Экономический»…) reads its line. Players and the host read the same
 * public data, so the animation is in sync everywhere it fires: it triggers
 * when the round number advances on the page that follows the game by
 * itself (auto-refresh), which for every machine is the same beat after the
 * host's resolve.
 *
 * The component unmounts itself after the show; `round` says which round's
 * results are on stage. The standings shape is deliberately minimal — the
 * player's Observation and the host's log state both map onto it.
 */
export default function RoundSummary({
  round,
  events,
  others,
  me,
}: {
  round: number
  events: AnyEvent[]
  others: Standing[]
  me: Standing
}) {
  const character: RoundCharacter = roundCharacter(events)

  // The standings: every country's average life level, best first. The same
  // numbers the host's board shows — no private data ever appears here.
  const rows = [
    { name: me.name, life: me.average_life_level, me: true },
    ...others.map((o) => ({ name: o.name, life: o.average_life_level, me: false })),
  ]
    .sort((a, b) => b.life - a.life)
    .slice(0, 5)

  return (
    <div className="round-summary" role="status" aria-live="polite">
      <div className="rs-head">
        <span className="rs-round">Итоги раунда {round - 1}</span>
        <span className="rs-character" aria-label="Характер раунда">
          {character.emoji} {character.title}
        </span>
        <span className="rs-reason">{character.reason}</span>
      </div>
      <ol className="rs-standings" aria-label="Лидеры">
        {rows.map((r, i) => (
          <li
            key={r.name}
            className={r.me ? 'rs-me' : undefined}
            style={{ '--rs-i': i + 1 } as React.CSSProperties}
          >
            <span className="rs-place">{i + 1}</span>
            <span className="rs-name">{r.name}</span>
            <span className="rs-life">{lifeLevel(r.life)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
