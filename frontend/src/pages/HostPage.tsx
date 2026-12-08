import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, errorMessage, type GameInfo, type RoundStatus } from '../api/client'
import { useAutoRefresh } from '../useAutoRefresh'
import HostPanel from '../host/HostPanel'
import ServerLog from '../host/ServerLog'
import Dashboard from '../watch/Dashboard'
import { averageLifeHundredths, type GameLog } from '../watch/core'
import Header from './Header'
import { Skeleton } from '../ui/States'
import RoundSummary from '../world/RoundSummary'

/** Host home: codes, submissions and round resolution (#60). */
export default function HostPage() {
  const { gameId } = useParams()
  const [game, setGame] = useState<GameInfo | null>(null)
  const [status, setStatus] = useState<RoundStatus | null>(null)
  const [log, setLog] = useState<GameLog | null>(null)
  const [watching, setWatching] = useState(false)
  // Лог всего стека (п.5): открытая панель обращений к серверу.
  const [opsOpen, setOpsOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // The staged round summary (#5): the host sees the same standings theatre
  // the players do, fired by the same trigger — the round number moving.
  // `events` come from the resolved round's record in the log.
  const [summary, setSummary] = useState<{
    round: number
    events: NonNullable<GameLog['rounds']>[number]['events']
  } | null>(null)
  const seenRound = useRef<number | null>(null)
  // Число живых команд-людей и «тир» сетки карточек: размер карточек и QR
  // подбирается под число команд (репорт 2026-12-08, п.5 — «автоматически
  // скейлилось по к-ву команд»). few ≤ 6, many ≤ 16, horde — «Большой мир».
  const teamCount = game?.players.filter((p) => p.kind === 'human' && p.join_code).length ?? 0
  const teamSize = teamCount <= 6 ? 'few' : teamCount <= 16 ? 'many' : 'horde'

  /**
   * `manual` distinguishes the host's own «Обновить» click from the quiet
   * background poll (#3 of the feedback): only the manual click shows
   * «Обновляем…» on the button — «при автообновлении всё равно скачет иконка
   * "обновить"». The background poll repaints the codes, the projector and
   * the charts silently.
   */
  const load = useCallback(
    async (manual = false) => {
      if (!gameId) return
      if (manual) setBusy(true)
      const path = { game_id: gameId }
      const [info, round, journal] = await Promise.all([
        api.GET('/api/games/{game_id}', { params: { path } }),
        api.GET('/api/games/{game_id}/round', { params: { path } }),
        api.GET('/api/games/{game_id}/log', { params: { path } }),
      ])
      if (manual) setBusy(false)
      if (!info.data) return setError(errorMessage(info.error))
      setError(null)
      setGame(info.data)
      // The status is missing before the first round exists; the codes stay readable.
      setStatus(round.data ?? null)
      // The log carries every round: one request feeds all the charts.
      setLog(journal.data ?? null)
      // The round moved on the host's own machine: stage the summary theatre
      // with the round that just resolved — its events are in the log's tail.
      const next = round.data?.round
      const prevRound = seenRound.current
      if (next != null && prevRound != null && next !== prevRound) {
        const done = journal.data?.rounds?.find((r) => r.round === prevRound)
        if (done) setSummary({ round: next, events: done.events })
      }
      if (next != null) seenRound.current = next
    },
    [gameId],
  )

  useEffect(() => {
    void load()
  }, [load])

  // The room's screen and the host panel follow the game by themselves:
  // resolving a round repaints the projector with no button press.
  useAutoRefresh(load)

  // The theatre unmounts itself once the show is over.
  useEffect(() => {
    if (summary == null) return
    const t = window.setTimeout(() => setSummary(null), 6200)
    return () => window.clearTimeout(t)
  }, [summary])

  return (
    <main className="app" data-surface="host">
      {/* Без подписей «Большой мир — 40 стран» и сценарных строк (репорт
          2026-12-08, п.5): на экране ведущего работают команды и QR, служебные
          надписи только мешают. */}
      <Header title="Панель ведущего" subtitle="Ведущий" rulesVersion={game?.rules_version} />

      {/* The staged round summary (#5): the same standings theatre the
          players see — from the resolved round's record in the log. */}
      {summary != null && log && (
        <HostRoundSummary round={summary.round} events={summary.events} log={log} />
      )}

      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}

      {!game && !error && <Skeleton rows={4} />}

      {game && (
        <div className="stack">
          <div className="row">
            <span className="row">
              <button
                className={watching ? 'chip on' : 'chip'}
                onClick={() => setWatching((v) => !v)}
              >
                {watching ? 'Скрыть экран' : 'Экран для зала'}
              </button>
              {/* D8: the projector screen's address. The hall token rides the
                  query (design D7) — the host is the only one who receives it
                  in the game info, so only they can hand out this link. */}
              {game.hall_token && (
                <a
                  className="ghost"
                  href={`/hall/${gameId}?t=${game.hall_token}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Экран зала (проектор)
                </a>
              )}
              <button className="ghost" onClick={() => void load(true)} disabled={busy}>
                {busy ? 'Обновляем…' : 'Обновить'}
              </button>
              {/* Лог всего стека (репорт 2026-12-08, п.5): обращения к серверу. */}
              <button
                className={opsOpen ? 'chip on' : 'chip'}
                onClick={() => setOpsOpen((v) => !v)}
              >
                {opsOpen ? 'Скрыть лог сервера' : 'Лог сервера'}
              </button>
            </span>
          </div>

          {opsOpen && <ServerLog />}

          {/* The projector view: anonymised events and the charts of the whole game. */}
          {watching && log && <Dashboard log={log} />}

          {/* ЭКРАН ВЕДУЩЕГО КАК ВХОД В ИГРУ (репорт 2026-12-08, п.5): большой
              QR зала сверху (в камеру из дальнего ряда), под ним — все команды,
              у каждой свой QR на карточке. Сетка сама подбирает размер под
              число команд (`--teams`), длинные имена подрезаются и ужимаются,
              ничего не наезжает и не выезжает. Клик по карточке — крупная
              вкладка команды на весь экран. */}
          <section className="card host-entrance stack" data-teams={teamCount}>
            {game.hall_token && (
              <div className="host-hall-qr">
                <img
                  src={`/api/hall/${game.hall_token}/qr.svg`}
                  alt="QR-код зала: сканируй и выбери свою страну"
                />
                <p className="muted">Один QR на зал — сканируй, выбери свою страну, ты в игре</p>
              </div>
            )}
            <div className="team-grid" data-size={teamSize}>
              {game.players
                .filter((p) => p.kind === 'human' && p.join_code)
                .map((p) => (
                  <Link
                    key={p.country_id}
                    className="team-card"
                    to={`/host/${gameId}/team/${p.country_id}`}
                    title={p.name}
                  >
                    <img
                      className="team-card-qr"
                      src={`/api/games/${gameId}/teams/${p.country_id}/qr.svg`}
                      alt=""
                      loading="lazy"
                    />
                    <span className="team-card-name">{p.name}</span>
                    <span className="team-card-code">{p.join_code}</span>
                  </Link>
                ))}
            </div>
          </section>

          <HostPanel gameId={gameId!} game={game} status={status} onChanged={() => void load()} />
        </div>
      )}
    </main>
  )
}

/**
 * The host's copy of the standings theatre: RoundSummary wants the room's
 * public view (countries and their life levels), which for the host comes
 * from the log's resolved-round state — the same numbers the projector
 * shows, not the host's private state. The numbers come straight from the
 * engine's state_after, so the host's theatre and the room's screen can
 * never disagree on the standings.
 */
function HostRoundSummary({
  round,
  events,
  log,
}: {
  round: number
  events: NonNullable<GameLog['rounds']>[number]['events']
  log: GameLog
}) {
  const resolved = log.rounds?.find((r) => r.round === round - 1)
  const state = resolved?.state_after
  if (!state) return null
  const rows = state.countries.map((c) => ({
    name: c.name,
    // Hundredths of a percent — the units RoundSummary's lifeLevel() formats.
    // averageLife() here was the playtest bug: it returns whole percent,
    // lifeLevel() divided the number by 100 a second time and the room
    // read «0.55 %» for 55 %.
    average_life_level: averageLifeHundredths(c),
  }))
  // RoundSummary sorts internally; `me` just gets one row to own. The host
  // has no country, the first row carries the theatre fine.
  return <RoundSummary round={round} events={events} others={rows.slice(1)} me={rows[0]} />
}
