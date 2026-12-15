import { describe, it, expect } from 'vitest'
import { buildCreateRequest, sentDistributionRows, type CreateFormValues, type DistributionRows } from './buildCreateRequest'
import type { ComponentConfiguration, ComponentDetail } from '../types'

function makeForm(overrides: Partial<CreateFormValues> = {}): CreateFormValues {
  return {
    name: 'svc-new',
    displayName: 'Service New',
    buildSystem: 'MAVEN',
    componentOwner: 'owner@example.com',
    systems: [],
    distributionExplicit: false,
    distributionExternal: true,
    releaseManager: [],
    securityChampion: [],
    copyright: '',
    jiraProjectKey: '',
    versionPrefix: '',
    versionFormat: '$versionPrefix-$baseVersionFormat',
    minorVersionFormat: '',
    releaseVersionFormat: '',
    buildVersionFormat: '',
    lineVersionFormat: '',
    minorSeparate: false,
    buildSeparate: false,
    vcsUrl: 'ssh://git@host/proj/repo.git',
    vcsTag: '$module-$version',
    vcsBranch: 'master',
    clientCode: '',
    distribution: { maven: [], docker: [], packages: [], generic: [] },
    ownership: [{ groupId: '', mode: 'ALL', tokens: [] }],
    escrowGeneration: '',
    labels: [],
    buildTasks: '',
    ...overrides,
  }
}

function makeBaseRow(overrides: Partial<ComponentConfiguration> = {}): ComponentConfiguration {
  return {
    id: 'cfg-base',
    versionRange: '(,0),[0,)',
    rowType: 'BASE',
    overriddenAttribute: null,
    isSyntheticBase: false,
    build: null,
    escrow: null,
    jira: null,
    vcsEntries: [],
    mavenArtifacts: [],
    fileUrlArtifacts: [],
    dockerImages: [],
    packages: [],
    requiredTools: [],
    ...overrides,
  }
}

function makeSource(overrides: Partial<ComponentDetail> = {}): ComponentDetail {
  return {
    id: 'c-1',
    name: 'svc-alpha',
    displayName: 'Service Alpha',
    componentOwner: 'alice@example.com',
    productType: 'TYPE_A',
    systems: ['SYS1'],
    clientCode: 'CL1',
    archived: false,
    solution: true,
    parentComponentName: 'parent-svc',
    version: 7,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-02T00:00:00Z',
    releaseManager: ['rm-src'],
    securityChampion: ['sc-src'],
    copyright: 'ACME',
    releasesInDefaultBranch: true,
    labels: ['backend', 'internal'],
    jiraDisplayName: 'Alpha Service',
    jiraHotfixVersionFormat: '%d.%d.%d.%d',
    vcsExternalRegistry: 'registry-x',
    distributionExplicit: true,
    distributionExternal: false,
    group: { groupKey: 'org.example.legacy', isFake: false, role: 'MEMBER' },
    docs: [{ id: 'd-1', docComponentKey: 'docs-a', majorVersion: '1.x', sortOrder: 0 }],
    artifactIds: [{ id: 'a-1', groupPattern: 'org.x', mode: 'ALL', artifactTokens: [] }],
    securityGroups: [{ id: 'sg-1', groupType: 'LAS', groupName: 'las-alpha' }],
    teamcityProjects: [
      { id: 'tc-1', projectId: 'AlphaProject', projectUrl: 'https://tc/x', sortOrder: 0, validations: [] },
    ],
    configurations: [makeBaseRow({ build: { buildSystem: 'GRADLE', gradleVersion: '8.5' } })],
    canEdit: true,
    ...overrides,
  }
}

describe('buildCreateRequest — clientCode (external-gated)', () => {
  it('sends the form clientCode, overriding the source, when external', () => {
    const req = buildCreateRequest(
      makeForm({ distributionExternal: true, clientCode: 'FORM_CC' }),
      makeSource({ clientCode: 'SRC_CC' }),
    )
    expect(req.clientCode).toBe('FORM_CC')
  })

  it('falls back to the source clientCode and ignores the form value when not external', () => {
    const req = buildCreateRequest(
      makeForm({ distributionExternal: false, clientCode: 'FORM_CC' }),
      makeSource({ clientCode: 'SRC_CC' }),
    )
    expect(req.clientCode).toBe('SRC_CC')
  })

  it('omits clientCode when external but the form value is empty (scratch)', () => {
    const req = buildCreateRequest(makeForm({ distributionExternal: true, clientCode: '' }))
    expect('clientCode' in req).toBe(false)
  })

  it('never sends clientCode when the field is not editable (hidden/readonly)', () => {
    const req = buildCreateRequest(
      makeForm({ distributionExternal: true, clientCode: 'FORM_CC' }),
      makeSource({ clientCode: 'SRC_CC' }),
      (field) => field !== 'clientCode',
    )
    expect('clientCode' in req).toBe(false)
  })
})

describe('buildCreateRequest — vulnerability flags are never copied by a clone', () => {
  it('a clone source with both flags set: autoMerge is false and no opt-in key is sent', () => {
    const req = buildCreateRequest(
      makeForm({ distributionExternal: false }),
      makeSource({ autoMerge: true, generateVulnerabilityIssues: true, autoReleaseNoImpact: true, distributionExternal: false }),
    )
    expect('autoMerge' in req).toBe(false)
    expect('generateVulnerabilityIssues' in req).toBe(false)
    expect('autoReleaseNoImpact' in req).toBe(false)
  })
})

