import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { foreign, me } from '../test/observation'
import Others from './Others'
import { traitText } from './traits'

describe('Others', () => {
  it('renders nothing when the player is alone', () => {
    const { container } = render(<Others others={[]} />)
    expect(container.firstChild).toBeNull()
  })

  it('shows only public facts: life level and surviving cities', () => {
    render(
      <Others
        others={[
          foreign({
            cities: [
              { id: 'nyc', name: 'Нью-Йорк', destroyed: false, life_level: 6000 },
              { id: 'la', name: 'Лос-Анджелес', destroyed: true, life_level: 0 },
            ],
          }),
        ]}
      />,
    )
    expect(screen.getByText('США')).toBeTruthy()
    expect(screen.getByText('Городов целы 1 из 2')).toBeTruthy()
    // The chart carries the number now.
    const chart = screen.getByRole('img', { name: 'Рейтинг стран по среднему уровню жизни' })
    expect(within(chart).getByText('60.00 %')).toBeTruthy()
  })

  it('breaks foreign countries into cities with life levels and ruins (#7)', () => {
    render(
      <Others
        others={[
          foreign({
            cities: [
              { id: 'nyc', name: 'Нью-Йорк', destroyed: false, life_level: 6000 },
              { id: 'la', name: 'Лос-Анджелес', destroyed: true, life_level: 0 },
            ],
          }),
        ]}
      />,
    )
    const chips = document.querySelector('.city-chips') as HTMLElement
    expect(chips).toBeTruthy()
    expect(chips.textContent).toContain('Нью-Йорк 60.00 %')
    expect(chips.textContent).toContain('Лос-Анджелес, разрушен')
  })

  it('mentions the laugh bonus only when the country has one', () => {
    const { rerender } = render(<Others others={[foreign({ laugh: 0 })]} />)
    expect(screen.queryByText(/смех/)).toBeNull()
    rerender(<Others others={[foreign({ laugh: 7 })]} />)
    expect(screen.getByText(/смех \+7/)).toBeTruthy()
  })

  it('lists every country', () => {
    render(<Others others={[foreign(), foreign({ id: 'iran', name: 'Иран' })]} />)
    expect(screen.getByText('США')).toBeTruthy()
    expect(screen.getByText('Иран')).toBeTruthy()
  })

  it('ranks as a bar chart, best first, ties by name (#2)', () => {
    render(
      <Others
        others={[
          foreign({ average_life_level: 3000 }),
          foreign({ id: 'iran', name: 'Иран', average_life_level: 6000 }),
          foreign({ id: 'brazil', name: 'Бразилия', average_life_level: 3000 }),
        ]}
      />,
    )
    const chart = screen.getByRole('img', { name: 'Рейтинг стран по среднему уровню жизни' })
    const names = [...chart.querySelectorAll('.bar-name')].map((el) => el.textContent)
    expect(names).toEqual(['1. Иран', '2. Бразилия', '2. США'])
    expect(screen.getByAltText('1 место')).toBeTruthy()
    expect(screen.getAllByAltText('2 место')).toHaveLength(2)
    // The leader's bar fills the whole track, the rest are visibly shorter.
    const fills = [...chart.querySelectorAll<HTMLElement>('.bar-fill')]
    expect(fills[0].style.width).toBe('100%')
    expect(parseFloat(fills[1].style.width)).toBeLessThan(100)
  })

  it('hides places entirely while the whole field is level — round one, all 0.00 %', () => {
    render(
      <Others
        others={[
          foreign({ average_life_level: 0 }),
          foreign({ id: 'iran', name: 'Иран', average_life_level: 0 }),
        ]}
      />,
    )
    const chart = screen.getByRole('img', { name: 'Рейтинг стран по среднему уровню жизни' })
    const names = [...chart.querySelectorAll('.bar-name')].map((el) => el.textContent)
    expect(names).toEqual(['— Иран', '— США'])
    expect(screen.queryByAltText(/место/)).toBeNull()
  })

  it('counts my own country in the chart as «Вы», but keeps it out of the list', () => {
    const mine = me({ average_life_level: 7000 })
    const { container } = render(
      <Others
        others={[
          foreign({ average_life_level: 6000 }),
          foreign({ id: 'iran', name: 'Иран', average_life_level: 5000 }),
        ]}
        me={mine}
      />,
    )
    const chart = screen.getByRole('img', { name: 'Рейтинг стран по среднему уровню жизни' })
    const names = [...chart.querySelectorAll('.bar-name')].map((el) => el.textContent)
    // I lead the chart; the others carry their global places.
    expect(names).toEqual(['1. Вы', '2. США', '3. Иран'])
    expect(screen.getByAltText('2 место')).toBeTruthy()
    expect(screen.getByAltText('3 место')).toBeTruthy()
    // The list below stays foreign-only.
    const list = container.querySelectorAll('.other strong')
    expect([...list].map((el) => el.textContent)).toEqual(['США', 'Иран'])
  })

  it('places «Вы» in the same chart with a medal of its place', () => {
    render(
      <Others
        me={me({ average_life_level: 6500 })}
        others={[foreign({ average_life_level: 4500 })]}
      />,
    )
    const chart = screen.getByRole('img', { name: 'Рейтинг стран по среднему уровню жизни' })
    const mine = chart.querySelector('.bar-row.me') as HTMLElement
    expect(mine.textContent).toContain('Вы')
    expect(mine.textContent).toContain('1. ')
    expect(mine.textContent).toContain('65.00 %')
  })

  it('city chips colour by the move: green up, red down, no previous — no colour', () => {
    render(
      <Others
        others={[
          foreign({
            cities: [
              { id: 'nyc', name: 'Нью-Йорк', destroyed: false, life_level: 6200 },
              { id: 'la', name: 'Лос-Анджелес', destroyed: false, life_level: 5800 },
              { id: 'sf', name: 'Сан-Франциско', destroyed: false, life_level: 5000 },
            ],
          }),
        ]}
        prevLife={
          new Map([
            ['nyc', 6000],
            ['la', 6000],
          ])
        }
      />,
    )
    const chips = document.querySelector('.city-chips') as HTMLElement
    const items = [...chips.querySelectorAll('li')] as HTMLElement[]
    expect(items[0].className).toContain(' up')
    expect(items[0].textContent).toContain('▲ 2.00')
    expect(items[1].className).toContain(' down')
    expect(items[1].textContent).toContain('▼ 2.00')
    expect(items[1].title).toContain('в прошлом раунде 60.00 %')
    expect(items[2].className).toBe('chip')
    expect(items[2].textContent).not.toContain('▲')
  })

  it('a v2 country shows its public rating next to the laugh', () => {
    const { container } = render(<Others others={[foreign({ laugh: 3, rating: 'B' })]} />)
    expect((container.querySelector('.other .muted') as HTMLElement).textContent).toBe(
      'Городов целы 1 из 1, смех +3, рейтинг B',
    )
    const second = render(<Others others={[foreign({})]} />).container
    expect((second.querySelector('.other .muted') as HTMLElement).textContent).toBe(
      'Городов целы 1 из 1',
    )
  })
})

describe('Others · the foreign block profile (v2.1)', () => {
  it('spells the foreign profile out under the country row', () => {
    render(<Others others={[foreign({ traits: ['agri_export', 'price_dependence'] })]} />)
    const chips = [...document.querySelectorAll('.trait-chips .chip')].map((el) => el.textContent)
    expect(chips).toEqual([traitText('agri_export'), traitText('price_dependence')])
  })

  it('no traits, no chips - v1 and v2.0 stay as before', () => {
    render(<Others others={[foreign()]} />)
    expect(document.querySelector('.trait-chips')).toBeNull()
  })
})
