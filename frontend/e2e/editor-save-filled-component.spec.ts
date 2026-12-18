import { test, expect, type Page } from '@playwright/test'

// ---------------------------------------------------------------------------
// Editor save of a fully filled component — real-CRS journey (NOT route-mocked),
// chromium-admin (picked up by the existing `editor-[^/]+` testMatch).
//
// Regression guard for "saving any field of a component that has a documentation
// link fails with Data integrity violation". The Portal re-sends `docs` whenever a
// General-tab field is saved (combineRequest merges only dirty slices, and the
// General/Misc slice carries docs), so a General save of a component whose docs
// are already stored must not collide with the stored doc rows. A Build-tab save
// sends no docs and does not exercise this path. No other spec saves a fully
// filled component.
//
// Journey:
//   1. seed a component with every editor section filled, the seed is checked
//      field by field against CREATE_BODY after the first GET;
//   2. visit every tab (each must be selected, with a non-empty panel) and save
//      nothing: the bar stays clean and the stored component is unchanged;
//   3. change Display Name on the General tab, save → the PATCH carries exactly
//      version, clearGroup, displayName and docs (both doc links), and only
//      displayName changes.
// ---------------------------------------------------------------------------

const SUFFIX = Date.now().toString(36)
const SUFFIX_UPPER = SUFFIX.toUpperCase()
const COMPONENT = `e2e-filled-${SUFFIX}`
const DOC_A = `e2e-filled-doc-a-${SUFFIX}`
const DOC_B = `e2e-filled-doc-b-${SUFFIX}`
// Must start with one of the stand's supported group prefixes.
const GAV_GROUP = 'org.octopusden.octopus.test'
const DISPLAY_NAME_AFTER = `E2E Filled ${SUFFIX} edited`
const SUPPORTED_RANGE = '[1.0,2.0)'

// CRS returns these arrays in PostgreSQL scan order, which is not stable between
// GETs, so they are compared as multisets; every other array keeps its order.
const UNORDERED_KEYS = new Set(['configurations', 'securityGroups', 'labels', 'systems', 'requiredTools'])

// Tabs that load their own data: a concrete element of the seed must show before
// the tab counts as rendered.
const TAB_DATA_MARKERS: Record<string, string> = {
  'Supported Versions': SUPPORTED_RANGE,
  Overrides: '20GB',
  'As Code': COMPONENT,
}

// The sidebar tabs a component with every section visible must offer (16 in all).
const EXPECTED_TABS = [
  'General',
  'Build',
  'VCS',
  'Jira',
  'Release Process',
  'Vulnerabilities',
  'Escrow',
  'Documentation',
  'Distribution',
  'Misc',
  'Supported Versions',
  'Overrides',
  'Docker',
  'Configurations',
  'History',
  'As Code',
]