describe('buildCreateRequest — autoRelease', () => {
  it('defaults to false from scratch and is NOT copied from a clone source', () => {
    expect(buildCreateRequest(makeForm({ name: 'svc-new' })).autoRelease).toBe(false)
    expect(buildCreateRequest(makeForm({ name: 'svc-clone' }), makeSource({ autoRelease: true })).autoRelease).toBe(false)
  })

  it('is stripped when the field is hidden or readonly (not editable)', () => {
    const req = buildCreateRequest(makeForm({ name: 'svc-new' }), undefined, (field) => field !== 'autoRelease')
    expect('autoRelease' in req).toBe(false)
  })
})

describe('buildCreateRequest — generateVulnerabilityIssues + autoMerge', () => {
  it('neither vulnerability flag is sent on create for an internal component', () => {
    const req = buildCreateRequest(makeForm({ distributionExternal: false }))
    expect('generateVulnerabilityIssues' in req).toBe(false)
    expect('autoMerge' in req).toBe(false)
  })

  it('neither vulnerability flag is sent on create, even for an external component', () => {
    const req = buildCreateRequest(makeForm({ distributionExternal: true }))
    expect('generateVulnerabilityIssues' in req).toBe(false)
    expect('autoMerge' in req).toBe(false)
  })

  it('autoMerge is stripped when the field is hidden or readonly', () => {
    const req = buildCreateRequest(makeForm({ name: 'svc-new' }), undefined, (field) => field !== 'autoMerge')
    expect('autoMerge' in req).toBe(false)
  })
})

describe('buildCreateRequest — scratch mode (no source)', () => {
  it('builds the from-scratch payload mirroring the legacy CreateComponentDialog shape', () => {
    const req = buildCreateRequest(makeForm({ name: 'widget', displayName: 'Widget' }))
    expect(req).toMatchObject({
      name: 'widget',
      displayName: 'Widget',
      componentOwner: 'owner@example.com',
      systems: [],
      labels: [],
      docs: [],
      artifactIds: [],
      securityGroups: [],
      teamcityProjects: [],
      archived: false,
      distributionExplicit: false,
      distributionExternal: true,
      baseConfiguration: { build: { buildSystem: 'MAVEN' } },
    })
    expect('group' in req).toBe(false)
    expect('productType' in req).toBe(false)
  })

  it('omits empty displayName (undefined, not empty string)', () => {
    const req = buildCreateRequest(makeForm({ displayName: '' }))
    expect(req.displayName).toBeUndefined()
  })

  it('baseConfiguration is always present (form always supplies buildSystem)', () => {
    const req = buildCreateRequest(makeForm({ buildSystem: 'GRADLE' }))
    expect(req.baseConfiguration?.build?.buildSystem).toBe('GRADLE')
  })

  it('non-gated form sends no RM/SC values and no distribution lists when nothing is filled', () => {
    const req = buildCreateRequest(
      makeForm({ distributionExplicit: false, distributionExternal: true }),
    )
    expect(req.releaseManager).toEqual([])
    expect(req.securityChampion).toEqual([])
    const base = req.baseConfiguration!
    expect('mavenArtifacts' in base).toBe(false)
    expect('dockerImages' in base).toBe(false)
    expect('packages' in base).toBe(false)
  })
})

describe('buildCreateRequest — base artifact ownership', () => {
  it('EXPLICIT mode forwards the artifact tokens', () => {
    const req = buildCreateRequest(
      makeForm({ ownership: [{ groupId: 'org.x', mode: 'EXPLICIT', tokens: ['foo', 'bar'] }] }),
    )
    expect(req.artifactIds).toEqual([
      { versionRange: null, groupPattern: 'org.x', mode: 'EXPLICIT', artifactTokens: ['foo', 'bar'] },
    ])
  })

  it('catch-all modes send an empty token list even if tokens linger in form state', () => {
    const req = buildCreateRequest(
      makeForm({ ownership: [{ groupId: 'org.x', mode: 'ALL', tokens: ['stale'] }] }),
    )
    expect(req.artifactIds).toEqual([
      { versionRange: null, groupPattern: 'org.x', mode: 'ALL', artifactTokens: [] },
    ])
  })

  it('trims the Group ID before mapping it to a groupPattern', () => {
    const req = buildCreateRequest(
      makeForm({ ownership: [{ groupId: '  org.x  ', mode: 'ALL', tokens: [] }] }),
    )
    expect(req.artifactIds).toEqual([
      { versionRange: null, groupPattern: 'org.x', mode: 'ALL', artifactTokens: [] },
    ])
  })

  it('no group ⇒ no ownership mapping (tokens ignored)', () => {
    const req = buildCreateRequest(
      makeForm({ ownership: [{ groupId: '', mode: 'EXPLICIT', tokens: ['foo'] }] }),
    )
    expect(req.artifactIds).toEqual([])
  })

  it('emits one ArtifactIdRequest per non-blank group row (blank rows skipped)', () => {
    const req = buildCreateRequest(
      makeForm({
        ownership: [
          { groupId: 'org.a', mode: 'ALL', tokens: [] },
          { groupId: '', mode: 'ALL', tokens: ['ignored'] },
          { groupId: 'org.b', mode: 'EXPLICIT', tokens: ['svc-1', 'svc-2'] },
        ],
      }),
    )
    expect(req.artifactIds).toEqual([
      { versionRange: null, groupPattern: 'org.a', mode: 'ALL', artifactTokens: [] },
      { versionRange: null, groupPattern: 'org.b', mode: 'EXPLICIT', artifactTokens: ['svc-1', 'svc-2'] },
    ])
  })
})

