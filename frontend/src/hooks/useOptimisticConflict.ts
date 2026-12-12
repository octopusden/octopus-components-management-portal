import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../lib/api'
import { classifyConflictBody, describeOptimisticConflict } from '../lib/conflict'
import type { ComponentDetail } from '../lib/types'

// Shared 409 handler for component-PATCH callsites. Returns an async function
// that takes the caught error and returns the toast options
// ({ title, description }) if the error was a 409, or null otherwise. Callers
// fire their own toast — the hook stays toast-singleton agnostic so tab tests
// that mock a `toast` prop still intercept the call.
//
// A 409 is NOT always an optimistic-lock conflict. Dispatch on the
// ErrorResponse.errorCode (CRS #358):
//  - UNIQUENESS_VIOLATION — the submitted value clashes with another component
//    (duplicate distribution GAV / jira pair / docker image / component name).
//    Show the SERVER's message verbatim; do NOT refetch — reload cannot fix a
//    value conflict, and the old "updated by another user, reload" advice sent
//    users into a futile loop (the QA incident this fixes).
//  - any other non-OPTIMISTIC_LOCK code — generic "Save failed" + server
//    message (unknown future codes degrade gracefully).
//  - OPTIMISTIC_LOCK, or no errorCode (older server) — the reload-and-reapply
//    flow: refetchQueries — not invalidateQueries — so the next getQueryData
//    sees the post-conflict server snapshot (invalidate only marks stale and
//    resolves once an observer re-subscribes, which would leave getQueryData
//    reading the old cache).
/**
 * A classified 409. `kind` drives how the caller surfaces it:
 *  - `'value'`     — the submitted value conflicts (uniqueness / other non-lock
 *                    code). Reloading won't help; keep the editor/dialog open so
 *                    the user can fix the value (e.g. narrow an overlapping range).
 *  - `'optimistic'`— stale `version`; the hook has already refetched the latest
 *                    snapshot, so the caller should close the (now-stale) diff and
 *                    tell the user their changes are kept.
 *  - `'rms'`       — the write disagrees with CRS's RMS-registered ("ACTUAL")
 *                    value (`RMS_REGISTERED_VALUE_CONFLICT`). Routed to the
 *                    Build tab by the caller — see design.md Decision 5 for why
 *                    this is its own kind rather than falling into `'value'`'s
 *                    message-text routing heuristic.
 */
export interface ClassifiedConflict {
  kind: 'value' | 'optimistic' | 'rms'
  title: string
  description: string
}

export function useOptimisticConflict(componentId: string | undefined) {
  const queryClient = useQueryClient()
  return async (err: unknown): Promise<ClassifiedConflict | null> => {
    if (!(err instanceof ApiError) || err.status !== 409) return null
    const { errorCode, errorMessage } = classifyConflictBody(err.rawBody)
    if (errorCode === 'UNIQUENESS_VIOLATION') {
      return {
        kind: 'value',
        title: 'Uniqueness violation',
        description: errorMessage ?? err.message,
      }
    }
    if (errorCode === 'RMS_REGISTERED_VALUE_CONFLICT') {
      // CRS's message ends with a joined "range=value" list and no terminating
      // punctuation, so it needs a sentence break before the sentence appended
      // here — otherwise the two run together as "...[3.0,4.0)=21 No changes...".
      const serverText = (errorMessage ?? err.message).trimEnd()
      const punctuated = /[.!?]$/.test(serverText) ? serverText : `${serverText}.`
      return {
        kind: 'rms',
        title: 'Registered build version conflict',
        description: `${punctuated} No changes were saved.`,
      }
    }
    if (errorCode !== null && errorCode !== 'OPTIMISTIC_LOCK') {
      return {
        kind: 'value',
        title: 'Save failed',
        description: errorMessage ?? err.message,
      }
    }
    const key = ['component', componentId ?? '']
    await queryClient.refetchQueries({ queryKey: key, type: 'active' })
    const latest = queryClient.getQueryData<ComponentDetail>(key)
    return { kind: 'optimistic', ...describeOptimisticConflict(latest) }
  }
}
