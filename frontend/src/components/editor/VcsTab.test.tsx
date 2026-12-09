import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { VcsTab } from './VcsTab'
import { useVcsSection } from './useVcsSection'
import { NOT_IN_LIST_SUFFIX } from './ExternalRegistrySelect'
import { TooltipProvider } from '../ui/tooltip'
import { fieldDescriptions } from '../../lib/fieldDescriptions'
import { PERMISSIONS, type User } from '../../lib/auth'
import type { ComponentDetail, ComponentConfiguration, FieldOverride } from '../../lib/types'

// Per-range VCS overrides ride the shared page-level draft. Mock it so tests can
// seed effective overrides and spy on queued deletes without a provider.
let mockEffective: FieldOverride[] = []
const mockQueueDelete = vi.fn()
vi.mock('./overridesDraft', () => ({
  useOverridesDraft: () => ({
    serverOverrides: mockEffective,
    effectiveOverrides: mockEffective,
    isLoading: false,
    isDirty: false,
    queueCreate: vi.fn(),
    queueUpdate: vi.fn(),
    queueDelete: mockQueueDelete,
    reset: vi.fn(),
  }),
}))

// Stub the modal — its internals are covered by OverrideRowEditor.test.tsx.
// Capture the props VcsTab opens it with so we can assert the wiring.
type CapturedEditorProps = { open: boolean; mode: string; presetAttribute?: string; override?: FieldOverride; collapseMemberIds?: string[]; vcsEntryErrors?: Record<string, string> }
let lastEditorProps: CapturedEditorProps | null = null
vi.mock('./OverrideRowEditor', () => ({
  OverrideRowEditor: (props: CapturedEditorProps) => {
    lastEditorProps = props
    return props.open ? <div data-testid="override-row-editor" /> : null
  },
}))

function makeBaseRow(overrides: Partial<ComponentConfiguration> = {}): ComponentConfiguration {
  return {
    id: 'cfg-1', versionRange: '(,0),[0,)', rowType: 'BASE', overriddenAttribute: null,
    isSyntheticBase: false, build: { buildSystem: 'WHISKEY' }, escrow: null, jira: null,
    vcsEntries: [
      { id: 'vcs-1', sortOrder: 0, name: 'main', vcsPath: 'ssh://git@example.com/repo.git', repositoryType: 'GIT', tag: 'v$version', branch: 'master', hotfixBranch: null },
    ],
    mavenArtifacts: [], fileUrlArtifacts: [], dockerImages: [], packages: [], requiredTools: [],
    ...overrides,
  }
}

function makeComponent(overrides: Partial<ComponentDetail> = {}, baseRow?: ComponentConfiguration): ComponentDetail {
  return {
    id: 'c-1', name: 'my-component', displayName: 'My Component', componentOwner: 'alice',
    productType: null, systems: [], clientCode: null, solution: false, parentComponentName: null,
    archived: false, version: 5, createdAt: null, updatedAt: null, labels: [], docs: [], artifactIds: [],
    securityGroups: [], teamcityProjects: [], configurations: [baseRow ?? makeBaseRow()],
    ...overrides,
  }
}

const adminUser: User = {
  username: 'admin', groups: [],
  roles: [{ name: 'ADMIN', permissions: [PERMISSIONS.EDIT_ANY_COMPONENT] }],
}
const regularUser: User = {
  username: 'bob', groups: [],
  roles: [{ name: 'USER', permissions: [PERMISSIONS.ACCESS_COMPONENTS] }],
}
const adminOnlyConfig = { component: { vcsExternalRegistry: { editable: 'adminOnly' } } }

const mockUseAdminFieldConfig = vi.fn()
vi.mock('../../hooks/useAdminConfig', () => ({
  useFieldConfig: () => mockUseAdminFieldConfig(),
}))
vi.mock('../../hooks/useCurrentUser', () => ({ useCurrentUser: vi.fn() }))
vi.mock('../../hooks/useFieldOptions', () => ({ useFieldOptions: vi.fn() }))
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useFieldOptions } from '../../hooks/useFieldOptions'
const mockUseCurrentUser = vi.mocked(useCurrentUser)
const mockUseFieldOptions = vi.mocked(useFieldOptions)

