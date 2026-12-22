import { useQuery } from '@tanstack/react-query'
import { ApiError, api } from '../lib/api'
import type { LabelEntry } from '../lib/types'

/**
 * Full dictionary of `labels` values from the master table (not the in-use
 * `/components/meta/labels` junction), used by the editor multi-select.
 *
 * Calls `GET /rest/api/4/labels` (new endpoint) and maps `{value}[] → string[]`.
 * On 404/501 falls back to the deprecated `GET /components/meta/labels/dictionary`.
 * Returns `[]` only when both endpoints are unavailable.
 */
export function useLabelsDictionary() {
  return useQuery({
    queryKey: ['meta', 'labels-dictionary'],
    queryFn: async () => {
      try {
        const data = await api.get<LabelEntry[]>('/labels')
        return data.map((l) => l.value)
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 501)) {
          // /labels is absent on older CRS — fall back to the legacy endpoint.
          try {
            return await api.get<string[]>('/components/meta/labels/dictionary')
          } catch (legacyError) {
            if (legacyError instanceof ApiError && (legacyError.status === 404 || legacyError.status === 501)) {
              return [] as string[]
            }
            throw legacyError
          }
        }
        throw e
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}
