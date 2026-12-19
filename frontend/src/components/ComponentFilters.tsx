import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Funnel } from 'lucide-react'
import { Input } from './ui/input'
import { Button } from './ui/button'
import { FilterBar } from './ui/filter-bar'
import { Label } from './ui/label'
import { INVOLVEMENT_ROLES, type ComponentFilter, type InvolvementRole } from '../lib/types'
import { cn } from '../lib/utils'
import { useOwners } from '../hooks/useOwners'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useLabels } from '../hooks/useLabels'
import { useClientCodes } from '../hooks/useClientCodes'
import { useJiraProjectKeys } from '../hooks/useJiraProjectKeys'
import { useParentComponentNames } from '../hooks/useParentComponentNames'
import { useGroupKeys } from '../hooks/useGroupKeys'
import { useReleaseManagers } from '../hooks/useReleaseManagers'
import { useSecurityChampions } from '../hooks/useSecurityChampions'
import { useFieldOptions } from '../hooks/useFieldOptions'
import {
  useFieldConfigEntry,
  useOptInFieldVisibility,
  searchabilityFor,
  type FieldVisibility,
  type Searchable,
  type FieldConfigEntry,
} from '../hooks/useFieldConfig'
import { MultiSelectFilter } from './ui/MultiSelectFilter'
import { AddFilterMenu } from './ui/AddFilterMenu'

interface ComponentFiltersProps {
  filter: ComponentFilter
  onFilterChange: (filter: ComponentFilter) => void
  /**
   * "Only with problems" mode (Validation Problems facility). This is NOT a CRS
   * query param — problems are computed in Portal — so it is tracked separately
   * from `ComponentFilter` and lifted to the page, which swaps the displayed
   * list to the validation report's problem-bearing set when on. The toggle UI
   * itself moved to the preset bar (spec §1.1/1.3); this prop only drives the
   * "filters don't apply" dimming + hint while problems-only is active.
   */
  problemsOnly?: boolean
  /**
   * Number of components with validation problems, shown beside the
   * problems-only hint (mirrors how a normal search shows its result count).
   * `undefined` while the report is still loading — the hint then renders
   * without a count.
   */
  problemsCount?: number
  /** Admins (admin mode + IMPORT_DATA) get the "With problems" toggle; everyone else never sees it. */
  canFilterProblems?: boolean
  /** Turns "With problems" on/off (the page swaps the list source to the validation report). */
  onProblemsOnlyChange?: (on: boolean) => void
}

// Debounced free-text filter. Mirrors the main search box's 300ms debounce so
// typing in an extended text filter doesn't fire a request per keystroke.
function TextFilter({
  id,
  label,
  value,
  placeholder,
  onCommit,
}: {
  id: string
  label: string
  value: string
  placeholder?: string
  onCommit: (v: string) => void
}) {
  const [local, setLocal] = useState(value)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The timer calls the latest onCommit, so a filter changed meanwhile (e.g. Status) is kept.
  const onCommitRef = useRef(onCommit)
  useEffect(() => {
    onCommitRef.current = onCommit
  })
  useEffect(() => setLocal(value), [value])
  // Cancel a pending debounce if the control unmounts (e.g. the filter is removed
  // or an admin flips the field to searchable: None) so the timer can't fire
  // onCommit against a stale closure after unmount.
  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
  }, [])
  return (
    <Input
      id={id}
      className="h-9 w-44"
      value={local}
      placeholder={placeholder}
      aria-label={label}
      onChange={(e) => {
        const next = e.target.value
        setLocal(next)
        if (debounceRef.current) clearTimeout(debounceRef.current)
        debounceRef.current = setTimeout(() => onCommitRef.current(next), 300)
      }}
    />
  )
}

const TRI_STATE_OPTIONS: { text: string; value: boolean | undefined }[] = [
  { text: 'Any', value: undefined },
  { text: 'Yes', value: true },
  { text: 'No', value: false },
]

// Tri-state boolean filter (Any / Yes / No → undefined / true / false) as a compact
// segmented control, matching the app's other pill toggles.
function TriStateFilter({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean | undefined
  onChange: (v: boolean | undefined) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-9 items-center rounded-md border border-input p-0.5">
      {TRI_STATE_OPTIONS.map((o) => {
        const checked = value === o.value
        return (
          <button
            key={o.text}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(o.value)}
            className={cn(
              'h-7 rounded px-2.5 text-xs font-medium transition-colors',
              checked ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.text}
          </button>
        )
      })}
    </div>
  )
}

type Status = 'active' | 'archived' | 'all' | 'test'