beforeEach(() => {
  vi.clearAllMocks()
  mockEffective = []
  lastEditorProps = null
  mockUseAdminFieldConfig.mockReturnValue({ data: undefined, isLoading: false, isError: false })
  mockUseCurrentUser.mockReturnValue({ data: adminUser } as unknown as ReturnType<typeof useCurrentUser>)
  mockUseFieldOptions.mockReturnValue({ options: [], isLoading: false })
})

const captured: { section?: ReturnType<typeof useVcsSection> } = {}
function Harness({ component, canEdit = true }: { component: ComponentDetail; canEdit?: boolean }) {
  const section = useVcsSection(component)
  captured.section = section
  return (
    <TooltipProvider>
      <VcsTab section={section} canEdit={canEdit} />
    </TooltipProvider>
  )
}
function renderTab(component: ComponentDetail, canEdit = true) {
  captured.section = undefined
  return render(<Harness component={component} canEdit={canEdit} />)
}

describe('VcsTab — slice (combined save)', () => {
  it('carries the external registry, and the entries only once they change', () => {
    renderTab(makeComponent({ vcsExternalRegistry: 'reg' }))
    expect(captured.section!.slice.request.vcsExternalRegistry).toBe('reg')
    expect(captured.section!.slice.request.baseConfiguration).toBeUndefined()
    act(() => captured.section!.updateEntry(0, 'branch', 'develop'))
    expect(captured.section!.slice.request.baseConfiguration?.vcsEntries?.[0]?.vcsPath).toBe('ssh://git@example.com/repo.git')
  })
})

describe('VcsTab — External Registry Whiskey-only visibility', () => {
  it('renders the External Registry field for a Whiskey component', () => {
    renderTab(makeComponent())
    expect(document.querySelector('[data-field-path="vcs.externalRegistry"]')).not.toBeNull()
  })

  it('hides the External Registry field for a non-Whiskey component', () => {
    renderTab(makeComponent({}, makeBaseRow({ build: { buildSystem: 'MAVEN' } })))
    expect(document.querySelector('[data-field-path="vcs.externalRegistry"]')).toBeNull()
  })
})

describe('VcsTab — External Registry dropdown', () => {
  it('renders a dropdown fed by field-config options', () => {
    mockUseFieldOptions.mockReturnValue({ options: ['reg-a', 'reg-b'], isLoading: false })
    renderTab(makeComponent({ vcsExternalRegistry: 'reg-a' }))
    expect(screen.getByRole('combobox')).toHaveTextContent('reg-a')
  })

  it('shows a stored value absent from the list, tagged not-in-list', () => {
    mockUseFieldOptions.mockReturnValue({ options: ['reg-a'], isLoading: false })
    renderTab(makeComponent({ vcsExternalRegistry: 'legacy-reg' }))
    const trigger = screen.getByRole('combobox')
    expect(trigger).toHaveTextContent('legacy-reg')
    expect(trigger).toHaveTextContent(NOT_IN_LIST_SUFFIX)
  })

  it('renders read-only (no dropdown) when no options are configured', () => {
    mockUseFieldOptions.mockReturnValue({ options: [], isLoading: false })
    renderTab(makeComponent({ vcsExternalRegistry: 'reg-x' }))
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByDisplayValue('reg-x')).toBeDefined()
  })
})