describe('buildCreateRequest — distribution rows (per family, never gated)', () => {
  const withDistribution = (rows: Partial<DistributionRows>, gated = true) =>
    makeForm({
      ...(gated
        ? { distributionExplicit: true, distributionExternal: true, releaseManager: ['rm-a'], securityChampion: ['sc-a'], copyright: 'ACME' }
        : { distributionExplicit: false, distributionExternal: false }),
      distribution: { ...makeForm().distribution, ...rows },
    })

  it('maven rows → mavenArtifacts entries', () => {
    const req = buildCreateRequest(
      withDistribution({ maven: [{ groupPattern: 'org.acme', artifactPattern: 'svc' }, { groupPattern: 'org.acme.lib', artifactPattern: 'svc-lib' }] }),
    )
    expect(req.baseConfiguration?.mavenArtifacts).toEqual([
      { groupPattern: 'org.acme', artifactPattern: 'svc', extension: null, classifier: null },
      { groupPattern: 'org.acme.lib', artifactPattern: 'svc-lib', extension: null, classifier: null },
    ])
    expect('dockerImages' in req.baseConfiguration!).toBe(false)
    expect('packages' in req.baseConfiguration!).toBe(false)
  })

  it('maven extension and classifier are sent trimmed; blank → null', () => {
    const req = buildCreateRequest(
      withDistribution({
        maven: [
          { groupPattern: 'org.example.solution.acme', artifactPattern: 'neo-solution-acme', extension: ' tgz ', classifier: ' dist ' },
          { groupPattern: 'org.acme', artifactPattern: 'svc', extension: '   ', classifier: '' },
        ],
      }),
    )
    expect(req.baseConfiguration?.mavenArtifacts).toEqual([
      { groupPattern: 'org.example.solution.acme', artifactPattern: 'neo-solution-acme', extension: 'tgz', classifier: 'dist' },
      { groupPattern: 'org.acme', artifactPattern: 'svc', extension: null, classifier: null },
    ])
  })

  it('docker rows → dockerImages entries, flavor trimmed / blank → null', () => {
    const req = buildCreateRequest(
      withDistribution({ docker: [{ imageName: 'acme/svc', flavor: '  alpine  ' }, { imageName: 'acme/other', flavor: '   ' }] }),
    )
    expect(req.baseConfiguration?.dockerImages).toEqual([
      { imageName: 'acme/svc', flavor: 'alpine' },
      { imageName: 'acme/other', flavor: null },
    ])
    expect('mavenArtifacts' in req.baseConfiguration!).toBe(false)
  })

  it('package rows → packages entries with DEB/RPM type', () => {
    const req = buildCreateRequest(
      withDistribution({ packages: [{ packageType: 'RPM' as const, packageName: 'svc-pkg' }, { packageType: 'DEB' as const, packageName: 'svc-deb' }] }),
    )
    expect(req.baseConfiguration?.packages).toEqual([
      { packageType: 'RPM', packageName: 'svc-pkg' },
      { packageType: 'DEB', packageName: 'svc-deb' },
    ])
  })

  it('generic rows → genericArtifacts entries (trimmed path)', () => {
    const req = buildCreateRequest(
      withDistribution({ generic: [{ path: '  releases/svc/${version}/svc.jar  ' }, { path: 'downloads/svc/svc.zip' }] }),
    )
    expect(req.baseConfiguration?.genericArtifacts).toEqual([
      { path: 'releases/svc/${version}/svc.jar' },
      { path: 'downloads/svc/svc.zip' },
    ])
  })

  it('every filled family is sent regardless of the explicit+external classification', () => {
    const req = buildCreateRequest(
      withDistribution(
        {
          maven: [{ groupPattern: 'org.acme', artifactPattern: 'svc' }],
          docker: [{ imageName: 'acme/svc', flavor: '' }],
          packages: [{ packageType: 'DEB' as const, packageName: 'svc-pkg' }],
          generic: [{ path: 'releases/svc/svc.jar' }],
        },
        false,
      ),
    )
    expect(req.baseConfiguration?.mavenArtifacts).toEqual([
      { groupPattern: 'org.acme', artifactPattern: 'svc', extension: null, classifier: null },
    ])
    expect(req.baseConfiguration?.dockerImages).toEqual([{ imageName: 'acme/svc', flavor: null }])
    expect(req.baseConfiguration?.packages).toEqual([{ packageType: 'DEB', packageName: 'svc-pkg' }])
    expect(req.baseConfiguration?.genericArtifacts).toEqual([{ path: 'releases/svc/svc.jar' }])
  })

  it('fully blank rows are dropped from every family', () => {
    const req = buildCreateRequest(
      withDistribution({
        maven: [{ groupPattern: '', artifactPattern: '' }, { groupPattern: 'org.acme', artifactPattern: 'svc' }],
        docker: [{ imageName: '   ', flavor: 'alpine' }, { imageName: 'acme/svc', flavor: '' }],
        packages: [{ packageType: 'DEB' as const, packageName: '' }],
        generic: [{ path: '' }],
      }),
    )
    // The builder drops partial rows too; the schema blocks them on submit.
    expect(req.baseConfiguration?.mavenArtifacts).toEqual([
      { groupPattern: 'org.acme', artifactPattern: 'svc', extension: null, classifier: null },
    ])
    expect(req.baseConfiguration?.dockerImages).toEqual([{ imageName: 'acme/svc', flavor: null }])
    expect('packages' in req.baseConfiguration!).toBe(false)
    expect('genericArtifacts' in req.baseConfiguration!).toBe(false)
  })

  it('sentDistributionRows lists the form indices the request sends per family', () => {
    const rows = {
      maven: [
        { groupPattern: '', artifactPattern: 'svc' }, // partial — not sent
        { groupPattern: ' ', artifactPattern: ' ' }, // blank — not sent
        { groupPattern: 'org.acme', artifactPattern: 'svc' },
      ],
      docker: [{ imageName: 'acme/svc', flavor: '' }],
      packages: [
        { packageType: 'DEB' as const, packageName: '  ' }, // blank name — not sent
        { packageType: 'DEB' as const, packageName: 'svc-pkg' },
      ],
      generic: [{ path: 'releases/svc/svc.jar' }],
    }
    expect(sentDistributionRows(rows)).toEqual({
      maven: [2],
      docker: [0],
      packages: [1],
      generic: [0],
    })
  })

  it('an empty distribution sends no family lists at all', () => {
    const req = buildCreateRequest(withDistribution({}))
    expect('mavenArtifacts' in (req.baseConfiguration ?? {})).toBe(false)
    expect('dockerImages' in (req.baseConfiguration ?? {})).toBe(false)
    expect('packages' in (req.baseConfiguration ?? {})).toBe(false)
    expect('genericArtifacts' in (req.baseConfiguration ?? {})).toBe(false)
  })

  it('forwards RM/SC and copyright from the form when gated', () => {
    const req = buildCreateRequest(
      withDistribution({ maven: [{ groupPattern: 'org.acme', artifactPattern: 'svc' }] }),
    )
    expect(req.releaseManager).toEqual(['rm-a'])
    expect(req.securityChampion).toEqual(['sc-a'])
    expect(req.copyright).toBe('ACME')
  })

  it('emits form jiraProjectKey + versionPrefix onto baseConfiguration.jira', () => {
    const req = buildCreateRequest(makeForm({ jiraProjectKey: 'PROJ', versionPrefix: 'svc-new' }))
    expect(req.baseConfiguration?.jira).toMatchObject({ projectKey: 'PROJ', versionPrefix: 'svc-new' })
  })

  it('emits the full versionFormat onto baseConfiguration.jira (trimmed)', () => {
    const req = buildCreateRequest(makeForm({ versionFormat: '  $versionPrefix-$baseVersionFormat  ' }))
    expect(req.baseConfiguration?.jira?.versionFormat).toBe('$versionPrefix-$baseVersionFormat')
  })

  it('clones the source versionFormat unless the form clears it', () => {
    // Form value wins: a blank form versionFormat clears the copied source value
    // (the schema blocks a blank submit, but the builder must not silently re-send it).
    const source = makeSource({
      configurations: [makeBaseRow({ jira: { projectKey: 'SRC', versionFormat: '$versionPrefix-$baseVersionFormat' } })],
    })
    const req = buildCreateRequest(makeForm({ versionFormat: '' }), source)
    expect('versionFormat' in (req.baseConfiguration?.jira ?? {})).toBe(false)
  })

  it('maps the version formats onto the jira aspect (all pairs separate)', () => {
    const req = buildCreateRequest(
      makeForm({
        minorVersionFormat: '$major.$minor',
        minorSeparate: true,
        releaseVersionFormat: '$major.$minor.$service',
        buildVersionFormat: '$b',
        buildSeparate: true,
        lineVersionFormat: '$l',
      }),
    )
    expect(req.baseConfiguration?.jira).toMatchObject({
      minorVersionFormat: '$major.$minor',
      releaseVersionFormat: '$major.$minor.$service',
      buildVersionFormat: '$b',
      lineVersionFormat: '$l',
    })
  })

  it('never sets a hotfix format on create (no field; server default applies)', () => {
    const req = buildCreateRequest(
      makeForm({ lineVersionFormat: '$l', releaseVersionFormat: '$r' }),
      makeSource({ jiraHotfixVersionFormat: '%d.%d.%d.%d' }),
    )
    expect('jiraHotfixVersionFormat' in req).toBe(false)
    expect('hotfixVersionFormat' in (req.baseConfiguration?.jira ?? {})).toBe(false)
  })

  it('omits jira aspect entirely when no jira fields are set (scratch)', () => {
    const req = buildCreateRequest(makeForm({ jiraProjectKey: '', versionPrefix: '', versionFormat: '' }))
    expect('jira' in (req.baseConfiguration ?? {})).toBe(false)
  })
})

