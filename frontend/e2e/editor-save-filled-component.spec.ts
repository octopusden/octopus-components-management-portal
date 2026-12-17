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
//   1. seed a component with every editor section filled (docs, ownership,
//      people, labels, systems, security groups, VCS, build, required tools,
//      distribution, Jira, escrow, vulnerability automation, field overrides);
//   2. save without changes (visit every tab) → the bar stays clean and the
//      stored component is the same;
//   3. change Display Name on the General tab, save → the PATCH carries both
//      doc links and only displayName changes.
// ---------------------------------------------------------------------------

const SUFFIX = Date.now().toString(36)
const SUFFIX_UPPER = SUFFIX.toUpperCase()
const COMPONENT = `e2e-filled-${SUFFIX}`
const DOC_A = `e2e-filled-doc-a-${SUFFIX}`
const DOC_B = `e2e-filled-doc-b-${SUFFIX}`
// Must start with one of the stand's supported group prefixes.
const GAV_GROUP = 'org.octopusden.octopus.test'
const BUILD_FILE_PATH_BEFORE = 'pom.xml'
const DISPLAY_NAME_AFTER = `E2E Filled ${SUFFIX} edited`

// CRS returns these arrays in PostgreSQL scan order, which is not stable between
// GETs, so they are compared as multisets; every other array keeps its order.
const UNORDERED_KEYS = new Set(['configurations', 'securityGroups', 'labels', 'systems', 'requiredTools'])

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
type Detail = { id: string; version: number; configurations: Row[] } & Record<string, unknown>

async function getDetail(page: Page, id: string): Promise<Detail> {
  const resp = await page.request.get(`/rest/api/4/components/${id}`)
  expect(resp.ok(), `cannot load component ${id} (HTTP ${resp.status()})`).toBeTruthy()
  return (await resp.json()) as Detail
}

