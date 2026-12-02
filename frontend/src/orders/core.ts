/**
 * The order draft and the arithmetic around it.
 *
 * The draft mirrors `CountryOrders` one to one, so submitting is a plain PUT of
 * the draft. Costs repeat the backend's budget check (engine/actions.py: validate)
 * so the player sees the total before the server recomputes it — the server stays
 * the authority, this is only a preview.
 */
import type { ActionOption, ActionSpace, CountryOrders } from '../api/client'

export type Draft = {
  invest: string[]
  eco_programs: number
  nuclear_tech: boolean
  bombs: number
  strikes: string[]
  shields: string[]
  sanctions: string[]
  aid: Record<string, number>
  social_program: boolean
  // v2 (GAME_RULES_2.md 6): the UN vote rides with the orders.
  resolution: string | null
  resolution_target: string | null
  resolution_vote: 'for' | 'against' | 'abstain' | null
}

export function emptyDraft(): Draft {
  return {
    invest: [],
    eco_programs: 0,
    nuclear_tech: false,
    bombs: 0,
    strikes: [],
    shields: [],
    sanctions: [],
    aid: {},
    social_program: false,
    resolution: null,
    resolution_target: null,
    resolution_vote: null,
  }
}

export function isEmpty(draft: Draft): boolean {
  return (
    draft.invest.length === 0 &&
    draft.eco_programs === 0 &&
    !draft.nuclear_tech &&
    draft.bombs === 0 &&
    draft.strikes.length === 0 &&
    draft.shields.length === 0 &&
    draft.sanctions.length === 0 &&
    Object.keys(draft.aid).length === 0 &&
    !draft.social_program &&
    draft.resolution == null &&
    draft.resolution_vote == null
  )
}

/** A draft is a CountryOrders already; the cast documents that, nothing is reshaped. */
export function toBody(draft: Draft): CountryOrders {
  return draft
}

/**
 * Drop from a draft everything the current action space no longer allows.
 *
 * The form outlives a single action space: submitting reloads it, and the round may
 * turn while the page stays open. A leftover from the previous state — a technology
 * already developed, a shield already standing, a city destroyed — is *invisible*,
 * because the form hides the controls of an unavailable action. Yet it still counts
 * towards the budget and makes PUT /orders fail with a reason the player cannot act
 * on. Pruning keeps the draft honest: what is not offered cannot be ordered.
 *
 * Returns the same object when there is nothing to drop, so React can skip a render.
 */
export function pruneDraft(draft: Draft, space: ActionSpace): Draft {
  const live = (id: string): boolean => space.actions[id]?.available ?? false
  const legal = (id: string, picked: string[]): string[] => {
    if (!live(id)) return []
    const targets = space.actions[id].targets
    return targets == null ? picked : picked.filter((t) => targets.includes(t))
  }

  const aid = live('aid')
    ? Object.fromEntries(
        Object.entries(draft.aid).filter(([id]) => space.actions.aid.targets?.includes(id) ?? true),
      )
    : {}

  // A count may also become too high: the cap depends on the round (last-round bombs),
  // and the space can change while the draft is open. Keep it inside max_count.
  const capped = (v: number, id: string): number => {
    if (!live(id)) return 0
    const max = space.actions[id].max_count
    return max == null ? v : Math.min(v, max)
  }

  const next: Draft = {
    invest: legal('invest', draft.invest),
    eco_programs: capped(draft.eco_programs, 'eco_program'),
    nuclear_tech: live('nuclear_tech') && draft.nuclear_tech,
    resolution: draft.resolution,
    resolution_target: draft.resolution_target,
    resolution_vote: draft.resolution_vote,
    bombs: capped(draft.bombs, 'bomb'),
    strikes: legal('strike', draft.strikes),
    shields: legal('shield', draft.shields),
    sanctions: legal('sanction', draft.sanctions),
    aid,
    social_program: live('social_program') && draft.social_program,
  }

  return same(draft, next) ? draft : next
}

