import type { Schemas } from '../api/client'
import CityList from './CityList'
import { lifeLevel, money } from './format'
import { traitsOf } from './traits'

type Me = Schemas['OwnCountryView']

/**
 * The player's own country: everything is visible here, including the numbers
 * that stay secret from other teams (budget, bombs, arriving aid, sanctions).
 * v2.1: the block profile (the pair of traits) sits at the top — the room reads
 * it before the country choice and it stays on the card all game long.
 */
export default function MyCountry({ me }: { me: Me }) {
  const profile = traitsOf(me.traits)
  return (
    <section className="card stack">
      {profile.length > 0 && (
        <ul className="facts trait-block">
          {profile.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="row">
        <span className="muted">Бюджет</span>
        <strong>{money(me.budget)}</strong>
      </div>
      <div className="row">
        <span className="muted">Средний уровень жизни</span>
        <strong>{lifeLevel(me.average_life_level)}</strong>
      </div>
      {me.stability != null && (
        <div className="row">
          <span className="muted">Устойчивость</span>
          <strong>{me.stability}</strong>
        </div>
      )}
      {me.rating != null && (
        <div className="row">
          <span className="muted">Инвестиционный рейтинг</span>
          <strong>
            {me.rating} {me.rating_score}
          </strong>
        </div>
      )}
      {me.laugh > 0 && (
        <div className="row">
          <span className="muted">Коэффициент смеха</span>
          <strong>+{me.laugh}</strong>
        </div>
      )}

      <CityList cities={me.cities} />

      <ul className="facts">
        <li>
          Ядерная технология{' '}
          {me.nuclear_tech ? <span className="ok">есть</span> : <span className="muted">нет</span>}
        </li>
        <li>{bombsLine(me)}</li>
        {me.aid_pending > 0 && (
          <li className="muted">{`Помощь ${money(me.aid_pending)} зачислится в начале следующего раунда`}</li>
        )}
        {me.sanctioned_by.length > 0 && (
          <li className="bad">{`Санкции против нас наложили ${me.sanctioned_by.join(', ')}`}</li>
        )}
      </ul>
    </section>
  )
}

/** Ready bombs and the ones still in production are different resources — never sum them. */
function bombsLine(me: Me): string {
  const ready = `Бомбы ${me.bombs} готовы`
  return me.bombs_pending > 0
    ? `${ready}, ещё ${me.bombs_pending} будут готовы в следующем раунде`
    : ready
}
