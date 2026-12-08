/**
 * The replay's pure core (репорт 2026-12-08, п.8): a downloaded journal file
 * becomes a full playback of the party — the state at the start, every round's
 * clicks (country orders + the host's) with the text log below, the state at
 * the end for every team.
 *
 * Parsing is deliberately tolerant: the file the host downloads is the engine
 * GameLog as JSON («загрузить XML» — the journal file, whatever the extension),
 * so the check is shape-based, not schema-based; a wrong file is a human error
 * message, never a crash.
 */
import type { GameLog, GameState } from '../watch/core'
import type { CountryOrders } from '../api/client'
import { money, percent } from '../country/format'
import { KNOWN_EVENT_TYPES } from '../country/merge'
import { CARD_WORDS } from '../country/news'

/**
 * Совместимость журнала (репорт 2026-12-08, п.4): структура журнала меняется
 * со сборками, и старые (или будущие) партии могут воспроизводиться не
 * полностью. Всё, что не спарсилось или не воспроизвелось, честно попадает в
 * problems — уровень, где (раунд), и что случилось. `KNOWN_LOG_SCHEMAS` —
 * версии структуры, которые ЭТА сборка умеет читать целиком.
 */
export const KNOWN_LOG_SCHEMAS = [1]
export type ProblemLevel = 'error' | 'warn' | 'info'
export type Problem = { level: ProblemLevel; round?: number; what: string }

export type Parsed = {
  /** false — показать пользователям проблемы; журнал при этом может быть частично прочитан */
  ok: boolean
  log: GameLog | null
  problems: Problem[]
}

/** Parse the uploaded file: JSON only, but any extension the user drags in.
    Never throws — a wrong file is a diagnostics panel, not a crash. */
export function parseLog(text: string): Parsed {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return {
      ok: false,
      log: null,
      problems: [
        {
          level: 'error',
          what: 'Файл не читается как JSON. Журнал скачивается с панели ведущего («Скачать лог партии») — это файл вида game-…-log.json.',
        },
      ],
    }
  }
  const log = data as GameLog
  const problems = diagnose(log)
  const states = statesOf(log)
  const ok = states.length > 0 && Array.isArray(log.rounds)
  return { ok, log, problems }
}

/** The full compatibility pass over a journal: what this build can and cannot
    reproduce. Every miss is a named problem, nothing vanishes silently. */