function same(a: Draft, b: Draft): boolean {
  const list = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i])
  const keys = Object.keys(a.aid)
  return (
    list(a.invest, b.invest) &&
    a.eco_programs === b.eco_programs &&
    a.nuclear_tech === b.nuclear_tech &&
    a.bombs === b.bombs &&
    list(a.strikes, b.strikes) &&
    list(a.shields, b.shields) &&
    list(a.sanctions, b.sanctions) &&
    keys.length === Object.keys(b.aid).length &&
    keys.every((k) => a.aid[k] === b.aid[k]) &&
    a.social_program === b.social_program
  )
}

export function costOf(space: ActionSpace, id: string): number {
  return space.actions[id]?.cost ?? 0
}

/**
 * One click of the aid stepper moves this much money — it IS the aid, not a
 * fee. The header and the hint below the targets read the same number, so
 * «по 50 $ за шаг» never disagrees with what the + button actually adds.
 */
export function aidStep(option: ActionOption): number {
  return Math.max(50, option.min_amount ?? 1)
}

/** Same sum the backend checks against the budget: strikes and sanctions are free. */
export function totalCost(draft: Draft, space: ActionSpace): number {
  return (
    draft.invest.length * costOf(space, 'invest') +
    draft.eco_programs * costOf(space, 'eco_program') +
    (draft.social_program ? costOf(space, 'social_program') : 0) +
    (draft.nuclear_tech ? costOf(space, 'nuclear_tech') : 0) +
    draft.bombs * costOf(space, 'bomb') +
    draft.shields.length * costOf(space, 'shield') +
    Object.values(draft.aid).reduce((sum, amount) => sum + amount, 0)
  )
}

/** How many times `id` is already used in the draft (for max_count limits). */
export function usedCount(draft: Draft, id: string): number {
  switch (id) {
    case 'invest':
      return draft.invest.length
    case 'eco_program':
      return draft.eco_programs
    case 'social_program':
      return draft.social_program ? 1 : 0
    case 'nuclear_tech':
      return draft.nuclear_tech ? 1 : 0
    case 'bomb':
      return draft.bombs
    case 'strike':
      return draft.strikes.length
    case 'shield':
      return draft.shields.length
    case 'sanction':
      return draft.sanctions.length
    default:
      return Object.keys(draft.aid).length
  }
}

/** Room left under `max_count`; `null` means the rules set no limit. */
export function countLeft(option: ActionOption, used: number): number | null {
  return option.max_count == null ? null : Math.max(0, option.max_count - used)
}

/** Reasons the engine returns, in the player's language (unknown codes pass through). */
export const REASONS: Record<string, string> = {
  already_owned: 'уже есть',
  tech_not_yet: 'ядерная технология откроется позже — задано при старте партии',
  requires_nuclear_tech: 'нужна ядерная технология',
  no_bombs: 'нет готовых бомб',
  no_government: 'новое правительство ещё не признано',
  army_refuses: 'кризис: армия отказывается выполнять приказ',
  own_city: 'цель — свой город',
  unknown_city: 'неизвестный город',
  city_destroyed: 'город уже разрушен',
  self_target: 'нельзя против себя',
  unknown_country: 'неизвестная страна',
  duplicate: 'повтор в приказе',
  insufficient_budget: 'не хватает бюджета',
  no_targets: 'нет доступных целей',
  unsupported_by_engine: 'пока не поддерживается движком',
  invalid_target: 'недопустимая цель',
  limit_exceeded: 'превышен лимит на раунд',
  below_minimum: 'сумма меньше минимальной',
  over_budget: 'на все приказы не хватает бюджета',
  unavailable: 'недоступно',
}

export function reasonText(reason: string | null | undefined): string {
  if (!reason) return REASONS.unavailable
  return REASONS[reason] ?? reason
}
