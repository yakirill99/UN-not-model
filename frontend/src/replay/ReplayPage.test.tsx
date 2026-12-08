import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { playedLog } from '../test/log'
import ReplayPage from './ReplayPage'

/** The full playback UI (репорт 2026-12-08, п.8): upload → navigate → read. */

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/replay']}>
      <ReplayPage />
    </MemoryRouter>,
  )
}

async function uploadLog() {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  const file = new File([JSON.stringify(playedLog())], 'game-1-log.json', {
    type: 'application/json',
  })
  await userEvent.upload(input, file)
}

describe('ReplayPage', () => {
  it('starts with the upload drop and no API calls', () => {
    renderPage()
    expect(screen.getByText(/Перетащите файл сюда/)).toBeTruthy()
  })

  it('a wrong file is a diagnostics panel, not a crash (п.4)', async () => {
    renderPage()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(input, new File(['<xml/>'], 'game.xml'))
    expect(await screen.findByText('Диагностика журнала — game.xml')).toBeTruthy()
    expect(screen.getByText(/не читается как JSON/)).toBeTruthy()
    expect(screen.getByText(/Журнал не читается этой сборкой/)).toBeTruthy()
  })

  it('the diagnostics panel names what did not reproduce', async () => {
    renderPage()
    const log = playedLog()
    log.app_version = 'v0.6.0-test'
    const broken = log.rounds![1]!
    broken.state_after = undefined as unknown as typeof broken.state_after
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(
      input,
      new File([JSON.stringify(log)], 'broken.json', { type: 'application/json' }),
    )
    // The panel: schema/rules/build chips + the named problem, and the honest alert.
    expect(await screen.findByText(/Диагностика журнала — broken\.json/)).toBeTruthy()
    expect(screen.getByText(/воспроизведено 1 из 2 раундов/)).toBeTruthy()
    expect(screen.getByText(/Раунд 2: состояние после раунда отсутствует/)).toBeTruthy()
    expect(screen.getByText(/Партия записана сборкой v0\.6\.0-test/)).toBeTruthy()
  })

  it('plays the party: start state, round clicks, events log, final standings', async () => {
    renderPage()
    await uploadLog()

    // Старт: страна и её города; панель кликов ещё пуста — партия не шла.
    expect(await screen.findByText('Повтор партии')).toBeTruthy()
    expect(screen.getByText('Старт партии')).toBeTruthy()
    expect(screen.getByText(/экология мира 100 %/i)).toBeTruthy()
    expect(screen.getByText(/Нажмите «Дальше», чтобы пойти по раундам/)).toBeTruthy()

    // Раунд 1: приказы команды и клики ведущего текстом, лог событий внизу.
    await userEvent.click(screen.getByRole('button', { name: 'Дальше →' }))
    expect(screen.getByText('После раунда 1')).toBeTruthy()
    expect(screen.getByText(/Клики раунда 1/)).toBeTruthy()

    // Конец: итог партии — каждая команда, лучшие сверху.
    await userEvent.click(screen.getByRole('button', { name: 'Дальше →' }))
    expect(screen.getByText('Итог партии')).toBeTruthy()
    const first = document.querySelector('.replay-final ol li')
    expect(first?.textContent).toContain('Россия')
  })

  it('switches between teams with the chips', async () => {
    renderPage()
    await uploadLog()
    await screen.findByText('Повтор партии')
    await userEvent.click(screen.getByRole('button', { name: 'США' }))
    // The country card now reads the USA's cities.
    expect(screen.getByText(/Вашингтон — жизнь/)).toBeTruthy()
    expect(screen.queryByText(/Москва — жизнь/)).toBeNull()
  })

  it('many teams switch through a dropdown, not a chip wall', async () => {
    renderPage()
    // «Большой мир»: 40 стран — чипсы не помещаются, нужен select.
    const log = playedLog()
    const base = log.initial_state
    const proto = base.countries[0]
    if (!proto) throw new Error('fixture must have a country')
    log.initial_state = {
      ...base,
      countries: Array.from({ length: 40 }, (_, i) => ({
        ...proto,
        id: `c${i}`,
        name: `Страна ${i}`,
      })),
    }
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(
      input,
      new File([JSON.stringify(log)], 'game-40.json', { type: 'application/json' }),
    )
    expect(await screen.findByRole('combobox')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Страна 39' })).toBeNull()
  })

  it('the last round has no «Дальше», the first no «Назад»', async () => {
    renderPage()
    await uploadLog()
    await screen.findByText('Повтор партии')
    expect((screen.getByRole('button', { name: '← Назад' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Дальше →' }))
    await userEvent.click(screen.getByRole('button', { name: 'Дальше →' }))
    expect((screen.getByRole('button', { name: 'Дальше →' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
  })
})
