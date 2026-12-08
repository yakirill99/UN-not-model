import type { Schemas } from '../api/client'
import { money, percent } from './format'
import { plural, times, type Group } from './merge'
import { nameOf, type Names } from './names'
import { REASONS } from '../orders/core'

export type AnyEvent = NonNullable<Schemas['Observation']['news']>[number]

/**
 * Raw engine ids must never reach the player («в новостях вылезают строки
 * кода, а не нормальные надписи»): actions, ecology causes and technologies
 * carry ids like `invest` / `bomb_production` / `nuclear` — these dictionaries
 * are the words the rules' ui titles use. An unknown id still shows as is: a
 * missing translation must not hide a fact.
 */
const ACTION_WORDS: Record<string, string> = {
  invest: 'инвестиции в развитие',
  eco_program: 'экологическую программу',
  nuclear_tech: 'разработку ядерной технологии',
  bomb: 'производство бомб',
  strike: 'ядерный удар',
  shield: 'ядерный щит',
  sanction: 'санкции',
  aid: 'материальную помощь',
  social_program: 'социальную программу',
}

const CAUSE_WORDS: Record<string, string> = {
  eco_program: 'экологическая программа',
  nuclear_tech: 'разработка ядерной технологии',
  bomb_production: 'производство бомб',
  strike: 'ядерный удар',
  nuclear: 'ядерный удар',
}

const TECH_WORDS: Record<string, string> = {
  nuclear: 'ядерная технология',
}

function word(dict: Record<string, string>, id: string, fallback?: string): string {
  return dict[id] ?? fallback ?? id
}

/** UN resolution ids in the words the players read. */
const RESOLUTION_WORDS: Record<string, string> = {
  moratorium: 'Мораторий на ядерное оружие',
  sanctions_regime: 'Режим санкций',
  eco_fund: 'Экологический фонд',
  humanitarian: 'Гуманитарная помощь',
  inspection: 'Инспекция МАГАТЭ',
  investigation: 'Расследование удара',
}

/**
 * v2.1 (GAME_RULES_2.md 8): world event card ids in the words the room reads.
 * The reveal carries its title in the payload; the effects only carry the id —
 * this dictionary spells it out. An unknown id still shows as is.
 */
export const CARD_WORDS: Record<string, string> = {
  financial_crisis: 'Финансовый кризис',
  investment_boom: 'Инвестиционный бум',
  energy_breakthrough: 'Прорыв в энергетике',
  oil_shock: 'Нефтяной шок',
  pandemic: 'Пандемия',
  natural_disaster: 'Стихийное бедствие',
  summit_un: 'Саммит ООН',
  documents_leak: 'Утечка документов',
  protest_wave: 'Волна протестов',
  olympic_games: 'Олимпийские игры',
  climate_summit: 'Климатический саммит',
  science_conference: 'Научная конференция',
}

/**
 * Round events, in the player's words. The engine already filtered out what this
 * country may not see (a nuclear strike arrives without its actor, for instance),
 * so everything here is safe to render as is.
 *
 * Events carry raw ids (`spb`, `usa`); `names` translates them into the words
 * players read («Санкт-Петербург», «США»). Without the dictionary the ids are
 * shown as is — the tests rely on that, and a missing translation must not
 * hide a fact. The author of sanctions is always spelled out for the victim:
 * «кто наложил на тебя» — was the playtest's ask (#6).
 */