// The body the component is created with. After the first GET the stored
// component must match every field here (toMatchObject); a field CRS hides or
// drops fails the seed check instead of passing silently.
const CREATE_BODY = {
  name: COMPONENT,
  displayName: `E2E Filled ${SUFFIX}`,
  componentOwner: 'e2e-admin',
  clientCode: `E2E_CLIENT_${SUFFIX_UPPER}`,
  copyright: 'companyName1',
  productType: 'PT_K',
  distributionExplicit: true,
  distributionExternal: false,
  autoRelease: true,
  autoMerge: true,
  autoReleaseNoImpact: true,
  generateVulnerabilityIssues: true,
  canBeParent: true,
  jiraDisplayName: `E2E Jira ${SUFFIX}`,
  jiraHotfixVersionFormat: '$major.$minor.$service.$fix',
  releasesInDefaultBranch: true,
  skipCommitCheck: true,
  labels: [`e2e-label-a-${SUFFIX}`, `e2e-label-b-${SUFFIX}`],
  systems: ['ALFA', 'CLASSIC'],
  releaseManager: [`e2e-rm-one-${SUFFIX}`, `e2e-rm-two-${SUFFIX}`],
  securityChampion: [`e2e-sc-one-${SUFFIX}`, `e2e-sc-two-${SUFFIX}`],
  securityGroups: [
    { groupName: `e2e-sg-read-${SUFFIX}`, groupType: 'read' },
    { groupName: `e2e-sg-write-${SUFFIX}`, groupType: 'write' },
  ],
  artifactIds: [
    { groupPattern: `${GAV_GROUP}.a${SUFFIX}`, mode: 'EXPLICIT', artifactTokens: [`e2e-tok-a-${SUFFIX}`] },
    { groupPattern: `${GAV_GROUP}.b${SUFFIX}`, mode: 'EXPLICIT', artifactTokens: [`e2e-tok-b-${SUFFIX}`] },
  ],
  docs: [
    { docComponentKey: DOC_A, majorVersion: '1.0' },
    { docComponentKey: DOC_B, majorVersion: null },
  ],
  baseConfiguration: {
    buildWorkingDirectory: 'aux',
    build: {
      buildSystem: 'MAVEN',
      javaVersion: '17',
      mavenVersion: '3.9',
      buildFilePath: 'pom.xml',
      buildTasks: 'clean install',
      projectVersion: '1.0',
      systemProperties: '-De2e=filled',
      requiredProject: true,
      deprecated: true,
    },
    vcsEntries: [
      {
        vcsPath: `E2E/filled-${SUFFIX}-main`,
        repositoryType: 'GIT',
        tag: '$module-$version',
        branch: 'main',
        hotfixBranch: 'hotfix',
        sourcePath: 'src',
      },
      {
        vcsPath: `E2E/filled-${SUFFIX}-aux`,
        repositoryType: 'GIT',
        tag: 'aux-$version',
        branch: 'develop',
        checkoutDirectory: 'aux',
      },
    ],
    mavenArtifacts: [
      { groupPattern: `${GAV_GROUP}.a${SUFFIX}`, artifactPattern: `e2e-filled-a-${SUFFIX}`, extension: 'jar' },
      { groupPattern: `${GAV_GROUP}.b${SUFFIX}`, artifactPattern: `e2e-filled-b-${SUFFIX}`, classifier: 'sources' },
    ],
    fileUrlArtifacts: [
      { url: `https://downloads.example.com/e2e/filled-${SUFFIX}-a.zip`, artifactId: 'e2e-a', classifier: 'bin' },
      { url: `https://downloads.example.com/e2e/filled-${SUFFIX}-b.zip` },
    ],
    dockerImages: [
      { imageName: `e2e/filled-${SUFFIX}-a`, flavor: 'slim' },
      { imageName: `e2e/filled-${SUFFIX}-b` },
    ],
    packages: [
      { packageType: 'DEB', packageName: `e2e-filled-deb-${SUFFIX}` },
      { packageType: 'RPM', packageName: `e2e-filled-rpm-${SUFFIX}` },
    ],
    genericArtifacts: [{ path: `e2e/filled/${SUFFIX}/a.tar.gz` }, { path: `e2e/filled/${SUFFIX}/b.tar.gz` }],
    requiredTools: ['ant', 'cmake'],
    buildToolBeans: [
      { beanType: 'oracleDatabase', toolType: 'ORA', settingsProperty: 'oracle.prop', versionPattern: '[11,)' },
      { beanType: 'odbc', versionPattern: '[1,)' },
    ],
    jira: {
      projectKey: `EF${SUFFIX_UPPER.slice(-6)}`,
      technical: true,
      versionPrefix: `e2e${SUFFIX}`,
      versionFormat: '$versionPrefix-$baseVersionFormat',
      lineVersionFormat: 'Line.$major.$minor',
      buildVersionFormat: '$major.$minor.$service.$fix',
      minorVersionFormat: '$major.$minor',
      releaseVersionFormat: '$major.$minor.$service',
    },
    escrow: {
      diskSpace: '10GB',
      buildTask: 'clean',
      reusable: true,
      generation: 'AUTO',
      providedDependencies: 'e2e-provided',
      additionalSources: 'e2e-sources',
      gradleIncludeConfigurations: 'compile',
      gradleExcludeConfigurations: 'test',
      gradleIncludeTestConfigurations: true,
    },
  },
}

