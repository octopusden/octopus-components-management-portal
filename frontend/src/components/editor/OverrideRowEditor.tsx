import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '../ui/dialog'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import { EnumSelect } from '../ui/EnumSelect'
import { FieldInfo } from '../ui/FieldInfo'
import { EntryError, fieldErrorProps } from './EntryError'
import { vcsTagMissing } from './useVcsSection'
import { useOverridesDraft } from './overridesDraft'
import { useToast } from '../../hooks/use-toast'
import { useFieldConfig } from '../../hooks/useAdminConfig'
import { labelFor } from '../../hooks/useFieldConfig'
import { isValidVersionRange, isAllowedOverrideRange, isEmptyVersionRange, classifyRangeConflict } from '../../lib/versionRange'
import type { FieldOverride, MarkerChildrenPayload, VcsEntryRequest, MavenArtifactRequest, FileUrlArtifactRequest, DockerImageRequest, PackageRequest, GenericArtifactRequest } from '../../lib/types'

// ---------------------------------------------------------------------------
// Attribute catalogue
// ---------------------------------------------------------------------------

type AttrType = 'string' | 'boolean'

interface ScalarAttr {
  path: string
  label: string
  type: AttrType
}

const SCALAR_ATTRS: ScalarAttr[] = [
  // Build
  { path: 'build.buildSystem', label: 'Build System', type: 'string' },
  { path: 'build.javaVersion', label: 'Java Version', type: 'string' },
  { path: 'build.mavenVersion', label: 'Maven Version', type: 'string' },
  { path: 'build.gradleVersion', label: 'Gradle Version', type: 'string' },
  { path: 'build.buildFilePath', label: 'Build File Path', type: 'string' },
  { path: 'build.deprecated', label: 'Deprecated', type: 'boolean' },
  { path: 'build.requiredProject', label: 'Required Project', type: 'boolean' },
  { path: 'build.projectVersion', label: 'Project Version', type: 'string' },
  { path: 'build.systemProperties', label: 'System Properties', type: 'string' },
  { path: 'build.buildTasks', label: 'Build Tasks', type: 'string' },
  // Escrow
  { path: 'escrow.providedDependencies', label: 'Provided Dependencies', type: 'string' },
  { path: 'escrow.reusable', label: 'Reusable', type: 'boolean' },
  { path: 'escrow.generation', label: 'Generation', type: 'string' },
  { path: 'escrow.diskSpace', label: 'Disk Space', type: 'string' },
  { path: 'escrow.additionalSources', label: 'Additional Sources', type: 'string' },
  { path: 'escrow.gradleIncludeConfigurations', label: 'Gradle Include Configurations', type: 'string' },
  { path: 'escrow.gradleExcludeConfigurations', label: 'Gradle Exclude Configurations', type: 'string' },
  { path: 'escrow.gradleIncludeTestConfigurations', label: 'Gradle Include Test Configurations', type: 'boolean' },
  { path: 'escrow.buildTask', label: 'Build Task', type: 'string' },
  // Jira
  { path: 'jira.projectKey', label: 'Project Key', type: 'string' },
  { path: 'jira.technical', label: 'Technical', type: 'boolean' },
  { path: 'jira.minorVersionFormat', label: 'Minor Version Format', type: 'string' },
  { path: 'jira.releaseVersionFormat', label: 'Release Version Format', type: 'string' },
  { path: 'jira.buildVersionFormat', label: 'Build Version Format', type: 'string' },
  { path: 'jira.lineVersionFormat', label: 'Line Version Format / Major Version Format', type: 'string' },
  { path: 'jira.versionPrefix', label: 'Version Prefix', type: 'string' },
  { path: 'jira.versionFormat', label: 'Version Format', type: 'string' },
  { path: 'jira.hotfixVersionFormat', label: 'Hotfix Version Format', type: 'string' },
]

const SCALAR_BY_PATH = new Map(SCALAR_ATTRS.map((a) => [a.path, a]))

type MarkerAttr = {
  path: string
  label: string
  childKey: keyof MarkerChildrenPayload
}

const MARKER_ATTRS: MarkerAttr[] = [
  { path: 'vcs.settings', label: 'VCS Settings', childKey: 'vcsEntries' },
  { path: 'distribution.maven', label: 'Distribution: Maven', childKey: 'mavenArtifacts' },
  { path: 'distribution.fileUrl', label: 'Distribution: File URL', childKey: 'fileUrlArtifacts' },
  { path: 'distribution.docker', label: 'Distribution: Docker', childKey: 'dockerImages' },
  { path: 'distribution.packages', label: 'Distribution: Packages', childKey: 'packages' },
  { path: 'distribution.generic', label: 'Distribution: Generic', childKey: 'genericArtifacts' },
  { path: 'build.requiredTools', label: 'Build: Required Tools', childKey: 'requiredTools' },
]

const MARKER_BY_PATH = new Map(MARKER_ATTRS.map((a) => [a.path, a]))

// Tracks `override` objects that already triggered the drift warning so a
// re-render of an unchanged dialog doesn't re-warn. WeakSet drops entries
// once the override goes out of scope; no memory leak.
const unknownAttrWarned = new WeakSet<object>()

// ---------------------------------------------------------------------------
// Child list state types
// ---------------------------------------------------------------------------

interface VcsState { name: string; vcsPath: string; branch: string; tag: string; hotfixBranch: string; repositoryType: string; sourcePath: string; checkoutDirectory: string }
function toVcsState(e: VcsEntryRequest): VcsState {
  return {
    name: e.name ?? '',
    vcsPath: e.vcsPath ?? '',
    branch: e.branch ?? '',
    tag: e.tag ?? '',
    hotfixBranch: e.hotfixBranch ?? '',
    repositoryType: e.repositoryType ?? '',
    sourcePath: e.sourcePath ?? '',
    checkoutDirectory: e.checkoutDirectory ?? '',
  }
}
interface MavenState { groupPattern: string; artifactPattern: string; extension: string; classifier: string }
interface FileUrlState { url: string; artifactId: string; classifier: string }
interface DockerState { imageName: string; flavor: string }
interface PackageState { packageType: string; packageName: string }
interface GenericState { path: string }

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

