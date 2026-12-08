import { ConfirmDialog, useConfirm } from '../ui/States'
import { useState } from 'react'
import { api, errorMessage, type GameInfo, type RoundResult, type RoundStatus } from '../api/client'
import { allSubmitted, phaseText, resolvableRound, submittedCount, teams, type Team } from './core'
import { Icon } from '../ui/Icon'
import Standings from './Standings'
import TeamTable from './TeamTable'

/* v2.1 sprint 3: a long party is a conscious choice — the panel says how long
   it runs at 12–15 minutes per round (PLAN_v2.1.md §6). */
function partyTime(rounds: number): string {
  const hi = Math.max(1, Math.round(rounds * 0.25))
  const lo = Math.max(1, Math.round(rounds * 0.2))
  const last = hi % 10
  const teen = hi % 100 >= 11 && hi % 100 <= 14
  const unit = teen || last === 0 || last >= 5 ? 'часов' : last === 1 ? 'час' : 'часа'
  return `≈ ${lo}–${hi} ${unit}`
}

/**
 * The host's controls for one round: who has submitted, the laugh prize, resolve.
 *
 * Resolve sends the round number the host sees on screen. The service compares it
 * with the game's current round (services/rounds.py: resolve_round) and answers 409
 * if the round has moved on, so a double click can never resolve two rounds.
 */