const STATUS_OPTIONS: { value: Status; text: string }[] = [
  { value: 'active', text: 'Active' },
  { value: 'archived', text: 'Archived' },
  { value: 'all', text: 'All' },
  { value: 'test', text: 'Test' },
]

// Test components are hidden unless "Test" is picked, which lists only the active ones.
function statusOf(filter: ComponentFilter): Status {
  if (filter.testComponent === true) return 'test'
  return filter.archived === true ? 'archived' : filter.archived === false ? 'active' : 'all'
}

/**
 * Status — Active / Archived / All / Test — as a segmented control
 * (archived false / true / undefined; Test = active test components only).
 */
function StatusFilter({ filter, onChange }: { filter: ComponentFilter; onChange: (f: ComponentFilter) => void }) {
  const current = statusOf(filter)
  return (
    <div role="radiogroup" aria-label="Status" className="inline-flex h-9 items-center rounded-md border border-input p-0.5">
      {STATUS_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={current === o.value}
          onClick={() => {
            const next: ComponentFilter = { ...filter, testComponent: o.value === 'test' }
            if (o.value === 'all') delete next.archived
            else next.archived = o.value === 'archived'
            onChange(next)
          }}
          className={cn(
            'h-7 rounded px-2.5 text-xs font-medium transition-colors',
            current === o.value ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.text}
        </button>
      ))}
    </div>
  )
}

// Content-sized pickers keep the one-row filter bar from wrapping on a normal screen.
const BAR_PICKER_WIDTH = 'w-auto max-w-[15rem] gap-2'

const MINE_SHORT: Record<InvolvementRole, string> = { owner: 'owner', releaseManager: 'RM', securityChampion: 'SC' }

function mineLabel(roles: string[]): string {
  if (!roles.length) return 'Mine'
  if (roles.length === INVOLVEMENT_ROLES.length) return 'Mine: any role'
  return `Mine: ${roles.map((r) => MINE_SHORT[r as InvolvementRole]).join(', ')}`
}

const MINE_LABELS: Record<InvolvementRole, string> = {
  owner: "I'm owner",
  releaseManager: "I'm release manager",
  securityChampion: "I'm security champion",
}

/**
 * "Mine": the roles the current user holds on a component (CRS `involves`, SYS-101) — owner OR
 * release manager OR security champion, OR across the ticked roles. Nothing ticked = no filter;
 * all three ticked = any role (no `involvesRoles` on the wire).
 */
function MineFilter({ filter, onChange }: { filter: ComponentFilter; onChange: (f: ComponentFilter) => void }) {
  const { data: user } = useCurrentUser()
  const username = user?.username ?? null
  const value: string[] = filter.involves?.length
    ? [...(filter.involvesRoles?.length ? filter.involvesRoles : INVOLVEMENT_ROLES)]
    : []
  return (
    <MultiSelectFilter
      id="filter-mine"
      value={value}
      options={[...INVOLVEMENT_ROLES]}
      getOptionLabel={(r) => MINE_LABELS[r as InvolvementRole]}
      monospaceOptions={false}
      placeholder="Mine"
      unitLabel="role"
      searchable={false}
      triggerClassName={BAR_PICKER_WIDTH}
      formatTriggerLabel={mineLabel}
      disabled={!username}
      onChange={(next) => {
        const f: ComponentFilter = { ...filter }
        if (!next.length || !username) {
          delete f.involves
          delete f.involvesRoles
        } else {
          f.involves = [username]
          if (next.length === INVOLVEMENT_ROLES.length) delete f.involvesRoles
          else f.involvesRoles = next as InvolvementRole[]
        }
        onChange(f)
      }}
    />
  )
}

/** Current-value text for a "+ Filter" entry: the single value, "N selected", or Yes / No. */
function filterSummary(v: unknown): string {
  if (Array.isArray(v)) return v.length === 1 ? String(v[0]) : `${v.length} selected`
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return String(v)
}

// Topic groups for the "+ Filter" menu, in display order.
const FILTER_GROUPS = ['Classification', 'Ownership', 'Build & VCS', 'Jira', 'Distribution', 'Structure'] as const
type FilterGroup = (typeof FILTER_GROUPS)[number]

/** One filter dimension: where it is placed, whether it holds a value, and how to render / clear it. */
interface FilterDef {
  id: string
  label: string
  group: FilterGroup
  place: Searchable
  active: boolean
  /** Filter patch that clears this dimension. */
  cleared: Partial<ComponentFilter>
  /** The control. */
  control: ReactNode
  /** Id of a labellable control for `<Label htmlFor>`; omitted when the control names itself. */
  controlId?: string
  /** Main-placed classic pickers render bare — their placeholder ("All owners") is the label. */
  bare?: boolean
  /** The control as shown inside the "+ Filter" panel (multi-selects render their list inline). */
  editor: ReactNode
  /** Short current-value text for the "+ Filter" list, when the dimension holds a value. */
  summary?: string
}