export function diagnose(log: GameLog): Problem[] {
  const problems: Problem[] = []
  if (!log || typeof log !== 'object') {
    problems.push({ level: 'error', what: 'В файле нет объекта журнала.' })
    return problems
  }
  const schema = log.log_schema_version
  if (schema == null) {
    problems.push({
      level: 'error',
      what: 'В журнале нет версии структуры (log_schema_version) — файл старее, чем механизм совместимости.',
    })
  } else if (!KNOWN_LOG_SCHEMAS.includes(schema)) {
    problems.push({
      level: 'warn',
      what: `Схема журнала ${schema} не известна этой сборке (известны: ${KNOWN_LOG_SCHEMAS.join(', ')}). Часть полей может не читаться.`,
    })
  }
  if (log.app_version) {
    problems.push({ level: 'info', what: `Партия записана сборкой ${log.app_version}.` })
  } else {
    problems.push({
      level: 'info',
      what: 'Версия сборки в журнале не записана (выгрузка старее 2026-12-08) — совместимость проверяется по схеме.',
    })
  }
  if (!log.rules_version) {
    problems.push({
      level: 'error',
      what: 'В журнале нет версии правил — правила для реплея неизвестны.',
    })
  }
  const rounds = Array.isArray(log.rounds) ? log.rounds : null
  if (!rounds) {
    problems.push({ level: 'error', what: 'В журнале нет списка раундов (rounds).' })
    return problems
  }
  // Пропуски номеров раундов: журнал с дыркой — воспроизведение врёт.
  let expected = 1
  for (const r of rounds) {
    const n = r?.round
    if (n != null && n !== expected) {
      problems.push({
        level: 'warn',
        round: n,
        what: `В журнале нет раунда ${expected} — воспроизводятся раунды с пропусками (${expected} → ${n}).`,
      })
    }
    if (n != null) expected = n + 1
  }
  rounds.forEach((r, i) => {
    const n = r?.round ?? i + 1
    if (!r?.state_after?.countries) {
      problems.push({
        level: 'error',
        round: n,
        what: `Раунд ${n}: состояние после раунда отсутствует — воспроизведение остановится на раунде ${n - 1}.`,
      })
    }
    if (!r?.orders) {
      problems.push({
        level: 'warn',
        round: n,
        what: `Раунд ${n}: приказы (orders) отсутствуют — клики этого раунда не показываются.`,
      })
    } else if (!r.orders.host) {
      problems.push({
        level: 'warn',
        round: n,
        what: `Раунд ${n}: клики ведущего (orders.host) не записаны.`,
      })
    }
    if (!Array.isArray(r?.events)) {
      problems.push({
        level: 'warn',
        round: n,
        what: `Раунд ${n}: события отсутствуют — текстовый лог этого раунда пуст.`,
      })
    }
  })
  // Дрейф состава стран между раундами: сценарий другой сборки — имена и
  // карточки съедут, нужно об этом сказать.
  const initialIds = (log.initial_state?.countries ?? []).map((c) => c.id).sort()
  if (!initialIds.length) {
    problems.push({
      level: 'error',
      what: 'В журнале нет начального состояния (initial_state) — команды и имена не восстановить.',
    })
  }
  for (const r of rounds) {
    const ids = (r?.state_after?.countries ?? []).map((c) => c.id).sort()
    if (!ids.length || !initialIds.length) continue
    const lost = initialIds.filter((id) => !ids.includes(id))
    const extra = ids.filter((id) => !initialIds.includes(id))
    if (lost.length || extra.length) {
      problems.push({
        level: 'warn',
        round: r.round,
        what: `Раунд ${r.round}: состав стран отличается от начального${lost.length ? ` (исчезли: ${lost.join(', ')})` : ''}${extra.length ? ` (появились: ${extra.join(', ')})` : ''}.`,
      })
    }
  }
  // Неизвестные этой сборке типы событий — они НЕ исчезают молча.
  const unknown = new Map<string, number>()
  for (const r of rounds) {
    for (const e of Array.isArray(r?.events) ? r.events : []) {
      const t = e?.type
      if (t && !KNOWN_EVENT_TYPES.has(t)) unknown.set(t, (unknown.get(t) ?? 0) + 1)
    }
  }
  for (const [t, n] of unknown) {
    problems.push({
      level: 'warn',
      what: `Тип события «${t}» (${n} шт.) не известен этой сборке — такие строки в логе пропускаются.`,
    })
  }
  return problems
}

/** The states the game walked through: the start plus every round's after. */
export function statesOf(log: GameLog): GameState[] {
  if (!log?.initial_state?.countries) return []
  const after = (log.rounds ?? [])
    .filter((r) => r?.state_after?.countries)
    .map((r) => r.state_after)
  return [log.initial_state, ...after]
}

export function namesOf(log: GameLog): Record<string, string> {
  const names: Record<string, string> = {}
  for (const c of log?.initial_state?.countries ?? []) {
    names[c.id] = c.name
    // City ids speak in the raw events («nambo развитие…») — the replay's
    // text log must read city NAMES the way the room heard them.
    for (const city of c.cities ?? []) names[city.id] = city.name
  }
  return names
}

