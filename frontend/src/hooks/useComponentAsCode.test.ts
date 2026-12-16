import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { useUpdateComponent, useUpdateSupportedVersions } from './useComponent'
import { useComponentAsCode, type AsCodeMode } from './useComponentAsCode'
import { api, ApiError } from '../lib/api'

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return {
    ...actual,
    api: { getText: vi.fn(), patch: vi.fn(), put: vi.fn() },
  }
})
const mockApi = vi.mocked(api)

function makeWrapper(staleTime = 0) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } })
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children)
}

const lastUrl = () =>
  (mockApi.getText as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string

beforeEach(() => vi.clearAllMocks())

describe('useComponentAsCode', () => {
  it('FULL mode hits /components/{id}/as-code with no version', async () => {
    mockApi.getText.mockResolvedValue('bcomponent {\n}\n')
    const { result } = renderHook(() => useComponentAsCode('c1', { mode: 'full' }), {
      wrapper: makeWrapper(),
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toContain('bcomponent {')
    expect(lastUrl()).toBe('/components/c1/as-code')
  })

  it('RESOLVED mode appends an encoded version param', async () => {
    mockApi.getText.mockResolvedValue('resolved')
    const { result } = renderHook(
      () => useComponentAsCode('c1', { mode: 'resolved', version: '1.0 beta' }),
      { wrapper: makeWrapper() },
    )
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(lastUrl()).toBe('/components/c1/as-code?version=1.0%20beta')
  })

  it('does not fire in RESOLVED mode when the version is blank', async () => {
    mockApi.getText.mockResolvedValue('x')
    renderHook(() => useComponentAsCode('c1', { mode: 'resolved', version: '  ' }), {
      wrapper: makeWrapper(),
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(mockApi.getText).not.toHaveBeenCalled()
  })

  it('does not fire when id is empty', async () => {
    mockApi.getText.mockResolvedValue('x')
    renderHook(() => useComponentAsCode('', { mode: 'full' }), { wrapper: makeWrapper() })
    await new Promise((r) => setTimeout(r, 20))
    expect(mockApi.getText).not.toHaveBeenCalled()
  })

  it('surfaces a 404 as an error (not swallowed)', async () => {
    mockApi.getText.mockRejectedValue(new ApiError(404, 'No configuration resolves'))
    const { result } = renderHook(
      () => useComponentAsCode('c1', { mode: 'resolved', version: '9.9' }),
      { wrapper: makeWrapper() },
    )
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as ApiError).status).toBe(404)
  })

  it('reopening the tab never shows the previous text', async () => {
    const wrapper = makeWrapper(30_000)
    mockApi.getText.mockResolvedValueOnce('one root').mockResolvedValueOnce('two roots')
    const first = renderHook(() => useComponentAsCode('c1', { mode: 'full' }), { wrapper })
    await waitFor(() => expect(first.result.current.data).toBe('one root'))
    first.unmount()
    await new Promise((r) => setTimeout(r, 20))

    const second = renderHook(() => useComponentAsCode('c1', { mode: 'full' }), { wrapper })
    expect(second.result.current.data).toBeUndefined()
    await waitFor(() => expect(second.result.current.data).toBe('two roots'))
  })

  it('switching back to a view already loaded shows its text at once', async () => {
    mockApi.getText.mockImplementation(async (url) => (url.includes('version=') ? 'resolved' : 'full'))
    const { result, rerender } = renderHook(
      ({ mode }: { mode: AsCodeMode }) => useComponentAsCode('c1', { mode, version: '1.0' }),
      { wrapper: makeWrapper(30_000), initialProps: { mode: 'full' as AsCodeMode } },
    )
    await waitFor(() => expect(result.current.data).toBe('full'))
    rerender({ mode: 'resolved' })
    await waitFor(() => expect(result.current.data).toBe('resolved'))
    await new Promise((r) => setTimeout(r, 20))

    rerender({ mode: 'full' })
    expect(result.current.data).toBe('full')
    await waitFor(() => expect(mockApi.getText).toHaveBeenCalledTimes(3))
  })

  it('switching back after a save never shows the text from before it', async () => {
    let saved = false
    mockApi.getText.mockImplementation(async () => (saved ? 'two roots' : 'one root'))
    mockApi.patch.mockImplementation(async () => {
      saved = true
      return {}
    })
    const { result, rerender } = renderHook(
      ({ mode }: { mode: AsCodeMode }) => ({
        code: useComponentAsCode('c1', { mode, version: '1.0' }),
        save: useUpdateComponent('c1').mutateAsync as (request: unknown) => Promise<unknown>,
      }),
      { wrapper: makeWrapper(30_000), initialProps: { mode: 'full' as AsCodeMode } },
    )
    await waitFor(() => expect(result.current.code.data).toBe('one root'))
    rerender({ mode: 'resolved' })
    await waitFor(() => expect(result.current.code.data).toBe('one root'))
    await act(async () => {
      await result.current.save({})
    })
    await waitFor(() => expect(result.current.code.data).toBe('two roots'))

    rerender({ mode: 'full' })
    expect(result.current.code.data).not.toBe('one root')
    await waitFor(() => expect(result.current.code.data).toBe('two roots'))
  })

  it('a save while the first request is in flight never ends on the text from before it', async () => {
    let answerFirst: (text: string) => void = () => {}
    mockApi.getText
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue('two roots')
    mockApi.patch.mockResolvedValue({})
    const { result } = renderHook(
      () => ({
        code: useComponentAsCode('c1', { mode: 'full' }),
        save: useUpdateComponent('c1').mutateAsync as (request: unknown) => Promise<unknown>,
      }),
      { wrapper: makeWrapper(30_000) },
    )
    await act(async () => {
      await result.current.save({})
      answerFirst('one root')
    })
    await waitFor(() => expect(result.current.code.data).toBe('two roots'))
  })

  it.each([
    ['component save', () => useUpdateComponent('c1').mutateAsync, {}],
    ['supported-versions save', () => useUpdateSupportedVersions('c1').mutateAsync, {}],
  ])('an open tab refetches after a %s', async (_name, useMutate, body) => {
    mockApi.getText.mockResolvedValueOnce('one root').mockResolvedValueOnce('two roots')
    mockApi.patch.mockResolvedValue({})
    mockApi.put.mockResolvedValue({})
    const { result } = renderHook(
      () => ({ code: useComponentAsCode('c1', { mode: 'full' }), mutate: useMutate() }),
      { wrapper: makeWrapper(30_000) },
    )
    await waitFor(() => expect(result.current.code.data).toBe('one root'))
    await act(async () => {
      await (result.current.mutate as (request: unknown) => Promise<unknown>)(body)
    })
    await waitFor(() => expect(result.current.code.data).toBe('two roots'))
  })
})
