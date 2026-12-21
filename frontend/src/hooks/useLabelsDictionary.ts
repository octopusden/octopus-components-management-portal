import { useQuery } from '@tanstack/react-query'
import { ApiError, api } from '../lib/api'
import type { LabelEntry } from '../lib/types'

/**
 * Full dictionary of `labels` values from the master table (not the in-use
 * `/components/meta/labels` junction), used by the editor multi-select.
 *
 * The deprecated `GET /components/meta/labels/dictionary` is replaced by
 * `GET /rest/api/4/labels`; we call the new endpoint and map `{value}[] → string[]`
 * so consumers stay unchanged. 404/501 → `[]` (endpoint not yet shipped).
 */
export function useLabelsDictionary() {
  return useQuery({
    queryKey: ['meta', 'labels-dictionary'],
    queryFn: async () => {
      try {
        const data = await api.get<LabelEntry[]>('/labels')
        return data.map((l) => l.value)
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 501)) return [] as string[]
        throw e
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}
