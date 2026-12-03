import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, errorMessage, type GameInfo } from '../api/client'
import { teamJoinUrl } from '../publicUrl'
import { Skeleton } from '../ui/States'

/**
 * Одна команда — одна вкладка (репорт 2026-12-03, п.8, «самое важное»):
 * ведущий открывает ссылку на конкретную команду, показывает экран залу —
 * там крупный QR с ГЛУБОКОЙ ссылкой (код команды уже подставлен: сканируешь
 * — и сразу в игре), сам идентификатор команды крупным шрифтом и кнопка
 * «назад» к ведущему. Ничего лишнего: без ботов, без чужих кодов, без
 * панели управления.
 */
export default function TeamPage() {
  const { gameId, countryId } = useParams()
  const [game, setGame] = useState<GameInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!gameId) return
    const { data, error: err } = await api.GET('/api/games/{game_id}', {
      params: { path: { game_id: gameId } },
    })
    if (err != null || !data) {
      setError(errorMessage(err))
      return
    }
    setGame(data)
    setError(null)
  }, [gameId])

  useEffect(() => {
    void load()
  }, [load])

  const player = game?.players.find((p) => p.country_id === countryId)

  return (
    <main className="app narrow team-page" data-surface="player">
      <div className="row">
        <Link className="ghost" to={`/host/${gameId}`}>
          ← Назад к ведущему
        </Link>
      </div>

      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      {!game && !error && <Skeleton rows={3} />}

      {game && !player && (
        <p className="bad" role="alert">
          В этой игре нет команды {countryId}.
        </p>
      )}

      {player && (
        <>
          <h1 className="team-name">{player.name}</h1>
          <p className="team-code" aria-label="Код команды">
            {player.join_code ?? '—'}
          </p>
          <p className="muted">Наведи камеру телефона на QR — код подставится сам.</p>
          {player.join_code && (
            <div className="team-qr">
              <img
                src={`/api/games/${gameId}/teams/${player.country_id}/qr.svg`}
                alt={`QR-код для входа команды ${player.name}`}
                width={320}
                height={320}
              />
              <p className="muted team-url">{teamJoinUrl(player.join_code)}</p>
            </div>
          )}
        </>
      )}
    </main>
  )
}