describe('buildCreateRequest — Line/Minor and Release/Build materialization (§R6)', () => {
  it('Minor MIRRORED materializes the Line value into BOTH stored fields', () => {
    const req = buildCreateRequest(
      makeForm({ lineVersionFormat: '$major', minorVersionFormat: '', minorSeparate: false }),
    )
    expect(req.baseConfiguration?.jira).toMatchObject({
      lineVersionFormat: '$major',
      minorVersionFormat: '$major',
    })
  })

  it('Minor SEPARATE keeps its own value distinct from Line', () => {
    const req = buildCreateRequest(
      makeForm({
        lineVersionFormat: '$major.x',
        minorVersionFormat: '$major.$minor',
        minorSeparate: true,
      }),
    )
    expect(req.baseConfiguration?.jira).toMatchObject({
      lineVersionFormat: '$major.x',
      minorVersionFormat: '$major.$minor',
    })
  })

  it('Build MIRRORED omits buildVersionFormat (CRS falls back to Release)', () => {
    const req = buildCreateRequest(
      makeForm({
        releaseVersionFormat: '$major.$minor.$service',
        buildVersionFormat: '',
        buildSeparate: false,
      }),
    )
    expect(req.baseConfiguration?.jira?.releaseVersionFormat).toBe('$major.$minor.$service')
    expect('buildVersionFormat' in (req.baseConfiguration?.jira ?? {})).toBe(false)
  })

  it('Build SEPARATE keeps its own value', () => {
    const req = buildCreateRequest(
      makeForm({
        releaseVersionFormat: '$major.$minor.$service',
        buildVersionFormat: '$major.$minor.$service.$fix',
        buildSeparate: true,
      }),
    )
    expect(req.baseConfiguration?.jira?.buildVersionFormat).toBe('$major.$minor.$service.$fix')
  })

  it('a Build value lingering in form state is dropped when mirrored', () => {
    const req = buildCreateRequest(
      makeForm({
        releaseVersionFormat: '$r',
        buildVersionFormat: '$stale',
        buildSeparate: false,
      }),
    )
    expect('buildVersionFormat' in (req.baseConfiguration?.jira ?? {})).toBe(false)
  })

  it('copy mode: collapsing Minor to mirror materializes Line, dropping the source Minor', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          jira: { projectKey: 'ALPHA', lineVersionFormat: '$major', minorVersionFormat: '$major.$minor' },
        }),
      ],
    })
    // User collapsed Minor back to mirroring Line (minorSeparate false) — Line
    // must be written into both fields, not the source's separate Minor.
    const req = buildCreateRequest(
      makeForm({ name: 'svc-clone', lineVersionFormat: '$major', minorSeparate: false }),
      src,
    )
    expect(req.baseConfiguration?.jira).toMatchObject({
      lineVersionFormat: '$major',
      minorVersionFormat: '$major',
    })
  })
})

