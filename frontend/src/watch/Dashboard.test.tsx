import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { event, gameLog, playedLog, record } from '../test/log'
import Dashboard from './Dashboard'

const feedItems = () => {
  const list = document.querySelector('.feed')
  return list ? [...list.querySelectorAll('li')].map((li) => li.textContent ?? '') : []
}
const chip = (name: string | RegExp) => screen.getByRole('button', { name })

describe('Dashboard before the first round', () => {
  it('explains that there is nothing to draw yet', () => {
    render(<Dashboard log={gameLog()} />)
    expect(screen.getByText(/диаграммы появятся после первого подведения итогов/)).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
  })
})

describe('Dashboard', () => {
  const show = () => render(<Dashboard log={playedLog()} />)

  it('leads with the scoreboard and the standings', () => {
    show()
    expect(screen.getByRole('heading', { name: 'Уровень жизни стран' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Уровень жизни стран' })).toBeTruthy()
    const legend = screen.getByRole('list', { name: 'Итоги раунда' })
    expect(within(legend).getAllByRole('listitem')[0].textContent).toBe('Россия60.0 %')
  })

  it('draws the ecology of the world with its warning', () => {
    show()
    expect(screen.getByRole('img', { name: 'Экология мира' })).toBeTruthy()
    expect(screen.getByText(/Ниже 40 % планета в беде/)).toBeTruthy()
  })

  it('shows the whole game by default', () => {
    show()
    expect(screen.getByText(/вся игра · событие 5/)).toBeTruthy()
    expect(feedItems()).toHaveLength(5)
  })

  it('counts the deeds of the game', () => {
    show()
    expect(screen.getByText('Инвестиции')).toBeTruthy()
    expect(screen.getByText('Удары')).toBeTruthy()
  })
})

describe('Dashboard · filtering', () => {
  const show = () => render(<Dashboard log={playedLog()} />)

  it('narrows the feed to one round', async () => {
    show()
    await userEvent.click(chip('Раунд 2'))
    expect(screen.getByText(/раунд 2 · событие 3/)).toBeTruthy()
    expect(feedItems().every((t) => t.includes('2'))).toBe(true)
  })

  it('goes back to the whole game', async () => {
    show()
    await userEvent.click(chip('Раунд 1'))
    await userEvent.click(chip('Вся игра'))
    expect(screen.getByText(/вся игра · событие 5/)).toBeTruthy()
  })

  it('offers a chip per played round and no more', () => {
    show()
    expect(screen.queryByRole('button', { name: 'Раунд 3' })).toBeNull()
  })

  it('filters by kind', async () => {
    show()
    await userEvent.click(chip('Оружие'))
    expect(feedItems().every((t) => t.includes('Ядерный удар') || t.includes('разрушен'))).toBe(
      true,
    )
  })

  it('switches between kinds instead of stacking them («режим переключения»)', async () => {
    show()
    await userEvent.click(chip('Оружие'))
    expect(feedItems()).toHaveLength(2)

    // Picking another kind REPLACES the previous one — no on/off accumulation.
    await userEvent.click(chip('Экология'))
    expect(feedItems()).toHaveLength(2)
    expect(feedItems().every((t) => t.includes('Экология'))).toBe(true)

    // «Все» brings the whole feed back.
    await userEvent.click(chip('Все'))
    expect(feedItems()).toHaveLength(5)
  })

  it('marks the active kind chip as pressed', async () => {
    show()
    const war = chip('Оружие')
    expect(war.getAttribute('aria-pressed')).toBe('false')
    await userEvent.click(war)
    expect(war.getAttribute('aria-pressed')).toBe('true')
    expect(chip('Все').getAttribute('aria-pressed')).toBe('false')
  })

  it('says so when the filters match nothing', async () => {
    render(
      <Dashboard
        log={gameLog({
          rounds: [
            record({
              round: 1,
              events: [event({ type: 'shield_built', target: 'russia-1', round: 1 })],
            }),
          ],
        })}
      />,
    )
    await userEvent.click(chip('Дипломатия'))
    expect(screen.getByText('Под этот фильтр ничего не попало.')).toBeTruthy()
  })

  it('round + kind together show only that round and that kind (#4)', async () => {
    // The complaint: «за раунд 2 и дипломатию выводятся все уведомления» — the
    // whole-game merge leaked other rounds into a round-filtered feed. A game
    // log with a deal in round 1 and war in round 2 proves the cut: choosing
    // round 2 + Дипломатия must leave nothing on screen, choosing round 2 +
    // Оружие must leave only round-2 war lines.
    const log = gameLog({
      rounds: [
        record({
          round: 1,
          events: [
            event({
              type: 'sanction_applied',
              actor: 'russia',
              target: 'usa',
              round: 1,
              delta: 5,
            }),
          ],
        }),
        record({
          round: 2,
          events: [
            event({
              type: 'nuclear_strike',
              actor: 'russia',
              target: 'usa-1',
              round: 2,
              outcome: 'destroyed',
            }),
            event({
              type: 'city_destroyed',
              actor: 'russia',
              target: 'usa-1',
              round: 2,
              cause: 'nuclear_strike',
            }),
          ],
        }),
      ],
    })
    render(<Dashboard log={log} />)

    await userEvent.click(chip('Раунд 2'))
    await userEvent.click(chip('Дипломатия'))
    // Round 2 has no diplomacy: the round-1 sanction must NOT leak in.
    expect(screen.getByText('Под этот фильтр ничего не попало.')).toBeTruthy()
    expect(screen.queryByText(/санкции/)).toBeNull()

    await userEvent.click(chip('Оружие'))
    const badges = [...document.querySelectorAll('.feed-round')].map((b) => b.textContent)
    expect(badges.length).toBeGreaterThan(0)
    expect(badges.every((b) => b === '2')).toBe(true)
  })

  it('keeps the round and the kind filters independent', async () => {
    render(<Dashboard log={playedLog()} />)
    await userEvent.click(chip('Раунд 1'))
    await userEvent.click(chip('Развитие'))
    expect(feedItems()).toHaveLength(1)
    expect(feedItems()[0]).toContain('Москва развитие')
  })
})

describe('Dashboard · what the room may learn', () => {
  // The dashboard is meant for a projector: it must never reveal who struck.
  it('never names the author of a strike', () => {
    render(<Dashboard log={playedLog()} />)
    const strike = feedItems().find((t) => t.includes('Ядерный удар'))!
    expect(strike).toContain('Вашингтон')
    expect(strike).not.toContain('Россия')
  })

  it('keeps the budget of a country off the screen', () => {
    render(<Dashboard log={playedLog()} />)
    expect(screen.queryByText(/Потрачено/)).toBeNull()
    expect(feedItems().some((t) => t.includes('$'))).toBe(false)
  })
})
