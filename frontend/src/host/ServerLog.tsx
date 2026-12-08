import { useCallback, useEffect, useState } from 'react'
import { api, errorMessage } from '../api/client'

/** The whole-stack journal shape (backend: services/observability.snapshot). */
export type Ops = {
  started_at: string
  requests_total: number
  errors_total: number
  by_route: Record<string, number>
  recent: {
    ts: string
    method: string
    route: string
    status: number
    ms: number
    game_id: string | null
  }[]
}

/**
 * Лог всего стека (репорт 2026-12-08, п.5): сколько обращений пришло к серверу,
 * куда и с какими статусами — без доступа к консоли туннеля. Журнал ведётся
 * бэкендом в памяти (кольцо последних 1000 запросов + счётчики с старта
 * процесса), кнопка «Скачать» сохраняет его файлом.
 */
export default function ServerLog() {
  const [ops, setOps] = useState<Ops | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (manual = false) => {
    if (manual) setBusy(true)
    try {
      const { data, error: err } = await api.GET('/api/host/observability')
      if (!data) return setError(errorMessage(err))
      setOps(data as unknown as Ops)
      setError(null)
    } catch {
      setError('Сервер недоступен')
    } finally {
      if (manual) setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section className="card server-log stack" aria-label="Лог сервера">
      <div className="row">
        <h3>Лог сервера</h3>
        <span className="row">
          <button className="ghost" onClick={() => void load(true)} disabled={busy}>
            {busy ? 'Обновляем…' : 'Обновить'}
          </button>
          {/* Same-origin navigation carries the session cookie — no fetch needed. */}
          <a className="ghost" href="/api/host/observability/download">
            Скачать журнал
          </a>
        </span>
      </div>
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      {ops && (
        <>
          <p className="muted">
            С {ops.started_at.replace('T', ' ').slice(0, 19)} — запросов{' '}
            <strong>{ops.requests_total}</strong>, ошибок сервера{' '}
            <strong className={ops.errors_total ? 'bad' : ''}>{ops.errors_total}</strong>. Журнал
            держит последние {ops.recent.length} запросов этого процесса.
          </p>
          <div className="server-log-table">
            <table>
              <thead>
                <tr>
                  <th>Когда</th>
                  <th>Метод</th>
                  <th>Маршрут</th>
                  <th>Статус</th>
                  <th>Мс</th>
                </tr>
              </thead>
              <tbody>
                {ops.recent.slice(0, 40).map((e, i) => (
                  <tr key={i} className={e.status >= 500 ? 'bad' : undefined}>
                    <td>{e.ts.replace('T', ' ').slice(11, 23)}</td>
                    <td>{e.method}</td>
                    <td>{e.route}</td>
                    <td>{e.status}</td>
                    <td>{e.ms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary className="muted">Маршруты по счёту</summary>
            <ul className="server-log-routes">
              {Object.entries(ops.by_route).map(([route, n]) => (
                <li key={route}>
                  {route} — {n}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  )
}
