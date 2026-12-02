import { render, fireEvent } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Flag } from './Flag'

describe('Flag', () => {
  it('renders the file image sized from the width (2:3, but never under 12px)', () => {
    render(<Flag name="Норвегия" />)
    const image = document.querySelector('img.flag') as HTMLImageElement
    expect(image.getAttribute('src')).toContain('/flags/')
    expect(image.getAttribute('width')).toBe('21')
    expect(image.getAttribute('height')).toBe('14')
  })

  it('a missing file leaves a two-letter chip', () => {
    const { container } = render(<Flag name="Норвегия" size={12} />)
    fireEvent.error(document.querySelector('img') as HTMLImageElement)
    const chip = container.querySelector('.flag-fallback') as HTMLElement
    expect(chip.textContent).toBe('НО')
    expect(chip.style.height).toBe('12px')
    expect(document.querySelector('img')).toBeNull()
  })

  it('a tiny flag keeps a readable 12px chip', () => {
    const { container } = render(<Flag name="США" size={8} />)
    fireEvent.error(document.querySelector('img') as HTMLImageElement)
    const chip = container.querySelector('.flag-fallback') as HTMLElement
    expect(chip.style.height).toBe('12px')
    expect(chip.style.width).toBe('8px')
  })
})
