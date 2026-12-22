import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LabelsDictionaryPanel } from './LabelsDictionaryPanel'
import {
  useCreateLabel,
  useDeleteLabel,
  useLabelsDictionaryFull,
  useUpdateLabel,
} from '../../hooks/useLabelsCrud'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useAdminMode } from '../../lib/adminModeStore'
import { ApiError } from '../../lib/api'
import type { LabelEntry } from '../../lib/types'

vi.mock('../../hooks/useLabelsCrud', () => ({
  useLabelsDictionaryFull: vi.fn(),
  useCreateLabel: vi.fn(),
  useUpdateLabel: vi.fn(),
  useDeleteLabel: vi.fn(),
}))
vi.mock('../../hooks/useCurrentUser', () => ({ useCurrentUser: vi.fn() }))
vi.mock('../../hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const mockUseFull = vi.mocked(useLabelsDictionaryFull)
const mockUseCreate = vi.mocked(useCreateLabel)
const mockUseUpdate = vi.mocked(useUpdateLabel)
const mockUseDelete = vi.mocked(useDeleteLabel)
const mockUseCurrentUser = vi.mocked(useCurrentUser)

const LABELS: LabelEntry[] = [
  {
    id: 'id-1',
    value: 'java-17',
    description: 'Java 17',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  },
  {
    id: 'id-2',
    value: 'k8s',
    description: '',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
  },
]

function buildQuery<T>(data: T | null = null, overrides: Record<string, unknown> = {}) {
  return {
    data,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    status: 'success',
    refetch: vi.fn(),
    isFetching: false,
    isRefetching: false,
    isStale: false,
    dataUpdatedAt: 0,
    errorUpdatedAt: 0,
    failureCount: 0,
    failureReason: null,
    isFetchedAfterMount: true,
    isFetched: true,
    isLoading: false,
    isLoadingError: false,
    isPaused: false,
    isPlaceholderData: false,
    isRefetchError: false,
    fetchStatus: 'idle',
    ...overrides,
  }
}

function buildMutation<T>(overrides: Record<string, unknown> = {}) {
  const mutateAsync = vi.fn().mockResolvedValue(undefined as unknown as T)
  return {
    base: {
      mutate: vi.fn(),
      mutateAsync,
      reset: vi.fn(),
      isPending: false,
      isSuccess: false,
      isError: false,
      isIdle: true,
      data: undefined,
      error: null,
      status: 'idle',
      variables: undefined,
      submittedAt: 0,
      failureCount: 0,
      failureReason: null,
      isPaused: false,
      ...overrides,
    },
    mutateAsync,
  }
}

// A user holding EDIT_METADATA.
const editorUser = {
  username: 'alice',
  roles: [{ name: 'ROLE_EDITOR', permissions: ['EDIT_METADATA', 'IMPORT_DATA'] }],
  groups: [],
}
// A user WITHOUT EDIT_METADATA.
const viewerUser = {
  username: 'bob',
  roles: [{ name: 'ROLE_VIEWER', permissions: ['IMPORT_DATA'] }],
  groups: [],
}

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <LabelsDictionaryPanel />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  useAdminMode.setState({ enabled: false })
  mockUseCurrentUser.mockReturnValue({
    data: editorUser,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useCurrentUser>)
  mockUseFull.mockReturnValue(buildQuery(LABELS) as unknown as ReturnType<typeof useLabelsDictionaryFull>)
  mockUseCreate.mockReturnValue(buildMutation().base as unknown as ReturnType<typeof useCreateLabel>)
  mockUseUpdate.mockReturnValue(buildMutation().base as unknown as ReturnType<typeof useUpdateLabel>)
  mockUseDelete.mockReturnValue(buildMutation().base as unknown as ReturnType<typeof useDeleteLabel>)
})

afterEach(() => {
  cleanup()
  useAdminMode.setState({ enabled: false })
})

