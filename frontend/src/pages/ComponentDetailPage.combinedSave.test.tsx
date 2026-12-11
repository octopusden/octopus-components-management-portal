import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ComponentDetailPage } from './ComponentDetailPage'
import type { User } from '@/lib/auth'
import type { ComponentDetail, FieldOverride } from '@/lib/types'

// Mock only data hooks + the heavy/non-section tabs. CRITICALLY: BuildTab,
// VcsTab, DistributionTab, JiraTab, EscrowTab stay REAL so their section hooks
// run and contribute slices to the ONE combined PATCH — that is what this suite
// exercises (the whole point of Phase 3b).
vi.mock('../hooks/useCurrentUser', () => ({ useCurrentUser: vi.fn() }))
// Supported-versions coverage lives on a separate PUT endpoint. Hoisted so each
// test can seed the GET data and capture the PUT (mutateAsync).
const svMock = vi.hoisted(() => ({
  data: undefined as { all: boolean; ranges: string[]; warnings: string[] } | undefined,
  mutateAsync: vi.fn(() => Promise.resolve(undefined as unknown)),
}))
vi.mock('../hooks/useComponent', () => ({
  useComponent: vi.fn(),
  useUpdateComponent: vi.fn(),
  useDeleteComponent: vi.fn(),
  // item D: the page wrapper seeds OverridesDraftProvider from this; no overrides here.
  useFieldOverrides: vi.fn(() => ({ data: [] })),
  useSupportedVersions: () => ({ data: svMock.data, isLoading: false }),
  useUpdateSupportedVersions: () => ({ mutateAsync: svMock.mutateAsync, isPending: false }),
}))
// Hoisted so tests can assert the toast title/description (e.g. the P2-1
// "Partly saved" surface). Reset in beforeEach.
const toastMock = vi.hoisted(() => vi.fn())
vi.mock('../hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
vi.mock('../components/AppFooter', () => ({ AppFooter: () => <footer>footer</footer> }))
vi.mock('../hooks/useInfo', () => ({
  usePortalLinks: () => ({ data: undefined }),
  usePortalConfig: () => ({ data: undefined }),
  useCrsInfo: vi.fn(),
  usePortalInfo: () => ({ data: undefined }),
  useOnboardingVideoStatus: () => ({ data: undefined }),
}))
// The always-rendered header labels editor calls useLabelsDictionary; mock it so
// the page test never fires a real api.get('/components/meta/labels/dictionary').
vi.mock('../hooks/useLabelsDictionary', () => ({
  useLabelsDictionary: () => ({ data: [], isLoading: false }),
}))
// Field-config: editable for everything (no network).
vi.mock('../hooks/useFieldConfig', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useFieldConfig')>()
  return {
    ...actual,
    useFieldConfigEntry: () => ({ entry: { visibility: 'editable', required: false }, isLoading: false, isError: false }),
    useFieldConfigOptions: () => ({ options: [], isLoading: false }),
  }
})
vi.mock('../hooks/useAdminConfig', () => ({
  useFieldConfig: () => ({ data: undefined, isLoading: false, isError: false }),
}))
// GeneralTab stubbed (heavy deps) but real export of GENERAL_TAB_FIELDS kept.
vi.mock('../components/editor/GeneralTab', async () => {
  const actual = await vi.importActual<typeof import('../components/editor/GeneralTab')>('../components/editor/GeneralTab')
  return {
    ...actual,
    GeneralTab: vi.fn(({ component, form }) => {
      // Mirrors the real GeneralTab: hydrates server→form ONLY while mounted
      // (the inactive tab is unmounted by Radix Tabs). This is exactly the P1-1
      // hazard — if you navigate A→B from a non-General tab, GeneralTab never
      // mounts for B, so any hydration that lived only here would miss B.
      useEffect(() => {
        form.setValue('system', component.system ?? '')
        form.setValue('displayName', component.displayName ?? '')
        form.setValue('name', component.name)
        form.setValue('componentOwner', component.componentOwner ?? '')
        form.setValue('parentComponentName', component.parentComponentName ?? '')
      }, [component, form])
      return (
        <div>
          <button
            data-testid="edit-display-name"
            onClick={() => form.setValue('displayName', 'New General Name', { shouldDirty: true })}
          >
            edit general
          </button>
          <span data-testid="form-name">{form.watch('name')}</span>
          <span data-testid="form-owner">{form.watch('componentOwner')}</span>
        </div>
      )
    }),
  }
})
vi.mock('../components/editor/MiscTab', async () => {
  const actual = await vi.importActual<typeof import('../components/editor/MiscTab')>('../components/editor/MiscTab')
  return { ...actual, MiscTab: () => <div data-testid="misc-tab" /> }
})
vi.mock('../components/editor/FieldOverrideInline', () => ({ FieldOverrideInline: () => null }))
vi.mock('../components/editor/FieldOverrides', () => ({ FieldOverrides: () => <div /> }))
vi.mock('../components/editor/ComponentHistoryTab', () => ({ ComponentHistoryTab: () => <div /> }))
vi.mock('../components/editor/ConfigurationsTab', () => ({ ConfigurationsTab: () => <div /> }))
vi.mock('../components/editor/AsCodeTab', () => ({ AsCodeTab: () => <div /> }))
vi.mock('../components/editor/WhoCanEditPanel', () => ({ WhoCanEditPanel: () => <div /> }))
vi.mock('../hooks/useValidationProblems', () => ({
  useValidationProblems: () => ({ byComponent: new Map(), isLoading: false }),
}))
// EnumSelect → plain input so Build/Escrow selects need no field-option network.
vi.mock('../components/ui/EnumSelect', () => ({
  EnumSelect: ({ value, onValueChange, id, placeholder }: { value: string; onValueChange: (v: string) => void; id?: string; placeholder?: string }) => (
    <input id={id} data-testid={id ? `enum-${id}` : 'enum'} value={value} placeholder={placeholder} onChange={(e) => onValueChange(e.target.value)} />
  ),
}))

