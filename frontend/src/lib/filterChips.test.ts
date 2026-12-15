import { describe, it, expect } from 'vitest'
import { describeFilterChips, withVisibleOptInFilters } from './filterChips'
import type { ComponentFilter } from './types'

describe('describeFilterChips — vulnerability automation filters', () => {
  it('labels the automatic merge chip with the full name', () => {
    const chips = describeFilterChips({ autoMerge: true }, null)
    expect(chips.map((c) => c.label)).toContainEqual('Automatic merge of no-impact fixes: Yes')
  })
})

describe('withVisibleOptInFilters — a hidden opt-in filter never applies', () => {
  const filter: ComponentFilter = { generateVulnerabilityIssues: true, autoMerge: false, search: 'x' }

  it('drops a hidden field from the filter, so no query param and no chip', () => {
    const visible = withVisibleOptInFilters(filter, { generateVulnerabilityIssues: false, autoMerge: true })
    expect(visible).not.toHaveProperty('generateVulnerabilityIssues')
    expect(visible.autoMerge).toBe(false)
    expect(visible.search).toBe('x')
    expect(describeFilterChips(visible, null).map((c) => c.key)).not.toContain('generateVulnerabilityIssues')
  })

  it('keeps a visible field', () => {
    expect(withVisibleOptInFilters(filter, { generateVulnerabilityIssues: true, autoMerge: true })).toEqual(filter)
  })
})