describe('VcsTab — External Registry admin gate', () => {
  it('shows an "admin only" pill and disables the dropdown for a non-admin', () => {
    mockUseAdminFieldConfig.mockReturnValue({ data: adminOnlyConfig, isLoading: false, isError: false })
    mockUseCurrentUser.mockReturnValue({ data: regularUser } as unknown as ReturnType<typeof useCurrentUser>)
    mockUseFieldOptions.mockReturnValue({ options: ['reg-a'], isLoading: false })
    renderTab(makeComponent({ vcsExternalRegistry: 'reg-a' }))
    expect(screen.getByText(/admin only/i)).toBeDefined()
    expect(screen.getByRole('combobox')).toBeDisabled()
  })

  it('no pill and an enabled dropdown for an admin', () => {
    mockUseAdminFieldConfig.mockReturnValue({ data: adminOnlyConfig, isLoading: false, isError: false })
    mockUseCurrentUser.mockReturnValue({ data: adminUser } as unknown as ReturnType<typeof useCurrentUser>)
    mockUseFieldOptions.mockReturnValue({ options: ['reg-a'], isLoading: false })
    renderTab(makeComponent({ vcsExternalRegistry: 'reg-a' }))
    expect(screen.queryByText(/admin only/i)).toBeNull()
    expect(screen.getByRole('combobox')).not.toBeDisabled()
  })

  it('honors canEdit — the dropdown is disabled in a read-only page even for an admin', () => {
    mockUseFieldOptions.mockReturnValue({ options: ['reg-a'], isLoading: false })
    renderTab(makeComponent({ vcsExternalRegistry: 'reg-a' }), false)
    expect(screen.getByRole('combobox')).toBeDisabled()
  })
})

describe('VcsTab — field-config label overrides', () => {
  it('renders the config label override instead of the hardcoded label', () => {
    mockUseAdminFieldConfig.mockReturnValue({
      data: { vcs: { externalRegistry: { label: 'Example Label' } } },
      isLoading: false, isError: false,
    })
    renderTab(makeComponent())
    expect(screen.getByText('Example Label')).toBeDefined()
    expect(screen.queryByText('External Registry')).toBeNull()
  })
})

describe('VcsTab field descriptions (FieldInfo)', () => {
  const EXPECTED_PATHS = [
    'vcs.externalRegistry', 'vcs.entries', 'vcs.name', 'vcs.vcsPath',
    'vcs.repositoryType', 'vcs.branch', 'vcs.tag', 'vcs.hotfixBranch',
  ]

  it('renders exactly one info icon per described field (one entry row)', () => {
    renderTab(makeComponent())
    for (const path of EXPECTED_PATHS) {
      expect(document.querySelectorAll(`[data-field-path="${path}"]`), `info icon for ${path}`).toHaveLength(1)
    }
  })

  it('repeats the per-entry icons for every entry row', () => {
    renderTab(makeComponent({}, makeBaseRow({
      vcsEntries: [
        { id: 'vcs-1', sortOrder: 0, name: 'a', vcsPath: 'ssh://one', repositoryType: 'GIT', tag: null, branch: null, hotfixBranch: null },
        { id: 'vcs-2', sortOrder: 1, name: 'b', vcsPath: 'ssh://two', repositoryType: 'GIT', tag: null, branch: null, hotfixBranch: null },
      ],
    })))
    expect(document.querySelectorAll('[data-field-path="vcs.vcsPath"]')).toHaveLength(2)
    expect(document.querySelectorAll('[data-field-path="vcs.entries"]')).toHaveLength(1)
  })

  it('opens the registry description for VCS Path on focus', async () => {
    renderTab(makeComponent())
    const trigger = document.querySelector('[data-field-path="vcs.vcsPath"]') as HTMLElement
    act(() => trigger.focus())
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent(fieldDescriptions['vcs.vcsPath']!)
  })
})