/** An admin-promoted (Main-placed) extended filter, shown in the bar with its name in front. */
function LabelledFilter({ def }: { def: FilterDef }) {
  return (
    <div className="flex items-center gap-1.5" data-testid={`filter-${def.id}`}>
      {def.controlId ? (
        <Label htmlFor={def.controlId} className="whitespace-nowrap text-xs text-muted-foreground">
          {def.label}
        </Label>
      ) : (
        <span aria-hidden className="whitespace-nowrap text-xs text-muted-foreground">
          {def.label}
        </span>
      )}
      {def.control}
    </div>
  )
}

type PanelTextKey = 'vcsPath' | 'productionBranch'

function withoutKey<T extends object>(o: T, key: keyof T): T {
  const next = { ...o }
  delete next[key]
  return next
}

/**
 * Text edits made in the "+ Filter" panel. The panel unmounts its editors on close, so the draft
 * and its debounce live here instead: a value typed just before closing still commits. Leaving
 * the page cancels them, so a late commit never writes list filters into another route's URL;
 * a value cleared from outside (chip) drops its stale draft. Clear all remounts the filters
 * (ComponentListPage), which cancels every pending edit, including one for a value never set.
 */
function usePanelTextDrafts(filter: ComponentFilter, onFilterChange: (f: ComponentFilter) => void) {
  const [drafts, setDrafts] = useState<Partial<Record<PanelTextKey, string>>>({})
  const timers = useRef<Partial<Record<PanelTextKey, ReturnType<typeof setTimeout>>>>({})
  const committed = useRef<Partial<Record<PanelTextKey, string | undefined>>>({
    vcsPath: filter.vcsPath,
    productionBranch: filter.productionBranch,
  })
  const latest = useRef({ filter, onFilterChange })
  useEffect(() => {
    latest.current = { filter, onFilterChange }
  })
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const t of Object.values(pending)) clearTimeout(t)
    }
  }, [])

  const { vcsPath, productionBranch } = filter
  useEffect(() => {
    for (const [key, value] of [['vcsPath', vcsPath], ['productionBranch', productionBranch]] as const) {
      if (value === committed.current[key]) continue
      committed.current[key] = value
      clearTimeout(timers.current[key])
      delete timers.current[key]
      setDrafts((d) => withoutKey(d, key))
    }
  }, [vcsPath, productionBranch])

  const edit = (key: PanelTextKey, text: string) => {
    setDrafts((d) => ({ ...d, [key]: text }))
    clearTimeout(timers.current[key])
    timers.current[key] = setTimeout(() => {
      delete timers.current[key]
      setDrafts((d) => withoutKey(d, key))
      committed.current[key] = text || undefined
      latest.current.onFilterChange({ ...latest.current.filter, [key]: text || undefined })
    }, 300)
  }

  return { value: (key: PanelTextKey) => drafts[key] ?? filter[key] ?? '', edit }
}