function compareJson(a: unknown, b: unknown): number {
  const sa = JSON.stringify(a)
  const sb = JSON.stringify(b)
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

// Canonical form for comparison. Arrays named in UNORDERED_KEYS are sorted;
// everything else is left as returned. With `volatile` true it also drops the
// top-level `version` and `updatedAt`, and the `id` of every child row.
function canonicalize(value: unknown, volatile: boolean, key?: string, inArray = false, root = true): unknown {
  if (Array.isArray(value)) {
    const items = value.map((v) => canonicalize(v, volatile, undefined, true, false))
    return key && UNORDERED_KEYS.has(key) ? items.sort(compareJson) : items
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (volatile && inArray && k === 'id') continue
      if (volatile && root && (k === 'version' || k === 'updatedAt')) continue
      out[k] = canonicalize(v, volatile, k, false, false)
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
    // Doc targets must be existing components.
    for (const name of [DOC_A, DOC_B]) {
      const resp = await api.post('/rest/api/4/components', {
        headers,
        data: { name, componentOwner: 'e2e-admin', baseConfiguration: { build: { buildSystem: 'MAVEN' } } },
      })
      expect(resp.ok(), `cannot create doc target ${name} (HTTP ${resp.status()}): ${await resp.text()}`).toBeTruthy()
      createdIds.push(((await resp.json()) as { id: string }).id)
    }

    // Create accepts every section below except fieldOverrides, which exist
    // only on PATCH and are added by the second call.
    const createResp = await api.post('/rest/api/4/components', {
      headers,
      data: {
        name: COMPONENT,
        displayName: `E2E Filled ${SUFFIX}`,
        componentOwner: 'e2e-admin',
        clientCode: `E2E_CLIENT_${SUFFIX_UPPER}`,
        copyright: 'companyName1',
        distributionExplicit: true,
        distributionExternal: false,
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
        autoMerge: true,
        autoReleaseNoImpact: true,
        generateVulnerabilityIssues: true,
        baseConfiguration: {
          build: {
            buildSystem: 'MAVEN',
            javaVersion: '17',
            mavenVersion: '3.9',
            buildFilePath: BUILD_FILE_PATH_BEFORE,
            buildTasks: 'clean install',
            projectVersion: '1.0',
            systemProperties: '-De2e=filled',
            requiredProject: true,
          },
          vcsEntries: [
            { vcsPath: `E2E/filled-${SUFFIX}-main`, repositoryType: 'GIT', tag: '$module-$version', branch: 'main' },
            { vcsPath: `E2E/filled-${SUFFIX}-aux`, repositoryType: 'GIT', tag: 'aux-$version', branch: 'develop', checkoutDirectory: 'aux' },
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
            technical: false,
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
            gradleIncludeTestConfigurations: false,
          },
        },
      },
    })
    expect(createResp.ok(), `cannot create ${COMPONENT} (HTTP ${createResp.status()}): ${await createResp.text()}`).toBeTruthy()
    const id = ((await createResp.json()) as { id: string }).id
    createdIds.push(id)

    const beforeOverrides = await getDetail(page, id)
    const patchOverrides = await api.patch(`/rest/api/4/components/${id}`, {
      headers,
      data: {
        version: beforeOverrides.version,
        clearGroup: false,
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

    // Every collection is non-empty in the GET body.
    const seeded = await getDetail(page, id)
    const base = seeded.configurations.find((r) => r.rowType === 'BASE')
    expect(base, 'no BASE configuration row').toBeTruthy()
    const nonEmpty: Record<string, unknown> = {
      docs: seeded.docs,
      artifactIds: seeded.artifactIds,
      labels: seeded.labels,
      systems: seeded.systems,
      releaseManager: seeded.releaseManager,
      securityChampion: seeded.securityChampion,
      securityGroups: seeded.securityGroups,
      'base.vcsEntries': base!.vcsEntries,
      'base.requiredTools': base!.requiredTools,
      'base.buildToolBeans': base!.buildToolBeans,
      'base.mavenArtifacts': base!.mavenArtifacts,
      'base.fileUrlArtifacts': base!.fileUrlArtifacts,
      'base.dockerImages': base!.dockerImages,
      'base.packages': base!.packages,
      'base.genericArtifacts': base!.genericArtifacts,
      'override rows': seeded.configurations.filter((r) => r.rowType !== 'BASE'),
    }
    for (const [name, value] of Object.entries(nonEmpty)) {
      expect(Array.isArray(value) ? value.length : 0, `seed left "${name}" empty`).toBeGreaterThan(0)
    }

    expect(seeded.autoMerge).toBe(true)
    expect(seeded.autoReleaseNoImpact).toBe(true)
    expect(seeded.generateVulnerabilityIssues).toBe(true)

    // --- 2. save without changes --------------------------------------------
    const before = seeded
    await page.goto(`/components/${id}`, { waitUntil: 'networkidle' })
    const tabs = page.getByRole('tab')
    const tabCount = await tabs.count()
    expect(tabCount, 'no editor tabs rendered').toBeGreaterThan(0)
    for (let i = 0; i < tabCount; i += 1) {
      const tab = tabs.nth(i)
      if (!(await tab.isEnabled())) continue
      await tab.click()
      await page.waitForLoadState('networkidle')
    }
    await expect(
      page.getByText('All changes saved'),
      'visiting every tab made the form dirty without any user edit',
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled()

    expect(canonicalize(await getDetail(page, id), false)).toEqual(canonicalize(before, false))

    // --- 3. change one General field and save -------------------------------
    await page.getByRole('tab', { name: /^General\b/ }).click()
    await page.getByLabel(/^display name/i).fill(DISPLAY_NAME_AFTER)
    const patch = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/rest/api/4/components/${id}`,
    )
    await saveViaReviewBar(page)
    const patchResp = await patch
    const patchBody = await patchResp.text()
    // The General save must re-send both doc links; without them the bug path is not exercised.
    const sent = patchResp.request().postDataJSON() as { docs?: unknown }
    expect(sent.docs, 'PATCH body carries no docs').toEqual([
      { docComponentKey: DOC_A, majorVersion: '1.0' },
      { docComponentKey: DOC_B, majorVersion: null },
    ])
    expect(
      patchResp.ok(),
      `save rejected: PATCH HTTP ${patchResp.status()} (body keys: ${Object.keys(sent).join(', ')}): ${patchBody}`,
    ).toBeTruthy()
    await expect(page.getByText('Component saved').first()).toBeVisible({ timeout: 10_000 })
    await expectNoOptimisticConflictToast(page)

    const after = await getDetail(page, id)
    const expected = JSON.parse(JSON.stringify(before)) as Detail
    expected.displayName = DISPLAY_NAME_AFTER
    expect(canonicalize(after, true)).toEqual(canonicalize(expected, true))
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
      for (const id of createdIds) {
        const del = await ctx.delete(`/rest/api/4/components/${id}`, { headers })
        expect(del.ok(), `cleanup delete failed (HTTP ${del.status()}) for ${id}`).toBeTruthy()
      }
    } finally {
      await ctx.dispose()
    }
  })
})