import { useCurrentUser } from '../hooks/useCurrentUser'
import { useComponent, useUpdateComponent, useDeleteComponent, useFieldOverrides } from '../hooks/useComponent'
import { TooltipProvider } from '../components/ui/tooltip'
import { ApiError } from '../lib/api'

const baseComponent: ComponentDetail = {
  id: 'comp-1', name: 'my-component', displayName: 'My Component', componentOwner: 'alice',
  productType: null, systems: ['SYS1'], clientCode: null, archived: false, solution: false,
  parentComponentName: null, version: 9, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-02T00:00:00Z',
  labels: [], docs: [], artifactIds: [], securityGroups: [], teamcityProjects: [],
  canEdit: true,
  configurations: [
    {
      id: 'cfg-1', versionRange: '(,0),[0,)', rowType: 'BASE', overriddenAttribute: null, isSyntheticBase: false,
      build: { buildSystem: 'GRADLE', javaVersion: '17' }, escrow: null, jira: { projectKey: 'PROJ' },
      vcsEntries: [], mavenArtifacts: [], fileUrlArtifacts: [], dockerImages: [], packages: [], requiredTools: [],
    },
  ],
}

const idleMutation = {
  mutate: vi.fn(), mutateAsync: vi.fn(() => Promise.resolve()), reset: vi.fn(),
  isPending: false, isSuccess: false, isError: false, isIdle: true, data: undefined, error: null,
  status: 'idle' as const, variables: undefined, submittedAt: 0, failureCount: 0, failureReason: null,
  isPaused: false, context: undefined,
}

function makeUser(): User {
  return { username: 'u', roles: [{ name: 'R', permissions: ['ACCESS_COMPONENTS', 'CREATE_COMPONENTS'] }], groups: [] }
}

function renderPage(
  component: ComponentDetail,
  mutateAsync = vi.fn(() => Promise.resolve()),
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  vi.mocked(useCurrentUser).mockReturnValue({ data: makeUser(), isLoading: false, isError: false, error: null, refetch: vi.fn() } as unknown as ReturnType<typeof useCurrentUser>)
  vi.mocked(useComponent).mockReturnValue({ data: component, isLoading: false, error: null } as unknown as ReturnType<typeof useComponent>)
  vi.mocked(useUpdateComponent).mockReturnValue({ ...idleMutation, mutateAsync } as unknown as ReturnType<typeof useUpdateComponent>)
  vi.mocked(useDeleteComponent).mockReturnValue({ ...idleMutation } as unknown as ReturnType<typeof useDeleteComponent>)
  const router = createMemoryRouter(
    [
      { path: '/components', element: <div data-testid="list-page" /> },
      { path: '/components/:id', element: <ComponentDetailPage /> },
    ],
    { initialEntries: ['/components/comp-1'] },
  )
  const tree = (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  )
  const view = render(tree)
  // Simulate a refetch that brought `next` (the query cache and the hook's data).
  const refetchTo = (next: ComponentDetail) => {
    vi.mocked(useComponent).mockReturnValue({ data: next, isLoading: false, error: null } as unknown as ReturnType<typeof useComponent>)
    client.setQueryData(['component', 'comp-1'], next)
    view.rerender(tree)
  }
  return Object.assign(view, { client, refetchTo })
}

async function openTab(name: RegExp) {
  await userEvent.setup().click(screen.getByRole('tab', { name }))
}

beforeEach(() => {
  vi.clearAllMocks()
  // Default: no supported-versions coverage loaded (section stays clean and
  // contributes nothing) unless a test opts in.
  svMock.data = undefined
  svMock.mutateAsync.mockReset()
  svMock.mutateAsync.mockResolvedValue(undefined)
  toastMock.mockReset()
})