// The BFF double-submits CSRF (CookieServerCsrfTokenRepository.withHttpOnlyFalse):
// state-changing /rest calls must echo the XSRF-TOKEN cookie in X-XSRF-TOKEN,
// exactly like the SPA's api client does. The cookie is set on the first
// response (csrfCookieWebFilter), so issue one GET before reading it.
async function mutationHeaders(page: Page): Promise<Record<string, string>> {
  await page.request.get('/rest/api/4/components?page=0&size=1')
  const token = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value
  return {
    'X-Requested-With': 'XMLHttpRequest',
    ...(token ? { 'X-XSRF-TOKEN': decodeURIComponent(token) } : {}),
  }
}

// The single save flow: click the sticky SaveBar "Save changes", then the
// "Review changes" dialog's "Confirm". One combined PATCH fires.
async function saveViaReviewBar(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Save changes' }).click()
  const dialog = page.getByRole('dialog', { name: /review changes/i })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
}

// The two texts the optimistic-lock path renders (lib/conflict.ts).
async function expectNoOptimisticConflictToast(page: Page): Promise<void> {
  await expect(page.getByText(/updated by another user/i)).not.toBeVisible()
  await expect(page.getByText('Save conflict')).not.toBeVisible()
}

type Row = { rowType: string; id?: string } & Record<string, unknown>
type Detail = {
  id: string
  version: number
  updatedAt?: string
  configurations: Row[]
  docs: { docComponentKey: string; majorVersion?: string | null }[]
  labels: string[]
  systems: string[]
  releaseManager: string[]
  securityChampion: string[]
  securityGroups: unknown[]
  artifactIds: unknown[]
} & Record<string, unknown>
type SupportedVersions = { all: boolean; ranges: string[] }

async function getDetail(page: Page, id: string): Promise<Detail> {
  const resp = await page.request.get(`/rest/api/4/components/${id}`)
  expect(resp.ok(), `cannot load component ${id} (HTTP ${resp.status()})`).toBeTruthy()
  return (await resp.json()) as Detail
}

async function getSupportedVersions(page: Page, id: string): Promise<SupportedVersions> {
  const resp = await page.request.get(`/rest/api/4/components/${id}/supported-versions`)
  expect(resp.ok(), `cannot load supported versions (HTTP ${resp.status()})`).toBeTruthy()
  return (await resp.json()) as SupportedVersions
}

function compareJson(a: unknown, b: unknown): number {
  const sa = JSON.stringify(a)
  const sb = JSON.stringify(b)
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

// Canonical form for comparison: arrays named in UNORDERED_KEYS are sorted, and
// nothing else changes. Child-row ids are kept, so a collection whose ids move
// between GETs fails the comparison instead of being hidden. The only fields
// dropped are the root `version` and `updatedAt`, which a save legitimately bumps.
function canonicalize(value: unknown, key?: string, root = true): unknown {
  if (Array.isArray(value)) {
    const items = value.map((v) => canonicalize(v, undefined, false))
    return key && UNORDERED_KEYS.has(key) ? items.sort(compareJson) : items
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (root && (k === 'version' || k === 'updatedAt')) continue
      out[k] = canonicalize(v, k, false)
    }
    return out
  }
  return value
}

