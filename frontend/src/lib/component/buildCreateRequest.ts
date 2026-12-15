import type {
  ArtifactIdMode,
  ArtifactIdRequest,
  BaseConfigurationRequest,
  BuildAspect,
  ComponentCreateRequest,
  ComponentDetail,
  EscrowAspect,
  JiraAspect,
} from '../types'
import { selectBaseRow } from '../api/baseRow'
import type { FieldVisibility } from '../../hooks/useFieldConfig'

// Distribution-coordinate enum for the package family — CRS validatePackageType
// accepts only these (EnumValidValues.kt), so the form constrains them rather
// than free text.
export type PackageType = 'DEB' | 'RPM'

// Per-family repeatable create rows — never gated by classification (CRS accepts any; only
// explicit+external REQUIRES ≥1, mirrored in portalCreateRules). fileUrl is editor-only.
export interface DistributionRows {
  maven: Array<{ groupPattern: string; artifactPattern: string; extension?: string; classifier?: string }>
  docker: Array<{ imageName: string; flavor: string }>
  packages: Array<{ packageType: PackageType; packageName: string }>
  generic: Array<{ path: string }>
}

// Deprecated build systems are not offered for NEW components (the editor of
// existing components is unaffected).
export const DEPRECATED_BUILD_SYSTEMS: ReadonlySet<string> = new Set(['BS2_0'])

// Legacy EscrowConfigValidator rule: VCS roots are mandatory for every build
// system except these. BS2_0 is listed defensively — it is deprecated and
// filtered out of the create dropdown (legacy demanded a FAKE vcs root for it,
// which the portal never sends).
export const VCS_HIDDEN_BUILD_SYSTEMS: ReadonlySet<string> = new Set([
  'BS2_0',
  'PROVIDED',
  'ESCROW_PROVIDED_MANUALLY',
  'ESCROW_NOT_SUPPORTED',
  'WHISKEY',
])

// An unknown/future build system requires VCS — the legacy "everything else"
// default.
export function vcsBlockApplies(buildSystem: string): boolean {
  return buildSystem !== '' && !VCS_HIDDEN_BUILD_SYSTEMS.has(buildSystem)
}

// component-defaults has no vcs.branch yet (only vcs.tag); until service-config
// grows one, the production-branch prefill falls back here.
export const FALLBACK_VCS_BRANCH = 'master'

export const SSH_VCS_URL_REGEX = /^ssh:\/\/(?:[^@/\s]+@)?[^/\s:]+(?::\d+)?\/\S+$/