export function ComponentFilters({
  filter,
  onFilterChange,
  problemsOnly = false,
  problemsCount,
  canFilterProblems = false,
  onProblemsOnlyChange,
}: ComponentFiltersProps) {
  const [searchValue, setSearchValue] = useState(filter.search ?? '')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The key/name commit merges into the filter as it is when the timer fires, not when typed.
  const latest = useRef({ filter, onFilterChange })
  useEffect(() => {
    latest.current = { filter, onFilterChange }
  })
  // Sync external filter.search into local state when it changes from outside
  useEffect(() => {
    setSearchValue(filter.search ?? '')
  }, [filter.search])

  // Leaving the page cancels a pending key/name commit (it would land in the next route's URL).
  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    },
    [],
  )
  const panelText = usePanelTextDrafts(filter, onFilterChange)

  const handleSearchChange = (value: string) => {
    setSearchValue(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      latest.current.onFilterChange({ ...latest.current.filter, search: value || undefined })
    }, 300)
  }

  // Multi-value pickers share one shape: an empty selection clears the field.
  const setList = (key: keyof ComponentFilter) => (next: string[]) =>
    onFilterChange({ ...filter, [key]: next.length ? next : undefined })

  const { data: owners = [], isLoading: ownersLoading } = useOwners()
  const { options: buildSystemOptions, isLoading: buildSystemLoading } =
    useFieldOptions('buildSystem')
  const { entry: buildSystemEntry } = useFieldConfigEntry('buildSystem')
  const [systemActivated, setSystemActivated] = useState(false)
  const { options: systemOptions, isLoading: systemLoading } = useFieldOptions(
    'component.system',
    { enabled: systemActivated },
  )
  const { entry: systemEntry } = useFieldConfigEntry('component.system')
  const [labelsActivated, setLabelsActivated] = useState(false)
  const { data: labelOptions = [], isLoading: labelsLoading } = useLabels({
    enabled: labelsActivated,
  })
  // Multi-value extended-filter dropdowns (SYS-046). Each is gated behind first
  // open (lazy) so a CRS that hasn't shipped the /meta/* endpoint yet doesn't
  // log a page-mount 404 (Playwright's console-error listener trips on it).
  const [clientCodesActivated, setClientCodesActivated] = useState(false)
  const { data: clientCodeOptions = [], isLoading: clientCodesLoading } = useClientCodes({
    enabled: clientCodesActivated,
  })
  const [jiraProjectKeysActivated, setJiraProjectKeysActivated] = useState(false)
  const { data: jiraProjectKeyOptions = [], isLoading: jiraProjectKeysLoading } = useJiraProjectKeys({
    enabled: jiraProjectKeysActivated,
  })
  const [javaVersionsActivated, setJavaVersionsActivated] = useState(false)
  const { options: javaVersionOptions, isLoading: javaVersionsLoading } = useFieldOptions(
    'build.javaVersion',
    { enabled: javaVersionsActivated },
  )
  const [parentNamesActivated, setParentNamesActivated] = useState(false)
  const { data: parentComponentNameOptions = [], isLoading: parentNamesLoading } = useParentComponentNames({
    enabled: parentNamesActivated,
  })
  const [groupKeysActivated, setGroupKeysActivated] = useState(false)
  const { data: groupKeyOptions = [], isLoading: groupKeysLoading } = useGroupKeys({
    enabled: groupKeysActivated,
  })
  // The people pair is served by CRS since v3.0.16; against an older CRS the same
  // lazy gate + useMetaInUse 404→[] contract keeps the picker openable (and silent
  // in the console) rather than erroring.
  const [releaseManagersActivated, setReleaseManagersActivated] = useState(false)
  const { data: releaseManagerOptions = [], isLoading: releaseManagersLoading } = useReleaseManagers({
    enabled: releaseManagersActivated,
  })
  const [securityChampionsActivated, setSecurityChampionsActivated] = useState(false)
  const { data: securityChampionOptions = [], isLoading: securityChampionsLoading } = useSecurityChampions({
    enabled: securityChampionsActivated,
  })

  // Field-config entries for the extended filters — `searchabilityFor` resolves
  // the effective placement (Main / Extended / None) per field, falling back to
  // DEFAULT_SEARCHABILITY when no admin entry exists.
  const { entry: clientCodeEntry } = useFieldConfigEntry('component.clientCode')
  const { entry: solutionEntry } = useFieldConfigEntry('component.solution')
  const { entry: jiraProjectKeyEntry } = useFieldConfigEntry('jira.projectKey')
  const { entry: javaVersionEntry } = useFieldConfigEntry('build.javaVersion')
  const { entry: jiraTechnicalEntry } = useFieldConfigEntry('jira.technical')
  const { entry: vcsPathEntry } = useFieldConfigEntry('vcs.vcsPath')
  const { entry: productionBranchEntry } = useFieldConfigEntry('vcs.branch')
  const { entry: parentEntry } = useFieldConfigEntry('component.parentComponentName')
  const { entry: canBeParentEntry } = useFieldConfigEntry('component.canBeParent')
  const { entry: autoReleaseEntry } = useFieldConfigEntry('component.autoRelease')
  const { entry: generateVulnerabilityIssuesEntry } = useFieldConfigEntry('component.generateVulnerabilityIssues')
  const { entry: autoMergeEntry } = useFieldConfigEntry('component.autoMerge')
  // Opt-in fields: no filter while the field is hidden, loading, failed, or not named by field-config.
  const generateVisibility = useOptInFieldVisibility('component.generateVulnerabilityIssues')
  const autoMergeVisibility = useOptInFieldVisibility('component.autoMerge')
  const autoReleaseNoImpactVisibility = useOptInFieldVisibility('component.autoReleaseNoImpact')
  const { entry: autoReleaseNoImpactEntry } = useFieldConfigEntry('component.autoReleaseNoImpact')
  const { entry: groupKeyEntry } = useFieldConfigEntry('component.groupKey')
  const { entry: releaseManagerEntry } = useFieldConfigEntry('component.releaseManager')
  const { entry: securityChampionEntry } = useFieldConfigEntry('component.securityChampion')
  const { entry: distributionExplicitEntry } = useFieldConfigEntry('component.distributionExplicit')
  const { entry: distributionExternalEntry } = useFieldConfigEntry('component.distributionExternal')
  // The classic multi-select filters are placed by the SAME resolver, so an
  // admin's Searchable setting governs them too (not just system/buildSystem).
  const { entry: labelsFilterEntry } = useFieldConfigEntry('component.labels')
  const { entry: ownerFilterEntry } = useFieldConfigEntry('component.componentOwner')

  // A field's effective search placement; `'None'` hides the control entirely.
  const place = (path: string, entry: FieldConfigEntry): Searchable =>
    searchabilityFor(path, entry)
  // A field-config hidden field has no filter at all.
  const hiddenPlace = (visibility: FieldVisibility, p: Searchable): Searchable =>
    visibility === 'hidden' ? 'None' : p
  const systemPlace = place('component.system', systemEntry)
  const buildSystemPlace = place('buildSystem', buildSystemEntry)
  const labelsPlace = place('component.labels', labelsFilterEntry)
  const ownerPlace = place('component.componentOwner', ownerFilterEntry)

  const multi = (
    key: 'system' | 'buildSystem' | 'labels' | 'owner' | 'clientCode' | 'jiraProjectKey' | 'javaVersion' | 'parentComponentName' | 'groupKey' | 'releaseManager' | 'securityChampion',
    props: {
      options: string[]
      isLoading: boolean
      placeholder: string
      unitLabel: string
      onFirstOpen?: () => void
    },
    inline = false,
  ) => (
    <MultiSelectFilter
      key={key}
      id={inline ? undefined : `filter-${key}`}
      inline={inline}
      triggerClassName={BAR_PICKER_WIDTH}
      value={filter[key] ?? []}
      onChange={setList(key)}
      options={props.options}
      isLoading={props.isLoading}
      placeholder={props.placeholder}
      unitLabel={props.unitLabel}
      onOpenChange={
        props.onFirstOpen
          ? (open) => {
              if (open) props.onFirstOpen?.()
            }
          : undefined
      }
    />
  )

  const tri = (key: 'solution' | 'autoRelease' | 'generateVulnerabilityIssues' | 'autoMerge' | 'autoReleaseNoImpact' | 'jiraTechnical' | 'canBeParent' | 'distributionExplicit' | 'distributionExternal', label: string) => (
    <TriStateFilter label={label} value={filter[key]} onChange={(v) => onFilterChange({ ...filter, [key]: v })} />
  )

  const text = (key: PanelTextKey, label: string, placeholder: string) => (
    <TextFilter
      id={`filter-${key}`}
      label={label}
      placeholder={placeholder}
      value={filter[key] ?? ''}
      onCommit={(v) => onFilterChange({ ...filter, [key]: v || undefined })}
    />
  )

  const panelTextEditor = (key: PanelTextKey, label: string, placeholder: string) => (
    <Input
      id={`filter-${key}`}
      className="h-9 w-44"
      value={panelText.value(key)}
      placeholder={placeholder}
      aria-label={label}
      onChange={(e) => panelText.edit(key, e.target.value)}
    />
  )

  // Every filter dimension, placed by the admin field-config searchability (Main / Extended /
  // None — `searchabilityFor`). Main: always in the bar. Extended: edited in the "+ Filter"
  // panel, values shown as chips. None: never rendered.
  const defs: FilterDef[] = [
    {
      id: 'system', label: 'System', group: 'Classification', place: systemPlace,
      active: !!filter.system?.length, cleared: { system: undefined }, controlId: 'filter-system', bare: true,
      control: multi('system', { options: systemOptions, isLoading: systemLoading, placeholder: 'All systems', unitLabel: 'system', onFirstOpen: () => setSystemActivated(true) }),
      editor: multi('system', { options: systemOptions, isLoading: systemLoading, placeholder: 'All systems', unitLabel: 'system', onFirstOpen: () => setSystemActivated(true) }, true),
    },
    {
      id: 'buildSystem', label: 'Build system', group: 'Build & VCS', place: buildSystemPlace,
      active: !!filter.buildSystem?.length, cleared: { buildSystem: undefined }, controlId: 'filter-buildSystem', bare: true,
      control: multi('buildSystem', { options: buildSystemOptions, isLoading: buildSystemLoading, placeholder: 'All build systems', unitLabel: 'build system' }),
      editor: multi('buildSystem', { options: buildSystemOptions, isLoading: buildSystemLoading, placeholder: 'All build systems', unitLabel: 'build system' }, true),
    },
    {
      id: 'labels', label: 'Labels', group: 'Classification', place: labelsPlace,
      active: !!filter.labels?.length, cleared: { labels: undefined }, controlId: 'filter-labels', bare: true,
      control: multi('labels', { options: labelOptions, isLoading: labelsLoading, placeholder: 'All labels', unitLabel: 'label', onFirstOpen: () => setLabelsActivated(true) }),
      editor: multi('labels', { options: labelOptions, isLoading: labelsLoading, placeholder: 'All labels', unitLabel: 'label', onFirstOpen: () => setLabelsActivated(true) }, true),
    },
    {
      // The "My Components" shortcut lives in the preset bar; the owner picker is placed by the
      // owner field's searchability so an admin can still demote or hide it.
      id: 'owner', label: 'Owner', group: 'Ownership', place: ownerPlace,
      active: !!filter.owner?.length, cleared: { owner: undefined }, controlId: 'filter-owner', bare: true,
      control: multi('owner', { options: owners, isLoading: ownersLoading, placeholder: 'All owners', unitLabel: 'owner' }),
      editor: multi('owner', { options: owners, isLoading: ownersLoading, placeholder: 'All owners', unitLabel: 'owner' }, true),
    },
    {
      id: 'clientCode', label: 'Client code', group: 'Ownership', place: place('component.clientCode', clientCodeEntry),
      active: !!filter.clientCode?.length, cleared: { clientCode: undefined }, controlId: 'filter-clientCode',
      control: multi('clientCode', { options: clientCodeOptions, isLoading: clientCodesLoading, placeholder: 'All client codes', unitLabel: 'client code', onFirstOpen: () => setClientCodesActivated(true) }),
      editor: multi('clientCode', { options: clientCodeOptions, isLoading: clientCodesLoading, placeholder: 'All client codes', unitLabel: 'client code', onFirstOpen: () => setClientCodesActivated(true) }, true),
    },
    {
      id: 'groupKey', label: 'Group key', group: 'Ownership', place: place('component.groupKey', groupKeyEntry),
      active: !!filter.groupKey?.length, cleared: { groupKey: undefined }, controlId: 'filter-groupKey',
      control: multi('groupKey', { options: groupKeyOptions, isLoading: groupKeysLoading, placeholder: 'All groups', unitLabel: 'group', onFirstOpen: () => setGroupKeysActivated(true) }),
      editor: multi('groupKey', { options: groupKeyOptions, isLoading: groupKeysLoading, placeholder: 'All groups', unitLabel: 'group', onFirstOpen: () => setGroupKeysActivated(true) }, true),
    },
    {
      id: 'parentComponentName', label: 'Parent component', group: 'Structure', place: place('component.parentComponentName', parentEntry),
      active: !!filter.parentComponentName?.length, cleared: { parentComponentName: undefined }, controlId: 'filter-parentComponentName',
      control: multi('parentComponentName', { options: parentComponentNameOptions, isLoading: parentNamesLoading, placeholder: 'All parents', unitLabel: 'parent', onFirstOpen: () => setParentNamesActivated(true) }),
      editor: multi('parentComponentName', { options: parentComponentNameOptions, isLoading: parentNamesLoading, placeholder: 'All parents', unitLabel: 'parent', onFirstOpen: () => setParentNamesActivated(true) }, true),
    },
    {
      id: 'releaseManager', label: 'Release manager', group: 'Ownership', place: place('component.releaseManager', releaseManagerEntry),
      active: !!filter.releaseManager?.length, cleared: { releaseManager: undefined }, controlId: 'filter-releaseManager',
      control: multi('releaseManager', { options: releaseManagerOptions, isLoading: releaseManagersLoading, placeholder: 'All release managers', unitLabel: 'release manager', onFirstOpen: () => setReleaseManagersActivated(true) }),
      editor: multi('releaseManager', { options: releaseManagerOptions, isLoading: releaseManagersLoading, placeholder: 'All release managers', unitLabel: 'release manager', onFirstOpen: () => setReleaseManagersActivated(true) }, true),
    },
    {
      id: 'securityChampion', label: 'Security champion', group: 'Ownership', place: place('component.securityChampion', securityChampionEntry),
      active: !!filter.securityChampion?.length, cleared: { securityChampion: undefined }, controlId: 'filter-securityChampion',
      control: multi('securityChampion', { options: securityChampionOptions, isLoading: securityChampionsLoading, placeholder: 'All security champions', unitLabel: 'security champion', onFirstOpen: () => setSecurityChampionsActivated(true) }),
      editor: multi('securityChampion', { options: securityChampionOptions, isLoading: securityChampionsLoading, placeholder: 'All security champions', unitLabel: 'security champion', onFirstOpen: () => setSecurityChampionsActivated(true) }, true),
    },
    {
      id: 'canBeParent', label: 'Can be parent', group: 'Structure', place: place('component.canBeParent', canBeParentEntry),
      active: filter.canBeParent !== undefined, cleared: { canBeParent: undefined },
      control: tri('canBeParent', 'Can be parent'),
      editor: tri('canBeParent', 'Can be parent'),
    },
    {
      id: 'solution', label: 'Solution', group: 'Structure', place: place('component.solution', solutionEntry),
      active: filter.solution !== undefined, cleared: { solution: undefined },
      control: tri('solution', 'Solution'),
      editor: tri('solution', 'Solution'),
    },
    {
      id: 'autoRelease', label: 'Auto release', group: 'Structure', place: place('component.autoRelease', autoReleaseEntry),
      active: filter.autoRelease !== undefined, cleared: { autoRelease: undefined },
      control: tri('autoRelease', 'Auto release'),
      editor: tri('autoRelease', 'Auto release'),
    },
    {
      id: 'generateVulnerabilityIssues', label: 'Generate Vulnerability Issues', group: 'Structure', place: hiddenPlace(generateVisibility, place('component.generateVulnerabilityIssues', generateVulnerabilityIssuesEntry)),
      active: filter.generateVulnerabilityIssues !== undefined, cleared: { generateVulnerabilityIssues: undefined },
      control: tri('generateVulnerabilityIssues', 'Generate Vulnerability Issues'),
      editor: tri('generateVulnerabilityIssues', 'Generate Vulnerability Issues'),
    },
    {
      id: 'autoMerge', label: 'Automatic merge of no-impact fixes', group: 'Structure', place: hiddenPlace(autoMergeVisibility, place('component.autoMerge', autoMergeEntry)),
      active: filter.autoMerge !== undefined, cleared: { autoMerge: undefined },
      control: tri('autoMerge', 'Automatic merge of no-impact fixes'),
      editor: tri('autoMerge', 'Automatic merge of no-impact fixes'),
    },
    {
      id: 'autoReleaseNoImpact', label: 'Automatic release of no-impact fixes', group: 'Structure', place: hiddenPlace(autoReleaseNoImpactVisibility, place('component.autoReleaseNoImpact', autoReleaseNoImpactEntry)),
      active: filter.autoReleaseNoImpact !== undefined, cleared: { autoReleaseNoImpact: undefined },
      control: tri('autoReleaseNoImpact', 'Automatic release of no-impact fixes'),
      editor: tri('autoReleaseNoImpact', 'Automatic release of no-impact fixes'),
    },
    {
      id: 'javaVersion', label: 'Java version', group: 'Build & VCS', place: place('build.javaVersion', javaVersionEntry),
      active: !!filter.javaVersion?.length, cleared: { javaVersion: undefined }, controlId: 'filter-javaVersion',
      control: multi('javaVersion', { options: javaVersionOptions, isLoading: javaVersionsLoading, placeholder: 'All Java versions', unitLabel: 'Java version', onFirstOpen: () => setJavaVersionsActivated(true) }),
      editor: multi('javaVersion', { options: javaVersionOptions, isLoading: javaVersionsLoading, placeholder: 'All Java versions', unitLabel: 'Java version', onFirstOpen: () => setJavaVersionsActivated(true) }, true),
    },
    {
      id: 'vcsPath', label: 'VCS path', group: 'Build & VCS', place: place('vcs.vcsPath', vcsPathEntry),
      active: !!filter.vcsPath, cleared: { vcsPath: undefined }, controlId: 'filter-vcsPath',
      control: text('vcsPath', 'VCS path', 'contains…'),
      editor: panelTextEditor('vcsPath', 'VCS path', 'contains…'),
    },
    {
      id: 'productionBranch', label: 'Production branch', group: 'Build & VCS', place: place('vcs.branch', productionBranchEntry),
      active: !!filter.productionBranch, cleared: { productionBranch: undefined }, controlId: 'filter-productionBranch',
      control: text('productionBranch', 'Production branch', 'contains…'),
      editor: panelTextEditor('productionBranch', 'Production branch', 'contains…'),
    },
    {
      id: 'jiraProjectKey', label: 'Jira project key', group: 'Jira', place: place('jira.projectKey', jiraProjectKeyEntry),
      active: !!filter.jiraProjectKey?.length, cleared: { jiraProjectKey: undefined }, controlId: 'filter-jiraProjectKey',
      control: multi('jiraProjectKey', { options: jiraProjectKeyOptions, isLoading: jiraProjectKeysLoading, placeholder: 'All Jira keys', unitLabel: 'Jira key', onFirstOpen: () => setJiraProjectKeysActivated(true) }),
      editor: multi('jiraProjectKey', { options: jiraProjectKeyOptions, isLoading: jiraProjectKeysLoading, placeholder: 'All Jira keys', unitLabel: 'Jira key', onFirstOpen: () => setJiraProjectKeysActivated(true) }, true),
    },
    {
      id: 'jiraTechnical', label: 'Jira technical', group: 'Jira', place: place('jira.technical', jiraTechnicalEntry),
      active: filter.jiraTechnical !== undefined, cleared: { jiraTechnical: undefined },
      control: tri('jiraTechnical', 'Jira technical'),
      editor: tri('jiraTechnical', 'Jira technical'),
    },
    {
      id: 'distributionExplicit', label: 'Distribution explicit', group: 'Distribution', place: place('component.distributionExplicit', distributionExplicitEntry),
      active: filter.distributionExplicit !== undefined, cleared: { distributionExplicit: undefined },
      control: tri('distributionExplicit', 'Distribution explicit'),
      editor: tri('distributionExplicit', 'Distribution explicit'),
    },
    {
      id: 'distributionExternal', label: 'Distribution external', group: 'Distribution', place: place('component.distributionExternal', distributionExternalEntry),
      active: filter.distributionExternal !== undefined, cleared: { distributionExternal: undefined },
      control: tri('distributionExternal', 'Distribution external'),
      editor: tri('distributionExternal', 'Distribution external'),
    },
  ]

  // Current-value text for the "+ Filter" list.
  for (const d of defs) {
    if (!d.active) continue
    d.summary = filterSummary(filter[d.id as keyof ComponentFilter])
  }

  const mainDefs = defs.filter((d) => d.place === 'Main')
  const extendedDefs = defs.filter((d) => d.place === 'Extended')

  // In "Only with problems" mode the displayed list is driven by the Portal
  // validation report, not a CRS query — so the CRS filter controls have no
  // effect. Visually disable (dim + non-interactive) the whole CRS filter group
  // while the toggle is on, so the inert controls don't read as "active".
  const crsFiltersDisabled = problemsOnly
  const disabledGroupClass = crsFiltersDisabled ? 'opacity-50 pointer-events-none' : undefined

  return (
    <div className="space-y-2">
      <FilterBar>
        {/* One row, however many filters are on: key/name, the Main-placed pickers, then
            "+ Filter" for the Extended dimensions. Every value shows as a removable chip below
            (ActiveFilterChips), so extended values never add controls to the bar. Dimmed + inert in problems-only mode
            (the "With problems" preset): problems are Portal-computed, so the CRS filters
            have no effect while it is on. */}
        <div
          data-testid="crs-filter-controls"
          className={cn('flex flex-1 flex-wrap items-center gap-2', disabledGroupClass)}
          // Belt-and-braces alongside pointer-events-none: `inert` (React 19)
          // removes the group from the tab order + pointer/AT interaction when
          // disabled, and aria-disabled marks it for assistive tech.
          aria-disabled={crsFiltersDisabled || undefined}
          inert={crsFiltersDisabled}
        >
          <div className="relative flex-1 min-w-[12rem] max-w-[16rem]">
            <Funnel className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Filter by key or name…"
              value={searchValue}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-9"
            />
          </div>

          <StatusFilter filter={filter} onChange={onFilterChange} />
          <MineFilter filter={filter} onChange={onFilterChange} />

          {mainDefs.map((d) =>
            d.bare ? <div key={d.id}>{d.control}</div> : <LabelledFilter key={d.id} def={d} />,
          )}

          {extendedDefs.length > 0 && (
            <AddFilterMenu items={extendedDefs} groups={FILTER_GROUPS} activeCount={extendedDefs.filter((d) => d.active).length} />
          )}
        </div>

        {/* Admin-only: outside the CRS group so it stays clickable while that group is inert. */}
        {canFilterProblems && onProblemsOnlyChange && (
          <Button
            variant={problemsOnly ? 'secondary' : 'outline'}
            size="sm"
            className="h-9"
            aria-pressed={problemsOnly}
            onClick={() => onProblemsOnlyChange(!problemsOnly)}
          >
            With problems
          </Button>
        )}

        {/* Hint that CRS filters are inert while "With problems" is on. */}
        {crsFiltersDisabled && (
          <span className="text-xs text-muted-foreground">
            {typeof problemsCount === 'number' && (
              <>
                {problemsCount} component{problemsCount === 1 ? '' : 's'} with validation problems.{' '}
              </>
            )}
            Component filters don’t apply while “With problems” is on.
          </span>
        )}
      </FilterBar>
    </div>
  )
}
