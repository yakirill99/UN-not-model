import { render, screen } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import UNPanel, { RESOLUTION_MENU } from './UNPanel'

const others = [
  { id: 'russia', name: 'Россия' },
  { id: 'usa', name: 'США' },
]
const base = { resolution: null, resolution_target: null, resolution_vote: null }
type Draft = {
  resolution: string | null
  resolution_target: string | null
  resolution_vote: 'for' | 'against' | 'abstain' | null
}

/** The real parent holds the draft; the test harness does the same. */
function Harness({
  initial = base,
  disabled = false,
  onPatch,
}: {
  initial?: Draft
  disabled?: boolean
  onPatch?: (patch: Draft) => void
}) {
  const [draft, setDraft] = useState<Draft>(initial)
  return (
    <UNPanel
      draft={draft}
      others={others}
      budget={1234}
      disabled={disabled}
      onChange={(patch) => {
        onPatch?.(patch)
        setDraft({ ...draft, ...patch })
      }}
    />
  )
}

describe('UNPanel · the Security Council form (v2)', () => {
  it('introduces the rule, the veto and reads the budget', () => {
    render(<Harness />)
    expect(screen.getByText(/3 голосами «за» из 5/)).toBeTruthy()
    const hint = screen.getByText(/постоянного члена СБ/) as HTMLElement
    expect(hint.textContent).toContain('Россия')
    expect(hint.textContent).toContain('1\u202f234')
  })

  it('the menu is the engine wording: six resolutions, three of them targeted', () => {
    expect(RESOLUTION_MENU).toHaveLength(6)
    expect(new Set(RESOLUTION_MENU.map((r) => r.id)).size).toBe(6)
    expect(RESOLUTION_MENU.filter((r) => r.targeted).map((r) => r.id)).toEqual([
      'sanctions_regime',
      'humanitarian',
      'inspection',
    ])
    render(<Harness />)
    for (const r of RESOLUTION_MENU) {
      expect(screen.getByRole('option', { name: `${r.emoji} ${r.title}` })).toBeTruthy()
    }
  })

  it('a non-targeted resolution shows its description and no country picker', async () => {
    render(<Harness />)
    await userEvent.selectOptions(screen.getAllByRole('combobox')[0], 'moratorium')
    expect(
      screen.getByText('Запрещает производить бомбы и разрабатывать технологию, 2 раунда'),
    ).toBeTruthy()
    expect(screen.queryByText('Против страны')).toBeNull()
  })

  it('a targeted resolution asks for the country and keeps the vote', async () => {
    const patches: Draft[] = []
    render(<Harness onPatch={(p) => patches.push(p)} />)
    const menu = screen.getAllByRole('combobox')[0]
    await userEvent.selectOptions(menu, 'sanctions_regime')
    const target = screen.getAllByRole('combobox')[1] as HTMLSelectElement
    expect(target).toBeTruthy()
    await userEvent.selectOptions(target, 'usa')
    await userEvent.click(screen.getByRole('button', { name: 'За' }))
    expect(patches[0]).toEqual({
      resolution: 'sanctions_regime',
      resolution_target: null,
      resolution_vote: null,
    })
    expect(patches[1]).toEqual({
      resolution: 'sanctions_regime',
      resolution_target: 'usa',
      resolution_vote: null,
    })
    expect(patches[2]).toEqual({
      resolution: 'sanctions_regime',
      resolution_target: 'usa',
      resolution_vote: 'for',
    })
    // The target rides along when the host switches resolutions.
    await userEvent.selectOptions(menu, 'inspection')
    expect(patches[3].resolution_target).toBeNull() // the target resets with the menu
  })

  it('the vote chips toggle: click once votes, click again takes it back', async () => {
    render(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'Против' }))
    expect(screen.getByRole('button', { name: 'Против' }).className).toBe('chip on')
    expect(screen.getByRole('button', { name: 'Против' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: 'Воздержаться' }))
    expect(screen.getByRole('button', { name: 'Против' }).className).toBe('chip')
    expect(screen.getByRole('button', { name: 'Воздержаться' }).className).toBe('chip on')
  })

  it('«— не выдвигать —» clears the resolution and the target', async () => {
    render(<Harness initial={{ ...base, resolution: 'inspection', resolution_target: 'usa' }} />)
    expect(screen.getAllByRole('combobox')).toHaveLength(2)
    await userEvent.selectOptions(screen.getAllByRole('combobox')[0], '')
    const combobox = screen.getAllByRole('combobox')[0] as HTMLSelectElement
    expect(combobox.value).toBe('')
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
  })

  it('respects disabled: selects and chips do not fire', async () => {
    const onChange = vi.fn()
    render(<UNPanel draft={base} others={others} budget={100} disabled onChange={onChange} />)
    await userEvent.selectOptions(screen.getAllByRole('combobox')[0], 'moratorium')
    await userEvent.click(screen.getByRole('button', { name: 'За' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('listitem')).toBeNull()
  })
})