/** Human lines for one country's clicks in the round («что нажимала команда»). */
export function ordersText(o: CountryOrders, names: Record<string, string>): string[] {
  const name = (id: string) => names[id] ?? id
  const lines: string[] = []
  if (o.invest?.length) {
    const counts = new Map<string, number>()
    for (const id of o.invest) counts.set(id, (counts.get(id) ?? 0) + 1)
    lines.push(
      `Инвестиции: ${[...counts].map(([id, n]) => `${name(id)}${n > 1 ? ` ×${n}` : ''}`).join(', ')}`,
    )
  }
  if (o.eco_programs) lines.push(`Эко-программы: ${o.eco_programs}`)
  if (o.nuclear_tech) lines.push('Разработка ядерной технологии')
  if (o.bombs) lines.push(`Бомбы: ${o.bombs}`)
  if (o.strikes?.length) lines.push(`Удары: ${o.strikes.map(name).join(', ')}`)
  if (o.shields?.length) lines.push(`Щиты: ${o.shields.map(name).join(', ')}`)
  if (o.sanctions?.length) lines.push(`Санкции против: ${o.sanctions.map(name).join(', ')}`)
  if (o.aid && Object.keys(o.aid).length)
    lines.push(
      `Помощь: ${Object.entries(o.aid)
        .map(([id, v]) => `${name(id)} ${money(v)}`)
        .join(', ')}`,
    )
  if (o.social_program) lines.push('Социальная программа')
  if (o.resolution) {
    const target = o.resolution_target ? ` (страна X — ${name(o.resolution_target)})` : ''
    lines.push(`Резолюция ООН: ${o.resolution}${target}`)
  }
  if (o.resolution2) {
    const target = o.resolution2_target ? ` (страна X — ${name(o.resolution2_target)})` : ''
    lines.push(`Вторая резолюция: ${o.resolution2}${target}`)
  }
  if (o.resolution_vote)
    lines.push(
      `Голос в ООН: ${o.resolution_vote === 'for' ? 'за' : o.resolution_vote === 'against' ? 'против' : 'воздержался'}`,
    )
  return lines
}

/** The host's clicks in the round, as the room heard them. */
export function hostText(
  host:
    | { laugh_winner?: string | null; event_replaced?: boolean; event_choice?: string | null }
    | undefined,
  names: Record<string, string>,
): string[] {
  if (!host) return []
  const lines: string[] = []
  if (host.laugh_winner)
    lines.push(`Харизма раунда: ${names[host.laugh_winner] ?? host.laugh_winner}`)
  if (host.event_choice) {
    lines.push(`Событие вручную: «${CARD_WORDS[host.event_choice] ?? host.event_choice}»`)
  } else if (host.event_replaced) {
    lines.push('Событие заменено (случайная карта)')
  }
  return lines
}

/** The party's final board: every team, best first. The score is the engine's
    score_of (GAME_RULES_2.md 16): v1 ranks by average life, v2 adds stability
    and power-change penalties — hundredths of a point divided by 100. */
export function finalStandings(log: GameLog): { id: string; name: string; score: number }[] {
  const states = statesOf(log)
  const last = states[states.length - 1]
  if (!last) return []
  const v2 = String(log.rules_version ?? '').startsWith('2')
  const rows = last.countries.map((c) => {
    const alive = c.cities.filter((x) => !x.destroyed)
    const life = alive.length ? alive.reduce((s, x) => s + x.life_level, 0) / alive.length : 0
    const raw = v2 ? life + 20 * c.stability - 1000 * c.powers_lost : life
    return { id: c.id, name: c.name, score: Math.round(raw / 100) }
  })
  return rows.sort((a, b) => b.score - a.score)
}

/** One country's situation at a state, as the replay shows it.
    Life levels live in hundredths of a percent (engine units): divide by 100
    before formatting. `v2` switches the score to the v2 итоговый счёт. */
export function countryAt(state: GameState, id: string, v2 = false) {
  const c = state.countries.find((x) => x.id === id)
  if (!c) return null
  const alive = c.cities.filter((x) => !x.destroyed)
  // engine units: hundredths of a percent; the snapshot carries no averaged
  // field, so the average comes straight from the cities
  const avgHundredths = alive.length
    ? alive.reduce((s, x) => s + x.life_level, 0) / alive.length
    : 0
  const life = Math.round(avgHundredths / 100)
  const score = v2
    ? Math.round((avgHundredths + 20 * c.stability - 1000 * c.powers_lost) / 100)
    : life
  return {
    name: c.name,
    budget: money(c.budget),
    life: percent(life),
    stability: c.stability,
    rating: score,
    bombs: c.bombs,
    tech: c.nuclear_tech,
    shields: c.cities.filter((x) => x.shield).length,
    traits: c.traits ?? [],
    cities: c.cities.map((x) => ({
      name: x.name,
      life: percent(Math.round(x.life_level / 100)),
      dev: x.development,
      destroyed: x.destroyed,
      shield: x.shield,
    })),
  }
}