describe('LabelsDictionaryPanel — table', () => {
  it('renders the label values, descriptions and an empty-description dash', () => {
    renderPanel()
    expect(screen.getByText('java-17')).toBeDefined()
    expect(screen.getByText('Java 17')).toBeDefined()
    expect(screen.getByText('k8s')).toBeDefined()
    // Empty description renders as an em-dash.
    expect(screen.getByText('—')).toBeDefined()
  })

  it('renders an empty state when there are no labels', () => {
    mockUseFull.mockReturnValue(buildQuery([]) as unknown as ReturnType<typeof useLabelsDictionaryFull>)
    renderPanel()
    expect(screen.getByText('No labels yet.')).toBeDefined()
  })

  it('shows an error block with a Retry button when the query fails (incl. unsupported API)', () => {
    mockUseFull.mockReturnValue(
      buildQuery(null, { isError: true, error: new Error('The labels dictionary API is not available') }) as unknown as ReturnType<
        typeof useLabelsDictionaryFull
      >,
    )
    renderPanel()
    expect(screen.getByRole('alert')).toBeDefined()
    expect(screen.getByRole('button', { name: /retry/i })).toBeDefined()
    expect(screen.queryByRole('button', { name: /add label/i })).toBeNull()
    expect(screen.queryByText('No labels yet.')).toBeNull()
  })
})

