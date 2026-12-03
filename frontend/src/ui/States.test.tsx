import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState, Skeleton } from './States'

describe('Skeleton', () => {
  it('renders the asked number of pulsing rows, hidden from sighted users', () => {
    const { container } = render(<Skeleton rows={3} />)
    const rows = container.querySelectorAll('.skeleton-row')
    expect(rows).toHaveLength(3)
    expect(container.querySelector('.skeleton')?.getAttribute('aria-hidden')).toBe('true')
    // Screen readers still hear what is going on.
    expect(screen.getByText('Загружаем данные партии…')).toBeTruthy()
  })
})

describe('EmptyState', () => {
  it('shows the why and the way out, and fires the action (CONTRACT §7)', async () => {
    const onAction = vi.fn()
    render(
      <EmptyState
        title="Тихий раунд"
        hint="Событий пока нет — мир ждёт приказов"
        actionLabel="Обновить"
        onAction={onAction}
      />,
    )
    const box = screen.getByText('Тихий раунд').closest('.empty-state')
    expect(box?.getAttribute('data-state')).toBe('empty')
    expect(screen.getByText('Событий пока нет — мир ждёт приказов')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Обновить' })
    await userEvent.click(button)
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  it('without an action there is no dead button', () => {
    render(<EmptyState title="Новостей нет" />)
    expect(screen.getByText('Новостей нет')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('a label without a handler renders no button either', () => {
    render(<EmptyState title="Новостей нет" actionLabel="Обновить" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
