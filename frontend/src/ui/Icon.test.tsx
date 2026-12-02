import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Icon } from './Icon'

function img() {
  return document.querySelector('img') as HTMLImageElement
}

describe('Icon', () => {
  it('renders the file image, decorative without a label', () => {
    render(<Icon name="bomb" size={18} />)
    const image = img()
    expect(image.getAttribute('src')).toBe('/icons/bomb.svg')
    expect(image.getAttribute('aria-hidden')).toBe('true')
    expect(image.getAttribute('alt')).toBe('')
    expect(image.getAttribute('width')).toBe('18')
  })

  it('with a label the image is accessible', () => {
    render(<Icon name="medal" label="1 место" />)
    expect(screen.getByRole('img', { name: '1 место' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '1 место' }).getAttribute('aria-hidden')).toBeNull()
  })

  it('a missing file swaps to the fallback node', () => {
    render(<Icon name="future-action" fallback="☢" />)
    fireEvent.error(img())
    expect(document.querySelector('img')).toBeNull()
    const chip = document.querySelector('.icon-fallback') as HTMLElement
    expect(chip.textContent).toBe('☢')
  })

  it('a missing file without a fallback renders nothing', () => {
    render(<Icon name="missing" />)
    fireEvent.error(img())
    expect(document.querySelector('.icon-fallback')).toBeNull()
    expect(document.querySelector('img')).toBeNull()
  })
})