test.describe('Editor save of a fully filled component (admin)', () => {
  const createdIds: string[] = []

  test('seed every section, save without changes, then save one field', async ({ page }) => {
    const api = page.request
    const headers = await mutationHeaders(page)

    // --- 1. seed -----------------------------------------------------------
    // The doc targets must be existing components.
    for (const name of [DOC_A, DOC_B]) {
      const resp = await api.post('/rest/api/4/components', {
        headers,
        data: {
          name,
          componentOwner: 'e2e-admin',
          baseConfiguration: { build: { buildSystem: 'MAVEN' } },
        },
      })
      expect(resp.ok(), `cannot create ${name} (HTTP ${resp.status()}): ${await resp.text()}`).toBeTruthy()
      createdIds.push(((await resp.json()) as { id: string }).id)
    }

    // Create accepts every field of CREATE_BODY except fieldOverrides, which
    // exist only on PATCH and are added by the second call.
    const createResp = await api.post('/rest/api/4/components', { headers, data: CREATE_BODY })
    expect(createResp.ok(), `cannot create ${COMPONENT} (HTTP ${createResp.status()}): ${await createResp.text()}`).toBeTruthy()
    const id = ((await createResp.json()) as { id: string }).id
    createdIds.push(id)

    // Supported versions are a separate endpoint: PUT one range after the create.
    const putRanges = await api.put(`/rest/api/4/components/${id}/supported-versions`, {
      headers,
      data: { ranges: [SUPPORTED_RANGE] },
    })
    expect(putRanges.ok(), `cannot set supported versions (HTTP ${putRanges.status()}): ${await putRanges.text()}`).toBeTruthy()

    const beforeOverrides = await getDetail(page, id)
    const patchOverrides = await api.patch(`/rest/api/4/components/${id}`, {
      headers,
      data: {
        version: beforeOverrides.version,
        clearGroup: false,
        // A mapping's version range must match an existing configuration range, and
        // the [1.0,2.0) override only exists once the overrides below are stored.
        artifactIds: [{ ...CREATE_BODY.artifactIds[0], versionRange: SUPPORTED_RANGE }, CREATE_BODY.artifactIds[1]],
        fieldOverrides: [
          { overriddenAttribute: 'escrow.diskSpace', versionRange: '[1.0,2.0)', value: '20GB' },
          {
            overriddenAttribute: 'distribution.docker',
            versionRange: '[2.0,3.0)',
            markerChildren: { dockerImages: [{ imageName: `e2e/override-${SUFFIX}` }] },
          },
        ],
      },
    })
    expect(patchOverrides.ok(), `cannot seed field overrides (HTTP ${patchOverrides.status()}): ${await patchOverrides.text()}`).toBeTruthy()

    // The stored component must match what was sent, field by field, and every
    // collection must have exactly the number of rows sent.
    const seeded = await getDetail(page, id)
    expect(seeded).toMatchObject({
      name: CREATE_BODY.name,
      displayName: CREATE_BODY.displayName,
      componentOwner: CREATE_BODY.componentOwner,
      clientCode: CREATE_BODY.clientCode,
      copyright: CREATE_BODY.copyright,
      productType: CREATE_BODY.productType,
      distributionExplicit: true,
      distributionExternal: false,
      autoRelease: true,
      autoMerge: true,
      autoReleaseNoImpact: true,
      generateVulnerabilityIssues: true,
      canBeParent: true,
      jiraDisplayName: CREATE_BODY.jiraDisplayName,
      jiraHotfixVersionFormat: CREATE_BODY.jiraHotfixVersionFormat,
      releasesInDefaultBranch: true,
      skipCommitCheck: true,
    })
    expect(seeded.docs.map((d) => ({ docComponentKey: d.docComponentKey, majorVersion: d.majorVersion ?? null }))).toEqual(
      CREATE_BODY.docs.map((d) => ({ docComponentKey: d.docComponentKey, majorVersion: d.majorVersion })),
    )
    // Unordered collections: exact length plus every sent value. CRS does not
    // guarantee their order.
    expect(seeded.labels).toHaveLength(CREATE_BODY.labels.length)
    expect(seeded.labels).toEqual(expect.arrayContaining(CREATE_BODY.labels))
    expect(seeded.systems).toHaveLength(CREATE_BODY.systems.length)
    expect(seeded.systems).toEqual(expect.arrayContaining(CREATE_BODY.systems))
    expect(seeded.securityGroups).toHaveLength(CREATE_BODY.securityGroups.length)
    expect(seeded.securityGroups).toEqual(
      expect.arrayContaining(CREATE_BODY.securityGroups.map((g) => expect.objectContaining(g))),
    )
    // Ordered by sortOrder (the send order): compared as lists.
    expect(seeded.releaseManager).toEqual(CREATE_BODY.releaseManager)
    expect(seeded.securityChampion).toEqual(CREATE_BODY.securityChampion)
    expect(seeded.artifactIds).toHaveLength(CREATE_BODY.artifactIds.length)
    // Order-independent: CRS returns the mappings grouped by version range, not in send order.
    expect(seeded.artifactIds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...CREATE_BODY.artifactIds[0], versionRange: SUPPORTED_RANGE }),
        expect.objectContaining(CREATE_BODY.artifactIds[1]),
      ]),
    )

    const base = seeded.configurations.find((r) => r.rowType === 'BASE')
    expect(base, 'no BASE configuration row').toBeTruthy()
    expect(base).toMatchObject({
      buildWorkingDirectory: CREATE_BODY.baseConfiguration.buildWorkingDirectory,
      build: CREATE_BODY.baseConfiguration.build,
      jira: CREATE_BODY.baseConfiguration.jira,
      escrow: CREATE_BODY.baseConfiguration.escrow,
    })
    expect(base!.vcsEntries).toMatchObject(CREATE_BODY.baseConfiguration.vcsEntries)
    expect(base!.mavenArtifacts).toMatchObject(CREATE_BODY.baseConfiguration.mavenArtifacts)
    expect(base!.fileUrlArtifacts).toMatchObject(CREATE_BODY.baseConfiguration.fileUrlArtifacts)
    expect(base!.dockerImages).toMatchObject(CREATE_BODY.baseConfiguration.dockerImages)
    expect(base!.packages).toMatchObject(CREATE_BODY.baseConfiguration.packages)
    expect(base!.genericArtifacts).toMatchObject(CREATE_BODY.baseConfiguration.genericArtifacts)
    expect(base!.buildToolBeans).toMatchObject(CREATE_BODY.baseConfiguration.buildToolBeans)
    expect(base!.requiredTools).toHaveLength(CREATE_BODY.baseConfiguration.requiredTools.length)
    expect(base!.requiredTools).toEqual(expect.arrayContaining(CREATE_BODY.baseConfiguration.requiredTools))

    // The two override rows: the scalar and the marker, each with its attribute, range and value.
    const overrideRows = seeded.configurations.filter((r) => r.rowType !== 'BASE')
    expect(overrideRows).toHaveLength(2)
    expect(overrideRows).toEqual(
      expect.arrayContaining([
        // A scalar row keeps its value in the block of its attribute; a marker row in its children.
        expect.objectContaining({
          rowType: 'SCALAR_OVERRIDE',
          overriddenAttribute: 'escrow.diskSpace',
          versionRange: '[1.0,2.0)',
          escrow: expect.objectContaining({ diskSpace: '20GB' }),
        }),
        expect.objectContaining({
          rowType: 'MARKER',
          overriddenAttribute: 'distribution.docker',
          versionRange: '[2.0,3.0)',
          dockerImages: [expect.objectContaining({ imageName: `e2e/override-${SUFFIX}` })],
        }),
      ]),
    )

    const supportedBefore = await getSupportedVersions(page, id)
    expect(supportedBefore).toMatchObject({ all: false, ranges: [SUPPORTED_RANGE] })

    // --- 2. visit every tab, save nothing ---------------------------------
    const before = seeded
    await page.goto(`/components/${id}`, { waitUntil: 'networkidle' })
    const tabs = page.getByRole('tab')
    const tabCount = await tabs.count()
    const tabNames: string[] = []
    for (let i = 0; i < tabCount; i += 1) {
      const tab = tabs.nth(i)
      await tab.click()
      const name = ((await tab.textContent()) ?? '').trim()
      tabNames.push(name)
      await expect(tab, `tab "${name}" is not selected after the click`).toHaveAttribute('aria-selected', 'true')
      const panel = page.getByRole('tabpanel')
      await expect(panel, `tab "${name}" shows no visible panel`).toBeVisible()
      await expect(panel, `tab "${name}" has an empty panel`).not.toHaveText(/^\s*$/)
      const marker = Object.entries(TAB_DATA_MARKERS).find(([label]) => name.startsWith(label))
      if (marker) await expect(panel, `tab "${name}" did not load its data`).toContainText(marker[1])
      // History loads audit rows; the CREATE badge of this component's own create row is the marker.
      if (name.startsWith('History')) {
        await expect(panel.getByText('CREATE', { exact: true }).first(), 'History shows no CREATE row').toBeVisible()
      }
    }
    for (const expectedName of EXPECTED_TABS) {
      expect(
        tabNames.some((n) => n.startsWith(expectedName)),
        `expected tab "${expectedName}" is missing; tabs: ${tabNames.join(' | ')}`,
      ).toBeTruthy()
    }
    await expect(
      page.getByText('All changes saved'),
      'visiting every tab made the form dirty without any user edit',
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled()

    expect(canonicalize(await getDetail(page, id))).toEqual(canonicalize(before))
    expect(await getSupportedVersions(page, id)).toEqual(supportedBefore)

    // --- 3. change one General field and save -------------------------------
    await page.getByRole('tab', { name: /^General\b/ }).click()
    await page.getByLabel(/^display name/i).fill(DISPLAY_NAME_AFTER)
    const patch = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/rest/api/4/components/${id}`,
    )
    await saveViaReviewBar(page)
    const patchResp = await patch
    const patchBody = await patchResp.text()
    const sent = patchResp.request().postDataJSON() as Record<string, unknown>
    // The General save must re-send both doc links and nothing else beyond the
    // version, the clear flag and the edited name; without the docs the bug path
    // is not exercised.
    expect(Object.keys(sent).sort(), 'PATCH body keys').toEqual(['clearGroup', 'displayName', 'docs', 'version'])
    expect(sent.docs, 'PATCH body carries the doc links').toEqual([
      { docComponentKey: DOC_A, majorVersion: '1.0' },
      { docComponentKey: DOC_B, majorVersion: null },
    ])
    expect(
      patchResp.ok(),
      `save rejected: PATCH HTTP ${patchResp.status()}: ${patchBody}`,
    ).toBeTruthy()
    await expect(page.getByText('Component saved').first()).toBeVisible({ timeout: 10_000 })
    await expectNoOptimisticConflictToast(page)

    const after = await getDetail(page, id)
    const expected = JSON.parse(JSON.stringify(before)) as Detail
    expected.displayName = DISPLAY_NAME_AFTER
    expect(canonicalize(after)).toEqual(canonicalize(expected))
    expect(await getSupportedVersions(page, id)).toEqual(supportedBefore)
  })

  test.afterAll(async ({ playwright }) => {
    if (createdIds.length === 0) return
    const use = test.info().project.use
    const ctx = await playwright.request.newContext({
      baseURL: use.baseURL,
      storageState: use.storageState as string | undefined,
    })
    try {
      await ctx.get('/rest/api/4/components?page=0&size=1')
      const token = (await ctx.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value
      const headers = {
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? { 'X-XSRF-TOKEN': decodeURIComponent(token) } : {}),
      }
      // Try every component: one failed delete must not leave the others active.
      const failures: string[] = []
      for (const id of createdIds) {
        const del = await ctx.delete(`/rest/api/4/components/${id}`, { headers })
        if (!del.ok()) failures.push(`${id} (HTTP ${del.status()})`)
      }
      expect(failures, 'cleanup delete failed for').toEqual([])
    } finally {
      await ctx.dispose()
    }
  })
})