// Scalar and marker catalogues are disjoint, so a stored/preset attribute
// path alone decides which of the two the editor opens on.
function resolveOverrideType(
  mode: 'create' | 'edit',
  override: FieldOverride | undefined,
  presetAttribute: string | undefined,
): 'scalar' | 'marker' {
  if (mode === 'edit' && override) return MARKER_BY_PATH.has(override.overriddenAttribute) ? 'marker' : 'scalar'
  if (presetAttribute) return MARKER_BY_PATH.has(presetAttribute) ? 'marker' : 'scalar'
  return 'scalar'
}

function buildScalarValue(selectedScalarAttr: ScalarAttr | undefined, scalarBoolValue: boolean, scalarStringValue: string): unknown {
  if (!selectedScalarAttr) return undefined
  return selectedScalarAttr.type === 'boolean' ? scalarBoolValue : scalarStringValue
}

interface MarkerChildInputs {
  vcsEntries: VcsState[]
  vcsBuildWorkingDirectory: string
  mavenArtifacts: MavenState[]
  fileUrlArtifacts: FileUrlState[]
  dockerImages: DockerState[]
  packages: PackageState[]
  genericArtifacts: GenericState[]
  requiredToolsInput: string
}

// Each marker branch trims string fields and drops rows whose required
// fields are still blank — HTML `required` blocks an empty field but not a
// whitespace-only one, so it doesn't gate the wire body. Without this
// a newly-added empty row reaches the server as `"   "` and 400s. Same
// pattern that VcsTab + DistributionTab already use for the BASE-row
// paths — required-field rules below mirror CRS v4 wire contract.
function buildMarkerChildren(selectedMarkerAttr: MarkerAttr | undefined, inputs: MarkerChildInputs): MarkerChildrenPayload | null {
  if (!selectedMarkerAttr) return null
  const { vcsEntries, vcsBuildWorkingDirectory, mavenArtifacts, fileUrlArtifacts, dockerImages, packages, genericArtifacts, requiredToolsInput } = inputs
  const key = selectedMarkerAttr.childKey
  if (key === 'vcsEntries') {
    const entries: VcsEntryRequest[] = vcsEntries
      .map((e) => ({
        name: (e.name || '').trim(),
        vcsPath: e.vcsPath.trim(),
        branch: (e.branch || '').trim(),
        tag: (e.tag || '').trim(),
        hotfixBranch: (e.hotfixBranch || '').trim(),
        repositoryType: (e.repositoryType || '').trim(),
        sourcePath: (e.sourcePath || '').trim(),
        checkoutDirectory: (e.checkoutDirectory || '').trim(),
      }))
      .filter((e) => e.vcsPath !== '')
      .map((e) => ({
        name: e.name || null,
        vcsPath: e.vcsPath,
        branch: e.branch || null,
        tag: e.tag || null,
        hotfixBranch: e.hotfixBranch || null,
        repositoryType: e.repositoryType || null,
        sourcePath: e.sourcePath || null,
        checkoutDirectory: e.checkoutDirectory || null,
      }))
    // Blank is null: the payload replaces the row, and the registry reads null as none.
    return { vcsEntries: entries, buildWorkingDirectory: vcsBuildWorkingDirectory.trim() || null }
  }
  if (key === 'mavenArtifacts') {
    const arts: MavenArtifactRequest[] = mavenArtifacts
      .map((a) => ({
        groupPattern: a.groupPattern.trim(),
        artifactPattern: a.artifactPattern.trim(),
        extension: (a.extension || '').trim(),
        classifier: (a.classifier || '').trim(),
      }))
      .filter((a) => a.groupPattern !== '' && a.artifactPattern !== '')
      .map((a) => ({
        groupPattern: a.groupPattern,
        artifactPattern: a.artifactPattern,
        extension: a.extension || null,
        classifier: a.classifier || null,
      }))
    return { mavenArtifacts: arts }
  }
  if (key === 'fileUrlArtifacts') {
    const arts: FileUrlArtifactRequest[] = fileUrlArtifacts
      .map((a) => ({
        url: a.url.trim(),
        artifactId: (a.artifactId || '').trim(),
        classifier: (a.classifier || '').trim(),
      }))
      .filter((a) => a.url !== '')
      .map((a) => ({
        url: a.url,
        artifactId: a.artifactId || null,
        classifier: a.classifier || null,
      }))
    return { fileUrlArtifacts: arts }
  }
  if (key === 'dockerImages') {
    const imgs: DockerImageRequest[] = dockerImages
      .map((d) => ({
        imageName: d.imageName.trim(),
        flavor: (d.flavor || '').trim(),
      }))
      .filter((d) => d.imageName !== '')
      .map((d) => ({
        imageName: d.imageName,
        flavor: d.flavor || null,
      }))
    return { dockerImages: imgs }
  }
  if (key === 'packages') {
    const pkgs: PackageRequest[] = packages
      .map((p) => ({
        packageType: p.packageType.trim(),
        packageName: p.packageName.trim(),
      }))
      .filter((p) => p.packageType !== '' && p.packageName !== '')
    return { packages: pkgs }
  }
  if (key === 'genericArtifacts') {
    const arts: GenericArtifactRequest[] = genericArtifacts
      .map((a) => ({ path: a.path.trim() }))
      .filter((a) => a.path !== '')
    return { genericArtifacts: arts }
  }
  if (key === 'requiredTools') {
    const tools = [...new Set(requiredToolsInput.split(',').map((t) => t.trim()).filter(Boolean))]
    return { requiredTools: tools }
  }
  return null
}