describe('buildCreateRequest — VCS entry (legacy EscrowConfigValidator rule)', () => {
  it.each(['MAVEN', 'GOLANG'])('emits one vcsEntries row for %s (VCS-requiring build system)', (buildSystem) => {
    const req = buildCreateRequest(makeForm({ buildSystem }))
    expect(req.baseConfiguration?.vcsEntries).toEqual([
      { vcsPath: 'ssh://git@host/proj/repo.git', tag: '$module-$version', branch: 'master' },
    ])
  })

  it.each(['BS2_0', 'PROVIDED', 'ESCROW_PROVIDED_MANUALLY', 'ESCROW_NOT_SUPPORTED', 'WHISKEY'])(
    'sends NO vcsEntries for exempt build system %s even when the form carries values',
    (buildSystem) => {
      const req = buildCreateRequest(makeForm({ buildSystem }))
      expect('vcsEntries' in (req.baseConfiguration ?? {})).toBe(false)
    },
  )

  it('trims vcsPath and drops blank tag/branch instead of sending empty strings', () => {
    const req = buildCreateRequest(
      makeForm({ vcsUrl: '  ssh://git@host/proj/repo.git ', vcsTag: '  ', vcsBranch: '' }),
    )
    expect(req.baseConfiguration?.vcsEntries).toEqual([{ vcsPath: 'ssh://git@host/proj/repo.git' }])
  })

  it('copy mode: vcsEntries come from the FORM, never from the source BASE row', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          vcsEntries: [
            {
              id: 'v-1',
              name: null,
              vcsPath: 'ssh://git@host/src/SHOULD-NOT-APPEAR.git',
              branch: 'main',
              tag: 'src-tag',
              hotfixBranch: null,
              repositoryType: 'GIT',
              sortOrder: 0,
            },
          ],
        }),
      ],
    })
    const req = buildCreateRequest(makeForm({ buildSystem: 'GRADLE' }), src)
    expect(req.baseConfiguration?.vcsEntries).toEqual([
      { vcsPath: 'ssh://git@host/proj/repo.git', tag: '$module-$version', branch: 'master' },
    ])
  })

  it('exposes the rule helpers: vcsBlockApplies + deprecated set', async () => {
    const { vcsBlockApplies, DEPRECATED_BUILD_SYSTEMS, FALLBACK_VCS_BRANCH } = await import('./buildCreateRequest')
    expect(vcsBlockApplies('')).toBe(false)
    expect(vcsBlockApplies('MAVEN')).toBe(true)
    expect(vcsBlockApplies('SOME_FUTURE_SYSTEM')).toBe(true) // legacy default: everything else requires VCS
    expect(vcsBlockApplies('WHISKEY')).toBe(false)
    expect(DEPRECATED_BUILD_SYSTEMS.has('BS2_0')).toBe(true)
    expect(FALLBACK_VCS_BRANCH).toBe('master')
  })
})

