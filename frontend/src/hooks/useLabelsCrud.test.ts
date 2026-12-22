import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import {
  useCreateLabel,
  useDeleteLabel,
  useLabelsDictionaryFull,
  useUpdateLabel,
} from './useLabelsCrud'
import { api, ApiError } from '../lib/api'
import type { LabelEntry } from '../lib/types'

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return {
    ...actual,
    api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  }
})
const mockApi = vi.mocked(api)

const ENTRY: LabelEntry = {
  id: 'id-1',
  value: 'java-17',
  description: 'Java 17',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
}

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return {
    client: queryClient,
    wrapper: ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children),
  }
}

beforeEach(() => vi.clearAllMocks())

describe('useLabelsDictionaryFull', () => {
  it('queries /labels under key [meta, labels-dictionary-full] and returns the full LabelEntry objects', async () => {
    mockApi.get.mockResolvedValue([ENTRY])
    const { wrapper, client } = makeWrapper()
    const { result } = renderHook(() => useLabelsDictionaryFull(), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(mockApi.get).toHaveBeenCalledWith('/labels')
    expect(result.current.data).toEqual([ENTRY])
    // Distinct key from useLabelsDictionary's ['meta','labels-dictionary'] (string[]).
    expect(client.getQueryState(['meta', 'labels-dictionary-full'])?.status).toBe('success')
  })

  it('treats 404 / 501 as an error (unsupported API)', async () => {
    mockApi.get.mockRejectedValue(new ApiError(404, 'Not Found'))
    const { wrapper } = makeWrapper()
    const { result } = renderHook(() => useLabelsDictionaryFull(), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toBeInstanceOf(Error)
    expect((result.current.error as Error).message).toMatch(/not available/i)
  })

  it('treats 501 / 501 as an error (unsupported API)', async () => {
    mockApi.get.mockRejectedValue(new ApiError(501, 'Not Implemented'))
    const { wrapper } = makeWrapper()
    const { result } = renderHook(() => useLabelsDictionaryFull(), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
    expect((result.current.error as Error).message).toMatch(/not available/i)
  })
})

describe('useCreateLabel', () => {
  it('POSTs the create body to /labels and invalidates the labels caches', async () => {
    mockApi.post.mockResolvedValue(ENTRY)
    const { wrapper, client } = makeWrapper()
    // Seed all caches so we can observe invalidation.
    client.setQueryData(['meta', 'labels-dictionary'], [])
    client.setQueryData(['meta', 'labels-dictionary-full'], [])
    client.setQueryData(['meta', 'labels'], [])

    const { result } = renderHook(() => useCreateLabel(), { wrapper })
    result.current.mutate({ value: 'java-17', description: 'Java 17' })
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith('/labels', { value: 'java-17', description: 'Java 17' }))
    await waitFor(() => expect(client.getQueryState(['meta', 'labels-dictionary'])?.isInvalidated).toBe(true))
    expect(client.getQueryState(['meta', 'labels-dictionary-full'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['meta', 'labels'])?.isInvalidated).toBe(true)
  })
})

describe('useUpdateLabel', () => {
  it('PATCHes the body to /labels/{id} and invalidates all related caches', async () => {
    mockApi.patch.mockResolvedValue({ ...ENTRY, description: 'Java 17 LTS' })
    const { wrapper, client } = makeWrapper()
    client.setQueryData(['meta', 'labels-dictionary'], [])
    client.setQueryData(['meta', 'labels-dictionary-full'], [])
    client.setQueryData(['meta', 'labels'], [])
    client.setQueryData(['components'], [])
    client.setQueryData(['component', 'some-id'], {})

    const { result } = renderHook(() => useUpdateLabel(), { wrapper })
    result.current.mutate({ id: 'id-1', body: { description: 'Java 17 LTS' } })
    await waitFor(() =>
      expect(mockApi.patch).toHaveBeenCalledWith('/labels/id-1', { description: 'Java 17 LTS' }),
    )
    await waitFor(() => expect(client.getQueryState(['meta', 'labels-dictionary'])?.isInvalidated).toBe(true))
    expect(client.getQueryState(['meta', 'labels-dictionary-full'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['meta', 'labels'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['components'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['component', 'some-id'])?.isInvalidated).toBe(true)
  })
})

describe('useDeleteLabel', () => {
  it('DELETEs /labels/{id} and invalidates the labels caches', async () => {
    mockApi.delete.mockResolvedValue(undefined)
    const { wrapper, client } = makeWrapper()
    client.setQueryData(['meta', 'labels-dictionary'], [])
    client.setQueryData(['meta', 'labels-dictionary-full'], [])
    client.setQueryData(['meta', 'labels'], [])

    const { result } = renderHook(() => useDeleteLabel(), { wrapper })
    result.current.mutate('id-1')
    await waitFor(() => expect(mockApi.delete).toHaveBeenCalledWith('/labels/id-1'))
    await waitFor(() => expect(client.getQueryState(['meta', 'labels-dictionary'])?.isInvalidated).toBe(true))
    expect(client.getQueryState(['meta', 'labels-dictionary-full'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['meta', 'labels'])?.isInvalidated).toBe(true)
  })
})
