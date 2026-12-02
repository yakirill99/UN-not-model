import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import EventBanner from './EventBanner'

const CARD = {
  id: 'oil_shock',
  emoji: '🛢️',
  title: 'Нефтяной шок',
  description: 'Россия и Иран +150$, остальные −100$',
  replaced: false,
}

describe('EventBanner', () => {
  it('shows the round card with its effect text', () => {
    render(<EventBanner event={CARD} />)
    expect(screen.getByText('Событие раунда: Нефтяной шок')).toBeTruthy()
    expect(screen.getByText('Россия и Иран +150$, остальные −100$')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('🛢️')
  })

  it('marks the host re-draw', () => {
    render(<EventBanner event={{ ...CARD, replaced: true }} />)
    expect(screen.getByText(/ведущий заменил карту/)).toBeTruthy()
  })

  it('renders nothing in the games without the deck', () => {
    const { container } = render(<EventBanner event={null} />)
    expect(container.innerHTML).toBe('')
  })
})