// The unified create-form value shape, consumed by both CreateComponentDialog
// modes (scratch / "Create Similar") and mapped to ComponentCreateRequest here.
export interface CreateFormValues {
  name: string
  displayName: string
  buildSystem: string
  componentOwner: string
  systems: string[]
  distributionExplicit: boolean
  distributionExternal: boolean
  // Required by CRS only when explicit+external; the form gates them behind
  // that combination but always carries the fields.
  releaseManager: string[]
  securityChampion: string[]
  copyright: string
  // Only settable in the form for an external component (distributionExternal);
  // copyable from the source, not unique. When the external gate is off the form
  // value is ignored and the source value (if any) is preserved.
  clientCode: string
  // BASE jira aspect fields settable at create. jiraProjectKey is unique per component (never
  // copied); versionPrefix defaults to the component key in scratch mode (mirrored in the form).
  jiraProjectKey: string
  versionPrefix: string
  // Full/custom version-format wrapper (jira.versionFormat), e.g.
  // "$versionPrefix-$baseVersionFormat". Required by CRS whenever versionPrefix
  // is set; seeded from component-defaults and editable on the Jira step.
  versionFormat: string
  // Jira version-format patterns (BASE jira aspect), prefilled from
  // component-defaults (jira.componentVersionFormat.*) so a new component
  // inherits the configured formats. Line leads its pair (Minor derives from it)
  // and Release leads its pair (Build derives from it). Hotfix Version Format is
  // NOT in the create form — hotfixes are always disabled at creation (no hotfix
  // branch yet, Q8/R9), so a new component never sets a hotfix format.
  minorVersionFormat: string
  releaseVersionFormat: string
  buildVersionFormat: string
  lineVersionFormat: string
  // Mirror flags for the leading/derived pairs (editor JiraTab parity). When a
  // derived field is MIRRORED (flag false), it follows its leading field:
  //   - Minor mirrors Line → materialized into BOTH stored fields at create;
  //   - Build mirrors Release → OMITTED (CRS falls back to Release server-side).
  // SEPARATE (flag true) → the derived field keeps its own value.
  minorSeparate: boolean
  buildSeparate: boolean
  // VCS entry fields, only emitted when vcsBlockApplies(buildSystem). vcsUrl is
  // unique per component (never copied); tag/branch are reusable format
  // patterns prefilled from component-defaults (or the source BASE row in copy
  // mode).
  vcsUrl: string
  vcsTag: string
  vcsBranch: string
  // Form-only (unique per component); blank rows send nothing, partial ones are blocked by the schema.
  distribution: DistributionRows
  // #357 base artifact-ownership. Repeatable per-group rows: each row is one
  // Group ID + its own matching mode (ALL / ALL_EXCEPT_CLAIMED / EXPLICIT) and,
  // for EXPLICIT ("Specific artifacts"), its literal artifact tokens. Each row
  // maps to its own ArtifactIdRequest; per-range overrides are added post-create
  // in the editor. A row with a blank Group ID sends no ownership mapping.
  ownership: Array<{
    groupId: string
    mode: ArtifactIdMode
    tokens: string[]
  }>
  // BASE escrow aspect `generation` (the only escrow field exposed at create).
  // Free-form string carrying an enum value or '' (never blocks submit). Scratch
  // seeds it from componentDefaults.escrow.generation; clone seeds it from the
  // source BASE-row escrow.generation. On submit it overlays `generation` on the
  // escrow aspect (form wins) while the rest of the escrow aspect is copied from
  // the source as before — see buildCreateRequest.
  escrowGeneration: string
  // From the registry's labels list only. A clone starts with the source's labels.
  labels: string[]
  // Build aspect `buildTasks`; blank is not sent. A clone starts with the source's.
  buildTasks: string
}

// Builds the POST /components payload for both create modes.
//
// Precedence (copy mode, source present):
//   - form WINS for: name, displayName, buildSystem (baseConfiguration.build),
//     componentOwner, distributionExplicit/External, releaseManager,
//     securityChampion, copyright;
//   - clientCode: form WINS when external (distributionExternal); when not
//     external the source value is preserved (form value ignored);
//   - distribution rows come from the FORM ONLY (unique per component);
//   - escrow.generation comes from the FORM (form WINS) when that field is
//     editable and a value was chosen; the rest of the escrow aspect is copied
//     from the source BASE row. Readonly falls back to the source escrow
//     generation (form value ignored); HIDDEN strips generation from the copied
//     escrow entirely (not part of a new component);
//   - labels follow their field-config visibility: editable → the form wins, readonly → the
//     source's, hidden → none; the build aspect's buildTasks is sent only when editable;
//   - systems come from the form, initialized from defaults or the clone source;
//   - copied from source: productType, solution,
//     parentComponentName, docs, securityGroups, releasesInDefaultBranch,
//     jiraHotfixVersionFormat, vcsExternalRegistry, and from the BASE row the
//     escrow aspect (generation overlaid from the form — see above), jira aspect (source projectKey stripped — the form supplies jiraProjectKey
//     and versionPrefix, which win), requiredTools, and the build aspect (merged with the form's
//     buildSystem);
//   - required-but-not-copied collections: artifactIds: [], teamcityProjects: [];
//   - never sent: id/version/timestamps/group/canEdit, override rows, vcsEntries,
//     source distribution artifacts, source jira.projectKey, jiraDisplayName.
//
// Scratch mode (no source): source-derived fields fall to their defaults
// (system: null, empty collections, archived: false).

