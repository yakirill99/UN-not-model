import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, errorMessage } from '../api/client'
import type { Schemas } from '../api/client'
import { Skeleton } from '../ui/States'

type HallTeam = Schemas['HallTeam']

/**
 * The hall's one QR lands here (репорт 2026-12-08, п.3+5): the room scans the
 * projected QR once, and this page lists every joinable team as a tap target —
 * each card deep-links to the welcome page with the code prefilled, so a scan
 * plus one tap is the whole entrance. Public route: the hall TOKEN is the
 * credential, same as the projector board itself.
 */
export default function PickPage() {
  const { token } = useParams()
  const [teams, setTeams] = useState<HallTeam[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    api
      .GET('/api/hall/{token}/teams', { params: { path: { token } } })
      .then(({ data, error: err }) => {
        if (!data) return setError(errorMessage(err))
        setTeams(data)
        setError(null)
      })
      .catch(() => setError('Сервер недоступен'))
  }, [token])

  if (!token) {
    return (
      <main className="app narrow">
        <h1>Выбор команды</h1>
        <p className="muted">Ссылка неполная — отсканируйте QR-код с экрана зала.</p>
      </main>
    )
  }
  return (
    <main className="app narrow pick-page" data-surface="player">
      <h1>Найдите свою страну</h1>
      <p className="muted">Нажмите на карточку — вход произойдёт сам.</p>
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      {!teams && !error && <Skeleton rows={4} />}
      {teams && teams.length === 0 && (
        <p className="muted">В этой игре пока нет команд с кодами входа.</p>
      )}
      <nav className="pick-grid" aria-label="Команды">
        {teams?.map((t) => (
          <Link key={t.id} className="pick-card" to={`/?code=${encodeURIComponent(t.code)}`}>
            <span className="pick-name">{t.name}</span>
            <span className="pick-go">Войти →</span>
          </Link>
        ))}
      </nav>
    </main>
  )
}