describe('ComponentDetailPage — combined PATCH (Phase 3b)', () => {
  it('fires ONE PATCH with a single version, merging General + Build slices', async () => {
    const mutateAsync = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, mutateAsync)

    // Edit General (display name) via the stub.
    fireEvent.click(screen.getByTestId('edit-display-name'))
    // Edit Build (java version) via the real BuildTab.
    await openTab(/^Build/)
    const java = screen.getByTestId('enum-build-javaVersion')
    fireEvent.change(java, { target: { value: '21' } })

    // Save changes → Review dialog → Confirm.
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    const confirm = await screen.findByRole('button', { name: /^confirm$/i })
    fireEvent.click(confirm)

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    const body = (mutateAsync.mock.calls[0] as unknown as [Record<string, unknown>])[0]
    // ONE version, from the page snapshot.
    expect(body.version).toBe(9)
    // General slice merged.
    expect(body.displayName).toBe('New General Name')
    // Build slice merged into baseConfiguration.build (java edit + preserved buildSystem).
    const bc = body.baseConfiguration as { build?: Record<string, unknown> }
    expect(bc.build?.javaVersion).toBe('21')
    expect(bc.build?.buildSystem).toBe('GRADLE')
  })

  it('does not clobber a Build edit when General is also edited (no reset-loop)', async () => {
    const mutateAsync = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, mutateAsync)

    // Edit Build first.
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    // Then edit General.
    await openTab(/^General/)
    fireEvent.click(screen.getByTestId('edit-display-name'))

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    const body = (mutateAsync.mock.calls[0] as unknown as [{ baseConfiguration?: { build?: Record<string, unknown> }; displayName?: string }])[0]
    // Both edits survived into the single body.
    expect(body.displayName).toBe('New General Name')
    expect(body.baseConfiguration?.build?.javaVersion).toBe('21')
  })

  it('survives section unmount: edit Build, switch to VCS and back, edit persists', async () => {
    // Radix Tabs unmount inactive TabsContent. Because the draft lives in
    // page-level section hooks (not in the tab components' own useState),
    // switching away and back must NOT lose the Build edit.
    renderPage(baseComponent)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    await openTab(/^VCS/)
    // Build content is now unmounted (its input is gone from the DOM).
    expect(screen.queryByTestId('enum-build-javaVersion')).toBeNull()
    await openTab(/^Build/)
    // On remount the input shows the still-held draft value, not the server '17'.
    expect((screen.getByTestId('enum-build-javaVersion') as HTMLInputElement).value).toBe('21')
    // And the dirty bar is still showing unsaved.
    expect(screen.getByText('Unsaved changes')).toBeDefined()
  })

  it('Build + Escrow both writing baseConfiguration.build merge (neither dropped)', async () => {
    // Build and Escrow are NOT disjoint subtrees — both contribute to
    // baseConfiguration.build (Build: buildSystem/versions; Escrow: buildTasks/
    // deprecated/…). The composer must DEEP-merge, not Object.assign whole
    // subtrees. Edit one field in each, assert the single PATCH carries BOTH.
    const mutateAsync = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, mutateAsync)

    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    await openTab(/^Escrow/)
    fireEvent.change(screen.getByPlaceholderText('clean install / assemble'), { target: { value: 'assemble' } })

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    const body = (mutateAsync.mock.calls[0] as unknown as [{ baseConfiguration?: { build?: Record<string, unknown> } }])[0]
    const build = body.baseConfiguration?.build
    // Build's edit + Escrow's edit + Build's preserved buildSystem all present.
    expect(build?.javaVersion).toBe('21') // Build slice
    expect(build?.buildTasks).toBe('assemble') // Escrow slice
    expect(build?.buildSystem).toBe('GRADLE') // Build slice (preserved)
  })

  it('Review dialog lists changed fields old → new', async () => {
    renderPage(baseComponent)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Java Version/)).toBeDefined()
    expect(within(dialog).getByText('17')).toBeDefined()
    expect(within(dialog).getByText('21')).toBeDefined()
  })

  // P1-3: required Build System guard must be wired into the page Save path.
  // Clearing the required Build System then Save must NOT open Review / fire a
  // PATCH; it must switch to Build and surface the inline required error.
  it('blocks Save + Review when the required Build System is cleared (P1-3)', async () => {
    const mutateAsync = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, mutateAsync)
    await openTab(/^Build/)
    // Clear the required Build System (also makes the section dirty → Save shown).
    fireEvent.change(screen.getByTestId('enum-build-buildSystem'), { target: { value: '' } })
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    // Review must NOT open and no PATCH fires.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mutateAsync).not.toHaveBeenCalled()
    // Stays on / switches to Build and surfaces the inline required error.
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Build/ })).toHaveAttribute('aria-current', 'page'))
    expect(screen.getByText(/Build System is required/i)).toBeDefined()
  })

  // P-1 ""-clear migration: a cleared build STRING scalar now persists via ''
  // (CRS-A) and is no longer annotated "(clearing not supported)". The no-op flag
  // survives only for the enum exceptions (buildSystem / escrow generation),
  // covered at the hook + ReviewChangesDialog level.
  it('Review dialog does NOT flag a cleared build string scalar as a no-op (CRS-A ""-clear)', async () => {
    renderPage(baseComponent)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('(clearing not supported)')).toBeNull()
  })

  it('Discard reverts a Build edit and clears the dirty bar', async () => {
    renderPage(baseComponent)
    await openTab(/^Build/)
    const java = screen.getByTestId('enum-build-javaVersion') as HTMLInputElement
    fireEvent.change(java, { target: { value: '21' } })
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())
    fireEvent.click(screen.getByRole('button', { name: /discard/i }))
    await waitFor(() => expect(screen.getByText('All changes saved')).toBeDefined())
    expect((screen.getByTestId('enum-build-javaVersion') as HTMLInputElement).value).toBe('17')
  })

  it('shows the dirty bar only after a real edit', async () => {
    renderPage(baseComponent)
    expect(screen.getByText('All changes saved')).toBeDefined()
    fireEvent.click(screen.getByTestId('edit-display-name'))
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())
  })

  it('renders the completeness % in the header subline', () => {
    renderPage(baseComponent)
    // name + displayName + owner + jira projectKey + buildSystem present (5/6) → 83%.
    expect(screen.getByText(/Profile 83% complete/)).toBeDefined()
  })

  it('subline shows Owner and Version', () => {
    renderPage(baseComponent)
    expect(screen.getByText(/Owner alice/)).toBeDefined()
    expect(screen.getByText(/Version 9/)).toBeDefined()
  })

  it('closes the review dialog on a 409 conflict (no re-confirm loop)', async () => {
    const mutateAsync = vi.fn(() =>
      Promise.reject(new ApiError(409, 'conflict', JSON.stringify({ errorCode: 'OPTIMISTIC_LOCK', errorMessage: 'stale' }))),
    )
    renderPage(baseComponent, mutateAsync)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    // After the 409, the Review dialog must be gone (the bar still shows dirty).
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Unsaved changes')).toBeDefined()
  })

  // P-2a: a UNIQUENESS_VIOLATION 409 whose save changed the Jira (projectKey,
  // versionPrefix) pair AND whose message is about that pair surfaces inline
  // under Project Key on the Jira tab (not a Review-dialog banner). Real JiraTab
  // so jiraSection.state drives the jiraPairChanged classification.
  it('routes a jira-pair uniqueness 409 to an inline Project Key error', async () => {
    const message = "uniqueness violation: jira project 'NEWKEY' with version prefix '' is already used by another-component"
    const mutateAsync = vi.fn(() =>
      Promise.reject(new ApiError(409, 'conflict', JSON.stringify({ errorCode: 'UNIQUENESS_VIOLATION', errorMessage: message }))),
    )
    renderPage(baseComponent, mutateAsync)
    await openTab(/^Jira/)
    const projectKey = screen.getByPlaceholderText('JIRA project key')
    fireEvent.change(projectKey, { target: { value: 'NEWKEY' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Jira/ })).toHaveAttribute('aria-current', 'page'))
    expect(screen.getByText(message)).toBeDefined()
    expect(projectKey).toHaveAttribute('aria-invalid', 'true')
  })

  // Codex #151 test-gap (b): a value-409 whose message is NOT about the jira pair
  // (e.g. a distribution GAV clash) must stay in the Review dialog even when the
  // save also changed the jira pair — no misroute to the inline Project Key error.
  it('keeps a non-jira uniqueness 409 in the Review dialog even if the jira pair changed', async () => {
    const message = 'uniqueness violation: distribution GAV org.acme:lib:zip is already used by another-component'
    const mutateAsync = vi.fn(() =>
      Promise.reject(new ApiError(409, 'conflict', JSON.stringify({ errorCode: 'UNIQUENESS_VIOLATION', errorMessage: message }))),
    )
    renderPage(baseComponent, mutateAsync)
    await openTab(/^Jira/)
    fireEvent.change(screen.getByPlaceholderText('JIRA project key'), { target: { value: 'NEWKEY' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    // Dialog STAYS open with the banner; no inline Project Key error.
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText(message)).toBeDefined())
    expect(screen.getByPlaceholderText('JIRA project key')).not.toHaveAttribute('aria-invalid', 'true')
  })

  it('a 400 on a section field switches to that section and closes the dialog', async () => {
    const mutateAsync = vi.fn(() =>
      Promise.reject(new ApiError(400, 'bad', JSON.stringify({ errorMessage: 'jiraProjectKey: invalid' }))),
    )
    renderPage(baseComponent, mutateAsync)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Switched to the Jira section (the offending field's owner).
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Jira/ })).toHaveAttribute('aria-current', 'page'))
  })

  // NOTE on acceptance #3 (a successful save re-seeds the snapshot AND clears
  // dirty — no phantom dirty): the post-save re-seed lives in the section
  // snapshot engine and is verified at the hook level in useBuildSection.test.ts
  // ("clears dirty when the saved component arrives matching the draft"). It
  // can't be driven here because the data router memoises the route element, so
  // re-rendering the page tree does not re-invoke ComponentDetailPage with the
  // updated useComponent mock (only navigation / react-query updates do). #1
  // (no clobber on a sibling query update) is likewise hook-tested.

  // Acceptance #2: Discard restores the unified snapshot across BOTH the RHF
  // General fields and a section hook (not just one section).
  it('Discard restores every section — General (RHF) and Build — to the server snapshot', async () => {
    renderPage(baseComponent)

    // Edit General (RHF displayName via the stub) and Build (section hook).
    fireEvent.click(screen.getByTestId('edit-display-name'))
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: /discard/i }))
    await waitFor(() => expect(screen.getByText('All changes saved')).toBeDefined())

    // Build reverted to the server value.
    expect((screen.getByTestId('enum-build-javaVersion') as HTMLInputElement).value).toBe('17')
    // And no dirty remains anywhere (General RHF reverted too — otherwise the bar
    // would still read "Unsaved changes").
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  // Acceptance #4: navigating to a DIFFERENT component id starts a FRESH draft —
  // no draft/dirty leakage from the previous component, even if the previous one
  // was dirty when we left.
  it('navigating to a different component id starts a fresh, clean draft (no leak)', async () => {
    // comp-2 has a different java version + display name so a leak is detectable.
    const compTwo: ComponentDetail = {
      ...baseComponent,
      id: 'comp-2',
      name: 'other-component',
      displayName: 'Other Component',
      version: 3,
      configurations: [
        {
          id: 'cfg-2', versionRange: '(,0),[0,)', rowType: 'BASE', overriddenAttribute: null, isSyntheticBase: false,
          build: { buildSystem: 'MAVEN', javaVersion: '11' }, escrow: null, jira: { projectKey: 'OTHER' },
          vcsEntries: [], mavenArtifacts: [], fileUrlArtifacts: [], dockerImages: [], packages: [], requiredTools: [],
        },
      ],
    }
    // useComponent resolves per-id so navigation swaps the data.
    vi.mocked(useComponent).mockImplementation(
      ((wanted: string) =>
        ({ data: wanted === 'comp-2' ? compTwo : baseComponent, isLoading: false, error: null }) as unknown) as typeof useComponent,
    )
    vi.mocked(useCurrentUser).mockReturnValue({ data: makeUser(), isLoading: false, isError: false, error: null, refetch: vi.fn() } as unknown as ReturnType<typeof useCurrentUser>)
    vi.mocked(useUpdateComponent).mockReturnValue({ ...idleMutation } as unknown as ReturnType<typeof useUpdateComponent>)
    vi.mocked(useDeleteComponent).mockReturnValue({ ...idleMutation } as unknown as ReturnType<typeof useDeleteComponent>)

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = createMemoryRouter(
      [
        { path: '/components', element: <div data-testid="list-page" /> },
        { path: '/components/:id', element: <ComponentDetailPage /> },
      ],
      { initialEntries: ['/components/comp-1'] },
    )
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>,
    )

    // Dirty comp-1's Build draft.
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '99' } })
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())

    // Navigate to comp-2. The UnsavedChangesGuard blocks (dirty) and shows the
    // confirm dialog; the user confirms "Leave without saving".
    void router.navigate('/components/comp-2')
    const leave = await screen.findByRole('button', { name: /leave without saving/i })
    fireEvent.click(leave)

    // comp-2 renders with ITS data, CLEAN — no leak of comp-1's '99'.
    await waitFor(() => expect(screen.getByText('other-component')).toBeDefined())
    await openTab(/^Build/)
    expect((screen.getByTestId('enum-build-javaVersion') as HTMLInputElement).value).toBe('11')
    expect(screen.getByText('All changes saved')).toBeDefined()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  // P1-1: the General/Misc RHF form must re-hydrate on component-id change even
  // when GeneralTab is UNMOUNTED at navigation time. Navigate A→B while sitting
  // on the Build tab (General never mounts for A's tail or B's head until we open
  // it) — General must show B's name/owner, the bar must be clean, and the
  // would-be PATCH must NOT carry A's name (no spurious rename B→A).
  it('re-hydrates the RHF form on id change when navigating from a non-General tab (P1-1)', async () => {
    const compTwo: ComponentDetail = {
      ...baseComponent,
      id: 'comp-2',
      name: 'other-component',
      displayName: 'Other Component',
      componentOwner: 'bob',
      version: 3,
      configurations: [
        {
          id: 'cfg-2', versionRange: '(,0),[0,)', rowType: 'BASE', overriddenAttribute: null, isSyntheticBase: false,
          build: { buildSystem: 'MAVEN', javaVersion: '11' }, escrow: null, jira: { projectKey: 'OTHER' },
          vcsEntries: [], mavenArtifacts: [], fileUrlArtifacts: [], dockerImages: [], packages: [], requiredTools: [],
        },
      ],
    }
    const patchSpy = vi.fn(() => Promise.resolve())
    vi.mocked(useComponent).mockImplementation(
      ((wanted: string) =>
        ({ data: wanted === 'comp-2' ? compTwo : baseComponent, isLoading: false, error: null }) as unknown) as typeof useComponent,
    )
    vi.mocked(useCurrentUser).mockReturnValue({ data: makeUser(), isLoading: false, isError: false, error: null, refetch: vi.fn() } as unknown as ReturnType<typeof useCurrentUser>)
    vi.mocked(useUpdateComponent).mockReturnValue({ ...idleMutation, mutateAsync: patchSpy } as unknown as ReturnType<typeof useUpdateComponent>)
    vi.mocked(useDeleteComponent).mockReturnValue({ ...idleMutation } as unknown as ReturnType<typeof useDeleteComponent>)

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = createMemoryRouter(
      [
        { path: '/components', element: <div data-testid="list-page" /> },
        { path: '/components/:id', element: <ComponentDetailPage /> },
      ],
      { initialEntries: ['/components/comp-1'] },
    )
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>,
    )

    // Move OFF General to Build so GeneralTab is unmounted, then navigate A→B.
    // (No edit — a clean navigation; the only risk is the page form keeping A's
    // identity fields because GeneralTab's mount-effect never ran for B.)
    await openTab(/^Build/)
    await router.navigate('/components/comp-2')
    await waitFor(() => expect(screen.getByText('other-component')).toBeDefined())

    // The bar must be clean — a stale A-name in the form would build a patch with
    // name:'my-component' against B and read dirty.
    expect(screen.getByText('All changes saved')).toBeDefined()
    expect(screen.queryByText('Unsaved changes')).toBeNull()

    // Open General: it must show B's identity, not A's leaked values.
    await openTab(/^General/)
    expect(screen.getByTestId('form-name').textContent).toBe('other-component')
    expect(screen.getByTestId('form-owner').textContent).toBe('bob')

    // And a save would NOT propose renaming B→A.
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    // Bar is clean, so Save is a no-op (review won't open / nothing to confirm).
    expect(screen.queryByRole('button', { name: /^confirm$/i })).toBeNull()
    expect(patchSpy).not.toHaveBeenCalled()
  })

  // Cutover blocker (tier B): a Supported Versions edit is NOT an immediate PUT —
  // it becomes a page-level draft that flows through the sticky Save bar → Review
  // diff → a separate PUT sequenced after the combined PATCH.
  it('routes a supported-versions edit through the Save bar → Review → separate PUT', async () => {
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    svMock.mutateAsync.mockResolvedValue({ all: false, ranges: ['[1.0,2.0)', '[2.0,)'], warnings: [] })
    const patch = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, patch)

    await openTab(/Supported Versions/)
    // Adding a range only stages the draft — no PUT yet.
    fireEvent.change(screen.getByLabelText('New supported version range'), { target: { value: '[2.0,)' } })
    fireEvent.click(screen.getByRole('button', { name: /add range/i }))
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())
    expect(svMock.mutateAsync).not.toHaveBeenCalled()

    // Save → Review lists the coverage change → Confirm.
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Supported Versions')).toBeDefined()
    fireEvent.click(within(dialog).getByRole('button', { name: /^confirm$/i }))

    // The PUT carries the desired declarative set; the PATCH never fires (no
    // PATCH-backed section was dirty).
    await waitFor(() => expect(svMock.mutateAsync).toHaveBeenCalledWith({ ranges: ['[1.0,2.0)', '[2.0,)'] }))
    expect(patch).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Discard reverts a supported-versions draft (nothing was PUT)', async () => {
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    renderPage(baseComponent)

    await openTab(/Supported Versions/)
    fireEvent.change(screen.getByLabelText('New supported version range'), { target: { value: '[2.0,)' } })
    fireEvent.click(screen.getByRole('button', { name: /add range/i }))
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: /discard/i }))
    await waitFor(() => expect(screen.getByText('All changes saved')).toBeDefined())
    // Draft reverted to the single server range; no PUT ever fired.
    const items = screen.getByLabelText('Supported version ranges').querySelectorAll('code')
    expect(Array.from(items).map((c) => c.textContent)).toEqual(['[1.0,2.0)'])
    expect(svMock.mutateAsync).not.toHaveBeenCalled()
  })

  it('sequences the supported-versions PUT AFTER the combined PATCH when both are dirty', async () => {
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    svMock.mutateAsync.mockResolvedValue({ all: true, ranges: [], warnings: [] })
    const order: string[] = []
    const patch = vi.fn(() => {
      order.push('patch')
      return Promise.resolve()
    })
    svMock.mutateAsync.mockImplementation(() => {
      order.push('put')
      return Promise.resolve({ all: true, ranges: [], warnings: [] })
    })
    renderPage(baseComponent, patch)

    // Dirty a PATCH-backed section (Build) …
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    // … and the supported-versions draft (explicit widen).
    await openTab(/Supported Versions/)
    fireEvent.click(screen.getByRole('button', { name: /set to all versions/i }))

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))

    await waitFor(() => expect(svMock.mutateAsync).toHaveBeenCalledWith({ all: true }))
    expect(patch).toHaveBeenCalledOnce()
    expect(order).toEqual(['patch', 'put'])
  })

  // Variant B: the Jira task key + comment typed in the Review dialog must reach
  // the supported-versions PUT on a coverage-only save (previously dropped — the
  // PUT had no field for them and the combined PATCH never fired).
  it('threads Review metadata (jira key + comment) into a supported-versions-only PUT (variant B)', async () => {
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    svMock.mutateAsync.mockResolvedValue({ all: false, ranges: ['[1.0,2.0)', '[2.0,)'], warnings: [] })
    const patch = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, patch)

    await openTab(/Supported Versions/)
    fireEvent.change(screen.getByLabelText('New supported version range'), { target: { value: '[2.0,)' } })
    fireEvent.click(screen.getByRole('button', { name: /add range/i }))

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    const dialog = await screen.findByRole('dialog')
    // The Review dialog shows the metadata inputs even for a coverage-only change.
    fireEvent.change(within(dialog).getByLabelText(/jira task key/i), { target: { value: 'ABC-123' } })
    fireEvent.change(within(dialog).getByLabelText(/comment/i), { target: { value: 'widen coverage' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^confirm$/i }))

    await waitFor(() =>
      expect(svMock.mutateAsync).toHaveBeenCalledWith({
        ranges: ['[1.0,2.0)', '[2.0,)'],
        jiraTaskKey: 'ABC-123',
        changeComment: 'widen coverage',
      }),
    )
    expect(patch).not.toHaveBeenCalled()
  })

  // P2-1: the supported-versions PUT fails AFTER a successful combined PATCH. The
  // part that persisted must be acknowledged (overrides reset, no misleading
  // generic "Save failed") and the failure surfaced distinctly as "Partly saved".
  it('surfaces a "Partly saved" toast when the SV PUT fails after a good PATCH (P2-1)', async () => {
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    svMock.mutateAsync.mockRejectedValue(new Error('coverage service unavailable'))
    const patch = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, patch)

    // Dirty a PATCH-backed section (Build) …
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    // … and the supported-versions draft (explicit widen).
    await openTab(/Supported Versions/)
    fireEvent.click(screen.getByRole('button', { name: /set to all versions/i }))

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))

    // PATCH persisted; the SV PUT then rejected → distinct "Partly saved" toast
    // naming the failure, and the review dialog closes.
    await waitFor(() => expect(patch).toHaveBeenCalledOnce())
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Partly saved',
          description: expect.stringContaining('coverage service unavailable'),
          variant: 'destructive',
        }),
      ),
    )
    // NOT the generic "Save failed", and NOT the all-clear "Component saved".
    const titles = toastMock.mock.calls.map((c) => (c[0] as { title?: string }).title)
    expect(titles).not.toContain('Save failed')
    expect(titles).not.toContain('Component saved')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  // P2-1 (other half): a COVERAGE-ONLY save that fails (no PATCH persisted) is a
  // plain "Save failed" — NOT "Partly saved" (nothing else landed) — and defers
  // to the shared error handling (dialog closes on a generic error).
  it('shows a plain "Save failed" when a coverage-only PUT fails (no PATCH)', async () => {
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    svMock.mutateAsync.mockRejectedValue(new Error('coverage service unavailable'))
    const patch = vi.fn(() => Promise.resolve())
    renderPage(baseComponent, patch)

    await openTab(/Supported Versions/)
    fireEvent.click(screen.getByRole('button', { name: /set to all versions/i }))

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))

    await waitFor(() => expect(svMock.mutateAsync).toHaveBeenCalled())
    // No PATCH fired, so this is a plain "Save failed", not "Partly saved".
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Save failed', variant: 'destructive' }),
      ),
    )
    expect(patch).not.toHaveBeenCalled()
    const titles = toastMock.mock.calls.map((c) => (c[0] as { title?: string }).title)
    expect(titles).not.toContain('Partly saved')
    expect(titles).not.toContain('Component saved')
  })
})