// Strip projectKey (unique per component) and keep the rest of the Jira aspect,
// but only when something meaningful remains — a projectKey-only aspect must
// not turn into `jira: {}` on the new component.
function copyJiraAspect(jira: JiraAspect | null | undefined): JiraAspect | undefined {
  if (!jira) return undefined
  // Strip fields the create form has NO control for so "Create Similar" can't
  // silently carry them from the source (Codex #154 P1):
  //  - projectKey: always component-unique, never copied.
  //  - technical: adminOnly in baseline → a non-admin copy of a technical
  //    component would POST technical and hit the CRS create-rule 403.
  //  - versionFormat: stripped here, then re-applied from the form (which seeds it
  //    from the source in clone) via assignOrDelete — so clearing it in the form
  //    isn't silently overridden by the copied source value.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { projectKey, technical, versionFormat, ...rest } = jira
  const hasValue = Object.values(rest).some((v) => v != null)
  return hasValue ? rest : undefined
}

// The form indices the request actually sends per family — the single source of
// truth for the payload, the rule-message row shifts and the ≥1-row check.
export function sentDistributionRows(rows: CreateFormValues['distribution']) {
  const idx = <T>(list: readonly T[], keeps: (row: T) => boolean) => list.flatMap((r, i) => (keeps(r) ? [i] : []))
  return {
    maven: idx(rows.maven, (r) => r.groupPattern.trim() !== '' && r.artifactPattern.trim() !== ''),
    docker: idx(rows.docker, (r) => r.imageName.trim() !== ''),
    packages: idx(rows.packages, (r) => r.packageName.trim() !== ''),
    generic: idx(rows.generic, (r) => r.path.trim() !== ''),
  }
}

// Trims and drops fully blank rows; partial rows are blocked by the form schema before a submit.
function distributionPatch(
  rows: CreateFormValues['distribution'],
): Partial<BaseConfigurationRequest> {
  const sent = sentDistributionRows(rows)
  const mavenArtifacts = sent.maven.map((i) => {
    const r = rows.maven[i]!
    return {
      groupPattern: r.groupPattern.trim(),
      artifactPattern: r.artifactPattern.trim(),
      extension: r.extension?.trim() || null,
      classifier: r.classifier?.trim() || null,
    }
  })
  const dockerImages = sent.docker.map((i) => {
    const r = rows.docker[i]!
    return { imageName: r.imageName.trim(), flavor: r.flavor.trim() || null }
  })
  const packages = sent.packages.map((i) => {
    const r = rows.packages[i]!
    return { packageType: r.packageType, packageName: r.packageName.trim() }
  })
  const genericArtifacts = sent.generic.map((i) => ({ path: rows.generic[i]!.path.trim() }))
  const patch: Partial<BaseConfigurationRequest> = {}
  if (mavenArtifacts.length) patch.mavenArtifacts = mavenArtifacts
  if (dockerImages.length) patch.dockerImages = dockerImages
  if (packages.length) patch.packages = packages
  if (genericArtifacts.length) patch.genericArtifacts = genericArtifacts
  return patch
}

// Maps the dialog's base ownership rows to one base ArtifactIdRequest per row.
// Rows with a blank Group ID are skipped (empty result ⇒ no ownership mapping).
// Artifact tokens are only meaningful for EXPLICIT ("Specific artifacts"); the
// catch-all modes always send an empty token list.
function buildCreateOwnership(rows: CreateFormValues['ownership'] | undefined): ArtifactIdRequest[] {
  return (rows ?? [])
    .filter((row) => row.groupId.trim() !== '')
    .map((row) => ({
      versionRange: null,
      groupPattern: row.groupId.trim(),
      mode: row.mode,
      artifactTokens: row.mode === 'EXPLICIT' ? [...row.tokens] : [],
    }))
}