describe('LabelsDictionaryPanel — gating', () => {
  it('disables all action buttons when admin mode is OFF (even with EDIT_METADATA)', () => {
    useAdminMode.setState({ enabled: false })
    renderPanel()
    expect(screen.getByRole('button', { name: /add label/i })).toBeDisabled()
    for (const b of screen.getAllByRole('button', { name: /edit/i })) expect(b).toBeDisabled()
    for (const b of screen.getAllByRole('button', { name: /delete/i })) expect(b).toBeDisabled()
  })

  it('disables all action buttons when admin mode is ON but the user lacks EDIT_METADATA', () => {
    mockUseCurrentUser.mockReturnValue({
      data: viewerUser,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCurrentUser>)
    useAdminMode.setState({ enabled: true })
    renderPanel()
    expect(screen.getByRole('button', { name: /add label/i })).toBeDisabled()
    for (const b of screen.getAllByRole('button', { name: /edit/i })) expect(b).toBeDisabled()
    for (const b of screen.getAllByRole('button', { name: /delete/i })) expect(b).toBeDisabled()
  })

  it('enables all action buttons when admin mode is ON and the user has EDIT_METADATA', () => {
    useAdminMode.setState({ enabled: true })
    renderPanel()
    expect(screen.getByRole('button', { name: /add label/i })).not.toBeDisabled()
    for (const b of screen.getAllByRole('button', { name: /edit/i })) expect(b).not.toBeDisabled()
    for (const b of screen.getAllByRole('button', { name: /delete/i })) expect(b).not.toBeDisabled()
  })
})

describe('LabelsDictionaryPanel — create', () => {
  it('opens the form, validates blank value, submits and fires useCreateLabel', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseCreate.mockReturnValue(m.base as unknown as ReturnType<typeof useCreateLabel>)
    renderPanel()

    await user.click(screen.getByRole('button', { name: /add label/i }))
    const dialog = await screen.findByRole('dialog')
    // Blank value is rejected client-side.
    await user.click(within(dialog).getByRole('button', { name: /^create$/i }))
    expect(within(dialog).getByText('Value must not be blank.')).toBeDefined()
    expect(m.mutateAsync).not.toHaveBeenCalled()

    await user.type(within(dialog).getByLabelText('Value'), 'helm')
    await user.type(within(dialog).getByLabelText('Description'), 'Helm charts')
    await user.click(within(dialog).getByRole('button', { name: /^create$/i }))

    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({ value: 'helm', description: 'Helm charts' }),
    )
  })

  it('shows a 409 duplicate error in the form dialog on create', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const conflict = new ApiError(409, 'duplicate value', JSON.stringify({ errorMessage: 'duplicate value' }))
    const m = buildMutation<LabelEntry>()
    m.mutateAsync.mockRejectedValue(conflict)
    mockUseCreate.mockReturnValue(m.base as unknown as ReturnType<typeof useCreateLabel>)
    renderPanel()

    await user.click(screen.getByRole('button', { name: /add label/i }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Value'), 'java-17')
    await user.click(within(dialog).getByRole('button', { name: /^create$/i }))

    await waitFor(() => expect(within(dialog).getByText(/duplicate value/)).toBeDefined())
  })

  it('shows a 400 validation error from the server in the form dialog on create', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const validation = new ApiError(400, 'value must not be blank', JSON.stringify({ errorMessage: 'value must not be blank' }))
    const m = buildMutation<LabelEntry>()
    m.mutateAsync.mockRejectedValue(validation)
    mockUseCreate.mockReturnValue(m.base as unknown as ReturnType<typeof useCreateLabel>)
    renderPanel()

    await user.click(screen.getByRole('button', { name: /add label/i }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Value'), 'x'.repeat(300))
    await user.click(within(dialog).getByRole('button', { name: /^create$/i }))

    await waitFor(() => expect(within(dialog).getByText(/value must not be blank/)).toBeDefined())
  })

  it('clears the error banner when the user modifies a field after a failed submit', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const conflict = new ApiError(409, 'duplicate value', JSON.stringify({ errorMessage: 'duplicate value' }))
    const m = buildMutation<LabelEntry>()
    m.mutateAsync.mockRejectedValue(conflict)
    mockUseCreate.mockReturnValue(m.base as unknown as ReturnType<typeof useCreateLabel>)
    renderPanel()

    await user.click(screen.getByRole('button', { name: /add label/i }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Value'), 'java-17')
    await user.click(within(dialog).getByRole('button', { name: /^create$/i }))

    await waitFor(() => expect(within(dialog).getByText(/duplicate value/)).toBeDefined())

    // Type something into the description field — the error banner disappears.
    await user.type(within(dialog).getByLabelText('Description'), 'a')
    expect(within(dialog).queryByText(/duplicate value/)).toBeNull()
  })
})

describe('LabelsDictionaryPanel — edit', () => {
  it('sends only the changed value when description is not modified', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    const valueInput = within(dialog).getByLabelText('Value') as HTMLInputElement
    expect(valueInput.value).toBe('java-17')

    fireEvent.change(valueInput, { target: { value: 'java-21' } })
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({
        id: 'id-1',
        body: { value: 'java-21' },
      }),
    )
  })

  it('sends only the changed description when value is not modified', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    renderPanel()

    // Edit the second label (k8s, empty description).
    await user.click(screen.getAllByRole('button', { name: /edit/i })[1]!)
    const dialog = await screen.findByRole('dialog')
    const descInput = within(dialog).getByLabelText('Description') as HTMLTextAreaElement
    expect(descInput.value).toBe('')

    fireEvent.change(descInput, { target: { value: 'Kubernetes' } })
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({
        id: 'id-2',
        body: { description: 'Kubernetes' },
      }),
    )
  })

  it('sends both fields when both are changed', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    const valueInput = within(dialog).getByLabelText('Value') as HTMLInputElement
    const descInput = within(dialog).getByLabelText('Description') as HTMLTextAreaElement

    fireEvent.change(valueInput, { target: { value: 'java-21' } })
    fireEvent.change(descInput, { target: { value: 'Java 21 LTS' } })
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({
        id: 'id-1',
        body: { value: 'java-21', description: 'Java 21 LTS' },
      }),
    )
  })

  it('does not call mutateAsync when nothing was changed (no-op save)', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    // Save without changing anything.
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    // No request is sent — the dialog just closes.
    await waitFor(() => expect(m.mutateAsync).not.toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('handles a label with a null description when editing (no trim crash)', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    mockUseFull.mockReturnValue(
      buildQuery([
        { id: 'id-null', value: 'java', description: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
      ]) as unknown as ReturnType<typeof useLabelsDictionaryFull>,
    )
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    const descInput = within(dialog).getByLabelText('Description') as HTMLTextAreaElement
    expect(descInput.value).toBe('')

    // Change value so a diff actually exists.
    const valueInput = within(dialog).getByLabelText('Value') as HTMLInputElement
    fireEvent.change(valueInput, { target: { value: 'java-new' } })
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({
        id: 'id-null',
        body: { value: 'java-new' },
      }),
    )
  })

  it('clears an existing description and sends only description field', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<LabelEntry>()
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    const descInput = within(dialog).getByLabelText('Description') as HTMLTextAreaElement
    expect(descInput.value).toBe('Java 17')

    fireEvent.change(descInput, { target: { value: '' } })
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))
    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({
        id: 'id-1',
        body: { description: '' },
      }),
    )
  })

  it('shows a 400 validation error from the server in the form dialog on save', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const validation = new ApiError(400, 'value too long', JSON.stringify({ errorMessage: 'value too long' }))
    const m = buildMutation<LabelEntry>()
    m.mutateAsync.mockRejectedValue(validation)
    mockUseUpdate.mockReturnValue(m.base as unknown as ReturnType<typeof useUpdateLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    // Change the description so a diff triggers a mutation (changed-only logic).
    const descInput = within(dialog).getByLabelText('Description') as HTMLTextAreaElement
    fireEvent.change(descInput, { target: { value: 'x'.repeat(300) } })
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    await waitFor(() => expect(within(dialog).getByText(/value too long/)).toBeDefined())
  })

  it('shows a rename warning in the edit form when the value field is present', () => {
    useAdminMode.setState({ enabled: true })
    renderPanel()

    fireEvent.click(screen.getAllByRole('button', { name: /edit/i })[0]!)
    // The rename warning is shown in edit mode.
    expect(screen.getByText(/renaming changes this label/i)).toBeDefined()
  })
})

