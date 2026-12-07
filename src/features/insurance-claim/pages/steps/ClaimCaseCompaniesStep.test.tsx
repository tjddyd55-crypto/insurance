import { describe, expect, it } from 'vitest'
import {
  canSelectClaimCompany,
  clearClaimCompanySelection,
  toggleClaimCompanySelection,
} from '../../utils/claimCaseHelpers'

describe('claim company multi-select helpers', () => {
  it('toggles cross-category selections', () => {
    let selected = [1]
    selected = toggleClaimCompanySelection(selected, 2, new Set())
    expect(selected).toEqual([1, 2])
    selected = toggleClaimCompanySelection(selected, 1, new Set())
    expect(selected).toEqual([2])
  })

  it('keeps locked companies on clear all', () => {
    const locked = new Set([99])
    const selected = clearClaimCompanySelection(locked)
    expect(selected).toEqual([99])
  })

  it('disables not-ready companies', () => {
    expect(canSelectClaimCompany(false, false)).toBe(false)
    expect(canSelectClaimCompany(true, false)).toBe(true)
    expect(canSelectClaimCompany(true, true)).toBe(false)
  })
})