describe('VcsTab — per-range overrides', () => {
  const vcsMarker = (id: string, range: string, tag: string): FieldOverride => ({
    id,
    overriddenAttribute: 'vcs.settings',
    versionRange: range,
    rowType: 'MARKER',
    value: null,
    markerChildren: {
      vcsEntries: [
        { name: 'main', vcsPath: 'ssh://git@example.com/repo.git', branch: 'master', tag, hotfixBranch: null, repositoryType: 'GIT' },
      ],
    },
    createdAt: null,
    updatedAt: null,
  })

  // Two contiguous overrides with the SAME (empty) entry list — coalesce into
  // one row spanning [1.0,1.2.474) (`)` meets `[` at the join).
  const vcsEmpty = (range: string, id: string): FieldOverride => ({
    id, overriddenAttribute: 'vcs.settings', versionRange: range, rowType: 'MARKER',
    value: null, markerChildren: { vcsEntries: [] }, createdAt: null, updatedAt: null,
  })
  const contiguousPair = () => [vcsEmpty('[1.0,1.2.471)', 'a'), vcsEmpty('[1.2.471,1.2.474)', 'b')]

  it('lists a per-range VCS override with its tag summary', () => {
    mockEffective = [vcsMarker('o1', '[1.0.49]', 'escrow_tag_1.0.49')]
    renderTab(makeComponent())
    const rows = screen.getAllByTestId('vcs-per-range-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('[1.0.49]')
    expect(rows[0]).toHaveTextContent('escrow_tag_1.0.49')
  })

  it('shows a per-range count badge', () => {
    mockEffective = [vcsMarker('o1', '[1.0.49]', 't')]
    renderTab(makeComponent())
    expect(screen.getByText('1 per-range')).toBeDefined()
  })

  it('summarizes a path-only override by its vcsPath, not "Not specified"', () => {
    mockEffective = [
      {
        id: 'p1', overriddenAttribute: 'vcs.settings', versionRange: '[2.0.0]', rowType: 'MARKER',
        value: null,
        markerChildren: { vcsEntries: [{ name: null, vcsPath: 'ssh://git@example.com/moved.git', branch: null, tag: null, hotfixBranch: null, repositoryType: 'GIT' }] },
        createdAt: null, updatedAt: null,
      },
    ]
    renderTab(makeComponent())
    const row = screen.getByTestId('vcs-per-range-row')
    expect(row).toHaveTextContent('ssh://git@example.com/moved.git')
    expect(row).not.toHaveTextContent('Not specified')
  })

  it('ignores overrides on other attributes', () => {
    mockEffective = [
      { id: 'x', overriddenAttribute: 'build.javaVersion', versionRange: '[1.0,2.0)', rowType: 'SCALAR_OVERRIDE', value: '17', markerChildren: null, createdAt: null, updatedAt: null },
    ]
    renderTab(makeComponent())
    expect(screen.queryAllByTestId('vcs-per-range-row')).toHaveLength(0)
  })

  it('opening Add passes the vcs.settings preset in create mode (no override)', () => {
    renderTab(makeComponent())
    fireEvent.click(screen.getByRole('button', { name: /add override/i }))
    expect(screen.getByTestId('override-row-editor')).toBeDefined()
    expect(lastEditorProps).toMatchObject({ open: true, mode: 'create', presetAttribute: 'vcs.settings' })
    expect(lastEditorProps!.override).toBeUndefined()
  })

  it('editing a single-member override passes that override with no collapse', () => {
    mockEffective = [vcsMarker('o1', '[1.0.49]', 't')]
    renderTab(makeComponent())
    fireEvent.click(screen.getByRole('button', { name: /edit override/i }))
    expect(lastEditorProps).toMatchObject({ open: true, mode: 'edit' })
    expect(lastEditorProps!.override?.id).toBe('o1')
    expect(lastEditorProps!.collapseMemberIds).toBeUndefined()
  })

  it('editing a coalesced group opens the merged range and passes the extra member ids to collapse', () => {
    mockEffective = contiguousPair()
    renderTab(makeComponent())
    fireEvent.click(screen.getByRole('button', { name: /edit override \[1\.0,1\.2\.474\)/i }))
    expect(lastEditorProps).toMatchObject({ open: true, mode: 'edit' })
    expect(lastEditorProps!.override?.id).toBe('a') // representative = lowest range
    expect(lastEditorProps!.override?.versionRange).toBe('[1.0,1.2.474)')
    expect(lastEditorProps!.collapseMemberIds).toEqual(['b'])
  })

  it('queues delete for a single-member override', () => {
    mockEffective = [vcsMarker('o1', '[1.0.49]', 't')]
    renderTab(makeComponent())
    fireEvent.click(screen.getByRole('button', { name: /delete override/i }))
    expect(mockQueueDelete).toHaveBeenCalledWith('o1')
    expect(mockQueueDelete).toHaveBeenCalledTimes(1)
  })

  it('deleting a coalesced group queues a delete for every member', () => {
    mockEffective = contiguousPair()
    renderTab(makeComponent())
    fireEvent.click(screen.getByRole('button', { name: /delete override \[1\.0,1\.2\.474\)/i }))
    expect(mockQueueDelete).toHaveBeenCalledWith('a')
    expect(mockQueueDelete).toHaveBeenCalledWith('b')
    expect(mockQueueDelete).toHaveBeenCalledTimes(2)
  })
})

describe('VcsTab — VCS host validation', () => {
  function renderWithGit(component: ComponentDetail, gitBaseUrl: string) {
    function H() {
      const section = useVcsSection(component)
      return (
        <TooltipProvider>
          <VcsTab section={section} canEdit gitBaseUrl={gitBaseUrl} />
        </TooltipProvider>
      )
    }
    return render(<H />)
  }

  it('flags a VCS path on a non-ecosystem host', () => {
    // makeComponent's entry points at example.com.
    renderWithGit(makeComponent(), 'https://bitbucket.example.com')
    expect(screen.getByText(/vcs host must be bitbucket\.example\.com/i)).toBeDefined()
  })

  it('shows no error when the VCS host matches the ecosystem Bitbucket', () => {
    const c = makeComponent({}, makeBaseRow({
      vcsEntries: [
        { id: 'v1', sortOrder: 0, name: 'main', vcsPath: 'ssh://git@bitbucket.example.com/r.git', repositoryType: 'GIT', tag: 't', branch: 'master', hotfixBranch: null },
      ],
    }))
    renderWithGit(c, 'https://bitbucket.example.com')
    expect(screen.queryByText(/vcs host must be/i)).toBeNull()
  })
})

describe('VcsTab — checkout layout fields (Source Path / Checkout Directory)', () => {
  const twoEntries = () => makeComponent({}, makeBaseRow({
    vcsEntries: [
      { id: 'vcs-1', sortOrder: 0, name: 'core', vcsPath: 'ssh://one', repositoryType: 'GIT', tag: null, branch: null, hotfixBranch: null, sourcePath: 'src', checkoutDirectory: null },
      { id: 'vcs-2', sortOrder: 1, name: 'feature', vcsPath: 'ssh://two', repositoryType: 'GIT', tag: null, branch: null, hotfixBranch: null, sourcePath: null, checkoutDirectory: 'feature' },
    ],
  }))
  const sentEntries = () => captured.section!.slice.request.baseConfiguration!.vcsEntries!

  it('prefills Source Path and Checkout Directory from the registry', () => {
    renderTab(twoEntries())
    expect(screen.getAllByLabelText('Source Path').map((i) => (i as HTMLInputElement).value)).toEqual(['src', ''])
    expect((screen.getAllByLabelText('Checkout Directory')[1] as HTMLInputElement).value).toBe('feature')
  })

  it('names each remove-entry button for assistive technology', () => {
    renderTab(twoEntries())
    expect(screen.getByRole('button', { name: 'Remove VCS Root 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove VCS Root 2' })).toBeInTheDocument()
  })

  it('sends the edited checkout layout on save', () => {
    renderTab(twoEntries())
    const sp = screen.getAllByLabelText('Source Path')
    fireEvent.change(sp[0]!, { target: { value: 'mapper' } })
    fireEvent.change(sp[1]!, { target: { value: 'data' } })
    expect(captured.section!.slice.isDirty).toBe(true)
    expect(sentEntries().map((e) => [e.sourcePath, e.checkoutDirectory])).toEqual([['mapper', null], ['data', 'feature']])
  })

  it('sends null for a cleared secondary Checkout Directory', () => {
    renderTab(twoEntries())
    fireEvent.change(screen.getAllByLabelText('Checkout Directory')[1]!, { target: { value: '  ' } })
    expect(sentEntries()[1]!.checkoutDirectory).toBeNull()
  })

  it('describes both fields; the Checkout Directory description names the combined location', () => {
    renderTab(twoEntries())
    expect(document.querySelectorAll('[data-field-path="vcs.sourcePath"]')).toHaveLength(2)
    expect(document.querySelectorAll('[data-field-path="vcs.checkoutDirectory"]').length).toBeGreaterThan(0)
    expect(fieldDescriptions['vcs.checkoutDirectory']).toContain('Checkout Directory / Source Path')
  })
})

describe('VcsTab — Checkout Directory on every entry', () => {
  const twoEntries = () => makeComponent({}, makeBaseRow({
    vcsEntries: [
      { id: 'vcs-1', sortOrder: 0, name: 'core', vcsPath: 'ssh://one', repositoryType: 'GIT', tag: null, branch: null, hotfixBranch: null },
      { id: 'vcs-2', sortOrder: 1, name: 'feature', vcsPath: 'ssh://two', repositoryType: 'GIT', tag: null, branch: null, hotfixBranch: null, checkoutDirectory: 'feature' },
    ],
  }))
  const sent = () => captured.section!.slice.request.baseConfiguration!.vcsEntries!.map((e) => [e.vcsPath, e.checkoutDirectory])

  it('lets the first entry\'s Checkout Directory be edited and sends it', () => {
    renderTab(twoEntries())
    const cd = screen.getAllByLabelText('Checkout Directory')
    for (const f of cd) expect(f).not.toHaveAttribute('readonly')
    expect(screen.queryByText(/checked out at the checkout root, so it has no Checkout Directory/i)).toBeNull()
    fireEvent.change(cd[0]!, { target: { value: 'core' } })
    fireEvent.change(cd[1]!, { target: { value: '' } })
    expect(sent()).toEqual([['ssh://one', 'core'], ['ssh://two', null]])
  })

  it('an entry that becomes first keeps its own Checkout Directory', () => {
    renderTab(twoEntries())
    act(() => captured.section!.removeEntry(0))
    expect((screen.getByLabelText('Checkout Directory') as HTMLInputElement).value).toBe('feature')
    expect(sent()).toEqual([['ssh://two', 'feature']])
  })
})

describe('VcsTab — Name is read-only', () => {
  it('shows Name read-only and sends the stored Name unchanged (none for a new entry)', () => {
    renderTab(makeComponent())
    expect(screen.getByDisplayValue('main')).toHaveAttribute('readonly')
    act(() => captured.section!.addEntry())
    fireEvent.change(screen.getAllByPlaceholderText('ssh://git@...')[1]!, { target: { value: 'ssh://two' } })
    expect(captured.section!.slice.request.baseConfiguration!.vcsEntries!.map((e) => e.name)).toEqual(['main', null])
  })
})

describe('VcsTab — checkout layout errors on a coalesced per-range group', () => {
  it('passes the editor an error that landed on a non-representative member', () => {
    const empty = (id: string, versionRange: string): FieldOverride => ({
      id, overriddenAttribute: 'vcs.settings', versionRange, rowType: 'MARKER',
      value: null, markerChildren: { vcsEntries: [] }, createdAt: null, updatedAt: null,
    })
    mockEffective = [empty('a', '[1.0,1.2.471)'), empty('b', '[1.2.471,1.2.474)')]
    renderTab(makeComponent())
    act(() => {
      captured.section!.applyServerErrors(
        new Map([['fieldOverrides[1].vcsEntries[1].checkoutDirectory', 'required on a secondary VCS entry']]),
        ['a', 'b'],
      )
    })
    fireEvent.click(screen.getByRole('button', { name: /edit override \[1\.0,1\.2\.474\)/i }))
    expect(lastEditorProps!.override?.id).toBe('a')
    expect(lastEditorProps!.vcsEntryErrors).toEqual({ '1.checkoutDirectory': 'required on a secondary VCS entry' })
  })
})

describe('VcsTab — Build Working Directory (base row)', () => {
  const withBwd = (buildWorkingDirectory: string | null) =>
    makeComponent({}, makeBaseRow({ buildWorkingDirectory } as Partial<ComponentConfiguration>))
  const base = () => captured.section!.slice.request.baseConfiguration!

  it('prefills the base value and sends an edit', () => {
    renderTab(withBwd('core'))
    const field = screen.getByLabelText('Build Working Directory') as HTMLInputElement
    expect(field.value).toBe('core')
    expect(captured.section!.slice.isDirty).toBe(false)
    fireEvent.change(field, { target: { value: ' core/mapper ' } })
    expect(captured.section!.slice.isDirty).toBe(true)
    expect(base().buildWorkingDirectory).toBe('core/mapper')
  })

  it('sends "" when cleared, so the registry clears the stored value', () => {
    renderTab(withBwd('core'))
    fireEvent.change(screen.getByLabelText('Build Working Directory'), { target: { value: '  ' } })
    expect(captured.section!.slice.isDirty).toBe(true)
    expect(base().buildWorkingDirectory).toBe('')
  })

  it('sends "" with an emptied entry list', () => {
    renderTab(withBwd('core'))
    act(() => captured.section!.removeEntry(0))
    expect(base().vcsEntries).toEqual([])
    expect(base().buildWorkingDirectory).toBe('')
    // The Review dialog shows the clear that the PATCH carries.
    expect(captured.section!.slice.diff).toContainEqual(
      expect.objectContaining({ label: 'VCS · Build Working Directory', oldValue: 'core', newValue: '—' }),
    )
  })
})

describe('VcsTab — Build Working Directory with no entries sent', () => {
  it('a value typed next to only path-less entries does not make the tab dirty, as none is sent', () => {
    renderTab(makeComponent({}, makeBaseRow({ vcsEntries: [] })))
    act(() => captured.section!.addEntry())
    fireEvent.change(screen.getByLabelText('Build Working Directory'), { target: { value: 'core' } })
    expect(captured.section!.slice.request.baseConfiguration).toBeUndefined()
    expect(captured.section!.slice.isDirty).toBe(false)
  })
})

describe('VcsTab — VCS Root wording', () => {
  it('calls the entries VCS Roots in the heading, card labels and buttons', () => {
    renderTab(makeComponent())
    expect(screen.getByRole('heading', { name: 'VCS Roots' })).toBeInTheDocument()
    expect(screen.getByText('VCS Root 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^add vcs root$/i })).toBeInTheDocument()
  })

  it('names the empty state in the same words', () => {
    renderTab(makeComponent({}, makeBaseRow({ vcsEntries: [] })))
    expect(screen.getByText('No VCS Roots. Click "Add VCS Root" to create one.')).toBeInTheDocument()
  })
})

describe('VcsTab — a GIT (or untyped) VCS root needs a tag', () => {
  it('shows "Tag is required" on a new root left without a tag, and not on the other row', () => {
    renderTab(makeComponent())
    fireEvent.click(screen.getByRole('button', { name: /add vcs root/i }))
    fireEvent.change(screen.getAllByPlaceholderText('ssh://git@...')[1]!, { target: { value: 'ssh://git@example.com/new.git' } })
    const error = screen.getByText('Tag is required')
    expect(error.closest('.rounded-md')).toContainElement(screen.getAllByPlaceholderText('ssh://git@...')[1]!)
    expect(screen.getAllByPlaceholderText('Tag pattern')[0]).not.toHaveAttribute('aria-invalid')
    expect(screen.getAllByPlaceholderText('Tag pattern')[1]).toHaveAttribute('aria-invalid', 'true')
  })

  it('treats a whitespace-only tag as missing', () => {
    renderTab(makeComponent())
    fireEvent.change(screen.getByPlaceholderText('Tag pattern'), { target: { value: '   ' } })
    expect(screen.getByText('Tag is required')).toBeInTheDocument()
  })

  it('shows no tag error for a non-GIT root without a tag', () => {
    renderTab(makeComponent({}, makeBaseRow({
      vcsEntries: [
        { id: 'v1', sortOrder: 0, name: 'main', vcsPath: 'ssh://git@example.com/r.git', repositoryType: 'SVN', tag: '', branch: 'master', hotfixBranch: null },
      ],
    })))
    expect(screen.queryByText('Tag is required')).toBeNull()
  })

  it('shows no tag error for a GIT root with a tag', () => {
    renderTab(makeComponent())
    expect(screen.queryByText('Tag is required')).toBeNull()
  })
})
