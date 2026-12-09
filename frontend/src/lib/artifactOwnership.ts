// Pure logic for the artifact-ID ownership editor (#357). Framework-free so it can
// be unit-tested without rendering. Mirrors the CRS model: a component owns a LIST
// of mappings, each = comma group-list + ownership mode (+ literal tokens for
// EXPLICIT) at a version range (base = all versions; override REPLACES base).
import type { ArtifactId, ArtifactIdMode, ArtifactIdRequest } from './types'
import { findUnsupportedGroupId } from './groupValidation'
import { compareVersionArrays, formatVersionRange, parseSimpleSegment } from './versionRange'

export const OWNERSHIP_ALL_VERSIONS = '(,0),[0,)'

export interface OwnershipMode {
  key: ArtifactIdMode
  label: string
  help: string
}

// Order matches the mockup (ALL, ALL_EXCEPT_CLAIMED, EXPLICIT).
export const OWNERSHIP_MODES: OwnershipMode[] = [
  {
    key: 'ALL',
    label: 'All under the group ID',
    help: 'Owns every artifact under this group ID. Must be the sole owner of the group in its range.',
  },
  {
    key: 'ALL_EXCEPT_CLAIMED',
    label: 'All except artifacts assigned elsewhere',
    help: 'Owns any artifact in the group not explicitly assigned to another component in an overlapping range. Supports a single Group ID.',
  },
  {
    key: 'EXPLICIT',
    label: 'Specific artifacts only',
    help: 'Owns exactly the listed artifact IDs. Highest priority during resolution.',
  },
]

/** One ownership mapping in the editor form state. `id` is a client-stable key. */
export interface OwnershipMappingValue {
  id: string
  /** Persisted server id (for legacy-preview reuse); undefined for unsaved rows. */
  serverId?: string
  /** true = base (all versions); false = per-range override. */
  base: boolean
  /** Override version range; null for the base mapping. */
  range: string | null
  /**
   * The range as stored on the server (exact text), for a loaded row; undefined for an unsaved row.
   * Lives in the form state, so it survives the editor unmounting on a tab switch.
   */
  storedRange?: string | null
  /** Comma-separated group tokens, raw as typed. */
  groups: string
  mode: ArtifactIdMode
  tokens: string[]
  /** Server-computed legacy `artifactIdPattern` (read-only preview), if known. */
  legacyArtifactIdPattern?: string | null
}

