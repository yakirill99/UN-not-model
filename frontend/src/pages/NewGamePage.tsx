import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, errorMessage, type GameInfo, type RosterSlot } from '../api/client'
import { homeOf, useSession } from '../session-core'

const COUNTRIES = ['russia', 'usa', 'france', 'iran', 'dprk'] as const
const BOTS = ['', 'random', 'economist', 'ecologist', 'aggressor', 'avenger', 'idle'] as const
const DEFAULT_BOTS: Record<string, string> = {
  dprk: 'aggressor',
  iran: 'economist',
  france: 'ecologist',
}
// Кнопки «сколько игроков» (правила 2.1): турнирные размеры плюс «все».
const SEAT_CHOICES = ['all', 10, 15, 20, 25, 30, 35] as const
const REGION_LABELS: Record<string, string> = {
  europe: 'Европа',
  asia: 'Азия',
  africa: 'Африка',
  north_america: 'Сев. Америка',
  south_america: 'Южн. Америка',
  oceania: 'Океания',
  world: 'Мир',
}

/** Одна строка состава: страна, тип участника. */
type Row = { country_id: string; name: string; region: string; bot: string }

const rowOf = (s: RosterSlot): Row => ({ ...s, bot: '' })

/** Host without codes: create a game, get the codes, become its host in one step. */
export default function NewGamePage() {
  const { join } = useSession()
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [rules, setRules] = useState<'v1.0' | 'v2.0' | 'v2.1'>('v1.0')
  const [scenario, setScenario] = useState<'smolny' | 'equal' | 'world40'>('smolny')
  // v2.1 sprint 3: game length is the host's knob (PLAN_v2.1.md §6). 6 is the
  // rules' default — an evening; 20 is the tournament evening.
  const [roundsLen, setRoundsLen] = useState(6)
  const [seed, setSeed] = useState(1)
  // The host's call at game start: nuclear technology opens with round 1, 2 or 3.
  const [techFrom, setTechFrom] = useState(1)
  const [bots, setBots] = useState<Record<string, string>>(DEFAULT_BOTS)
  // Подменю состава для большого мира (правила 2.1): «сколько игроков» →
  // превью от API, затем ведущий правит строки руками. Каталог — slots+pool
  // из превью: смена страны берётся из него, без второго запроса.
  const [seats, setSeats] = useState<(typeof SEAT_CHOICES)[number]>('all')
  const [rows, setRows] = useState<Row[]>([])
  const [catalog, setCatalog] = useState<Row[]>([])
  const [created, setCreated] = useState<GameInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Превью состава: при выборе мира, размера или смене seed (перетасовать
  // выдачу). Правки строк сбрасываются — seed меняют до ручной доводки.
  useEffect(() => {
    if (scenario !== 'world40') return
    const count = seats === 'all' ? 40 : seats
    let alive = true
    api
      .POST('/api/games/preview', { body: { scenario: 'world40', country_count: count, seed } })
      .then(({ data, error: err }) => {
        if (!alive) return
        if (!data?.slots) return setError(errorMessage(err))
        setError(null)
        setRows(data.slots.map(rowOf))
        setCatalog([...data.slots, ...(data.pool ?? [])].map(rowOf))
      })
    return () => {
      alive = false
    }
  }, [scenario, seats, seed])

  const unused = catalog.filter((c) => !rows.some((r) => r.country_id === c.country_id))
  const regionSummary = Object.entries(
    rows.reduce<Record<string, number>>((acc, r) => {
      acc[r.region] = (acc[r.region] ?? 0) + 1
      return acc
    }, {}),
  )
    .map(([region, n]) => `${REGION_LABELS[region] ?? region} ${n}`)
    .join(' · ')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error: err } = await api.POST('/api/games', {
      body: {
        rules,
        title,
        scenario,
        seed,
        mode: 'live',
        bots:
          scenario === 'world40'
            ? rows.filter((r) => r.bot).map((r) => ({ country_id: r.country_id, bot: r.bot }))
            : COUNTRIES.filter((c) => bots[c]).map((c) => ({ country_id: c, bot: bots[c] })),
        // Большой мир: строки подменю — единственный источник правды
        // (страны меняли, удаляли, добавляли), поэтому всегда явный список.
        ...(scenario === 'world40' && rows.length >= 2
          ? { country_ids: rows.map((r) => r.country_id) }
          : {}),
        // Round 1 and 6 rounds are what every rules file already says, so the
        // defaults send no override at all: RuleSet forbids extra inputs, and
        // an older API behind the same nginx would 422 every create (the live
        // incident of 2026-12). The override rides only when the host actually
        // moved a select.
        ...(techFrom === 1 && roundsLen === 6
          ? {}
          : { overrides: { params: { tech_from_round: techFrom, rounds: roundsLen } } }),
      },
    })
    setBusy(false)
    if (!data) return setError(errorMessage(err))
    setCreated(data)
  }

  async function enter() {
    if (!created?.host_code) return
    navigate(homeOf(await join(created.host_code)))
  }

  if (created) {
    return (
      <main className="app narrow" data-surface="host">
        <h1>Игра создана</h1>
        <section className="card stack">
          <p>
            Код ведущего: <code className="code">{created.host_code}</code>
          </p>
          <table className="codes">
            <tbody>
              {created.players.map((p) => (
                <tr key={p.country_id}>
                  <td>{p.name}</td>
                  <td>
                    {p.kind === 'bot' ? (
                      <span className="muted">бот</span>
                    ) : (
                      <code className="code">{p.join_code}</code>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Коды видны и на панели ведущего — раздайте их командам.</p>
          <button onClick={enter}>Войти как ведущий</button>
        </section>
      </main>
    )
  }

  return (
    <main className="app narrow" data-surface="host">
      <h1>Новая игра</h1>
      <form className="card stack" onSubmit={submit}>
        <label>
          Название
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Немодель, 30 сентября"
          />
        </label>
        <label>
          Правила
          <select
            value={rules}
            onChange={(e) => setRules(e.target.value as 'v1.0' | 'v2.0' | 'v2.1')}
          >
            <option value="v1.0">Правила 1.0 — базовые</option>
            <option value="v2.0">Правила 2.0 — устойчивость, рейтинг, климат</option>
            <option value="v2.1">Правила 2.1 — события, черты блоков, резолюции ООН</option>
          </select>
        </label>
        {rules === 'v2.0' && (
          <p className="muted">
            Вторая редакция: политическая устойчивость и смена власти, социальная программа,
            инвестиционный рейтинг и частный капитал, климатические пороги, харизма вместо
            коэффициента смеха, убывающая отдача инвестиций.
          </p>
        )}
        {rules === 'v2.1' && (
          <p className="muted">
            Ко второй редакции: колода событий раунда с правом вето ведущего, черты-профили блоков
            стран, резолюции ООН с голосованием, длина партии параметром.
          </p>
        )}
        <label>
          Сценарий
          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value as 'smolny' | 'equal' | 'world40')}
          >
            <option value="smolny">Смольный (как в 2026 году)</option>
            <option value="equal">Равные условия</option>
            <option value="world40">Большой мир — 40 стран</option>
          </select>
        </label>
        <p className="muted">
          {scenario === 'world40'
            ? '40 стран — 40 слотов игроков с кодами входа: турнирный формат из правил 2.1.'
            : 'Каждая страна — слот игрока со своим кодом входа.'}
        </p>
        <label>
          Длина партии
          <select value={roundsLen} onChange={(e) => setRoundsLen(Number(e.target.value))}>
            <option value={6}>6 раундов — один вечер</option>
            <option value={10}>10 раундов</option>
            <option value={15}>15 раундов</option>
            <option value={20}>20 раундов — турнир</option>
          </select>
        </label>
        <p className="muted">Партия идёт ≈ 12–15 минут на раунд: 6 — вечер, 20 — 4–5 часов.</p>
        <label>
          Изучать ядерную технологию с раунда
          <select value={techFrom} onChange={(e) => setTechFrom(Number(e.target.value))}>
            <option value={1}>с 1 раунда</option>
            <option value={2}>со 2 раунда</option>
            <option value={3}>с 3 раунда</option>
          </select>
        </label>
        <label>
          Seed (для повторяемости)
          <input
            type="number"
            min={0}
            value={seed}
            onChange={(e) => setSeed(Number(e.target.value))}
          />
        </label>
        {scenario === 'world40' ? (
          <fieldset className="stack">
            <legend>Сколько игроков</legend>
            <div className="row wrap">
              {SEAT_CHOICES.map((choice) => (
                <button
                  key={String(choice)}
                  type="button"
                  className={seats === choice ? 'primary' : ''}
                  onClick={() => setSeats(choice)}
                >
                  {choice === 'all' ? 'Все 40' : choice}
                </button>
              ))}
            </div>
            <p className="muted">
              Система выдаёт страны пропорционально регионам: {regionSummary || '—'}
            </p>
          </fieldset>
        ) : null}
        {scenario === 'world40' ? (
          <fieldset className="stack">
            <legend>Состав — {rows.length}</legend>
            {rows.map((r, i) => (
              <div key={r.country_id} className="row wrap">
                <label className="row">
                  <span className="muted">{REGION_LABELS[r.region] ?? r.region}</span>
                  <select
                    aria-label={`Страна участника ${i + 1}`}
                    value={r.country_id}
                    onChange={(e) =>
                      setRows(
                        rows.map((row) =>
                          row.country_id === r.country_id
                            ? (catalog.find((c) => c.country_id === e.target.value) ?? row)
                            : row,
                        ),
                      )
                    }
                  >
                    <option value={r.country_id}>{r.name}</option>
                    {unused.map((c) => (
                      <option key={c.country_id} value={c.country_id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <select
                  aria-label={`Тип участника ${i + 1}`}
                  value={r.bot}
                  onChange={(e) =>
                    setRows(
                      rows.map((row) =>
                        row.country_id === r.country_id ? { ...row, bot: e.target.value } : row,
                      ),
                    )
                  }
                >
                  {BOTS.map((b) => (
                    <option key={b} value={b}>
                      {b === '' ? 'человек' : `бот: ${b}`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`Удалить участника ${i + 1}`}
                  disabled={rows.length <= 2}
                  onClick={() => setRows(rows.filter((row) => row.country_id !== r.country_id))}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              disabled={unused.length === 0}
              onClick={() => setRows([...rows, unused[0]])}
            >
              + добавить страну
            </button>
          </fieldset>
        ) : (
          <fieldset className="stack">
            <legend>Кто играет за страну</legend>
            {COUNTRIES.map((c) => (
              <label key={c} className="row">
                <span>{c}</span>
                <select
                  value={bots[c] ?? ''}
                  onChange={(e) => setBots({ ...bots, [c]: e.target.value })}
                >
                  {BOTS.map((b) => (
                    <option key={b} value={b}>
                      {b === '' ? 'люди' : `бот: ${b}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? 'Создаём…' : 'Создать'}
        </button>
      </form>
      <p className="muted">
        <Link to="/">Назад ко входу по коду</Link>
      </p>
    </main>
  )
}