interface ResetValues {
  scalarStringValue: string
  scalarBoolValue: boolean
  vcsEntries: VcsState[]
  vcsBuildWorkingDirectory: string
  mavenArtifacts: MavenState[]
  fileUrlArtifacts: FileUrlState[]
  dockerImages: DockerState[]
  packages: PackageState[]
  genericArtifacts: GenericState[]
  requiredToolsInput: string
}

// The create-mode / no-override form state, and the edit-mode prefill from a
// stored override — one source of truth shared by the initial useState seed
// and resetState (dialog reopen / override swap).
function computeResetValues(mode: 'create' | 'edit', override: FieldOverride | undefined): ResetValues {
  if (mode !== 'edit' || !override) {
    return {
      scalarStringValue: '',
      scalarBoolValue: false,
      vcsEntries: [],
      vcsBuildWorkingDirectory: '',
      mavenArtifacts: [],
      fileUrlArtifacts: [],
      dockerImages: [],
      packages: [],
      genericArtifacts: [],
      requiredToolsInput: '',
    }
  }
  const mc = override.markerChildren
  return {
    scalarStringValue: override.value !== null && override.value !== undefined
      ? (typeof override.value === 'string' ? override.value : String(override.value))
      : '',
    scalarBoolValue: typeof override.value === 'boolean' ? override.value : false,
    vcsEntries: (mc?.vcsEntries ?? []).map(toVcsState),
    vcsBuildWorkingDirectory: mc?.buildWorkingDirectory ?? '',
    mavenArtifacts: (mc?.mavenArtifacts ?? []).map((a) => ({ groupPattern: a.groupPattern, artifactPattern: a.artifactPattern, extension: a.extension ?? '', classifier: a.classifier ?? '' })),
    fileUrlArtifacts: (mc?.fileUrlArtifacts ?? []).map((a) => ({ url: a.url, artifactId: a.artifactId ?? '', classifier: a.classifier ?? '' })),
    dockerImages: (mc?.dockerImages ?? []).map((d) => ({ imageName: d.imageName, flavor: d.flavor ?? '' })),
    packages: (mc?.packages ?? []).map((p) => ({ packageType: p.packageType, packageName: p.packageName })),
    genericArtifacts: (mc?.genericArtifacts ?? []).map((a) => ({ path: a.path })),
    requiredToolsInput: (mc?.requiredTools as string[] | null | undefined)?.join(', ') ?? '',
  }
}

// Single source of truth for the range field's validity + message: bad syntax,
// then all-versions (= base default), then an inverted/empty interval.
function computeRangeError(versionRange: string): string | null {
  if (!isValidVersionRange(versionRange)) return 'Invalid version range syntax'
  if (!isAllowedOverrideRange(versionRange)) return 'All-versions range is the base default — use a bounded or open-upper sub-range'
  if (isEmptyVersionRange(versionRange)) return 'Empty range — the lower bound must be below the upper bound'
  return null
}

// The conflict-preview toast text for an overlap found by the walk in the
// component (kept there — it needs the live effectiveOverrides list).
function describeOverlapConflict(overlapConflict: { range: string; kind: 'partial' | 'contains' | 'equal' } | null): string | null {
  if (overlapConflict === null) return null
  return overlapConflict.kind === 'equal'
    ? `Semantically equal to existing override ${overlapConflict.range}`
    : `Overlaps with existing override ${overlapConflict.range}`
}

// Submit guard chain: attribute picked, attribute still in a known catalogue,
// range syntactically/semantically valid, no overlap with a sibling override.
// Returns the toast to show, or null when the submit may proceed.
function validateOverrideSubmit(args: {
  attribute: string
  overrideType: 'scalar' | 'marker'
  selectedScalarAttr: ScalarAttr | undefined
  selectedMarkerAttr: MarkerAttr | undefined
  rangeError: string | null
  conflictMessage: string | null
}): { title: string; description?: string } | null {
  const { attribute, overrideType, selectedScalarAttr, selectedMarkerAttr, rangeError, conflictMessage } = args
  if (!attribute) return { title: 'Please select an attribute' }
  // Guard against a stored attribute that no longer maps to any catalogue
  // entry (e.g. server adds a new path the portal build doesn't know about).
  // Without this, buildScalarValue / buildMarkerChildren return undefined /
  // null and the wire body would be silently malformed.
  if (overrideType === 'scalar' && !selectedScalarAttr) return { title: 'Unknown scalar attribute', description: attribute }
  if (overrideType === 'marker' && !selectedMarkerAttr) return { title: 'Unknown marker attribute', description: attribute }
  // ADR-018: field-override ranges may be bounded, open-upper (`[2.0,)`), or
  // historical-left-unbounded; only the all-versions shapes denote the base
  // default, and an inverted/empty interval (`[3076,3010]`) is rejected before
  // the round-trip. Server enforces the same as the backstop.
  if (rangeError !== null) return { title: rangeError }
  // R3 client-side preview: prevent submission of a range that overlaps or
  // duplicates a sibling override on the same attribute. CRS-side P-Overlap
  // will catch the unknown-parse cases this skips.
  if (conflictMessage !== null) return { title: conflictMessage }
  return null
}

