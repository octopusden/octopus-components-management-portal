import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api } from '../lib/api'
import type { LabelCreateRequest, LabelEntry, LabelUpdateRequest } from '../lib/types'

// Re-exported for callers that imported them from this module (useComponent convention).
export type { LabelCreateRequest, LabelEntry, LabelUpdateRequest } from '../lib/types'

// Distinct key from useLabelsDictionary's `['meta','labels-dictionary']` (string[]):
// React Query keys on the queryKey, so sharing it would serve the full-object query stale strings.
const DICTIONARY_FULL_KEY = ['meta', 'labels-dictionary-full'] as const

/** Full labels dictionary as objects — `GET /rest/api/4/labels`. 404/501 → error. */
export function useLabelsDictionaryFull() {
  return useQuery({
    queryKey: [...DICTIONARY_FULL_KEY],
    queryFn: async () => {
      try {
        return await api.get<LabelEntry[]>('/labels')
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 501)) {
          throw new Error('The labels dictionary API is not available on this Components Registry version.', { cause: e })
        }
        throw e
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}

function invalidateLabels(queryClient: ReturnType<typeof useQueryClient>) {
  // Both dictionary shapes plus the in-use list (`/components/meta/labels`).
  void queryClient.invalidateQueries({ queryKey: ['meta', 'labels-dictionary'] }).catch(() => {})
  void queryClient.invalidateQueries({ queryKey: ['meta', 'labels-dictionary-full'] }).catch(() => {})
  void queryClient.invalidateQueries({ queryKey: ['meta', 'labels'] }).catch(() => {})
  // Labels are rendered by value on every component page and the list.  A change
  // (value rename / description edit) must refresh those pages.
  void queryClient.invalidateQueries({ queryKey: ['components'] }).catch(() => {})
  void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'component' }).catch(() => {})
}

export function useCreateLabel() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: LabelCreateRequest) => api.post<LabelEntry>('/labels', body),
    onSuccess: () => invalidateLabels(queryClient),
  })
}

export function useUpdateLabel() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LabelUpdateRequest }) =>
      api.patch<LabelEntry>(`/labels/${id}`, body),
    onSuccess: () => invalidateLabels(queryClient),
  })
}

export function useDeleteLabel() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/labels/${id}`),
    onSuccess: () => invalidateLabels(queryClient),
  })
}