describe('ComponentDetailPage — VCS checkout layout errors', () => {
  afterEach(() => {
    vi.mocked(useFieldOverrides).mockReturnValue({ data: [] } as unknown as ReturnType<typeof useFieldOverrides>)
  })
  const vcsEntry = (name: string, vcsPath: string, checkoutDirectory?: string) =>
    ({ id: `id-${name}`, sortOrder: 0, name, vcsPath, repositoryType: 'GIT', tag: 'v1', checkoutDirectory })
  const withVcs: ComponentDetail = {
    ...baseComponent,
    configurations: [{ ...baseComponent.configurations[0]!, vcsEntries: [vcsEntry('core', 'ssh://one'), vcsEntry('feature', 'ssh://two', 'feature')] }],
  }
  const reject400 = (errorMessage: string) =>
    vi.fn(() => Promise.reject(new ApiError(400, 'bad', JSON.stringify({ errorMessage }))))
  async function saveAndConfirm() {
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }

  it('shows a vcsEntries[i] error on that entry field and switches to the VCS tab', async () => {
    renderPage(withVcs, reject400('vcsEntries[1].checkoutDirectory: required on a secondary VCS entry'))
    await openTab(/^VCS/)
    fireEvent.change(screen.getAllByLabelText('Checkout Directory')[1]!, { target: { value: '' } })
    await openTab(/^Build/)
    await saveAndConfirm()
    await waitFor(() => expect(screen.getByRole('tab', { name: /^VCS/ })).toHaveAttribute('aria-current', 'page'))
    const cd = screen.getAllByLabelText('Checkout Directory')
    expect(cd[1]).toHaveAccessibleDescription('required on a secondary VCS entry')
    expect(cd[1]).toHaveAttribute('aria-invalid', 'true')
    expect(cd[0]).not.toHaveAttribute('aria-invalid')
  })

  it('shows a fieldOverrides[j] error on the override row sent at index j, not on the base entries', async () => {
    const marker = (id: string, versionRange: string): FieldOverride => ({
      id, overriddenAttribute: 'vcs.settings', versionRange, rowType: 'MARKER', value: null,
      markerChildren: { vcsEntries: [{ name: 'core', vcsPath: 'ssh://one', tag: 'v1' }, { name: 'x', vcsPath: 'ssh://two', tag: 'v1', checkoutDirectory: 'x' }] },
      createdAt: null, updatedAt: null,
    })
    const scalar: FieldOverride = {
      id: 'o-java', overriddenAttribute: 'build.javaVersion', versionRange: '[1,2)', rowType: 'SCALAR_OVERRIDE',
      value: '11', markerChildren: null, createdAt: null, updatedAt: null,
    }
    vi.mocked(useFieldOverrides).mockReturnValue({ data: [marker('o-a', '[1,2)'), scalar, marker('o-b', '[5,6)')] } as unknown as ReturnType<typeof useFieldOverrides>)
    renderPage(withVcs, reject400('fieldOverrides[2].vcsEntries[1].checkoutDirectory: required on a secondary VCS entry'))
    await openTab(/^VCS/)
    fireEvent.click(screen.getByRole('button', { name: /edit override \[5/i }))
    fireEvent.change(within(screen.getByRole('dialog')).getAllByLabelText('Checkout Directory')[1]!, { target: { value: '' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^update$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await saveAndConfirm()

    expect(document.querySelector('[aria-invalid="true"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /edit override \[1/i }))
    expect(within(screen.getByRole('dialog')).getAllByLabelText('Checkout Directory')[1]).not.toHaveAttribute('aria-invalid')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /edit override \[5/i }))
    expect(within(screen.getByRole('dialog')).getAllByLabelText('Checkout Directory')[1]).toHaveAccessibleDescription('required on a secondary VCS entry')
  })
})

describe('ComponentDetailPage — chain-mismatch warning', () => {
  const warning = 'VCS entries changed; the TeamCity build chain no longer matches and must be recreated.'
  async function editBuildAndSave(warnings: string[]) {
    renderPage(baseComponent, vi.fn(() => Promise.resolve({ ...baseComponent, version: 10, warnings })) as never)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Component saved' })))
  }

  it('shows the registry warning after a successful save', async () => {
    await editBuildAndSave([warning])
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ description: warning }))
  })

  it('shows no warning when the response carries none', async () => {
    await editBuildAndSave([])
    expect(toastMock).toHaveBeenCalledTimes(1)
  })
})

describe('ComponentDetailPage — VCS checkout layout for a read-only viewer', () => {
  it('shows Source Path, Checkout Directory and Build Working Directory without letting them be edited', async () => {
    const entry = (name: string, vcsPath: string, sortOrder: number, checkoutDirectory?: string) =>
      ({ id: `id-${name}`, sortOrder, name, vcsPath, repositoryType: 'GIT', tag: 'v1', sourcePath: 'src', checkoutDirectory })
    renderPage({
      ...baseComponent,
      canEdit: false,
      configurations: [{
        ...baseComponent.configurations[0]!,
        vcsEntries: [entry('core', 'ssh://one', 0), entry('feature', 'ssh://two', 1, 'feature')],
        buildWorkingDirectory: 'feature',
      } as ComponentDetail['configurations'][number]],
    })
    await openTab(/^VCS/)
    const fields = [
      ...screen.getAllByLabelText('Source Path'),
      ...screen.getAllByLabelText('Checkout Directory'),
      screen.getByLabelText('Build Working Directory'),
    ]
    expect(fields.map((f) => (f as HTMLInputElement).value)).toEqual(['src', 'src', '', 'feature', 'feature'])
    for (const f of fields) expect(f).toBeDisabled()
  })
})

describe('ComponentDetailPage — chain-mismatch warning on a partly saved save', () => {
  it('still shows the PATCH warnings when the supported-versions PUT then fails', async () => {
    const warning = 'VCS entries changed; the TeamCity build chain no longer matches and must be recreated.'
    svMock.data = { all: false, ranges: ['[1.0,2.0)'], warnings: [] }
    svMock.mutateAsync.mockRejectedValue(new Error('coverage service unavailable'))
    renderPage(baseComponent, vi.fn(() => Promise.resolve({ ...baseComponent, version: 10, warnings: [warning] })) as never)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })
    await openTab(/Supported Versions/)
    fireEvent.click(screen.getByRole('button', { name: /set to all versions/i }))
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Partly saved' })))
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ description: warning }))
  })
})