export function describeEvent(event: AnyEvent, names: Names = {}): string {
  switch (event.type) {
    case 'order_rejected':
      return `Приказ «${word(ACTION_WORDS, event.action)}» отклонён, ${REASONS[event.reason] ?? event.reason}`
    case 'budget_spent':
      return `Потрачено ${money(event.amount)} на ${word(ACTION_WORDS, event.action)}, осталось ${money(event.budget_after)}`
    case 'city_invested':
      return `Развитие города выросло с ${percent(event.development_before)} до ${percent(event.development_after)}`
    case 'ecology_changed':
      return `Экология ${event.delta >= 0 ? '+' : ''}${event.delta} → ${percent(event.ecology_after)} (${word(CAUSE_WORDS, event.cause)})`
    case 'life_level_computed':
      return `Пересчитан уровень жизни ${(event.life_level / 100).toFixed(2)} %`
    case 'income_credited':
      return `Доход ${money(event.amount)}, бюджет ${money(event.budget_after)}`
    case 'aid_transferred':
      return event.actor
        ? `Помощь ${money(event.amount)}, ${nameOf(names, event.actor)} → ${nameOf(names, event.target)}`
        : `Получена помощь ${money(event.amount)}`
    case 'tech_developed':
      return `Освоена ${word(TECH_WORDS, event.tech, `технология ${event.tech}`)}`
    case 'shield_built':
      return `Построен щит над городом ${nameOf(names, event.target)}`
    case 'bombs_produced':
      return `Произведено бомб ${event.count}, всего в работе ${event.bombs_pending_after}`
    case 'nuclear_strike':
      return describeStrike(event, names)
    case 'city_destroyed':
      return `Город ${nameOf(names, event.target)} разрушен (${word(CAUSE_WORDS, event.cause)})`
    case 'sanction_applied': {
      // The victim always learns who hit them (section 11); the actor key may
      // still be missing in tests and replays — then the old impersonal line.
      // The arrow avoids Russian genitive forms («против Ирана»), which the
      // scenario names would need case by case.
      const from = event.actor ? ` от ${nameOf(names, event.actor)} →` : ' против'
      return `Санкции${from} ${nameOf(names, event.target)}, развитие −${Math.abs(event.delta)}`
    }
    case 'laugh_awarded':
      return `Приз за юмор у ${nameOf(names, event.target)}, +${event.bonus} (итого ${event.laugh_after})`
    case 'charisma_awarded':
      return `Харизма раунда у ${nameOf(names, event.target)}, +${event.bonus} к устойчивости (итого ${event.stability_after})`
    case 'stability_changed': {
      // The расшифровка is the point (GAME_RULES_2.md 17): «почему упала устойчивость».
      const parts: string[] = []
      if (event.dynamics) parts.push(`динамика ${signed(event.dynamics)}`)
      if (event.level_effect) parts.push(`уровень жизни ${signed(event.level_effect)}`)
      if (event.shocks) parts.push(`потрясения ${signed(event.shocks)}`)
      if (event.actions) parts.push(`действия ${signed(event.actions)}`)
      const why = parts.length > 0 ? ` (${parts.join(', ')})` : ''
      return `Устойчивость ${nameOf(names, event.target)} ${event.value_before} → ${event.value_after}${why}`
    }
    case 'power_changed':
      return `Смена власти в ${nameOf(names, event.target)}, бюджет урезан вдвое, устойчивость сброшена до ${event.stability_reset}`
    case 'rating_updated':
      // plural() already carries the number: «85 баллов», «21 балл», «2 балла».
      return `Рейтинг ${nameOf(names, event.target)} ${event.level} (${plural(event.score, 'балл', 'балла', 'баллов')})`
    case 'climate_threshold': {
      const where = nameOf(names, event.target)
      if (event.level === 'unstable')
        return `Климатическая нестабильность, ${where} теряет ${Math.abs(event.development_delta)} п.п. развития`
      if (event.level === 'collapse')
        return `Экологический коллапс, частный капитал исчез, устойчивость всех стран ${signed(event.stability_delta)}`
      return `Климатическая катастрофа, устойчивость всех стран ${signed(event.stability_delta)}, доходы −20 %`
    }
    case 'private_investments_credited':
      return `Частные инвестиции +${money(event.amount)}, бюджет ${money(event.budget_after)}`
    case 'round_ended':
      return `Раунд завершён. Бюджет ${money(event.budget_after)}, бомб освобождено ${event.bombs_released}, помощь ${money(event.aid_credited)}`
    case 'resolution_moved':
      return `${nameOf(names, event.actor)} выдвинула резолюцию «${RESOLUTION_WORDS[event.resolution] ?? event.resolution}»${event.target ? ` против ${nameOf(names, event.target)}` : ''}`
    case 'resolution_decided': {
      const title = RESOLUTION_WORDS[event.resolution] ?? event.resolution
      if (event.adopted)
        return `Резолюция «${title}» принята, за ${(event.votes_for ?? []).length}, против ${(event.votes_against ?? []).length}, воздержались ${(event.abstentions ?? []).length}`
      return `Резолюция «${title}» отклонена${event.veto_by ? `, вето ${nameOf(names, event.veto_by)}` : ', меньше трёх голосов «за»'}`
    }
    case 'resolution_broken':
      return `${nameOf(names, event.breaker)} нарушила мораторий ООН, −20 рейтинга, −5 устойчивости`
    case 'resolution_effects':
      return `Резолюция «${RESOLUTION_WORDS[event.resolution] ?? event.resolution}» исполнена${event.target ? `, ${nameOf(names, event.target)}` : ''}${event.amount ? `, собрано ${money(event.amount)}` : ''}`
    case 'event_card_revealed':
      // Репорт 2026-12-08 (п.7): эмодзи карты в тексте рендерится «чёрным
      // квадратом» на машинах без эмодзи-шрифта — карточку читают по названию.
      return `Событие раунда: «${event.title}»${event.replaced ? ' — ведущий заменил карту' : ''}`
    case 'event_card_effect': {
      // The card's numbers are common knowledge (the whole room read the same
      // card), so the effect line names the country/city and the move.
      const who = nameOf(names, event.target)
      const card = CARD_WORDS[event.card_id] ?? event.card_id
      switch (event.effect) {
        case 'stability':
          return `«${card}»: устойчивость ${who} ${signed(event.delta)}`
        case 'budget':
          return `«${card}»: бюджет ${who} ${signed(event.delta)} $`
        case 'development':
          return `«${card}»: город ${who} теряет ${Math.abs(event.delta)} п.п. развития`
        case 'rating':
          return `«${card}»: ${who} получает ${event.delta} к оценке рейтинга`
        case 'arsenal':
          return `«${card}»: раскрыт арсенал ${who} — ${plural(event.delta, 'бомба', 'бомбы', 'бомб')}`
        case 'aid_stability':
          return `«${card}»: помощь ${who} ${money(event.amount)}, устойчивость ${signed(event.delta)}`
      }
      return `«${card}»: событие коснулось ${who}`
    }
  }
}