describe('buildCreateRequest — escrow generation (form-supplied)', () => {
  it('scratch: a chosen generation lands on baseConfiguration.escrow.generation', () => {
    const req = buildCreateRequest(makeForm({ escrowGeneration: 'AUTO' }))
    expect(req.baseConfiguration?.escrow).toEqual({ generation: 'AUTO' })
  })

  it('scratch: an empty generation creates no escrow object', () => {
    const req = buildCreateRequest(makeForm({ escrowGeneration: '' }))
    expect('escrow' in (req.baseConfiguration ?? {})).toBe(false)
  })

  it('clone: the form generation overrides the source while the rest of the escrow aspect is kept', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          escrow: { generation: 'MANUAL', reusable: true, diskSpace: '10GB' },
        }),
      ],
    })
    const req = buildCreateRequest(makeForm({ name: 'svc-clone', escrowGeneration: 'AUTO' }), src)
    expect(req.baseConfiguration?.escrow).toEqual({ generation: 'AUTO', reusable: true, diskSpace: '10GB' })
  })

  it('clone: an empty generation keeps the source escrow (including its generation) unchanged', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({ build: { buildSystem: 'GRADLE' }, escrow: { generation: 'MANUAL', reusable: true } }),
      ],
    })
    const req = buildCreateRequest(makeForm({ name: 'svc-clone', escrowGeneration: '' }), src)
    expect(req.baseConfiguration?.escrow).toEqual({ generation: 'MANUAL', reusable: true })
  })

  it('does NOT send the form generation when the escrow.generation field is not editable (source escrow preserved)', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({ build: { buildSystem: 'GRADLE' }, escrow: { generation: 'MANUAL', reusable: true } }),
      ],
    })
    const req = buildCreateRequest(
      makeForm({ name: 'svc-clone', escrowGeneration: 'AUTO' }),
      src,
      () => true,
      false, // escrow.generation not editable
    )
    expect(req.baseConfiguration?.escrow).toEqual({ generation: 'MANUAL', reusable: true })
  })

  it('scratch: a chosen generation is dropped when the escrow.generation field is not editable', () => {
    const req = buildCreateRequest(makeForm({ escrowGeneration: 'AUTO' }), undefined, () => true, false)
    expect('escrow' in (req.baseConfiguration ?? {})).toBe(false)
  })

  it('clone: a HIDDEN generation is stripped from the copied source escrow (other fields kept)', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({ build: { buildSystem: 'GRADLE' }, escrow: { generation: 'MANUAL', reusable: true } }),
      ],
    })
    const req = buildCreateRequest(
      makeForm({ name: 'svc-clone', escrowGeneration: 'AUTO' }),
      src,
      () => true,
      false, // not editable
      true, // hidden
    )
    expect(req.baseConfiguration?.escrow).toEqual({ reusable: true })
  })

  it('clone: a HIDDEN generation with no other escrow fields leaves no escrow object', () => {
    const src = makeSource({
      configurations: [makeBaseRow({ build: { buildSystem: 'GRADLE' }, escrow: { generation: 'MANUAL' } })],
    })
    const req = buildCreateRequest(makeForm({ name: 'svc-clone' }), src, () => true, false, true)
    expect('escrow' in (req.baseConfiguration ?? {})).toBe(false)
  })

  it('trims the chosen generation before overlaying it', () => {
    const req = buildCreateRequest(makeForm({ escrowGeneration: '  AUTO  ' }))
    expect(req.baseConfiguration?.escrow).toEqual({ generation: 'AUTO' })
  })
})