// Component-level fields whose presence on create is governed by field-config
// visibility. A hidden/readonly field must NOT be sent on create (matching the
// read-only create form) — including values copied from the source in "Create
// Similar" mode. Keys here are both the request keys and the `component.<field>`
// field-config field names — EXCEPT `systems`, whose FC key is the singular
// `component.system` (see the fcField mapping in the strip loop below).
// Structural/required fields (name, componentOwner,
// baseConfiguration, coordinate, archived, collections) are intentionally absent.
const VISIBILITY_GATED_CREATE_FIELDS = [
  'displayName', 'copyright', 'releaseManager', 'securityChampion',
  'distributionExplicit', 'distributionExternal', 'systems', 'clientCode',
  'solution', 'autoRelease', 'autoMerge', 'generateVulnerabilityIssues', 'productType', 'parentComponentName', 'releasesInDefaultBranch',
  'vcsExternalRegistry',
] as const

// The clientCode a create request will actually CARRY, which is not always the form
// field: a non-editable field is stripped from the payload, and when the component is
// not external the form value is ignored in favour of a cloned source's code. SYS-095
// makes the Component Key's legal charset depend on this value, so the form must
// validate against it — validating the raw form field accepts keys that CRS then 400s.
export function effectiveCreateClientCode(
  form: Pick<CreateFormValues, 'distributionExternal' | 'clientCode'>,
  source?: ComponentDetail,
  isFieldEditable: (field: string) => boolean = () => true,
): string | undefined {
  if (!isFieldEditable('clientCode')) return undefined
  return form.distributionExternal ? form.clientCode || undefined : (source?.clientCode ?? undefined)
}

export interface CreateFieldVisibility {
  labels?: FieldVisibility
  buildTasks?: FieldVisibility
}

function buildAspectFor(
  sourceBuild: BuildAspect | null | undefined,
  form: CreateFormValues,
  buildTasksVisibility: FieldVisibility,
): BuildAspect {
  const build: BuildAspect = { ...(sourceBuild ?? {}), buildSystem: form.buildSystem }
  // Only an editable field is sent: the registry rejects any build tasks the user may not edit,
  // even ones copied from a clone's source.
  const buildTasks = form.buildTasks.trim()
  if (buildTasksVisibility === 'editable' && buildTasks) build.buildTasks = buildTasks
  else delete build.buildTasks
  return build
}

function labelsFor(visibility: FieldVisibility, form: CreateFormValues, source?: ComponentDetail): string[] {
  if (visibility === 'editable') return [...form.labels]
  return visibility === 'readonly' ? [...(source?.labels ?? [])] : []
}