describe('ComponentDetailPage — Build Working Directory errors', () => {
  const entry = (name: string, vcsPath: string, checkoutDirectory: string) =>
    ({ id: `id-${name}`, sortOrder: 0, name, vcsPath, repositoryType: 'GIT', tag: 'v1', checkoutDirectory })
  const withVcs: ComponentDetail = {
    ...baseComponent,
    configurations: [{ ...baseComponent.configurations[0]!, vcsEntries: [entry('core', 'ssh://one', 'core'), entry('feature', 'ssh://two', 'feature')] }],
  }
  const reject400 = (errorMessage: string) =>
    vi.fn(() => Promise.reject(new ApiError(400, 'bad', JSON.stringify({ errorMessage }))))
  async function saveAndConfirm() {
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  afterEach(() => {
    vi.mocked(useFieldOverrides).mockReturnValue({ data: [] } as unknown as ReturnType<typeof useFieldOverrides>)
  })

  it('shows a base buildWorkingDirectory error on the VCS tab field, not on the Build tab', async () => {
    const message = 'required when every VCS entry has a Checkout Directory'
    renderPage(withVcs, reject400(`buildWorkingDirectory: ${message}`))
    await openTab(/^VCS/)
    fireEvent.change(screen.getAllByLabelText('Source Path')[1]!, { target: { value: 'data' } })
    await openTab(/^Build/)
    await saveAndConfirm()
    await waitFor(() => expect(screen.getByRole('tab', { name: /^VCS/ })).toHaveAttribute('aria-current', 'page'))
    const field = screen.getByLabelText('Build Working Directory')
    expect(field).toHaveAccessibleDescription(message)
    expect(field).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows a fieldOverrides[j].buildWorkingDirectory error in the editor of the row sent at index j', async () => {
    const message = 'must start with the Checkout Directory of a VCS entry'
    const marker = (id: string, versionRange: string): FieldOverride => ({
      id, overriddenAttribute: 'vcs.settings', versionRange, rowType: 'MARKER', value: null,
      markerChildren: { vcsEntries: [{ name: 'core', vcsPath: 'ssh://one', tag: 'v1', checkoutDirectory: 'core' }] },
      createdAt: null, updatedAt: null,
    })
    const scalar: FieldOverride = {
      id: 'o-java', overriddenAttribute: 'build.javaVersion', versionRange: '[1,2)', rowType: 'SCALAR_OVERRIDE',
      value: '11', markerChildren: null, createdAt: null, updatedAt: null,
    }
    vi.mocked(useFieldOverrides).mockReturnValue({ data: [marker('o-a', '[1,2)'), scalar, marker('o-b', '[5,6)')] } as unknown as ReturnType<typeof useFieldOverrides>)
    renderPage(withVcs, reject400(`fieldOverrides[2].buildWorkingDirectory: ${message}`))
    await openTab(/^VCS/)
    fireEvent.click(screen.getByRole('button', { name: /edit override \[5/i }))
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Build Working Directory'), { target: { value: 'elsewhere' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^update$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await saveAndConfirm()

    expect(document.querySelector('[aria-invalid="true"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /edit override \[1/i }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Build Working Directory')).not.toHaveAttribute('aria-invalid')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /edit override \[5/i }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Build Working Directory')).toHaveAccessibleDescription(message)
  })
})

// #280: a save must carry the version the drafts were based on, so a stale
// whole-section draft is rejected by CRS's optimistic lock instead of silently
// overwriting another user's concurrent edit.
describe('ComponentDetailPage — stale draft base version (#280)', () => {
  const refetched: ComponentDetail = { ...baseComponent, version: 10, displayName: 'Changed by another user' }
  const bodyOf = (mock: ReturnType<typeof vi.fn>, call = 0) =>
    (mock.mock.calls[call] as unknown as [Record<string, unknown> & { baseConfiguration?: { build?: Record<string, unknown> } }])[0]
  async function saveAndConfirm() {
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^confirm$/i }))
  }

  it('a dirty section keeps the version its draft was based on when a newer version is refetched', async () => {
    const mutateAsync = vi.fn(() => Promise.resolve())
    const view = renderPage(baseComponent, mutateAsync)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })

    view.refetchTo(refetched)
    await saveAndConfirm()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    expect(bodyOf(mutateAsync).version).toBe(9)
  })

  it('after an optimistic 409 the next save carries the latest version and keeps the draft', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const mutateAsync = vi
      .fn()
      .mockImplementationOnce(() => {
        // CRS rejects the stale version; the hook refetches the latest component.
        client.setQueryData(['component', 'comp-1'], refetched)
        vi.mocked(useComponent).mockReturnValue({ data: refetched, isLoading: false, error: null } as unknown as ReturnType<typeof useComponent>)
        return Promise.reject(new ApiError(409, 'conflict', JSON.stringify({ errorCode: 'OPTIMISTIC_LOCK', errorMessage: 'stale' })))
      })
      .mockImplementation(() => Promise.resolve())
    renderPage(baseComponent, mutateAsync, client)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })

    await saveAndConfirm()
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))

    await saveAndConfirm()
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2))
    expect(bodyOf(mutateAsync, 0).version).toBe(9)
    expect(bodyOf(mutateAsync, 1).version).toBe(10)
    expect(bodyOf(mutateAsync, 1).baseConfiguration?.build?.javaVersion).toBe('21')
  })

  it('a clean page follows the refetched version', async () => {
    const mutateAsync = vi.fn(() => Promise.resolve())
    const view = renderPage(baseComponent, mutateAsync)
    view.refetchTo(refetched)
    await openTab(/^Build/)
    fireEvent.change(screen.getByTestId('enum-build-javaVersion'), { target: { value: '21' } })

    await saveAndConfirm()
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    expect(bodyOf(mutateAsync).version).toBe(10)
  })
})
