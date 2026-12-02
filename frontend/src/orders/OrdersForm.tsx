import { useEffect, useMemo, useState } from 'react'
import { api, errorMessage, orderErrors, type ActionSpace, type Observation } from '../api/client'
import { money } from '../country/format'
import {
  countLeft,
  emptyDraft,
  isEmpty,
  pruneDraft,
  reasonText,
  toBody,
  totalCost,
  usedCount,
  type Draft,
} from './core'
import { nameOf, type Names } from './names'
import { ActionHeader, AidFields, NumberStepper, TargetCounters, TargetToggles } from './Picker'
import UNPanel from './UNPanel'

/**
 * The order form for one round.
 *
 * Every field comes from `ActionSpace`: the engine decides what is available, how
 * much it costs and which targets are legal (engine/actions.py). The form only
 * previews the budget and keeps the player inside the limits; the authoritative
 * check happens again in PUT /orders, whose `errors[]` is shown per action.
 *
 * The draft is pruned whenever the action space changes. PlayPage also remounts the
 * form on a new round (`key={space.round}`), but a space can change within one round
 * too — after a submission is reloaded — and a stale pick would then be charged for
 * while its control is hidden, leaving the player unable to submit at all.
 */
export default function OrdersForm({
  gameId,
  space,
  observation,
  onSubmitted,
}: {
  gameId: string
  space: ActionSpace
  observation: Observation
  onSubmitted: () => void
}) {
  const [draft, setDraft] = useState<Draft>(emptyDraft)

  // What the rules no longer allow cannot stay in the draft (see pruneDraft).
  useEffect(() => setDraft((d) => pruneDraft(d, space)), [space])
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  /** Ids the engine uses -> names the player reads: own cities, foreign cities, countries. */
  const names: Names = useMemo(() => {
    const map: Names = {}
    for (const city of observation.me.cities) map[city.id] = city.name
    for (const country of observation.others) {
      map[country.id] = country.name
      for (const city of country.cities) map[city.id] = `${country.name}, ${city.name}`
    }
    return map
  }, [observation])

  const spent = totalCost(draft, space)
  const left = space.budget - spent
  const patch = (next: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...next }))
    setDone(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    setMessage(null)
    const { error } = await api.PUT('/api/games/{game_id}/orders', {
      params: { path: { game_id: gameId } },
      body: toBody(draft),
    })
    setBusy(false)
    if (!error) {
      setDone(true)
      onSubmitted()
      return
    }
    const rejected = orderErrors(error)
    if (rejected.length === 0) return setMessage(errorMessage(error))
    const byAction: Record<string, string[]> = {}
    for (const item of rejected) {
      const target = item.target ? `${nameOf(names, item.target)}, ` : ''
      ;(byAction[item.action] ??= []).push(`${target}${reasonText(item.reason)}`)
    }
    setErrors(byAction)
  }

  const block = (id: string, children?: React.ReactNode) => {
    const option = space.actions[id]
    if (!option) return null
    const problems = errors[id] ?? []
    return (
      <section className={option.available ? 'action' : 'action off'}>
        <ActionHeader option={option} id={id} />
        {option.available && children}
        {problems.length > 0 && (
          <p className="bad" role="alert">
            {problems.join('; ')}
          </p>
        )}
      </section>
    )
  }

  /**
   * The gain one investment click earns a city RIGHT NOW (v2, GAME_RULES_2.md
   * 13): the first tier whose `up_to` the city's development is still under.
   * The tiers come from the rules snapshot via the action option, so the form
   * prints «65 % → +15» and stays honest when the numbers change in yaml —
   * the playtest never saw the diminishing returns anywhere on screen.
   * v1 games have no tiers and show nothing, exactly as before.
   */
  const investGain = (cityId: string): string | null => {
    const tiers = space.actions['invest']?.gain_tiers
    const city = observation.me.cities.find((c) => c.id === cityId)
    if (!city || !tiers?.length) return null
    const tier = tiers.find((t) => t.up_to == null || city.development < t.up_to)
    if (!tier) return null
    return `${city.development} % → +${tier.gain}`
  }

  const counters = (id: string, key: 'invest' | 'strikes') => {
    const option = space.actions[id]
    return (
      <TargetCounters
        option={option}
        names={names}
        picked={draft[key]}
        left={countLeft(option, usedCount(draft, id))}
        disabled={busy}
        gain={id === 'invest' ? investGain : undefined}
        onChange={(next) => patch({ [key]: next } as Partial<Draft>)}
      />
    )
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row">
        <h2>Приказы на раунд {space.round}</h2>
        <span className={left < 0 ? 'bad' : 'muted'}>
          Потрачено {money(spent)} из {money(space.budget)}
        </span>
      </div>

      {/* Two LOGICAL columns from a laptop up (#6 of the feedback): economics
          and social policy on the left, nuclear technology and war on the
          right — «сейчас всё вперемешку». The header and the submit stay
          full-width; on a phone the groups stack in the same order. */}
      <div className="actions-grid">
        <div className="action-group">
          <h3 className="group-title">Экономика и социальная политика</h3>
          {block('invest', counters('invest', 'invest'))}

          {block(
            'eco_program',
            <div className="row inline">
              <span>Программы {draft.eco_programs}</span>
              <NumberStepper
                label="Сколько программ"
                noun="программу"
                value={draft.eco_programs}
                max={space.actions.eco_program.max_count ?? null}
                disabled={busy}
                onChange={(eco_programs) => patch({ eco_programs })}
              />
            </div>,
          )}

          {block(
            'social_program',
            <label className="row inline">
              <span>Запустить в этом раунде</span>
              <input
                type="checkbox"
                checked={draft.social_program}
                disabled={busy}
                onChange={(e) => patch({ social_program: e.target.checked })}
              />
            </label>,
          )}

          {block(
            'aid',
            <AidFields
              option={space.actions.aid}
              names={names}
              aid={draft.aid}
              budgetLeft={left}
              disabled={busy}
              onChange={(aid) => patch({ aid })}
            />,
          )}
        </div>

        <div className="action-group">
          <h3 className="group-title">Ядерные технологии и война</h3>
          {block(
            'nuclear_tech',
            <label className="row inline">
              <span>Разработать в этом раунде</span>
              <input
                type="checkbox"
                checked={draft.nuclear_tech}
                disabled={busy}
                onChange={(e) => patch({ nuclear_tech: e.target.checked })}
              />
            </label>,
          )}

          {block(
            'bomb',
            <div className="row inline">
              <span>
                Бомбы {draft.bombs}
                {space.actions.bomb.max_count != null
                  ? ` из ${space.actions.bomb.max_count}`
                  : ', лимита нет'}
              </span>
              <NumberStepper
                label="Сколько бомб"
                noun="бомбу"
                value={draft.bombs}
                max={space.actions.bomb.max_count ?? null}
                disabled={busy}
                onChange={(bombs) => patch({ bombs })}
              />
            </div>,
          )}

          {block('strike', counters('strike', 'strikes'))}

          {block(
            'shield',
            <TargetToggles
              option={space.actions.shield}
              names={names}
              picked={draft.shields}
              disabled={busy}
              onChange={(shields) => patch({ shields })}
            />,
          )}

          {block(
            'sanction',
            <TargetToggles
              option={space.actions.sanction}
              names={names}
              picked={draft.sanctions}
              disabled={busy}
              onChange={(sanctions) => patch({ sanctions })}
            />,
          )}
        </div>
      </div>

      {/* v2 (GAME_RULES_2.md 6): the UN vote rides WITH the orders — one
          panel after the two groups, before the submit. */}
      {space.un && (
        <UNPanel
          draft={draft}
          others={observation.others.map((o) => ({ id: o.id, name: o.name }))}
          budget={left}
          disabled={busy}
          onChange={(un) => patch(un)}
        />
      )}

      {message && (
        <p className="bad" role="alert">
          {message}
        </p>
      )}
      {done && <p className="ok">Принято — ждём остальных. Можно переотправить до конца раунда.</p>}

      {/* D5.2: sticky-подвал — submit всегда у нижней кромки экрана, в зоне
          большого пальца, пока длинная форма открыта. aria-hidden: каноничная
          кнопка ниже остаётся в tab-порядке, дубль не читается дважды. */}
      <div className="orders-submit" aria-hidden="true">
        <button type="submit" disabled={busy || left < 0 || isEmpty(draft)} tabIndex={-1}>
          {busy ? 'Отправляем…' : 'Отправить приказы'}
        </button>
      </div>

      <button type="submit" disabled={busy || left < 0 || isEmpty(draft)}>
        {busy ? 'Отправляем…' : 'Отправить приказы'}
      </button>
      {left < 0 && <p className="muted">Расходы превышают бюджет на {money(-left)}.</p>}
    </form>
  )
}
