import { INVOLVEMENT_ROLES, type ComponentFilter, type InvolvementRole } from './types'
import { presetById, type PresetId } from './listPresets'

/**
 * A single removable filter chip (spec §1.2). `key` is the ComponentFilter
 * field (or the synthetic `'preset'`); `value` is the specific value for
 * multi-value arrays (so each selected owner/system/label is its own chip),
 * undefined for scalars and tri-states (the whole field clears). `label` is the
 * human-readable text.
 */
export interface FilterChip {
  key: keyof ComponentFilter | 'preset'
  value?: string
  label: string
}

// Human labels for the filter fields, matching the filter-bar control labels.
const FIELD_LABELS: Partial<Record<keyof ComponentFilter, string>> = {
  search: 'Key or name',
  system: 'System',
  buildSystem: 'Build system',
  labels: 'Label',
  owner: 'Owner',
  clientCode: 'Client code',
  jiraProjectKey: 'Jira key',
  parentComponentName: 'Parent',
  groupKey: 'Group key',
  javaVersion: 'Java version',
  releaseManager: 'Release manager',
  securityChampion: 'Security champion',
  vcsPath: 'VCS path',
  productionBranch: 'Production branch',
  canBeParent: 'Can be parent',
  solution: 'Solution',
  autoRelease: 'Auto release',
  generateVulnerabilityIssues: 'Generate Vulnerability Issues',
  autoMerge: 'Automatic merge of no-impact fixes',
  autoReleaseNoImpact: 'Automatic release of no-impact fixes',
  jiraTechnical: 'Jira technical',
  distributionExplicit: 'Distribution explicit',
  distributionExternal: 'Distribution external',
  archived: 'Status',
  testComponent: 'Status',
}

const ROLE_LABELS: Record<InvolvementRole, string> = {
  owner: 'owner',
  releaseManager: 'release manager',
  securityChampion: 'security champion',
}

// Array-valued fields → one chip per selected value.
const ARRAY_KEYS = [
  'system',
  'buildSystem',
  'labels',
  'owner',
  'clientCode',
  'jiraProjectKey',
  'parentComponentName',
  'groupKey',
  'javaVersion',
  'releaseManager',
  'securityChampion',
] as const satisfies readonly (keyof ComponentFilter)[]

// Scalar free-text fields → one chip carrying the value.
const STRING_KEYS = ['search', 'vcsPath', 'productionBranch'] as const satisfies readonly (keyof ComponentFilter)[]

// Tri-state booleans → one chip rendered as "Field: Yes/No".
const TRISTATE_KEYS = [
  'canBeParent',
  'solution',
  'autoRelease',
  'generateVulnerabilityIssues',
  'autoMerge',
  'autoReleaseNoImpact',
  'jiraTechnical',
  'distributionExplicit',
  'distributionExternal',
] as const satisfies readonly (keyof ComponentFilter)[]

/**
 * Derive the live set of removable chips from the current filter + active
 * preset. Reflects live state only — no persistence. `archived` is a chip only
 * when archived=true (active-only `false` is the default, not an active filter);
 * the preset (when set, except the default `all`) gets its own leading chip.
 */
export function describeFilterChips(
  filter: ComponentFilter,
  preset: PresetId | null,
): FilterChip[] {
  const chips: FilterChip[] = []

  // Only "With problems" survives as a preset in the UI (it has no filter footprint);
  // the others are plain filters now and show their own chips below.
  if (preset === 'problems') {
    const def = presetById(preset)
    if (def) chips.push({ key: 'preset', label: def.label })
  }

  // "Mine" (CRS involves) is one chip naming the roles; removing it clears the filter.
  if (filter.involves?.length) {
    const roles = filter.involvesRoles?.length ? filter.involvesRoles : INVOLVEMENT_ROLES
    const who = roles.length === INVOLVEMENT_ROLES.length ? 'any role' : roles.map((r) => ROLE_LABELS[r]).join(', ')
    chips.push({ key: 'involves', label: `Mine: ${who}` })
  }

  if (filter.search) {
    chips.push({ key: 'search', label: `${FIELD_LABELS.search}: ${filter.search}` })
  }

  for (const key of ARRAY_KEYS) {
    const values = filter[key]
    if (Array.isArray(values)) {
      for (const value of values) {
        chips.push({ key, value, label: `${FIELD_LABELS[key]}: ${value}` })
      }
    }
  }

  for (const key of STRING_KEYS) {
    if (key === 'search') continue // already emitted above (leads the text chips)
    const value = filter[key]
    if (typeof value === 'string' && value.length > 0) {
      chips.push({ key, label: `${FIELD_LABELS[key]}: ${value}` })
    }
  }

  for (const key of TRISTATE_KEYS) {
    const value = filter[key]
    if (typeof value === 'boolean') {
      chips.push({ key, label: `${FIELD_LABELS[key]}: ${value ? 'Yes' : 'No'}` })
    }
  }

  // Active (false) is the implicit default; Archived and All are chips.
  if (filter.archived === true) {
    chips.push({ key: 'archived', label: `${FIELD_LABELS.archived}: Archived` })
  } else if (filter.archived === undefined) {
    chips.push({ key: 'archived', label: `${FIELD_LABELS.archived}: All` })
  }
  // Same for testComponent: hidden (false) is the default, not a chip.
  if (filter.testComponent === true) {
    chips.push({ key: 'testComponent', label: `${FIELD_LABELS.testComponent}: Test components` })
  }

  return chips
}

/**
 * The filter without the opt-in fields the field-config hides. A hidden field's URL value never
 * applies: it is not sent to the query and gets no chip.
 */
export function withVisibleOptInFilters(
  filter: ComponentFilter,
  visible: { generateVulnerabilityIssues: boolean; autoMerge: boolean; autoReleaseNoImpact: boolean },
): ComponentFilter {
  const { generateVulnerabilityIssues, autoMerge, autoReleaseNoImpact, ...rest } = filter
  return {
    ...rest,
    ...(visible.generateVulnerabilityIssues && generateVulnerabilityIssues !== undefined ? { generateVulnerabilityIssues } : {}),
    ...(visible.autoMerge && autoMerge !== undefined ? { autoMerge } : {}),
    ...(visible.autoReleaseNoImpact && autoReleaseNoImpact !== undefined ? { autoReleaseNoImpact } : {}),
  }
}
