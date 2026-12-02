import { money } from '../country/format'

/**
 * The UN Security Council panel for v2 games (GAME_RULES_2.md 6): the team
 * moves a resolution and casts its vote together with the orders. The
 * proposal menu carries the engine's own wording, the vote is public, and
 * the permanent members' veto is spelled out — the debate happens in the
 * room, this form only records what the room decided.
 */

export const RESOLUTION_MENU: {
  id: string
  title: string
  emoji: string
  description: string
  targeted: boolean
}[] = [
  {
    id: 'moratorium',
    title: 'Мораторий на ядерное оружие',
    emoji: '🕊️',
    description: 'Запрещает производить бомбы и разрабатывать технологию, 2 раунда',
    targeted: false,
  },
  {
    id: 'sanctions_regime',
    title: 'Режим санкций против страны X',
    emoji: '❌',
    description: '−10 развития городам X, −15 рейтинга, −5 устойчивости X',
    targeted: true,
  },
  {
    id: 'eco_fund',
    title: 'Экологический фонд',
    emoji: '🌍',
    description: 'Каждая страна платит 10% бюджета, экология +1 за каждые 10$',
    targeted: false,
  },
  {
    id: 'humanitarian',
    title: 'Гуманитарная помощь стране X',
    emoji: '🤝',
    description: 'Каждая другая страна платит 100$ X, X получает +10 устойчивости',
    targeted: true,
  },
  {
    id: 'inspection',
    title: 'Инспекция МАГАТЭ в страну X',
    emoji: '🔍',
    description: 'Арсенал и технологии X раскрываются всем',
    targeted: true,
  },
  {
    id: 'investigation',
    title: 'Расследование удара',
    emoji: '🕵️',
    description: 'Раскрывается автор удара прошлого раунда, −20 рейтинга виновнику',
    targeted: false,
  },
]

export default function UNPanel({
  draft,
  others,
  budget,
  disabled,
  onChange,
}: {
  draft: {
    resolution: string | null
    resolution_target: string | null
    resolution_vote: 'for' | 'against' | 'abstain' | null
  }
  others: { id: string; name: string }[]
  budget: number
  disabled: boolean
  onChange: (patch: {
    resolution: string | null
    resolution_target: string | null
    resolution_vote: 'for' | 'against' | 'abstain' | null
  }) => void
}) {
  const picked = RESOLUTION_MENU.find((r) => r.id === draft.resolution)
  const vote = draft.resolution_vote

  return (
    <section className="action un-panel" aria-label="Совет Безопасности ООН">
      <h4 className="action-head">
        <span aria-hidden="true">🏛️</span> Совет Безопасности ООН
      </h4>
      <p className="muted aid-hint">
        Резолюция принимается 3 голосами «за» из 5, но «против» постоянного члена СБ (Россия, США,
        Франция) — это вето. Голоса публичны. Доход страны сейчас {money(budget)}.
      </p>

      <div className="row inline">
        <span>Выдвинуть резолюцию</span>
        <select
          value={draft.resolution ?? ''}
          disabled={disabled}
          onChange={(e) =>
            onChange({
              resolution: e.target.value || null,
              resolution_target: null,
              resolution_vote: draft.resolution_vote,
            })
          }
        >
          <option value="">— не выдвигать —</option>
          {RESOLUTION_MENU.map((r) => (
            <option key={r.id} value={r.id}>
              {r.emoji} {r.title}
            </option>
          ))}
        </select>
      </div>

      {picked?.targeted && (
        <div className="row inline">
          <span>Против страны</span>
          <select
            value={draft.resolution_target ?? ''}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                resolution: draft.resolution,
                resolution_target: e.target.value || null,
                resolution_vote: draft.resolution_vote,
              })
            }
          >
            <option value="">— выберите цель —</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {picked && <p className="muted">{picked.description}</p>}

      <div className="row inline" role="group" aria-label="Голос по резолюциям раунда">
        <span>Голос</span>
        {(
          [
            ['for', 'За'],
            ['against', 'Против'],
            ['abstain', 'Воздержаться'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={vote === id ? 'chip on' : 'chip'}
            aria-pressed={vote === id}
            disabled={disabled}
            onClick={() =>
              onChange({
                resolution: draft.resolution,
                resolution_target: draft.resolution_target,
                resolution_vote: vote === id ? null : id,
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  )
}