describe('buildCreateRequest — copy mode (with source)', () => {
  const source = makeSource()

  it('copies source general fields and lists', () => {
    // A clone's form starts with the source's labels (initialValues); the form wins.
    const req = buildCreateRequest(makeForm({ name: 'svc-clone', labels: source.labels, systems: source.systems }), source)
    expect(req).toMatchObject({
      name: 'svc-clone',
      productType: 'TYPE_A',
      systems: ['SYS1'],
      // clientCode is external-gated and covered separately; this form is external
      // so it comes from the form, not the source.
      solution: true,
      parentComponentName: 'parent-svc',
      releasesInDefaultBranch: true,
      vcsExternalRegistry: 'registry-x',
      labels: ['backend', 'internal'],
      docs: [{ docComponentKey: 'docs-a', majorVersion: '1.x' }],
      securityGroups: [{ groupType: 'LAS', groupName: 'las-alpha' }],
      artifactIds: [],
      teamcityProjects: [],
    })
    expect('group' in req).toBe(false)
    expect('jiraDisplayName' in req).toBe(false)
    // Hotfix format is never carried on create (no field), even from a source
    // that defines one.
    expect('jiraHotfixVersionFormat' in req).toBe(false)
  })

  it('copy mode: drops the source jira technical flag (no create-form control); versionFormat is form-driven', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          jira: {
            projectKey: 'ALPHA',
            technical: true,
            versionFormat: 'SOURCE-FMT',
            lineVersionFormat: '$major.$minor',
          },
        }),
      ],
    })
    const req = buildCreateRequest(makeForm({ name: 'svc-clone', versionFormat: 'FORM-FMT' }), src)
    // technical is adminOnly in baseline — a non-admin "Create Similar" must not POST it (dropped).
    expect(req.baseConfiguration?.jira?.technical).toBeUndefined()
    // versionFormat is now a required create-form field: the form value wins over the source.
    expect(req.baseConfiguration?.jira?.versionFormat).toBe('FORM-FMT')
    // projectKey is never copied.
    expect(req.baseConfiguration?.jira?.projectKey).toBeUndefined()
  })

  it('form fields WIN over source: owner, displayName, flags, RM/SC, copyright', () => {
    const form = makeForm({
      name: 'svc-clone',
      displayName: 'Clone DN',
      componentOwner: 'form-owner@example.com',
      distributionExplicit: false,
      distributionExternal: false,
      releaseManager: ['rm-form'],
      securityChampion: ['sc-form'],
      copyright: 'FORM-CR',
    })
    const req = buildCreateRequest(form, source)
    expect(req.displayName).toBe('Clone DN')
    expect(req.componentOwner).toBe('form-owner@example.com')
    expect(req.distributionExplicit).toBe(false)
    expect(req.distributionExternal).toBe(false)
    expect(req.releaseManager).toEqual(['rm-form'])
    expect(req.securityChampion).toEqual(['sc-form'])
    expect(req.copyright).toBe('FORM-CR')
  })

  it('build aspect = source build merged with form buildSystem (gradleVersion kept, buildSystem from form)', () => {
    const req = buildCreateRequest(makeForm({ name: 'svc-clone', buildSystem: 'MAVEN' }), source)
    expect(req.baseConfiguration?.build).toEqual({ buildSystem: 'MAVEN', gradleVersion: '8.5' })
  })

  it('copies escrow / requiredTools from source; jira version formats are FORM-driven (copy mode prefills the form)', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          escrow: { reusable: true },
          jira: { projectKey: 'ALPHA', minorVersionFormat: '%d.%d' },
          requiredTools: ['tool-a'],
        }),
      ],
    })
    // The dialog prefills minorVersionFormat from the source into the form; a
    // source with a separate Minor seeds minorSeparate=true, so it stays distinct.
    const req = buildCreateRequest(
      makeForm({ name: 'svc-clone', minorVersionFormat: '%d.%d', minorSeparate: true }),
      src,
    )
    expect(req.baseConfiguration?.escrow).toEqual({ reusable: true })
    // versionFormat is the required form default (seeded from component-defaults).
    expect(req.baseConfiguration?.jira).toEqual({
      minorVersionFormat: '%d.%d',
      versionFormat: '$versionPrefix-$baseVersionFormat',
    })
    expect(req.baseConfiguration?.requiredTools).toEqual(['tool-a'])
  })

  it('copy mode: clearing a BASE jira version format drops it (not re-sent from the source)', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({ build: { buildSystem: 'GRADLE' }, jira: { projectKey: 'ALPHA', minorVersionFormat: '%d.%d' } }),
      ],
    })
    // User cleared the prefilled Minor Version Format → form blank → must NOT re-send the source value.
    const req = buildCreateRequest(makeForm({ name: 'svc-clone', minorVersionFormat: '' }), src)
    expect(req.baseConfiguration?.jira == null || !('minorVersionFormat' in req.baseConfiguration.jira)).toBe(true)
  })

  it('distribution rows are NEVER taken from source distribution artifacts', () => {
    const src = makeSource({
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          mavenArtifacts: [
            { id: 'm-1', groupPattern: 'org.src', artifactPattern: 'src', sortOrder: 0 },
          ],
        }),
      ],
    })
    // empty form distribution → no lists at all
    const req = buildCreateRequest(makeForm({ name: 'svc-clone' }), src)
    const base = req.baseConfiguration!
    expect('mavenArtifacts' in base).toBe(false)
    expect('dockerImages' in base).toBe(false)
    expect('packages' in base).toBe(false)
  })

  it('copy: form distribution rows land in baseConfiguration, source mavenArtifacts ignored', () => {
    const src = makeSource({
      distributionExplicit: true,
      distributionExternal: true,
      configurations: [
        makeBaseRow({
          build: { buildSystem: 'GRADLE' },
          mavenArtifacts: [
            { id: 'm-1', groupPattern: 'org.src', artifactPattern: 'SHOULD-NOT-APPEAR', sortOrder: 0 },
          ],
        }),
      ],
    })
    const form = makeForm({
      name: 'svc-clone',
      distributionExplicit: true,
      distributionExternal: true,
      releaseManager: ['rm-form'],
      securityChampion: ['sc-form'],
      distribution: { ...makeForm().distribution, docker: [{ imageName: 'acme/clone', flavor: '' }] },
    })
    const req = buildCreateRequest(form, src)
    expect(req.baseConfiguration?.dockerImages).toEqual([{ imageName: 'acme/clone', flavor: null }])
    expect('mavenArtifacts' in req.baseConfiguration!).toBe(false)
  })

  it('never leaks server-owned fields', () => {
    const req = buildCreateRequest(makeForm({ name: 'svc-clone' }), source)
    for (const key of ['id', 'version', 'createdAt', 'updatedAt', 'canEdit', 'canBeParent', 'group']) {
      expect(key in req, `${key} must be absent`).toBe(false)
    }
  })

  // Field-config visibility gating: a hidden/readonly component field must never
  // be sent on create — not from the form, and not copied from the source.
  it('strips a field-config hidden field (copyright) from the request, including the copied source value', () => {
    const req = buildCreateRequest(
      makeForm({ copyright: 'FORM-CR' }),
      makeSource({ copyright: 'SOURCE-CR' }),
      (field) => field !== 'copyright',
    )
    expect('copyright' in req).toBe(false)
  })

  it('strips a hidden source-only field (systems) from the request', () => {
    // The gate probes the field-config key `component.system` (singular) even
    // though the request key is `systems` — so a hidden `component.system`
    // strips the copied `systems` value on "Create Similar".
    const req = buildCreateRequest(makeForm(), makeSource({ systems: ['SYS1'] }), (field) => field !== 'system')
    expect('systems' in req).toBe(false)
  })

  it('keeps fields the visibility predicate marks editable', () => {
    const req = buildCreateRequest(makeForm({ copyright: 'KEEP' }), makeSource(), () => true)
    expect(req.copyright).toBe('KEEP')
  })

  // Copy-mode adminOnly gating (§P-4): a field non-editable for the current user
  // (e.g. External Registry, which is adminOnly) must NOT be copied from the
  // source — otherwise a non-admin's POST carries a value the server rejects.
  it('does not copy an adminOnly source value (vcsExternalRegistry) for a non-admin', () => {
    const req = buildCreateRequest(
      makeForm(),
      makeSource({ vcsExternalRegistry: 'registry-x' }),
      (field) => field !== 'vcsExternalRegistry',
    )
    expect('vcsExternalRegistry' in req).toBe(false)
  })
})

