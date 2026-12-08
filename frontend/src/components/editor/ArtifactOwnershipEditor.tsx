import { useRef, useState } from 'react'
import { ChevronRight, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArtifactTokensInput } from '@/components/ui/ArtifactTokensInput'
import { ModeSelect } from '@/components/ui/ModeSelect'
import {
  detectIntraComponentConflicts,
  groupError,
  groupTokens,
  hasOverlappingOverrides,
  isExplicitEmpty,
  legacyArtifactPattern,
  newMappingId,
  sameRange,
  type OwnershipMappingValue,
} from '@/lib/artifactOwnership'
import { cn } from '@/lib/utils'

interface ArtifactOwnershipEditorProps {
  value: OwnershipMappingValue[]
  onChange: (next: OwnershipMappingValue[]) => void
  /** The component's existing configuration ranges (override mapping ranges must equal one). */
  configRanges: string[]
  /** Supported groupId prefixes (CRS rule #10); empty ⇒ the prefix check is skipped. */
  supportedGroups?: readonly string[]
  disabled?: boolean
}

export function ArtifactOwnershipEditor({ value, onChange, configRanges, supportedGroups = [], disabled }: ArtifactOwnershipEditorProps) {
  const conflictById = detectIntraComponentConflicts(value)
  const overlap = hasOverlappingOverrides(value)
  const baseMappings = value.filter((m) => m.base)
  const overrideMappings = value.filter((m) => !m.base)

  const patch = (id: string, next: Partial<OwnershipMappingValue>) =>
    onChange(value.map((m) => (m.id === id ? { ...m, ...next } : m)))
  const remove = (id: string) => onChange(value.filter((m) => m.id !== id))

  // One groupId per row: a comma group-list (typed, pasted, or grandfathered from a legacy
  // record) fans out into one row per groupId, each keeping this row's mode/tokens/range. The
  // first token stays on the original row (preserving its server id); the rest become new rows.
  const splitGroups = (id: string, raw: string) => {
    // No separator ⇒ nothing to split; leave the row untouched (avoids a spurious dirty flag
    // on a plain focus/blur — onChange already keeps the single group current).
    if (!raw.includes(',')) return
    const tokens = groupTokens(raw)
    if (tokens.length <= 1) {
      patch(id, { groups: tokens[0] ?? '', legacyArtifactIdPattern: undefined })
      return
    }
    onChange(
      value.flatMap((m) =>
        m.id !== id
          ? [m]
          : tokens.map((g, i) => ({
              ...m,
              id: i === 0 ? m.id : newMappingId(),
              serverId: i === 0 ? m.serverId : undefined,
              groups: g,
              // The server-computed legacy pattern was for the pre-split group set; it's stale for a
              // single-group row (matters for the ALL_EXCEPT preview). Drop it so the preview recomputes
              // locally until the server returns a fresh value on save.
              legacyArtifactIdPattern: undefined,
            })),
      ),
    )
  }

  const addBase = () =>
    onChange([...value, { id: newMappingId(), base: true, range: null, groups: '', mode: 'ALL', tokens: [] }])
  const addOverride = () => {
    const free = configRanges.find((r) => !overrideMappings.some((m) => sameRange(m.range, r))) ?? configRanges[0] ?? ''
    onChange([
      ...value,
      {
        id: newMappingId(),
        base: false,
        range: free,
        groups: groupTokens(baseMappings[0]?.groups ?? '').join(','),
        mode: 'EXPLICIT',
        tokens: [],
      },
    ])
  }

  const conflictCount = Object.keys(conflictById).length

  return (
    <div className="flex flex-col gap-3" data-testid="ownership-editor">
      {(conflictCount > 0 || overlap) && (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3" role="alert">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-destructive">Ownership conflict</span>
            <span className="text-[13px] text-destructive/90">
              {conflictCount > 0
                ? (Object.values(conflictById)[0] as string)
                : 'Version-range overrides overlap — per-range ownership ranges must be disjoint.'}
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <h4 className="text-xs font-normal text-muted-foreground">Applies to all versions</h4>
        {baseMappings.map((m) => (
          <MappingCard
            key={m.id}
            mapping={m}
            allMappings={value}
            conflict={conflictById[m.id]}
            supportedGroups={supportedGroups}
            disabled={disabled}
            onPatch={(next) => patch(m.id, next)}
            onSplitGroups={(raw) => splitGroups(m.id, raw)}
            onRemove={() => remove(m.id)}
          />
        ))}
        {!disabled && (
          <Button type="button" variant="outline" size="sm" className="w-max border-dashed" onClick={addBase}>
            <Plus className="h-4 w-4" />
            Add one more groupId
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t pt-4">
        <h4 className="text-xs font-semibold">
          Version-range overrides <span className="font-normal text-muted-foreground">· replace base ownership for a range</span>
        </h4>
        {overrideMappings.length > 0 && <CoverageTimeline overrides={overrideMappings} overlap={overlap} />}
        {overrideMappings.map((m) => (
          <MappingCard
            key={m.id}
            mapping={m}
            allMappings={value}
            conflict={conflictById[m.id]}
            configRanges={configRanges}
            supportedGroups={supportedGroups}
            disabled={disabled}
            onPatch={(next) => patch(m.id, next)}
            onSplitGroups={(raw) => splitGroups(m.id, raw)}
            onRemove={() => remove(m.id)}
          />
        ))}
        {!disabled && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-max border-dashed"
            disabled={configRanges.length === 0}
            title={configRanges.length === 0 ? 'Add a version-range configuration first' : undefined}
            onClick={addOverride}
          >
            <Plus className="h-4 w-4" />
            Add version-range override
          </Button>
        )}
      </div>
    </div>
  )
}

interface MappingCardProps {
  mapping: OwnershipMappingValue
  allMappings: OwnershipMappingValue[]
  conflict?: string
  configRanges?: string[]
  supportedGroups?: readonly string[]
  disabled?: boolean
  onPatch: (next: Partial<OwnershipMappingValue>) => void
  onSplitGroups: (raw: string) => void
  onRemove: () => void
}

function MappingCard({ mapping, allMappings, conflict, configRanges, supportedGroups = [], disabled, onPatch, onSplitGroups, onRemove }: MappingCardProps) {
  const [legacyOpen, setLegacyOpen] = useState(false)
  // Value of the Group ID field when it gained focus — so blur only splits after a REAL edit.
  // A grandfathered "a,b" row that the user merely clicks into / tabs past must not split or dirty.
  const groupAtFocus = useRef<string | null>(null)
  const gErr = groupError(mapping, supportedGroups)
  const explicitEmpty = isExplicitEmpty(mapping)

  // An override's range need not have a configuration row (e.g. one that only changes ownership),
  // and a stored range may differ from its configuration row in whitespace ("[a, b)" vs "[a,b)").
  // Keep the range the card was loaded with as an option, so the select shows it and the user can
  // pick it back after choosing another one; picking it back restores the stored text unchanged.
  const [loadedRange] = useState(mapping.range)
  const rangeOptions = [...(configRanges ?? [])]
  if (loadedRange && !rangeOptions.some((r) => sameRange(r, loadedRange))) rangeOptions.push(loadedRange)
  const selectedRange = rangeOptions.find((r) => sameRange(r, mapping.range)) ?? mapping.range ?? ''

  return (
    <div className={cn('flex flex-col gap-2.5 rounded-lg border p-3', conflict ? 'border-destructive/40' : 'border-input')}>
      <div className="flex items-center justify-between">
        {/* Base rows are one Group ID each (the Group ID field labels the row);
            only overrides need a per-range header. Empty span keeps the remove
            button right-aligned. */}
        <span className="text-xs font-semibold text-muted-foreground">
          {mapping.base ? '' : `Override · ${mapping.range ?? ''}`}
        </span>
        {!disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-destructive"
            aria-label="Remove mapping"
            onClick={onRemove}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {/* Group ID + Owns share a row on wider screens to keep the card compact;
          the version-range select (overrides only) sits inline with them. */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {!mapping.base && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Version range</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm"
              aria-label="Override version range"
              value={selectedRange}
              disabled={disabled}
              onChange={(e) => {
                const r = e.target.value
                onPatch({ range: loadedRange && sameRange(r, loadedRange) ? loadedRange : r })
              }}
            >
              {rangeOptions.map((r) => (
                <option key={r} value={r}>
                  {(configRanges ?? []).some((c) => sameRange(c, r)) ? r : `${r} (no configuration)`}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Group ID</span>
          <Input
            className={cn('font-mono', gErr && 'border-destructive')}
            placeholder="com.example.foo"
            aria-label="Group ID"
            value={mapping.groups}
            disabled={disabled}
            // Changing the group invalidates the server-computed legacy pattern (ALL_EXCEPT preview) —
            // drop it so the preview recomputes locally until the server returns a fresh value.
            onChange={(e) => onPatch({ groups: e.target.value, legacyArtifactIdPattern: undefined })}
            onFocus={(e) => {
              groupAtFocus.current = e.target.value
            }}
            // One groupId per row: fan a comma list into separate rows on blur — but ONLY when the
            // field was actually edited, so inspecting a grandfathered "a,b" row never splits/dirties it.
            onBlur={(e) => {
              if (e.target.value !== groupAtFocus.current) onSplitGroups(e.target.value)
            }}
            // Pasting a comma list expands into rows immediately (merge at the caret).
            onPaste={(e) => {
              // Prefer the standard `text/plain` MIME; fall back to the legacy `text` alias.
              const pasted = e.clipboardData.getData('text/plain') || e.clipboardData.getData('text')
              if (!pasted.includes(',')) return
              e.preventDefault()
              const el = e.currentTarget
              const start = el.selectionStart ?? el.value.length
              const end = el.selectionEnd ?? el.value.length
              onSplitGroups(el.value.slice(0, start) + pasted + el.value.slice(end))
            }}
          />
          {gErr && <span className="text-xs text-destructive">{gErr}</span>}
        </label>

        <ModeSelect
          value={mapping.mode}
          disabled={disabled}
          id={`mode-${mapping.id}`}
          onChange={(mode) => onPatch({ mode })}
        />
      </div>

      {mapping.mode === 'EXPLICIT' && (
        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Specific artifacts</span>
          <ArtifactTokensInput
            tokens={mapping.tokens}
            disabled={disabled}
            ariaLabel="Specific artifacts"
            onChange={(tokens) => onPatch({ tokens })}
          />
          {explicitEmpty && (
            <span className="text-xs text-destructive">Add at least one artifact, or switch to a catch-all mode.</span>
          )}
          <span className="text-xs text-muted-foreground">
            Literal artifact IDs, one per chip. Paste a comma / pipe / space list to split. Specific artifacts override
            unclaimed catch-all mappings during resolution.
          </span>
        </div>
      )}

      {conflict && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/[0.06] p-2.5">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <span className="text-xs text-destructive/90">{conflict}</span>
        </div>
      )}

      <div className="border-t border-border/60 pt-2.5">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
          onClick={() => setLegacyOpen((v) => !v)}
        >
          <ChevronRight className={cn('h-3 w-3 transition-transform', legacyOpen && 'rotate-90')} />
          Legacy preview
        </button>
        {legacyOpen && (
          <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs">
            <span className="text-muted-foreground">groupIdPattern</span>
            <span className="break-all">{mapping.groups.split(',').map((g) => g.trim()).filter(Boolean).join(',')}</span>
            <span className="text-muted-foreground">artifactIdPattern</span>
            <span className="break-all">{legacyArtifactPattern(mapping, allMappings)}</span>
          </div>
        )}
      </div>
    </div>
  )
}

function CoverageTimeline({ overrides, overlap }: { overrides: OwnershipMappingValue[]; overlap: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Coverage</span>
      <div className="flex flex-wrap gap-1.5">
        <span className="rounded bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground">base · All versions</span>
        {overrides.map((m) => (
          <span
            key={m.id}
            className={cn(
              'rounded px-2 py-0.5 font-mono text-[11px]',
              overlap ? 'bg-destructive/15 text-destructive' : 'bg-primary/10 text-primary',
            )}
          >
            {m.range}
          </span>
        ))}
      </div>
      {overlap && (
        <span className="text-xs text-destructive">Override ranges overlap — per-range ownership ranges must be disjoint.</span>
      )}
    </div>
  )
}
