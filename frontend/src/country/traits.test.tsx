import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MyCountry from './MyCountry'
import { me } from '../test/observation'
import { traitText, traitsOf } from './traits'

describe('traits · the block profile (v2.1)', () => {
  it('every trait id of the engine has a readable line', () => {
    const ids = [
      'resource_power',
      'raw_dependency',
      'financial_center',
      'electoral_cycle',
      'diplomatic_tradition',
      'eco_agenda',
      'sanctions_experience',
      'capital_limits',
      'mobilization_economy',
      'isolation',
      'eco_tradition',
      'small_market',
      'agri_export',
      'price_dependence',
      'young_economy',
    ]
    for (const id of ids) {
      expect(traitText(id)).not.toBe(id)
    }
  })

  it('an unknown id still shows as is - a missing translation must not hide a fact', () => {
    expect(traitText('mystery')).toBe('mystery')
    expect(traitsOf(['mystery'])).toEqual(['mystery'])
    expect(traitsOf(null)).toEqual([])
  })

  it('the own card spells the profile out at the top', () => {
    render(<MyCountry me={me({ traits: ['eco_tradition', 'small_market'] })} />)
    const card = document.body.textContent ?? ''
    expect(card).toContain(traitText('eco_tradition'))
    expect(card).toContain(traitText('small_market'))
  })

  it('no traits, no profile block - v1 and v2.0 cards stay as before', () => {
    const { container } = render(<MyCountry me={me()} />)
    expect(container.querySelector('.trait-block')).toBeNull()
  })
})
