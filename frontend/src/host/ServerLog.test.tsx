import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { api } from '../api/client'
import ServerLog from './ServerLog'

/** Лог всего стека (репорт 2026-12-08, п.5): счётчики, таблица, скачивание. */

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, api: { GET: vi.fn() } }
})

const OPS = {
  started_at: '2026-12-08T12:00:00+00:00',
  requests_total: 42,
  errors_total: 1,
  by_route: { 'POST /api/games': 3, 'GET /api/games/{game_id}': 31 },
  recent: [
    {
      ts: '2026-12-08T12:05:01.123+00:00',
      method: 'PUT',
      route: '/api/games/{game_id}/orders',
      status: 204,
      ms: 4.2,
      game_id: 'abc',
    },
    {
      ts: '2026-12-08T12:04:59.000+00:00',
      method: 'GET',
      route: '/api/games/{game_id}/observation',
      status: 500,
      ms: 15.0,
      game_id: 'abc',
    },
  ],
}

beforeEach(() => {
  vi.mocked(api.GET).mockResolvedValue({ data: OPS as never, error: undefined } as never)
})

describe('ServerLog', () => {
  it('shows the counters and the recent requests', async () => {
    render(<ServerLog />)
    // «запросов <strong>42</strong>» — текст разбит элементами
    expect(await screen.findByText('42')).toBeTruthy()
    expect(screen.getByText('/api/games/{game_id}/orders')).toBeTruthy()
    expect(screen.getByText('204')).toBeTruthy()
  })

  it('a 5xx row is marked as an error, without spamming alerts', async () => {
    render(<ServerLog />)
    const row = (await screen.findByText('500')).closest('tr')
    expect(row?.className).toMatch(/bad/)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('the download link is a plain same-origin href (cookie auth)', async () => {
    render(<ServerLog />)
    const link = (await screen.findByText('Скачать журнал')) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/api/host/observability/download')
  })

  it('the refresh button re-reads the journal', async () => {
    render(<ServerLog />)
    await screen.findByText('42')
    vi.mocked(api.GET).mockResolvedValue({
      data: { ...OPS, requests_total: 43 } as never,
      error: undefined,
    } as never)
    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    expect(await screen.findByText('43')).toBeTruthy()
  })

  it('an API error is a human message', async () => {
    vi.mocked(api.GET).mockResolvedValue({
      data: undefined,
      error: { detail: 'host only' },
    } as never)
    render(<ServerLog />)
    expect(await screen.findByText('host only')).toBeTruthy()
  })
})