export default function HostPanel({
  gameId,
  game,
  status,
  onChanged,
}: {
  gameId: string
  game: GameInfo
  status: RoundStatus | null
  onChanged: () => void
}) {
  const [result, setResult] = useState<RoundResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { confirming, open: askConfirm, close: cancelConfirm } = useConfirm()
  const [busy, setBusy] = useState(false)

  const list: Team[] = teams(game, status)
  const { done, total } = submittedCount(list)
  const round = resolvableRound(game, status)

  async function setLaugh(countryId: string | null) {
    setBusy(true)
    setError(null)
    const { error: err } = await api.POST('/api/games/{game_id}/rounds/{number}/laugh', {
      params: {
        path: { game_id: gameId, number: game.current_round },
        query: countryId == null ? {} : { country_id: countryId },
      },
    })
    setBusy(false)
    if (err) return setError(errorMessage(err))
    onChanged()
  }

  // v2.1 (GAME_RULES_2.md 8): the card that would break the party goes back
  // into the deck — one re-draw per round, public, recorded in the journal.
  async function replaceEvent() {
    setBusy(true)
    setError(null)
    const { error: err } = await api.POST('/api/games/{game_id}/event/replace', {
      params: { path: { game_id: gameId } },
    })
    setBusy(false)
    if (err) return setError(errorMessage(err))
    onChanged()
  }

  // Репорт 2026-12-08 (п.6): ведущий ставит на стол ЛЮБУЮ карту колоды, а не
  // только «на одну дальше». null возвращает автоматический розыгрыш; менять
  // можно до конца раунда — зал просто перепланируется под новую карту.
  async function chooseEvent(cardId: string | null) {
    setBusy(true)
    setError(null)
    const { error: err } = await api.POST('/api/games/{game_id}/event/choose', {
      params: { path: { game_id: gameId } },
      body: { card_id: cardId },
    })
    setBusy(false)
    if (err) return setError(errorMessage(err))
    onChanged()
  }

  async function resolve(number: number) {
    setBusy(true)
    setError(null)
    const { data, error: err } = await api.POST('/api/games/{game_id}/rounds/{number}/resolve', {
      params: { path: { game_id: gameId, number } },
    })
    setBusy(false)
    if (!data) return setError(errorMessage(err))
    setResult(data)
    onChanged()
  }

  // Журнал партии целиком одним файлом (api /export): у ведущего всегда есть
  // «партия сохранена» — и после конца, и если что-то пойдёт не так. Cookie
  // сессии уходит вместе с fetch, ответ — attachment.
  async function downloadLog() {
    setBusy(true)
    setError(null)
    try {
      const resp = await fetch(`/api/games/${gameId}/export`, {
        credentials: 'include',
        headers: { accept: 'application/json' },
      })
      if (!resp.ok) throw new Error(`export ${resp.status}`)
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `game-${gameId}-log.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(String(e))
    }
    setBusy(false)
  }

  return (
    <section className="card stack">
      {/* D6.2: счёт раунда — крупное моно-число, чтобы читать вслух
          через стол; статус рядом, --t-xl (план §9 п.2) */}
      <div className="round-callout">
        <span className="round-number">
          {game.current_round}
          <small className="muted">/ {game.rounds_total}</small>
        </span>
        <span className="round-phase">{phaseText(status?.phase ?? game.phase)}</span>
        {game.rounds_total >= 10 && <span className="muted">{partyTime(game.rounds_total)}</span>}
      </div>

      <p className={allSubmitted(list) ? 'ok' : 'muted'}>
        Приказы отправили {done} из {total}
        {total > 0 && !allSubmitted(list) && ' — можно подвести итоги и без них'}
      </p>

      {/* D6.4: коды и статусы прихода — служебное, не для зала:
          вклейка --paper-sunken отделяет от сводки раунда (§9 п.4) */}
      <div className="host-service">
        <TeamTable
          list={list}
          onLaugh={(id) => void setLaugh(id)}
          busy={busy}
          pickLabel={game.rules_version.startsWith('2.') ? 'Харизма раунда' : 'Приз за юмор'}
        />
      </div>

      {/* The round's event card and the host's veto over it (v2.1). The rules
          without the deck send no card — the panel stays as before. */}
      {status?.event && (
        <div className="event-line stack">
          <p>
            {/* SVG-иконка вместо эмодзи: на машинах без шрифта эмодзи — «чёрный
                квадрат» (репорт 2026-12-08, п.7); эмодзи остаётся fallback'ом. */}
            <Icon name="event" size={18} fallback={status.event.emoji} /> Событие раунда:{' '}
            <strong>{status.event.title}</strong>
            {status.event.description && (
              <span className="muted"> — {status.event.description}</span>
            )}
            {status.event.replaced && <span className="muted"> (карта заменена)</span>}
          </p>
          {status.deck.length > 0 && (
            <label className="event-picker">
              Событие вручную:{' '}
              <select
                value={status.event_choice ?? ''}
                disabled={busy}
                onChange={(e) => void chooseEvent(e.target.value === '' ? null : e.target.value)}
              >
                <option value="">— как выпало (авто)</option>
                {status.deck.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!status.event_choice && !status.event.replaced && (
            <p>
              <button
                type="button"
                className="ghost"
                onClick={() => void replaceEvent()}
                disabled={busy}
              >
                Другое событие (случайно)
              </button>
            </p>
          )}
        </div>
      )}

      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}

      {round == null ? (
        <p className="muted">
          {game.phase === 'done' || game.status === 'finished'
            ? 'Игра завершена.'
            : 'Итоги уже подводятся, обновите страницу.'}
        </p>
      ) : (
        <>
          <button type="button" onClick={askConfirm} disabled={busy}>
            {busy ? 'Подводим итоги…' : `Подвести итоги раунда ${round}`}
          </button>
          <ConfirmDialog
            open={confirming}
            title={`Подвести итоги раунда ${round}?`}
            body="Раунд завершится для всех: приказы, отправленные после, не попадут в него. Вернуть открытый раунд нельзя."
            confirmLabel="Подвести итоги"
            onCancel={cancelConfirm}
            onConfirm={() => {
              cancelConfirm()
              void resolve(round)
            }}
          />
        </>
      )}

      <button type="button" className="ghost" onClick={() => void downloadLog()} disabled={busy}>
        Скачать лог партии
      </button>

      {result && (
        <div className="stack">
          <p className="ok">
            Раунд {result.round} завершён: событий {result.events}
            {result.finished
              ? '. Это был последний раунд.'
              : result.next_round != null && `. Следующий раунд — ${result.next_round}.`}
          </p>
          <Standings standings={result.standings} list={list} />
        </div>
      )}
    </section>
  )
}