// A locked-in attribute (edit mode, or a preset from the Distribution tab)
// reads read-only; otherwise a Select over the catalogue for the current type.
function AttributeSelector({
  mode,
  presetAttribute,
  overrideType,
  attribute,
  setAttribute,
  attrLabel,
}: {
  mode: 'create' | 'edit'
  presetAttribute: string | undefined
  overrideType: 'scalar' | 'marker'
  attribute: string
  setAttribute: (v: string) => void
  attrLabel: (a: { path: string; label: string }) => string
}) {
  if (mode === 'edit' || presetAttribute) {
    return (
      <p className="text-sm font-mono text-muted-foreground px-3 py-2 rounded-md border bg-muted">
        {attribute}
      </p>
    )
  }
  if (overrideType === 'scalar') {
    return (
      <Select value={attribute} onValueChange={setAttribute}>
        <SelectTrigger id="attribute">
          <SelectValue placeholder="Select attribute..." />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Build</SelectLabel>
            {SCALAR_ATTRS.filter((a) => a.path.startsWith('build.')).map((a) => (
              <SelectItem key={a.path} value={a.path}>{attrLabel(a)}</SelectItem>
            ))}
          </SelectGroup>
          <SelectGroup>
            <SelectLabel>Escrow</SelectLabel>
            {SCALAR_ATTRS.filter((a) => a.path.startsWith('escrow.')).map((a) => (
              <SelectItem key={a.path} value={a.path}>{attrLabel(a)}</SelectItem>
            ))}
          </SelectGroup>
          <SelectGroup>
            <SelectLabel>Jira</SelectLabel>
            {SCALAR_ATTRS.filter((a) => a.path.startsWith('jira.')).map((a) => (
              <SelectItem key={a.path} value={a.path}>{attrLabel(a)}</SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    )
  }
  return (
    <Select value={attribute} onValueChange={setAttribute}>
      <SelectTrigger id="attribute">
        <SelectValue placeholder="Select marker..." />
      </SelectTrigger>
      <SelectContent>
        {MARKER_ATTRS.map((a) => (
          <SelectItem key={a.path} value={a.path}>{attrLabel(a)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// The scalar Value control: a Switch for a boolean attribute, else a text
// Input.
function ScalarValueEditor({
  isBoolean,
  scalarBoolValue,
  setScalarBoolValue,
  scalarStringValue,
  setScalarStringValue,
  selectedScalarAttr,
  attribute,
  attrLabel,
}: {
  isBoolean: boolean
  scalarBoolValue: boolean
  setScalarBoolValue: (v: boolean) => void
  scalarStringValue: string
  setScalarStringValue: (v: string) => void
  selectedScalarAttr: ScalarAttr | undefined
  attribute: string
  attrLabel: (a: { path: string; label: string }) => string
}) {
  if (isBoolean) {
    return (
      <div className="flex items-center gap-3">
        <Switch
          id="scalar-bool"
          checked={scalarBoolValue}
          onCheckedChange={setScalarBoolValue}
        />
        <Label htmlFor="scalar-bool" className="cursor-pointer text-sm">
          {scalarBoolValue ? 'true' : 'false'}
        </Label>
      </div>
    )
  }
  return (
    <Input
      id="scalar-string"
      value={scalarStringValue}
      onChange={(e) => setScalarStringValue(e.target.value)}
      placeholder={`Value for ${selectedScalarAttr ? attrLabel(selectedScalarAttr) : attribute}`}
    />
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface OverrideRowEditorProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'create' | 'edit'
  /** Required in edit mode; undefined in create mode */
  override?: FieldOverride
  /** Create-mode only: pre-lock the attribute to this path (used by the
   *  Distribution tab to open the editor pinned to e.g. `distribution.docker`).
   *  Suppresses the scalar/marker type picker and the attribute selector. */
  presetAttribute?: string
  /** Edit-mode only: when editing a COALESCED group (several contiguous
   *  same-value overrides shown as one row), the ids of the OTHER members. The
   *  edited row is `override` (its range preset to the merged span); on save the
   *  group collapses — `override` is updated and these are deleted. They are
   *  also excluded from the overlap-conflict preview so the merged range doesn't
   *  report a false conflict against its own members. */
  collapseMemberIds?: string[]
  /** Edit-mode only: registry checkout layout errors on this row's VCS entries,
   *  keyed `<entry index>.<field>` (set by the page after a 400). */
  vcsEntryErrors?: Record<string, string>
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function OverrideRowEditor({ open, onOpenChange, mode, override, presetAttribute, collapseMemberIds, vcsEntryErrors = {} }: OverrideRowEditorProps) {
  // Item D: the modal queues the create/update into the page-level draft (the
  // real write is the editor's one combined Save), so it closes immediately on
  // submit. Conflict detection reads the effective (draft-applied) set so a
  // queued-but-unsaved sibling still blocks an overlapping range.
  const { effectiveOverrides, queueCreate, queueUpdate, queueDelete } = useOverridesDraft()
  const { toast } = useToast()

  // Single field-config read resolves display labels for the whole attribute
  // catalogue (config label override, else the hardcoded catalogue label).
  const { data: fieldConfigData } = useFieldConfig()
  const attrLabel = (a: { path: string; label: string }) => labelFor(fieldConfigData, a.path, a.label)

  // Determine initial type and attribute from existing override in edit mode
  const initialType = resolveOverrideType(mode, override, presetAttribute)

  // CRS drift surfaces: when an existing override row's attribute is
  // present in NEITHER catalogue (because CRS added a new scalar path the
  // portal build doesn't know about yet, or because CRS renamed one), the
  // submit guard at handleSubmit toasts "Unknown ... attribute" — but only
  // when the user actually clicks Update. Log a console.warn at edit-open
  // so devs catch the drift in browser devtools without needing a save
  // attempt. WeakSet caps to one warn per override object to avoid spamming
  // on every render.
  useEffect(() => {
    if (mode !== 'edit' || !override) return
    if (SCALAR_BY_PATH.has(override.overriddenAttribute)) return
    if (MARKER_BY_PATH.has(override.overriddenAttribute)) return
    if (unknownAttrWarned.has(override)) return
    unknownAttrWarned.add(override)
    console.warn(
      `[OverrideRowEditor] Stored override "${override.overriddenAttribute}" is not in either ` +
        `SCALAR_ATTRS or MARKER_ATTRS — likely CRS contract drift. Update the catalogue in ` +
        `OverrideRowEditor.tsx or check the CRS-side SCALAR_ATTRIBUTE_PATHS registry.`,
    )
  }, [mode, override])

  const initialAttribute = mode === 'edit' && override ? override.overriddenAttribute : (presetAttribute ?? '')
  const initialVersionRange = mode === 'edit' && override ? override.versionRange : ''

  // ---------------------------------------------------------------------------
  // Controlled state — reset when dialog opens
  // ---------------------------------------------------------------------------

  const [overrideType, setOverrideType] = useState<'scalar' | 'marker'>(initialType)
  const [attribute, setAttribute] = useState(initialAttribute)
  const [versionRange, setVersionRange] = useState(initialVersionRange)

  // Scalar value + marker child list state, seeded from the same projection
  // resetState uses on reopen (computeResetValues) — one source of truth.
  const initialReset = computeResetValues(mode, override)
  const [scalarStringValue, setScalarStringValue] = useState<string>(initialReset.scalarStringValue)
  const [scalarBoolValue, setScalarBoolValue] = useState<boolean>(initialReset.scalarBoolValue)
  const [vcsEntries, setVcsEntries] = useState<VcsState[]>(initialReset.vcsEntries)
  const [vcsBuildWorkingDirectory, setVcsBuildWorkingDirectory] = useState<string>(initialReset.vcsBuildWorkingDirectory)
  const [mavenArtifacts, setMavenArtifacts] = useState<MavenState[]>(initialReset.mavenArtifacts)
  const [fileUrlArtifacts, setFileUrlArtifacts] = useState<FileUrlState[]>(initialReset.fileUrlArtifacts)
  const [dockerImages, setDockerImages] = useState<DockerState[]>(initialReset.dockerImages)
  const [packages, setPackages] = useState<PackageState[]>(initialReset.packages)
  const [genericArtifacts, setGenericArtifacts] = useState<GenericState[]>(initialReset.genericArtifacts)
  const [requiredToolsInput, setRequiredToolsInput] = useState<string>(initialReset.requiredToolsInput)

  // ---------------------------------------------------------------------------
  // Reset state when dialog opens/closes or override changes
  // ---------------------------------------------------------------------------

  function resetState() {
    setOverrideType(resolveOverrideType(mode, override, presetAttribute))
    setAttribute(mode === 'edit' && override ? override.overriddenAttribute : (presetAttribute ?? ''))
    setVersionRange(mode === 'edit' && override ? override.versionRange : '')

    const reset = computeResetValues(mode, override)
    setScalarStringValue(reset.scalarStringValue)
    setScalarBoolValue(reset.scalarBoolValue)
    setVcsEntries(reset.vcsEntries)
    setVcsBuildWorkingDirectory(reset.vcsBuildWorkingDirectory)
    setMavenArtifacts(reset.mavenArtifacts)
    setFileUrlArtifacts(reset.fileUrlArtifacts)
    setDockerImages(reset.dockerImages)
    setPackages(reset.packages)
    setGenericArtifacts(reset.genericArtifacts)
    setRequiredToolsInput(reset.requiredToolsInput)
  }

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) resetState()
    onOpenChange(nextOpen)
  }

  // Re-run resetState whenever the dialog opens OR the controlling props
  // (override / mode) change while it stays open. Without this, a parent
  // that swaps `override` without toggling `open` (e.g. a future refactor
  // that keeps the editor mounted) would render stale form state.
  useEffect(() => {
    if (open) resetState()
    // resetState is recreated each render; exhaustive-deps would force a
    // useCallback that complicates the closure. The dependencies below are
    // the ones that matter for re-running the prefill.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, override, mode, presetAttribute])

  // ---------------------------------------------------------------------------
  // Attribute type lookup
  // ---------------------------------------------------------------------------

  const selectedScalarAttr = SCALAR_BY_PATH.get(attribute)
  const selectedMarkerAttr = MARKER_BY_PATH.get(attribute)
  const isBoolean = selectedScalarAttr?.type === 'boolean'

  // ---------------------------------------------------------------------------
  // VCS helpers
  // ---------------------------------------------------------------------------
  function addVcs() { setVcsEntries((p) => [...p, toVcsState({ vcsPath: '' })]) }
  function updateVcs(i: number, field: keyof VcsState, v: string) { setVcsEntries((p) => p.map((r, idx) => idx === i ? { ...r, [field]: v } : r)) }
  function removeVcs(i: number) { setVcsEntries((p) => p.filter((_, idx) => idx !== i)) }
  const vcsErrorProps = (i: number, field: string) => fieldErrorProps('ovr-vcs', vcsEntryErrors, `${i}.${field}`)

  // Maven helpers
  function addMaven() { setMavenArtifacts((p) => [...p, { groupPattern: '', artifactPattern: '', extension: '', classifier: '' }]) }
  function updateMaven(i: number, field: keyof MavenState, v: string) { setMavenArtifacts((p) => p.map((r, idx) => idx === i ? { ...r, [field]: v } : r)) }
  function removeMaven(i: number) { setMavenArtifacts((p) => p.filter((_, idx) => idx !== i)) }

  // FileUrl helpers
  function addFileUrl() { setFileUrlArtifacts((p) => [...p, { url: '', artifactId: '', classifier: '' }]) }
  function updateFileUrl(i: number, field: keyof FileUrlState, v: string) { setFileUrlArtifacts((p) => p.map((r, idx) => idx === i ? { ...r, [field]: v } : r)) }
  function removeFileUrl(i: number) { setFileUrlArtifacts((p) => p.filter((_, idx) => idx !== i)) }

  // Docker helpers
  function addDocker() { setDockerImages((p) => [...p, { imageName: '', flavor: '' }]) }
  function updateDocker(i: number, field: keyof DockerState, v: string) { setDockerImages((p) => p.map((r, idx) => idx === i ? { ...r, [field]: v } : r)) }
  function removeDocker(i: number) { setDockerImages((p) => p.filter((_, idx) => idx !== i)) }

  // Packages helpers
  function addPackage() { setPackages((p) => [...p, { packageType: 'DEB', packageName: '' }]) }
  function updatePackage(i: number, field: keyof PackageState, v: string) { setPackages((p) => p.map((r, idx) => idx === i ? { ...r, [field]: v } : r)) }
  function removePackage(i: number) { setPackages((p) => p.filter((_, idx) => idx !== i)) }

  // Generic artifacts helpers
  function addGeneric() { setGenericArtifacts((p) => [...p, { path: '' }]) }
  function updateGeneric(i: number, field: keyof GenericState, v: string) { setGenericArtifacts((p) => p.map((r, idx) => idx === i ? { ...r, [field]: v } : r)) }
  function removeGeneric(i: number) { setGenericArtifacts((p) => p.filter((_, idx) => idx !== i)) }

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------

  // Marker-child inputs bundled once for the buildMarkerChildren helper call(s) below.
  const markerChildInputs: MarkerChildInputs = {
    vcsEntries,
    vcsBuildWorkingDirectory,
    mavenArtifacts,
    fileUrlArtifacts,
    dockerImages,
    packages,
    genericArtifacts,
    requiredToolsInput,
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // Same tag rule as the base VCS tab; the row shows the inline "Tag is required".
    if (selectedMarkerAttr?.childKey === 'vcsEntries' && vcsEntries.some(vcsTagMissing)) return
    const invalid = validateOverrideSubmit({ attribute, overrideType, selectedScalarAttr, selectedMarkerAttr, rangeError, conflictMessage })
    if (invalid) {
      toast({ ...invalid, variant: 'destructive' })
      return
    }
    const value = overrideType === 'scalar' ? buildScalarValue(selectedScalarAttr, scalarBoolValue, scalarStringValue) : null
    const children = overrideType === 'marker' ? buildMarkerChildren(selectedMarkerAttr, markerChildInputs) : null
    if (mode === 'edit' && override) {
      queueUpdate(override.id, { versionRange, value, markerChildren: children })
      // Collapse a coalesced group: the row is presented as ONE override, so on
      // save it becomes one — the edited representative keeps the (possibly
      // narrowed) range and the former siblings are dropped. Narrowing the range
      // therefore shrinks the override's coverage exactly as narrowing a genuine
      // single override would; the backing rows are an implementation detail.
      collapseMemberIds?.forEach((id) => queueDelete(id))
    } else {
      queueCreate({ overriddenAttribute: attribute, versionRange, value, markerChildren: children })
    }
    onOpenChange(false)
  }

  // Empty input reads as invalid (blocks submit / disables the button) but the
  // inline message is suppressed until the user types (see the render guard).
  const rangeError = computeRangeError(versionRange)
  const versionRangeInvalid = rangeError !== null
  // Walk existing overrides on the same attribute for client-side conflict
  // preview. Partial overlap, strict containment, and semantic-equal duplicates
  // all block the write (overrides must be disjoint); equal gets distinct copy.
  // Composites/qualifier bounds short-circuit to "unknown" inside
  // classifyRangeConflict and are skipped here — CRS-side P-Overlap is the
  // backstop. CRS #316 enforces the same disjoint-only rule server-side, so
  // this preview and the server agree.
  const overlapConflict: { range: string; kind: 'partial' | 'contains' | 'equal' } | null = (() => {
    if (versionRangeInvalid) return null
    for (const o of effectiveOverrides) {
      if (o.overriddenAttribute !== attribute) continue
      if (mode === 'edit' && override && o.id === override.id) continue
      // Members of the group being collapsed are about to be deleted on save;
      // don't let the merged range report a conflict against them.
      if (collapseMemberIds?.includes(o.id)) continue
      const kind = classifyRangeConflict(versionRange, o.versionRange)
      if (kind === 'partial' || kind === 'contains' || kind === 'equal') {
        return { range: o.versionRange, kind }
      }
    }
    return null
  })()
  const conflictMessage = describeOverlapConflict(overlapConflict)
  const versionRangeBlocks = versionRangeInvalid || overlapConflict !== null

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === 'edit' ? 'Edit Override' : 'Add Override'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">

          {/* ── Type picker (create only). Tabs primitive gives Radix
                 keyboard nav (Left/Right between options) + theme-correct
                 focus ring + dark-mode tokens. Selecting a new mode resets
                 `attribute` because scalar and marker catalogues are
                 disjoint — a stale value from the other catalogue would
                 trip the "Unknown attribute" guard at submit. */}
          {mode === 'create' && !presetAttribute && (
            <div className="space-y-1.5">
              <Label>Override Type</Label>
              <Tabs
                value={overrideType}
                onValueChange={(v) => { setOverrideType(v as 'scalar' | 'marker'); setAttribute('') }}
              >
                <TabsList>
                  <TabsTrigger value="scalar">Scalar</TabsTrigger>
                  <TabsTrigger value="marker">Marker</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          )}

          {/* ── Attribute selector ── */}
          <div className="space-y-1.5">
            <Label htmlFor="attribute">Attribute</Label>
            <AttributeSelector
              mode={mode}
              presetAttribute={presetAttribute}
              overrideType={overrideType}
              attribute={attribute}
              setAttribute={setAttribute}
              attrLabel={attrLabel}
            />
          </div>

          {/* ── Version Range ── */}
          <div className="space-y-1.5">
            <Label htmlFor="versionRange">Version Range</Label>
            <Input
              id="versionRange"
              placeholder="[1.0,2.0)"
              value={versionRange}
              onChange={(e) => setVersionRange(e.target.value)}
              className="font-mono"
              required
              aria-invalid={
                (versionRange.trim() !== '' && rangeError !== null) ||
                overlapConflict !== null
              }
            />
            {versionRange.trim() !== '' && rangeError !== null && (
              <p className="text-xs text-destructive">{rangeError}</p>
            )}
            {!versionRangeInvalid && conflictMessage !== null && (
              <p className="text-xs text-destructive">
                {conflictMessage}
              </p>
            )}
          </div>

          {/* ── Value / Marker child editor ── */}
          {overrideType === 'scalar' && attribute && (
            <div className="space-y-1.5">
              <Label>Value</Label>
              <ScalarValueEditor
                isBoolean={isBoolean}
                scalarBoolValue={scalarBoolValue}
                setScalarBoolValue={setScalarBoolValue}
                scalarStringValue={scalarStringValue}
                setScalarStringValue={setScalarStringValue}
                selectedScalarAttr={selectedScalarAttr}
                attribute={attribute}
                attrLabel={attrLabel}
              />
            </div>
          )}

          {overrideType === 'marker' && attribute && selectedMarkerAttr && (
            <div className="space-y-3">
              <Label>{attrLabel(selectedMarkerAttr)} — {selectedMarkerAttr.childKey === 'vcsEntries' ? 'VCS Roots' : 'entries'}</Label>

              {/* VCS Settings */}
              {selectedMarkerAttr.childKey === 'vcsEntries' && (
                <div className="space-y-2">
                  {vcsEntries.map((entry, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">VCS Root {i + 1}</span>
                        <Button variant="ghost" size="sm" type="button" onClick={() => removeVcs(i)} aria-label={`Remove VCS Root ${i + 1}`} className="h-7 text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor={`ovr-vcs-${i}-name`} className="text-xs">Name</Label>
                          {/* Read-only: the registry derives the name; the stored value is sent unchanged. */}
                          <Input id={`ovr-vcs-${i}-name`} value={entry.name} disabled readOnly placeholder="Set by the registry" className="bg-muted text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">VCS Path <span className="text-destructive">*</span></Label>
                          <Input required value={entry.vcsPath} onChange={(e) => updateVcs(i, 'vcsPath', e.target.value)} placeholder="ssh://git@..." className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Repository Type</Label>
                          {/* Read-only: repository type is not user-editable (follows the VCS host). */}
                          <Input value={entry.repositoryType} disabled readOnly placeholder="GIT" className="bg-muted text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Production branch</Label>
                          <Input value={entry.branch} onChange={(e) => updateVcs(i, 'branch', e.target.value)} placeholder="Branch pattern" className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Tag</Label>
                          <Input value={entry.tag} onChange={(e) => updateVcs(i, 'tag', e.target.value)} placeholder="Tag pattern" className="font-mono text-xs" aria-invalid={vcsTagMissing(entry) || undefined} />
                          {vcsTagMissing(entry) && <p className="text-xs text-destructive">Tag is required</p>}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Hotfix Branch</Label>
                          <Input value={entry.hotfixBranch} onChange={(e) => updateVcs(i, 'hotfixBranch', e.target.value)} placeholder="Hotfix branch pattern" className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-1">
                            <Label htmlFor={`ovr-vcs-${i}-sourcePath`} className="text-xs">Source Path</Label>
                            <FieldInfo path="vcs.sourcePath" label="Source Path" />
                          </div>
                          <Input id={`ovr-vcs-${i}-sourcePath`} value={entry.sourcePath} onChange={(e) => updateVcs(i, 'sourcePath', e.target.value)} placeholder="Whole repository" className="font-mono text-xs" {...vcsErrorProps(i, 'sourcePath')} />
                          <EntryError prefix="ovr-vcs" errors={vcsEntryErrors} errorKey={`${i}.sourcePath`} />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-1">
                            <Label htmlFor={`ovr-vcs-${i}-checkoutDirectory`} className="text-xs">Checkout Directory</Label>
                            <FieldInfo path="vcs.checkoutDirectory" label="Checkout Directory" />
                          </div>
                          <Input id={`ovr-vcs-${i}-checkoutDirectory`} value={entry.checkoutDirectory} onChange={(e) => updateVcs(i, 'checkoutDirectory', e.target.value)} placeholder="Checkout root" className="font-mono text-xs" {...vcsErrorProps(i, 'checkoutDirectory')} />
                          <EntryError prefix="ovr-vcs" errors={vcsEntryErrors} errorKey={`${i}.checkoutDirectory`} />
                        </div>
                      </div>
                    </div>
                  ))}
                  {vcsEntries.length === 0 && (
                    <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">No VCS Roots.</div>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={addVcs}>
                    <Plus className="h-4 w-4" />
                    Add VCS Root
                  </Button>
                  <div className="space-y-1">
                    <div className="flex items-center gap-1">
                      <Label htmlFor="ovr-vcs-buildWorkingDirectory" className="text-xs">Build Working Directory</Label>
                      <FieldInfo path="vcs.buildWorkingDirectory" label="Build Working Directory" />
                    </div>
                    <Input id="ovr-vcs-buildWorkingDirectory" value={vcsBuildWorkingDirectory} onChange={(e) => setVcsBuildWorkingDirectory(e.target.value)} placeholder="Checkout root" className="font-mono text-xs" {...fieldErrorProps('ovr-vcs', vcsEntryErrors, 'buildWorkingDirectory')} />
                    <EntryError prefix="ovr-vcs" errors={vcsEntryErrors} errorKey="buildWorkingDirectory" />
                  </div>
                </div>
              )}

              {/* Maven Artifacts */}
              {selectedMarkerAttr.childKey === 'mavenArtifacts' && (
                <div className="space-y-2">
                  {mavenArtifacts.map((row, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Artifact {i + 1}</span>
                        <Button variant="ghost" size="sm" type="button" onClick={() => removeMaven(i)} className="h-7 text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">groupId <span className="text-destructive">*</span></Label>
                          <Input required value={row.groupPattern} onChange={(e) => updateMaven(i, 'groupPattern', e.target.value)} placeholder="org.example.alpha" className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">artifactId <span className="text-destructive">*</span></Label>
                          <Input required value={row.artifactPattern} onChange={(e) => updateMaven(i, 'artifactPattern', e.target.value)} placeholder="my-component" className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Extension</Label>
                          <Input value={row.extension} onChange={(e) => updateMaven(i, 'extension', e.target.value)} placeholder="jar" className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Classifier</Label>
                          <Input value={row.classifier} onChange={(e) => updateMaven(i, 'classifier', e.target.value)} placeholder="sources" className="font-mono text-xs" />
                        </div>
                      </div>
                    </div>
                  ))}
                  {mavenArtifacts.length === 0 && (
                    <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">No Maven artifacts.</div>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={addMaven}>
                    <Plus className="h-4 w-4" />
                    Add Artifact
                  </Button>
                </div>
              )}

              {/* File URL Artifacts */}
              {selectedMarkerAttr.childKey === 'fileUrlArtifacts' && (
                <div className="space-y-2">
                  {fileUrlArtifacts.map((row, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Artifact {i + 1}</span>
                        <Button variant="ghost" size="sm" type="button" onClick={() => removeFileUrl(i)} className="h-7 text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        <div className="space-y-1">
                          <Label className="text-xs">URL <span className="text-destructive">*</span></Label>
                          <Input required value={row.url} onChange={(e) => updateFileUrl(i, 'url', e.target.value)} placeholder="https://artifacts.example.com/..." className="font-mono text-xs" />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <Label className="text-xs">Artifact ID</Label>
                            <Input value={row.artifactId} onChange={(e) => updateFileUrl(i, 'artifactId', e.target.value)} placeholder="my-artifact" className="font-mono text-xs" />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Classifier</Label>
                            <Input value={row.classifier} onChange={(e) => updateFileUrl(i, 'classifier', e.target.value)} placeholder="sources" className="font-mono text-xs" />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                  {fileUrlArtifacts.length === 0 && (
                    <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">No file URL artifacts.</div>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={addFileUrl}>
                    <Plus className="h-4 w-4" />
                    Add Artifact
                  </Button>
                </div>
              )}

              {/* Docker Images */}
              {selectedMarkerAttr.childKey === 'dockerImages' && (
                <div className="space-y-2">
                  {dockerImages.map((row, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Image {i + 1}</span>
                        <Button variant="ghost" size="sm" type="button" onClick={() => removeDocker(i)} className="h-7 text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">Image Name <span className="text-destructive">*</span></Label>
                          <Input required value={row.imageName} onChange={(e) => updateDocker(i, 'imageName', e.target.value)} placeholder="acme/my-service" className="font-mono text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Flavor</Label>
                          <Input value={row.flavor} onChange={(e) => updateDocker(i, 'flavor', e.target.value)} placeholder="e.g. alpine" className="font-mono text-xs" />
                        </div>
                      </div>
                    </div>
                  ))}
                  {dockerImages.length === 0 && (
                    <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">No Docker images.</div>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={addDocker}>
                    <Plus className="h-4 w-4" />
                    Add Image
                  </Button>
                </div>
              )}

              {/* Packages */}
              {selectedMarkerAttr.childKey === 'packages' && (
                <div className="space-y-2">
                  {packages.map((row, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Package {i + 1}</span>
                        <Button variant="ghost" size="sm" type="button" onClick={() => removePackage(i)} className="h-7 text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">Package Type <span className="text-destructive">*</span></Label>
                          <EnumSelect
                            fieldPath="distribution.package.type"
                            optionsOverride={['DEB', 'RPM']}
                            value={row.packageType}
                            onValueChange={(v) => updatePackage(i, 'packageType', v)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Package Name <span className="text-destructive">*</span></Label>
                          <Input required value={row.packageName} onChange={(e) => updatePackage(i, 'packageName', e.target.value)} placeholder="my-package" className="font-mono text-xs" />
                        </div>
                      </div>
                    </div>
                  ))}
                  {packages.length === 0 && (
                    <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">No packages.</div>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={addPackage}>
                    <Plus className="h-4 w-4" />
                    Add Package
                  </Button>
                </div>
              )}

              {/* Generic Artifacts */}
              {selectedMarkerAttr.childKey === 'genericArtifacts' && (
                <div className="space-y-2">
                  {genericArtifacts.map((row, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Artifact {i + 1}</span>
                        <Button variant="ghost" size="sm" type="button" onClick={() => removeGeneric(i)} className="h-7 text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Path <span className="text-destructive">*</span></Label>
                        <Input required value={row.path} onChange={(e) => updateGeneric(i, 'path', e.target.value)} placeholder="my-component/${version}/my-component.tar.gz" className="font-mono text-xs" />
                      </div>
                    </div>
                  ))}
                  {genericArtifacts.length === 0 && (
                    <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">No generic artifacts.</div>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={addGeneric}>
                    <Plus className="h-4 w-4" />
                    Add Artifact
                  </Button>
                </div>
              )}

              {/* Required Tools */}
              {selectedMarkerAttr.childKey === 'requiredTools' && (
                <div className="space-y-1.5">
                  <Label className="text-sm">Required Tools (comma-separated)</Label>
                  <Input
                    value={requiredToolsInput}
                    onChange={(e) => setRequiredToolsInput(e.target.value)}
                    placeholder="tool-a, tool-b"
                  />
                  <p className="text-xs text-muted-foreground">Enter tool names separated by commas. Duplicates are removed automatically.</p>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="submit" disabled={versionRangeBlocks}>
              {mode === 'edit' ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