/** −5 stays «−5», +3 becomes «+3»: the deltas of the v2 formulas read with their sign. */
function signed(n: number): string {
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`
}

/** The actor is absent when the engine hid it from this player — do not invent one. */
function describeStrike(
  event: Extract<AnyEvent, { type: 'nuclear_strike' }>,
  names: Names,
): string {
  const who = event.actor ? `${nameOf(names, event.actor)} нанёс` : 'Нанесён'
  const outcome = {
    absorbed: 'щит поглотил удар',
    destroyed: 'город разрушен',
    already_destroyed: 'город уже был разрушен',
  }[event.outcome]
  return `${who} ядерный удар по ${nameOf(names, event.target)}, ${outcome}`
}

/**
 * One merged story in the player's words. A single event reads exactly as
 * before (describeEvent); a group folds into one line with the summed effect —
 * «складывай одинаковые эффекты новости».
 */
export function describeGroup(group: Group, names: Names = {}): string {
  const [first] = group.events
  if (group.events.length === 1) return describeEvent(first, names)

  switch (first.type) {
    case 'city_invested': {
      // Per-city run: first «before» → last «after» folds the whole story;
      // different cities are listed side by side, each with its own run.
      const runs = new Map<string, { before: number; after: number; n: number }>()
      for (const e of group.events as Extract<AnyEvent, { type: 'city_invested' }>[]) {
        const run = runs.get(e.target ?? '')
        if (run) {
          run.after = e.development_after
          run.n += 1
        } else {
          runs.set(e.target ?? '', {
            before: e.development_before,
            after: e.development_after,
            n: 1,
          })
        }
      }
      if (runs.size === 1) {
        const [run] = runs.values()
        return `Развитие города выросло с ${percent(run.before)} до ${percent(run.after)} (${plural(group.events.length, 'ход', 'хода', 'ходов')})`
      }
      const list = [...runs.entries()]
        .map(([id, run]) => `${nameOf(names, id)} ${percent(run.before)} → ${percent(run.after)}`)
        .join(', ')
      return `Развитие городов (${group.events.length}), ${list}`
    }
    case 'bombs_produced': {
      const count = (group.events as Extract<AnyEvent, { type: 'bombs_produced' }>[]).reduce(
        (s, e) => s + e.count,
        0,
      )
      const pending = (
        group.events[group.events.length - 1] as Extract<AnyEvent, { type: 'bombs_produced' }>
      ).bombs_pending_after
      return `Произведено бомб: ${count} (всего в работе ${pending}, ${plural(group.events.length, 'приказ', 'приказа', 'приказов')})`
    }
    case 'aid_transferred': {
      const amount = (group.events as Extract<AnyEvent, { type: 'aid_transferred' }>[]).reduce(
        (s, e) => s + e.amount,
        0,
      )
      return first.actor
        ? `Помощь ${money(amount)}, ${nameOf(names, first.actor)} → ${nameOf(names, first.target)} (${plural(group.events.length, 'платёж', 'платежа', 'платежей')})`
        : `Получена помощь ${money(amount)} (${plural(group.events.length, 'платёж', 'платежа', 'платежей')})`
    }
    case 'sanction_applied': {
      const delta = (group.events as Extract<AnyEvent, { type: 'sanction_applied' }>[]).reduce(
        (s, e) => s + e.delta,
        0,
      )
      const from = first.actor ? ` от ${nameOf(names, first.actor)} →` : ' против'
      return `Санкции${from} ${nameOf(names, first.target)}, развитие −${Math.abs(delta)} (${plural(group.events.length, 'санкция', 'санкции', 'санкций')})`
    }
    case 'ecology_changed': {
      const delta = (group.events as Extract<AnyEvent, { type: 'ecology_changed' }>[]).reduce(
        (s, e) => s + e.delta,
        0,
      )
      const after = (
        group.events[group.events.length - 1] as Extract<AnyEvent, { type: 'ecology_changed' }>
      ).ecology_after
      return `Экология ${delta >= 0 ? '+' : ''}${delta} → ${percent(after)} (${word(CAUSE_WORDS, first.cause)}, ${plural(group.events.length, 'событие', 'события', 'событий')})`
    }
    case 'event_card_effect': {
      // Все страны, задетые ОДНИМ эффектом одной карты, — один заголовок:
      // «Финансовый кризис: устойчивость −5 — Румыния, Венгрия…» (репорт
      // 2026-12-03: одиннадцать строк «Событие «financial_crisis»: … −5»).
      const card = CARD_WORDS[first.card_id] ?? first.card_id
      const uniq = [...new Set(group.events.map((e) => nameOf(names, e.target)))]
      const list = uniq.slice(0, 4).join(', ')
      const more =
        uniq.length > 4 ? ` и ещё ${plural(uniq.length - 4, 'страна', 'страны', 'стран')}` : ''
      const byEffect: Record<string, string> = {
        stability: `устойчивость ${signed(first.delta)}`,
        budget: `бюджет ${signed(first.delta)} $`,
        development: `${Math.abs(first.delta)} п.п. развития`,
        rating: `${signed(first.delta)} к оценке рейтинга`,
        arsenal: 'раскрыт арсенал',
        aid_stability: `помощь ${money(first.amount ?? 0)}`,
      }
      const what = byEffect[first.effect] ?? first.effect
      return `«${card}»: ${what} — ${list}${more}`
    }
    case 'budget_spent': {
      // Six investments are six payments of one story: the total spent, the
      // budget as it ended up — «складывай одинаковые эффекты новости».
      const sum = (group.events as Extract<AnyEvent, { type: 'budget_spent' }>[]).reduce(
        (s, e) => s + e.amount,
        0,
      )
      const left = (
        group.events[group.events.length - 1] as Extract<AnyEvent, { type: 'budget_spent' }>
      ).budget_after
      return `Потрачено ${money(sum)} на ${word(ACTION_WORDS, first.action)}, осталось ${money(left)}${times(group.events.length)}`
    }
    case 'shield_built': {
      const cities = [
        ...new Set(
          (group.events as Extract<AnyEvent, { type: 'shield_built' }>[]).map((e) =>
            nameOf(names, e.target),
          ),
        ),
      ]
      return `Построены щиты над городами ${cities.join(', ')} (${cities.length})`
    }
    case 'nuclear_strike':
      return `${describeStrike(first, names)}${times(group.events.length)}`
    default:
      // Not a mergeable story (see merge.ts): the first line stands for all.
      return `${describeEvent(first, names)}${times(group.events.length)}`
  }
}