/** Group tokens: split on comma, trim, drop empties (mirrors the CRS group split). */
export function groupTokens(groups: string): string[] {
  return (groups ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

/**
 * A literal group/artifact token must match the CRS allowlist `[A-Za-z0-9_.-]+` (positive match —
 * mirrors `ArtifactOwnershipModeClassifier.isLiteralToken`). A denylist of "known regex chars" is
 * too weak: it would let `foo/bar`, `foo:bar`, `foo#bar` through the Portal only for CRS to 400.
 */
export function isBadToken(token: string): boolean {
  return !/^[A-Za-z0-9_.-]+$/.test(token)
}

/** Escape regex metachars when rendering a literal token to a legacy pattern (only `.`). */
export function escapeToken(token: string): string {
  return token.replace(/\./g, '\\.')
}

/** Split a pasted list into literal tokens (comma / pipe / whitespace separated). */
export function splitTokens(input: string): string[] {
  return (input ?? '')
    .split(/[,|\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
}

/**
 * Best-effort legacy `artifactIdPattern` for the per-mapping preview. ALL and EXPLICIT
 * are exact client-side; ALL_EXCEPT_CLAIMED needs the OTHER components' explicit siblings
 * which only the server knows — prefer the server value, else hint from local siblings.
 */
export function legacyArtifactPattern(
  mapping: OwnershipMappingValue,
  allMappings: OwnershipMappingValue[],
): string {
  if (mapping.mode === 'ALL') return '[\\w-\\.]+'
  if (mapping.mode === 'EXPLICIT') {
    return mapping.tokens.length ? mapping.tokens.map(escapeToken).join(',') : '(none)'
  }
  // ALL_EXCEPT_CLAIMED
  if (mapping.legacyArtifactIdPattern) return mapping.legacyArtifactIdPattern
  const siblings = explicitSiblings(mapping, allMappings)
  const body = siblings.length ? siblings.map(escapeToken).join('|') : '…'
  return `(?!(?:${body})$)[\\w-\\.]+`
}

/** A version range with whitespace stripped (migrated data has "[a, b)" next to "[a,b)" for the same range). */
function compactRange(range: string | null): string {
  return (range ?? '').replace(/\s+/g, '')
}

/** Do two version ranges name the same range, ignoring whitespace? */
export function sameRange(a: string | null, b: string | null): boolean {
  return compactRange(a) === compactRange(b)
}

/** A mapping's effective range as a comparison key: base ⇒ ALL_VERSIONS, an override's range compacted. */
function rangeKey(m: OwnershipMappingValue): string {
  return m.base ? OWNERSHIP_ALL_VERSIONS : compactRange(m.range)
}

/** Local EXPLICIT tokens of OTHER mappings sharing a group token in the same range. */
function explicitSiblings(
  mapping: OwnershipMappingValue,
  allMappings: OwnershipMappingValue[],
): string[] {
  const g = groupTokens(mapping.groups)
  const out: string[] = []
  for (const other of allMappings) {
    if (other.id === mapping.id) continue
    if (other.mode !== 'EXPLICIT') continue
    if (rangeKey(other) !== rangeKey(mapping)) continue
    if (!groupTokens(other.groups).some((t) => g.includes(t))) continue
    out.push(...other.tokens)
  }
  return out
}

/**
 * Per-mapping validation message ('' when valid). When `supportedGroups` is
 * non-empty, also enforces the CRS supported-prefix rule (#10) — every group
 * token must start with one of the prefixes; an empty list skips the check
 * (fail-open, CRS stays authoritative).
 */
export function groupError(
  mapping: OwnershipMappingValue,
  supportedGroups: readonly string[] = [],
): string {
  const tokens = groupTokens(mapping.groups)
  if (tokens.length === 0) return 'Group ID is required.'
  const bad = tokens.find(isBadToken)
  if (bad !== undefined) {
    return `Invalid group "${bad}". Use letters, digits, . _ - only — no wildcards or regex.`
  }
  const unsupported = findUnsupportedGroupId(mapping.groups, supportedGroups)
  if (unsupported !== undefined) {
    return `Group "${unsupported}" must start with a supported prefix (${supportedGroups.join(', ')}).`
  }
  if (mapping.mode === 'ALL_EXCEPT_CLAIMED' && tokens.length > 1) {
    return '"All except artifacts assigned elsewhere" supports a single Group ID only — split into one mapping per group.'
  }
  return ''
}

export function isExplicitEmpty(mapping: OwnershipMappingValue): boolean {
  return mapping.mode === 'EXPLICIT' && mapping.tokens.length === 0
}

/**
 * Intra-component conflicts the client CAN detect (this component's own list). Mirrors the CRS
 * intra-component invariant exactly: within one `(component, version range)` a group token belongs
 * to AT MOST ONE mapping — so ANY two mappings sharing a group token in the same range conflict,
 * regardless of mode or tokens (CRS rejects them 400; you must merge them or use distinct groups).
 * Returns a message keyed by mapping id. The mode-aware cross-component matrix (ALL×ALL etc.) needs
 * OTHER components' claims and is decided by the server 409 — it is NOT an intra-component rule.
 */
export function detectIntraComponentConflicts(
  mappings: OwnershipMappingValue[],
): Record<string, string> {
  const byId: Record<string, string> = {}
  // (effective range, group token) -> id of the first mapping that claimed it. base ⇒ ALL_VERSIONS.
  const claimedBy = new Map<string, string>()
  for (const m of mappings) {
    const range = rangeKey(m)
    for (const g of groupTokens(m.groups)) {
      const key = `${range}\u0000${g}`
      const prior = claimedBy.get(key)
      if (prior !== undefined) {
        const msg = `Group "${g}" is claimed by more than one mapping in the same range — merge them or use distinct groups.`
        byId[m.id] = msg
        byId[prior] = msg
      } else {
        claimedBy.set(key, m.id)
      }
    }
  }
  return byId
}

// null bound = unbounded; loIncl/hiIncl are meaningless when that side is null.
interface ParsedRange {
  lo: number[] | null
  loIncl: boolean
  hi: number[] | null
  hiIncl: boolean
}

// Splits a composite range ("[a,b),(b,c)") into its segments.
const SEGMENT_SPLIT_RE = /(?<=[)\]])\s*,\s*(?=[[(])/

/**
 * Parse a numeric maven range, composite-aware. A segment the client can't order (a build-suffixed
 * bound like `1.0.36-0000`, a qualifier) parses to `null` — "unknown", never "unbounded".
 */
export function parseRange(range: string | null): (ParsedRange | null)[] {
  if (!range) return [{ lo: null, loIncl: false, hi: null, hiIncl: false }]
  return range.split(SEGMENT_SPLIT_RE).map(parseSimpleSegment)
}

// Same disjoint check as versionRange.ts's classifyRangeConflict: `a` is entirely before/after `b`,
// with a shared boundary disjoint only when it isn't inclusive on BOTH sides (else the shared
// version belongs to both ranges, which is an overlap).
function segmentsDisjoint(a: ParsedRange, b: ParsedRange): boolean {
  if (a.lo !== null && b.hi !== null) {
    const cmp = compareVersionArrays(a.lo, b.hi)
    if (cmp > 0 || (cmp === 0 && !(a.loIncl && b.hiIncl))) return true
  }
  if (b.lo !== null && a.hi !== null) {
    const cmp = compareVersionArrays(b.lo, a.hi)
    if (cmp > 0 || (cmp === 0 && !(b.loIncl && a.hiIncl))) return true
  }
  return false
}

/**
 * Do two DIFFERENT override ranges overlap (any segment of `a` against any segment of `b`)? The same
 * range is one override slot, not an overlap: a multi-group override is stored as one row per group,
 * all at the same range (the same group twice there is caught by detectIntraComponentConflicts). If
 * either side has a segment the client can't parse, it defers to the CRS-side check (full releng
 * VersionRange) and reports no overlap.
 */
export function rangesOverlap(a: string | null, b: string | null): boolean {
  if (a !== null && b !== null && sameRange(a, b)) return false
  const ras = parseRange(a)
  const rbs = parseRange(b)
  if (ras.includes(null) || rbs.includes(null)) return false
  return ras.some((ra) => rbs.some((rb) => !segmentsDisjoint(ra!, rb!)))
}

/** Are any of the override (non-base) mappings' ranges overlapping? */
export function hasOverlappingOverrides(mappings: OwnershipMappingValue[]): boolean {
  const overrides = mappings.filter((m) => !m.base)
  for (let i = 0; i < overrides.length; i++) {
    for (let j = i + 1; j < overrides.length; j++) {
      if (rangesOverlap(overrides[i]!.range, overrides[j]!.range)) return true
    }
  }
  return false
}

/** Total count of unresolved issues (drives the Save gate). */
export function countOwnershipIssues(
  mappings: OwnershipMappingValue[],
  supportedGroups: readonly string[] = [],
): number {
  let n = 0
  for (const m of mappings) {
    if (groupError(m, supportedGroups)) n++
    if (isExplicitEmpty(m)) n++
  }
  n += Object.keys(detectIntraComponentConflicts(mappings)).length
  if (hasOverlappingOverrides(mappings)) n++
  return n
}

let uidCounter = 0
/** Client-stable mapping id (not persisted). */
export function newMappingId(): string {
  uidCounter += 1
  return `m${uidCounter}`
}

/** Test-only: reset the mapping-id counter for deterministic ids across runs. */
export function resetMappingCounter(): void {
  uidCounter = 0
}

/** Map a server `ArtifactId` response into editor form state. */
export function fromArtifactId(a: ArtifactId): OwnershipMappingValue {
  const isBase = a.versionRange == null || a.versionRange === OWNERSHIP_ALL_VERSIONS
  return {
    id: newMappingId(),
    serverId: a.id,
    base: isBase,
    range: isBase ? null : a.versionRange ?? null,
    storedRange: isBase ? null : a.versionRange ?? null,
    groups: a.groupPattern,
    mode: a.mode,
    tokens: a.artifactTokens ?? [],
    legacyArtifactIdPattern: a.legacyArtifactIdPattern ?? null,
  }
}

/**
 * Map editor form state into write requests — ONE `ArtifactIdRequest` per groupId
 * (canonicalization: one groupId per stored row, matching the create form and CRS).
 * A row that still carries a comma group-list (grandfathered / not yet split in the UI)
 * fans out to one request per group, sharing the same mode/tokens/range. A row with no
 * group token yields no request.
 */
export function toArtifactIdRequests(m: OwnershipMappingValue): ArtifactIdRequest[] {
  const tokens = m.mode === 'EXPLICIT' ? m.tokens : []
  return groupTokens(m.groups).map((groupPattern) => ({
    versionRange: m.base ? null : m.range,
    groupPattern,
    mode: m.mode,
    artifactTokens: tokens,
  }))
}

const MODE_SHORT_LABEL: Record<ArtifactIdMode, string> = {
  ALL: 'All in group',
  ALL_EXCEPT_CLAIMED: 'All except assigned elsewhere',
  EXPLICIT: 'Specific',
}

/**
 * One-line human-readable summary of an ownership mapping, for the change-review
 * diff (replaces the cryptic `group::MODE::tokens::range` key). Accepts either the
 * server `ArtifactId` or the write `ArtifactIdRequest` shape — both carry
 * groupPattern / mode / artifactTokens / versionRange. Base (null / sentinel
 * range) reads as "All versions"; literal tokens are listed only for EXPLICIT.
 *   e.g. `[1.4,1.5) · Specific · com.example.foo · widget-a, widget-b`
 */
export function humanizeOwnership(m: {
  groupPattern: string
  mode?: ArtifactIdMode
  artifactTokens?: string[] | null
  versionRange?: string | null
}): string {
  const range = m.versionRange ? formatVersionRange(m.versionRange) : 'All versions'
  const groups = groupTokens(m.groupPattern).join(', ') || '(no group)'
  const parts = [range]
  if (m.mode) parts.push(MODE_SHORT_LABEL[m.mode] ?? m.mode)
  parts.push(groups)
  if (m.mode === 'EXPLICIT') {
    parts.push((m.artifactTokens ?? []).join(', ') || '(none)')
  }
  return parts.join(' · ')
}
