import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { feed } from '../watch/feed'
import type { GameLog } from '../watch/core'
import { KNOWN_LOG_SCHEMAS, type Problem } from './core'
import {
  countryAt,
  finalStandings,
  hostText,
  namesOf,
  ordersText,
  parseLog,
  statesOf,
} from './core'

/**
 * Полноценное воспроизведение партии из файла журнала (репорт 2026-12-08, п.8):
 * ведущий скачивает «Скачать лог партии» и загружает файл здесь. Навигация по
 * раундам (старт → каждый раунд → конец), переключение между командами, приказы
 * и клики ведущего текстом, лента событий внизу, итог каждой команды в конце.
 * Всё на клиенте: файл журнала сам себе учётные данные, бэкенд не нужен.
 *
 * Совместимость (репорт 2026-12-08, п.4): структура журнала меняется между
 * сборками, поэтому панель «Диагностика» всегда показывает, что воспроизвелось,
 * а что нет: версия схемы/сборки, пропуски раундов, неизвестные типы событий,
 * отсутствующие состояния. Ничего не падает и не исчезает молча.
 */
export default function ReplayPage() {
  const [log, setLog] = useState<GameLog | null>(null)
  const [problems, setProblems] = useState<Problem[]>([])
  const [fileName, setFileName] = useState<string>('')
  // 0 = начальное состояние; N = раунд N сыгран (состояние после него).
  const [rIdx, setRIdx] = useState(0)
  const [who, setWho] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const states = useMemo(() => (log ? statesOf(log) : []), [log])
  const names = useMemo(() => (log ? namesOf(log) : {}), [log])
  const teams = states[0]?.countries ?? []
  const id = who ?? teams[0]?.id ?? null
  const state = states[rIdx] ?? null
  const record = rIdx > 0 ? log?.rounds?.[rIdx - 1] : undefined
  const entries = useMemo(() => (record ? feed(record.events ?? [], names) : []), [record, names])
  const final = useMemo(() => (log ? finalStandings(log) : []), [log])
  const isLast = log != null && rIdx === states.length - 1 && states.length > 1
  const v2 = String(log?.rules_version ?? '').startsWith('2')
  // Сверка воспроизведения: раундов в журнале против раундов с состоянием.
  const totalRounds = Array.isArray(log?.rounds) ? log.rounds.length : 0
  const played = states.length - 1
  const incomplete = totalRounds > 0 && played < totalRounds

  async function onFile(file: File | undefined) {
    setProblems([])
    if (!file) return
    setFileName(file.name)
    const parsed = parseLog(await file.text())
    setProblems(parsed.problems)
    setLog(parsed.log) // даже частично прочитанный журнал отдаём панели
    setRIdx(0)
    setWho(null)
  }

  function Diagnostics() {
    if (!problems.length) return null
    return (
      <section className="card replay-diag" role="status" aria-label="Диагностика журнала">
        <h2>Диагностика журнала{fileName ? ` — ${fileName}` : ''}</h2>
        {!log && <p className="bad">Журнал не читается этой сборкой — показаны причины.</p>}
        {log && (
          <p className="muted">
            Схема {log.log_schema_version ?? '—'} (известны: {KNOWN_LOG_SCHEMAS.join(', ')}) ·
            правила {log.rules_version ?? '—'} · сборка {log.app_version ?? '—'} · воспроизведено{' '}
            {played} из {totalRounds} раундов
            {incomplete ? ' — НЕ ПОЛНОСТЬЮ' : ''}.
          </p>
        )}
        <ul>
          {problems.map((p, i) => (
            <li
              key={i}
              className={p.level === 'error' ? 'bad' : p.level === 'warn' ? 'warn' : 'muted'}
            >
              {p.round != null && <strong>раунд {p.round}: </strong>}
              {p.what}
            </li>
          ))}
        </ul>
      </section>
    )
  }

  if (!log) {
    return (
      <main className="app narrow replay-page" data-surface="player">
        <h1>Воспроизведение партии</h1>
        <p className="muted">
          Загрузите файл журнала — «Скачать лог партии» на панели ведущего. Покажу состояние на
          старте, каждый клик команд и ведущего по раундам и итог каждой страны.
        </p>
        <div
          className="replay-drop"
          role="button"
          tabIndex={0}
          onClick={() => fileRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click()
          }}
        >
          <p>Перетащите файл сюда или нажмите, чтобы выбрать</p>
          {fileName && <p className="muted">{fileName}</p>}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.xml,.txt,application/json"
          hidden
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <Diagnostics />
      </main>
    )
  }

  const clicks = record ? [...hostText(record.orders?.host, names)] : []
  const mine = id ? record?.orders?.orders?.[id] : undefined
  const myLines = mine ? ordersText(mine, names) : []
  const info = id ? countryAt(state!, id, v2) : null
  const me = teams.find((t) => t.id === id)
  const hard = problems.some((p) => p.level === 'error')

  return (
    <main className="app replay-page" data-surface="player">
      <header className="replay-head">
        <h1>Повтор партии</h1>
        <span className="muted">
          правила {log.rules_version}
          {log.scenario_id ? ` · сценарий ${log.scenario_id}` : ''} · seed {log.seed} ·{' '}
          {states.length - 1} р.
        </span>
        <Link className="ghost" to="/">
          Загрузить другой файл
        </Link>
      </header>

      {/* Совместимость: что воспроизвелось, а что нет (п.4). */}
      <Diagnostics />
      {hard && (
        <p className="bad" role="alert">
          В журнале есть ошибки — показанное может отличаться от живой партии.
        </p>
      )}

      {/* Переключение между командами: чипсы для 5 стран, выпадающий список
          для «Большого мира» — 40 имён в ряд не помещаются. */}
      <nav className="replay-teams" aria-label="Команды">
        {teams.length <= 8 ? (
          teams.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === id ? 'chip on' : 'chip'}
              onClick={() => setWho(t.id)}
            >
              {t.name}
            </button>
          ))
        ) : (
          <select value={id ?? ''} onChange={(e) => setWho(e.target.value)}>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </nav>

      <div className="replay-nav">
        <button
          type="button"
          className="ghost"
          onClick={() => setRIdx((v) => Math.max(0, v - 1))}
          disabled={rIdx === 0}
        >
          ← Назад
        </button>
        <span className="replay-round">{rIdx === 0 ? 'Старт партии' : `После раунда ${rIdx}`}</span>
        <button
          type="button"
          className="ghost"
          onClick={() => setRIdx((v) => Math.min(states.length - 1, v + 1))}
          disabled={rIdx >= states.length - 1}
        >
          Дальше →
        </button>
      </div>

      {me && (
        <section className="card replay-country">
          <h2>{me.name}</h2>
          {info && (
            <div className="replay-facts">
              <span>Бюджет: {info.budget}</span>
              <span>Средняя жизнь: {info.life}</span>
              <span>Устойчивость: {info.stability}</span>
              <span>Счёт: {info.rating}</span>
              <span>
                Бомбы: {info.bombs}
                {info.tech ? ' · технология' : ''}
              </span>
              <span>Щиты: {info.shields}</span>
            </div>
          )}
          <ul className="replay-cities">
            {info?.cities.map((c) => (
              <li key={c.name}>
                {c.name} — жизнь {c.life}, развитие {c.dev}
                {c.shield ? ' · щит' : ''}
                {c.destroyed ? ' · РУИНЫ' : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* КЛИКИ: что нажимала выбранная команда и что делал ведущий. */}
      <section className="card replay-clicks">
        <h2>{rIdx === 0 ? 'Клики' : `Клики раунда ${rIdx}`}</h2>
        {rIdx === 0 ? (
          <p className="muted">
            Начальное состояние: экология мира {state?.ecology} %, бюджет и города — как выдал
            сценарий. Нажмите «Дальше», чтобы пойти по раундам.
          </p>
        ) : (
          <>
            {myLines.length ? (
              <ul>
                {myLines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">{me?.name}: приказов на этот раунд нет (пустой бланк).</p>
            )}
            {clicks.length > 0 && (
              <ul>
                {clicks.map((l) => (
                  <li key={l}>Ведущий: {l}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {/* Итог партии: каждая команда, лучшие сверху. */}
      {isLast && final.length > 0 && (
        <section className="card replay-final">
          <h2>Итог партии</h2>
          <ol>
            {final.map((row) => (
              <li key={row.id}>
                {row.name} — {row.score}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* ТЕКСТОВЫЙ ЛОГ ВНИЗУ: события раунда человеческими строками. */}
      <section className="card replay-log">
        <h2>Лог событий{rIdx > 0 ? ` — раунд ${rIdx}` : ''}</h2>
        {entries.length ? (
          <ul>
            {entries.map((e) => (
              <li key={e.key}>{e.text}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">Событий нет.</p>
        )}
      </section>
    </main>
  )
}