export function buildCreateRequest(
  form: CreateFormValues,
  source?: ComponentDetail,
  // Returns true if a `component.<field>` is editable (i.e. should be sent).
  // Defaults to "everything editable" so existing call-sites/tests are unchanged.
  isFieldEditable: (field: string) => boolean = () => true,
  // Editability of the nested `escrow.generation` field. It is NOT a top-level
  // `component.<field>`, so it is gated separately from `isFieldEditable` (whose
  // callers prefix `component.`). When false the form generation is ignored and
  // the source escrow (if any) is preserved unchanged (readonly case).
  escrowGenerationEditable = true,
  // Whether `escrow.generation` is field-config HIDDEN. Hidden means the field is
  // not part of a new component's escrow, so its value is stripped even from a
  // cloned source escrow — keeping the payload consistent with the hidden UI.
  escrowGenerationHidden = false,
  // Field-config visibility of the fields added at create: editable → the form value wins over a
  // cloned source's. Labels: readonly → the source's is kept, hidden → none. Build tasks: only
  // editable ones are sent.
  visibility: CreateFieldVisibility = {},
): ComponentCreateRequest {
  const labelsVisibility = visibility.labels ?? 'editable'
  const buildTasksVisibility = visibility.buildTasks ?? 'editable'
  const baseRow = source ? selectBaseRow(source) : undefined

  const req: ComponentCreateRequest = {
    name: form.name,
    displayName: form.displayName || undefined,
    componentOwner: form.componentOwner,
    // Source-derived general fields (null/[] defaults in scratch mode).
    productType: source?.productType ?? undefined,
    systems: [...form.systems],
    // clientCode is a General-step field for external components: the form wins
    // when external, otherwise the source value is preserved (non-external clone
    // semantics unchanged). A hidden/readonly field is stripped below regardless.
    clientCode: effectiveCreateClientCode(form, source, isFieldEditable),
    solution: source?.solution ?? undefined,
    parentComponentName: source?.parentComponentName ?? undefined,
    archived: false,
    // Never cloned: release automation must be opted in explicitly.
    autoRelease: false,
    // Never cloned. An external component is always on for generateVulnerabilityIssues (the server
    // rejects false), so only true is sent; for an internal one the server default (false) applies.
    autoMerge: false,
    generateVulnerabilityIssues: form.distributionExternal ? true : undefined,
    releaseManager: [...form.releaseManager],
    securityChampion: [...form.securityChampion],
    copyright: form.copyright || undefined,
    releasesInDefaultBranch: source?.releasesInDefaultBranch ?? undefined,
    labels: labelsFor(labelsVisibility, form, source),
    // jiraHotfixVersionFormat is intentionally never set on create: the create
    // form has no Hotfix Version Format field (hotfixes are always disabled at
    // creation — no hotfix branch yet), so it is left to the server default and
    // configured later in the editor once a hotfix branch exists.
    vcsExternalRegistry: source?.vcsExternalRegistry ?? undefined,
    distributionExplicit: form.distributionExplicit,
    distributionExternal: form.distributionExternal,
    docs: (source?.docs ?? []).map((d) => ({
      docComponentKey: d.docComponentKey,
      majorVersion: d.majorVersion ?? null,
    })),
    securityGroups: (source?.securityGroups ?? []).map((g) => ({
      groupType: g.groupType,
      groupName: g.groupName,
    })),
    // Base artifact-ownership from the dialog's ownership section (NOT copied from a source —
    // ownership is unique per component). Empty group ⇒ no mapping (server then has none).
    artifactIds: buildCreateOwnership(form.ownership),
    teamcityProjects: [],
  }

  // baseConfiguration is ALWAYS present: the form always supplies buildSystem.
  // In copy mode the build aspect inherits the source's other build fields
  // (e.g. gradleVersion) but the buildSystem comes from the form.
  const baseConfiguration: BaseConfigurationRequest = {
    build: buildAspectFor(baseRow?.build, form, buildTasksVisibility),
  }
  // Escrow aspect: copied from the source BASE row (clone), with the form's
  // `generation` overlaid when the escrow.generation field is editable and a
  // value was chosen (form WINS). The rest of the escrow aspect is preserved as
  // copied. Generation handling by field-config:
  //  - editable → the trimmed form value overlays the copied escrow;
  //  - readonly (not editable, not hidden) → the source escrow generation is kept;
  //  - hidden → generation is stripped even from the copied source escrow, so the
  //    payload matches the hidden UI (the rest of the escrow aspect is still copied).
  // An empty escrow (no fields left) is not attached.
  const escrowGeneration = escrowGenerationEditable ? form.escrowGeneration.trim() : ''
  if (baseRow?.escrow || escrowGeneration) {
    const escrow: EscrowAspect = {
      ...(baseRow?.escrow ?? {}),
      ...(escrowGeneration ? { generation: escrowGeneration } : {}),
    }
    if (escrowGenerationHidden) delete escrow.generation
    if (Object.keys(escrow).length > 0) baseConfiguration.escrow = escrow
  }
  // Jira aspect: start from the source's copied aspect (projectKey stripped), then overlay the
  // form's jiraProjectKey + versionPrefix (form wins). Only attach when something is present.
  const jira: JiraAspect = { ...(copyJiraAspect(baseRow?.jira) ?? {}) }
  if (form.jiraProjectKey.trim()) jira.projectKey = form.jiraProjectKey.trim()
  if (form.versionPrefix.trim()) jira.versionPrefix = form.versionPrefix.trim()
  // BASE jira version formats are fully FORM-DRIVEN — copy mode prefills the form
  // from the source, so assign the trimmed value or DELETE the value inherited
  // from copyJiraAspect. Otherwise clearing a format in "Create Similar" would
  // silently re-send the source value. Leading/derived materialization (prep §R6):
  //   - Minor MIRRORED → write the Line value into BOTH lineVersionFormat and
  //     minorVersionFormat (CRS/releng-lib's fallback direction is the reverse,
  //     line ?? minor, so the copy must be materialized, not derived);
  //   - Build MIRRORED → OMIT buildVersionFormat entirely (CRS falls back to
  //     Release server-side — the honest fallback, no materialization needed).
  const line = form.lineVersionFormat.trim()
  const minor = (form.minorSeparate ? form.minorVersionFormat : form.lineVersionFormat).trim()
  const release = form.releaseVersionFormat.trim()
  const build = form.buildSeparate ? form.buildVersionFormat.trim() : ''
  const assignOrDelete = (
    k:
      | 'lineVersionFormat'
      | 'minorVersionFormat'
      | 'releaseVersionFormat'
      | 'buildVersionFormat'
      | 'versionFormat',
    v: string,
  ) => {
    if (v) jira[k] = v
    else delete jira[k]
  }
  assignOrDelete('lineVersionFormat', line)
  assignOrDelete('minorVersionFormat', minor)
  assignOrDelete('releaseVersionFormat', release)
  assignOrDelete('buildVersionFormat', build)
  // Full/custom version-format wrapper. Required by CRS when versionPrefix is set;
  // form-driven like the other formats (assign the trimmed value or clear it).
  assignOrDelete('versionFormat', form.versionFormat.trim())
  if (Object.values(jira).some((v) => v != null)) baseConfiguration.jira = jira
  if (baseRow && baseRow.requiredTools.length > 0) {
    baseConfiguration.requiredTools = [...baseRow.requiredTools]
  }
  // Never gated by classification (CRS accepts any); the explicit+external ≥1 mirror is in portalCreateRules.
  Object.assign(baseConfiguration, distributionPatch(form.distribution))
  // VCS entry comes from the FORM ONLY (never the source — the repository is
  // unique per component) and only for VCS-requiring build systems.
  if (vcsBlockApplies(form.buildSystem)) {
    baseConfiguration.vcsEntries = [
      {
        vcsPath: form.vcsUrl.trim(),
        tag: form.vcsTag.trim() || undefined,
        branch: form.vcsBranch.trim() || undefined,
      },
    ]
  }

  req.baseConfiguration = baseConfiguration

  // Strip field-config hidden/readonly component fields so a non-editable field
  // is never sent on create — including a value copied from the source. The
  // server then applies its own default, matching the read-only create form.
  for (const field of VISIBILITY_GATED_CREATE_FIELDS) {
    // The `systems` request key maps to the field-config key `component.system`
    // (the API field was pluralized without renaming the FC key, which stays
    // singular in both CRS and Portal). Every other field's request key and FC
    // field name coincide.
    const fcField = field === 'systems' ? 'system' : field
    if (!isFieldEditable(fcField)) delete req[field as keyof ComponentCreateRequest]
  }

  // Drop keys left undefined (scratch mode where the source is absent) so the
  // request omits them entirely — `'productType' in req` stays false and the
  // wire shape means "server default", matching the legacy create payload.
  // `null` values (e.g. system) are intentional and preserved.
  for (const key of Object.keys(req) as (keyof ComponentCreateRequest)[]) {
    if (req[key] === undefined) delete req[key]
  }

  return req
}
