import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { useLabelsDictionary } from './useLabelsDictionary'
import { api, ApiError } from '../lib/api'
import type { LabelEntry } from '../lib/types'

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return {
    ...actual,
    api: { get: vi.fn() },
  }
})
const mockApi = vi.mocked(api)

function makeWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children)
}

const ENTRY = (value: string): LabelEntry => ({
  id: `id-${value}`,
  value,
  description: `desc ${value}`,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
})

beforeEach(() => vi.clearAllMocks())

describe('useLabelsDictionary', () => {
  it('queries /labels under key [meta, labels-dictionary] and maps {value}[] → string[]', async () => {
    mockApi.get.mockResolvedValue([ENTRY('alpha'), ENTRY('beta')])
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useLabelsDictionary(), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client }, children),
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(['alpha', 'beta'])
    const url = (mockApi.get as ReturnType<typeof vi.fn>).mock.calls[0]![0] as string
    expect(url).toBe('/labels')
    // Distinct from the full-object key ['meta','labels-dictionary-full'].
    expect(client.getQueryState(['meta', 'labels-dictionary'])?.status).toBe('success')
    expect(client.getQueryState(['meta', 'labels-dictionary-full'])).toBeUndefined()
  })

  it('treats 404 as an empty dictionary (endpoint not yet shipped)', async () => {
    mockApi.get.mockRejectedValue(new ApiError(404, 'Not Found'))
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.isError).toBe(false)
    expect(result.current.data).toEqual([])
  })

  it('treats 501 as an empty dictionary (endpoint not yet shipped)', async () => {
    mockApi.get.mockRejectedValue(new ApiError(501, 'Not Implemented'))
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.isError).toBe(false)
    expect(result.current.data).toEqual([])
  })

  it('falls back to /components/meta/labels/dictionary when /labels returns 404', async () => {
    mockApi.get
      .mockRejectedValueOnce(new ApiError(404, 'Not Found'))   // /labels
      .mockResolvedValueOnce(['alpha', 'beta'])                 // legacy fallback
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(['alpha', 'beta'])
    expect(mockApi.get).toHaveBeenNthCalledWith(1, '/labels')
    expect(mockApi.get).toHaveBeenNthCalledWith(2, '/components/meta/labels/dictionary')
  })

  it('falls back to /components/meta/labels/dictionary when /labels returns 501', async () => {
    mockApi.get
      .mockRejectedValueOnce(new ApiError(501, 'Not Implemented'))
      .mockResolvedValueOnce(['gamma'])
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(['gamma'])
  })

  it('returns [] when both /labels and the legacy endpoint return 404', async () => {
    mockApi.get
      .mockRejectedValueOnce(new ApiError(404, 'Not Found'))
      .mockRejectedValueOnce(new ApiError(404, 'Not Found'))
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual([])
  })

  it('propagates a non-404/501 error from the legacy fallback', async () => {
    mockApi.get
      .mockRejectedValueOnce(new ApiError(404, 'Not Found'))
      .mockRejectedValueOnce(new ApiError(500, 'Legacy down'))
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
  })

  it('propagates other failures as React Query errors', async () => {
    mockApi.get.mockRejectedValue(new ApiError(500, 'Server Down'))
    const { result } = renderHook(() => useLabelsDictionary(), { wrapper: makeWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
  })
})