describe('buildCreateRequest — labels and build tasks', () => {
  const withBuildTasks = (buildTasks: string) =>
    makeSource({ configurations: [makeBaseRow({ build: { buildSystem: 'GRADLE', buildTasks } })] })

  it('sends the picked labels', () => {
    expect(buildCreateRequest(makeForm({ labels: ['sql', 'backend'] })).labels).toEqual(['sql', 'backend'])
  })

  it('sends no labels when none are picked', () => {
    expect(buildCreateRequest(makeForm()).labels).toEqual([])
  })

  it('in a clone the form labels win over the source', () => {
    const req = buildCreateRequest(makeForm({ labels: ['sql'] }), makeSource({ labels: ['backend', 'legacy'] }))
    expect(req.labels).toEqual(['sql'])
  })

  it('keeps the source labels when labels are readonly, and sends none when hidden', () => {
    const src = makeSource({ labels: ['backend'] })
    const form = makeForm({ labels: ['sql'] })
    expect(buildCreateRequest(form, src, undefined, true, false, { labels: 'readonly' }).labels).toEqual(['backend'])
    expect(buildCreateRequest(form, src, undefined, true, false, { labels: 'hidden' }).labels).toEqual([])
  })

  it('sends trimmed build tasks', () => {
    expect(buildCreateRequest(makeForm({ buildTasks: '  clean build ' })).baseConfiguration?.build?.buildTasks).toBe(
      'clean build',
    )
  })

  it('sends no build tasks when blank', () => {
    expect(buildCreateRequest(makeForm({ buildTasks: '  ' })).baseConfiguration?.build).not.toHaveProperty('buildTasks')
  })

  it('in a clone the form build tasks win; clearing them drops the copied value', () => {
    expect(
      buildCreateRequest(makeForm({ buildTasks: 'assemble' }), withBuildTasks('build')).baseConfiguration?.build
        ?.buildTasks,
    ).toBe('assemble')
    expect(buildCreateRequest(makeForm({ buildTasks: '' }), withBuildTasks('build')).baseConfiguration?.build).not.toHaveProperty(
      'buildTasks',
    )
  })

  it('sends no build tasks when readonly or hidden: the registry rejects a value the user may not edit', () => {
    for (const buildTasks of ['readonly', 'hidden'] as const) {
      const req = buildCreateRequest(makeForm({ buildTasks: 'x' }), withBuildTasks('build'), undefined, true, false, { buildTasks })
      expect(req.baseConfiguration?.build).not.toHaveProperty('buildTasks')
    }
  })

})


describe('SYS-107: selected systems in create requests', () => {
  it('SYS-107 sends multiple selected systems and an explicit empty selection', () => {
    expect(buildCreateRequest(makeForm({ systems: ['SYS3', 'SYS2'] })).systems).toEqual(['SYS3', 'SYS2'])
    expect(buildCreateRequest(makeForm({ systems: [] }), makeSource()).systems).toEqual([])
  })

  it('SYS-107 uses clone form edits instead of the original systems', () => {
    expect(buildCreateRequest(makeForm({ systems: ['SYS2'] }), makeSource()).systems).toEqual(['SYS2'])
  })

  it('SYS-107 omits systems when field policy prevents editing', () => {
    const request = buildCreateRequest(makeForm({ systems: ['SYS3'] }), undefined, (field) => field !== 'system')
    expect(request).not.toHaveProperty('systems')
  })
})
