import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, errorMessage } from '../api/client'
import type { Schemas } from '../api/client'
import { useAutoRefresh } from '../useAutoRefresh'

type HallOut = Schemas['HallOut']

const PHASES: Record<string, string> = {
  orders: 'идёт раунд',
  resolving: 'подводим итоги',
  done: 'игра завершена',
}

/**
 * The projector screen (design D7, SURFACES.md §3): read-only, one main
 * question, five columns, nothing smaller than --hall-label. The route is
 * `/hall/:gameId?t=<hall_token>` — the token (not the sequential id) opens
 * the board; a wrong token shows the closed state, never a login redirect.
 *
 * The dark theme is forced on mount: a projector reads better dark, and the
 * choice is the screen's, not the browser's. Restored on unmount.
 */
export default function HallPage() {
  const [params] = useSearchParams()
  const token = params.get('t')
  const [view, setView] = useState<HallOut | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The board keeps showing the last round while offline (SURFACES §8):
  // the error line replaces the «связь» quietly, no blank screens.
  const [offline, setOffline] = useState(false)
  const lastGood = useRef<HallOut | null>(null)

  async function load() {
    if (!token) return
    try {
      const { data, error: err } = await api.GET('/api/hall/{token}', {
        params: { path: { token } },
      })
      if (error != null || !data) {
        setError(errorMessage(err))
        return
      }
      lastGood.current = data
      setView(data)
      setOffline(false)
      setError(null)
    } catch {
      setOffline(true)
    }
  }

  useEffect(() => {
    if (!token) return
    const root = document.documentElement
    root.setAttribute('data-theme', 'dark')
    root.setAttribute('data-surface', 'hall')
    return () => {
      root.removeAttribute('data-theme')
      root.removeAttribute('data-surface')
    }
  }, [token])

  // First load on mount (the screen never starts blank), then the quiet 7s poll.
  useEffect(() => {
    void load()
  }, [token])

  useAutoRefresh(load)

  if (!token) {
    return (
      <main className="hall-closed">
        <p className="hall-closed-title">Зал закрыт</p>
        <p className="muted">Ведущий не выдал ссылку на экран зала.</p>
      </main>
    )
  }
  if (!view && error) {
    return (
      <main className="hall-closed">
        <p className="hall-closed-title">Зал закрыт</p>
        <p className="muted">Ссылка недействительна — попросите ведущего выдать новую.</p>
      </main>
    )
  }
  if (!view) return <main className="hall-loading" aria-busy="true" />
  const board = view
  return (
    <main className="hall" data-surface="hall">
      {offline && (
        <p className="hall-offline" role="status">
          Связь потеряна — проверьте сеть; на экране последний протокол.
        </p>
      )}
      {/* One main question: which round is the room in (SURFACES §6). */}
      <div className="hall-head">
        <span className="hall-round">
          {board.round}
          <small>/ {board.rounds_total}</small>
        </span>
        <span className="hall-phase">{PHASES[board.phase] ?? board.phase}</span>
        <span className="hall-ecology">Экология мира {board.ecology} %</span>
      </div>

      {/* Five columns by delegation: aggregates only (SURFACES §5, §9). */}
      <ol className="hall-board">
        {board.countries.map((c) => (
          <li key={c.id} className="hall-country">
            <span className="hall-country-name">{c.name}</span>
            <span className="hall-country-life">{(c.life / 100).toFixed(1)} %</span>
            <span className="hall-country-budget">{Math.round(c.budget / 1000)} тыс. $</span>
          </li>
        ))}
      </ol>

      {/* The live entrance (репорт 2026-12-08, п.3): ONLY the QR — «все по
          нему буду заходить». The QR encodes this hall's picker page (scan →
          tap your country → in), so the textual code next to it is noise and
          is gone; the game-title caption is gone with it (п.5 — «не надо эту
          надпись и подобную выводить»). */}
      <div className="hall-entrance">
        <img src={`/api/hall/${token}/qr.svg`} alt="QR-код для входа в игру" className="hall-qr" />
      </div>
    </main>
  )
}