describe('LabelsDictionaryPanel — delete', () => {
  it('asks for confirmation, deletes on confirm and closes the dialog', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<undefined>()
    mockUseDelete.mockReturnValue(m.base as unknown as ReturnType<typeof useDeleteLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /delete/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/are you sure you want to delete/i)).toBeDefined()
    expect(within(dialog).getByText(/java-17/)).toBeDefined()

    await user.click(within(dialog).getByRole('button', { name: /^delete$/i }))
    await waitFor(() => expect(m.mutateAsync).toHaveBeenCalledWith('id-1'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows an in-use 409 message in the confirm dialog and keeps it open', async () => {
    const user = userEvent.setup()
    useAdminMode.setState({ enabled: true })
    const conflict = new ApiError(409, 'label in use', JSON.stringify({ errorMessage: 'label in use' }))
    const m = buildMutation<undefined>()
    m.mutateAsync.mockRejectedValue(conflict)
    mockUseDelete.mockReturnValue({
      ...m.base,
      isError: true,
      error: conflict,
    } as unknown as ReturnType<typeof useDeleteLabel>)
    renderPanel()

    await user.click(screen.getAllByRole('button', { name: /delete/i })[0]!)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /^delete$/i }))

    await waitFor(() => expect(m.mutateAsync).toHaveBeenCalledWith('id-1'))
    await waitFor(() => expect(within(dialog).getByText(/label in use/)).toBeDefined())
    expect(screen.getByRole('dialog')).toBeDefined()

    // Closing the dialog resets the mutation so the sticky error clears before
    // the next open.
    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => expect(m.base.reset).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('disables the Cancel button while the delete request is in flight', () => {
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<undefined>()
    m.mutateAsync.mockReturnValue(new Promise<undefined>(() => {})) // never resolves
    mockUseDelete.mockReturnValue({
      ...m.base,
      isPending: true,
    } as unknown as ReturnType<typeof useDeleteLabel>)
    renderPanel()

    fireEvent.click(screen.getAllByRole('button', { name: /delete/i })[0]!)
    const dialog = screen.getByRole('dialog')

    expect(within(dialog).getByRole('button', { name: /^cancel$/i })).toBeDisabled()
    // Guard prevents close while the delete request is in flight.
    expect(screen.getByRole('dialog')).toBeDefined()
  })

  it('ignores Escape and overlay dismissal while the delete request is in flight', () => {
    useAdminMode.setState({ enabled: true })
    const m = buildMutation<undefined>()
    m.mutateAsync.mockReturnValue(new Promise<undefined>(() => {})) // never resolves
    mockUseDelete.mockReturnValue({
      ...m.base,
      isPending: true,
    } as unknown as ReturnType<typeof useDeleteLabel>)
    renderPanel()

    fireEvent.click(screen.getAllByRole('button', { name: /delete/i })[0]!)
    const dialog = screen.getByRole('dialog')

    // Press Escape — should be ignored while pending.
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeDefined()
  })
})

// Belt-and-braces: admin mode toggling must reactively enable/disable actions.
describe('LabelsDictionaryPanel — reactive admin mode', () => {
  it('enables actions once admin mode is armed', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: /add label/i })).toBeDisabled()
    act(() => useAdminMode.setState({ enabled: true }))
    expect(screen.getByRole('button', { name: /add label/i })).not.toBeDisabled()
  })
})
