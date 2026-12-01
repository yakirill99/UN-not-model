import type { Schemas } from '../api/client'
import { Icon } from '../ui/Icon'

type EventCard = NonNullable<Schemas['Observation']['event']>

/**
 * The round's world event card (v2.1, GAME_RULES_2.md 8): the headline the
 * whole room plans under, visible BEFORE the orders — «игроки планируют под
 * событие». One line under the sticky strip, on every page of the round: emoji,
 * title, the effect in the rules' own words, and a mark when the host re-drew
 * the card (the replacement is public news).
 */
export default function EventBanner({ event }: { event: EventCard | null }) {
  if (!event) return null
  return (
    <div className="event-banner" role="status" aria-label="Событие раунда">
      <span className="event-banner-emoji" aria-hidden="true">
        {event.emoji}
      </span>
      <span className="event-banner-title">Событие раунда: {event.title}</span>
      {event.description && <span className="muted">{event.description}</span>}
      {event.replaced && (
        <span className="event-banner-replaced">
          <Icon name="event" size={14} /> ведущий заменил карту
        </span>
      )}
    </div>
  )
}
