import { describe, it, expect } from 'vitest'
import { buildUpdateRequest, type FieldVisibilities, type DirtyFlags } from './buildUpdateRequest'
import type { ComponentDetail } from '../types'
import type { GeneralFormValues } from '../../components/editor/GeneralTab'

function makeComponent(overrides: Partial<ComponentDetail> = {}): ComponentDetail {
  return {
    id: 'c-1',
    name: 'svc-alpha',
    displayName: 'Service Alpha',
    componentOwner: 'alice',
    productType: 'TYPE_A',
    systems: ['SYS1'],
    clientCode: null,
    archived: false,
    solution: false,
    parentComponentName: null,
    version: 1,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-02T00:00:00Z',
    labels: [],
    docs: [],
    artifactIds: [],
    securityGroups: [],
    teamcityProjects: [],
    configurations: [],
    ...overrides,
  }
}

function makeValues(overrides: Partial<GeneralFormValues> = {}): GeneralFormValues {
  return {
    name: 'svc-alpha',
    displayName: 'Service Alpha',
    componentOwner: 'alice',
    productType: 'TYPE_A',
    // systems: string[] both in the form and on the wire — mirrors labels
    // exactly (multi-value via chips UX).
    systems: ['SYS1'],
    clientCode: '',
    solution: false,
    archived: false,
    testComponent: false,
    parentComponentName: '',
    canBeParent: false,
    autoRelease: false,
    generateVulnerabilityIssues: false,
    autoMerge: false,
    autoReleaseNoImpact: false,
    releaseManager: [],
    securityChampion: [],
    copyright: '',
    labels: [],
    docs: [],
    artifactIds: [],
    ...overrides,
  }
}

const EDITABLE: FieldVisibilities = {
  displayName: 'editable',
  componentOwner: 'editable',
  systems: 'editable',
  clientCode: 'editable',
  releaseManager: 'editable',
  securityChampion: 'editable',
  copyright: 'editable',
  canBeParent: 'editable',
  autoRelease: 'editable',
  autoMerge: 'editable',
  generateVulnerabilityIssues: 'editable',
  autoReleaseNoImpact: 'editable',
  labels: 'editable',
  solution: 'editable',
}

const NO_DIRTY: DirtyFlags = {}

describe('buildUpdateRequest — contract baseline', () => {
  it('untouched form on an empty component emits clearGroup:false + version + omits volatile fields', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent(),
      values: makeValues(),
      visibilities: EDITABLE,
      dirtyFields: NO_DIRTY,
    })
    expect(req.version).toBe(1)
    expect(req.clearGroup).toBe(false)
    // dirtyFields untouched → solution, archived, name omitted
    expect(req.solution).toBeUndefined()
    expect(req.archived).toBeUndefined()
    expect(req.name).toBeUndefined()
    // No prior lists → no list patches
    expect(req.docs).toBeUndefined()
    expect(req.artifactIds).toBeUndefined()
    expect(req.group).toBeUndefined()
  })
})

describe('buildUpdateRequest — field-config hidden visibility', () => {
  it('hidden displayName + componentOwner + systems + clientCode + labels → fields omitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent(),
      values: makeValues({
        displayName: 'X',
        componentOwner: 'Y',
        systems: ['A'],
        clientCode: 'C',
        labels: ['x', 'y'],
      }),
      visibilities: {
        ...EDITABLE,
        displayName: 'hidden',
        componentOwner: 'hidden',
        systems: 'hidden',
        clientCode: 'hidden',
        labels: 'hidden',
      },
      dirtyFields: { systems: true, labels: true },
    })
    expect(req.displayName).toBeUndefined()
    expect(req.componentOwner).toBeUndefined()
    expect(req.systems).toBeUndefined()
    expect(req.clientCode).toBeUndefined()
    expect(req.labels).toBeUndefined()
  })

})

describe('buildUpdateRequest — displayName (nullable + value-compare)', () => {
  // `dirtyFields.displayName` is passed by the page as "interacted" (dirty OR touched);
  // buildUpdateRequest then value-compares against the persisted displayName.
  it('clear (interacted, blank, server had a value) → emits "" (server clears to null)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ displayName: 'Service Alpha' }),
      values: makeValues({ displayName: '' }),
      visibilities: EDITABLE,
      dirtyFields: { displayName: true },
    })
    expect(req.displayName).toBe('')
  })

  it('unchanged (interacted but equal to persisted) → omitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ displayName: 'Service Alpha' }),
      values: makeValues({ displayName: 'Service Alpha' }),
      visibilities: EDITABLE,
      dirtyFields: { displayName: true },
    })
    expect(req.displayName).toBeUndefined()
  })

  it('edit (interacted, new distinct value) → emits the trimmed value', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ displayName: 'Service Alpha' }),
      values: makeValues({ displayName: '  New Name  ' }),
      visibilities: EDITABLE,
      dirtyFields: { displayName: true },
    })
    expect(req.displayName).toBe('New Name')
  })

  it('set on a component whose displayName was null → emits the value', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ displayName: null }),
      values: makeValues({ displayName: 'First Name' }),
      visibilities: EDITABLE,
      dirtyFields: { displayName: true },
    })
    expect(req.displayName).toBe('First Name')
  })

  it('not interacted (dirty/touched false) → omitted regardless of value (pre-hydration safety)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ displayName: 'Service Alpha' }),
      values: makeValues({ displayName: '' }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.displayName).toBeUndefined()
  })

  it('hidden field-config + interacted → omitted (hidden never written)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ displayName: 'Service Alpha' }),
      values: makeValues({ displayName: 'Changed' }),
      visibilities: { ...EDITABLE, displayName: 'hidden' },
      dirtyFields: { displayName: true },
    })
    expect(req.displayName).toBeUndefined()
  })
})

// Regression for the clear-to-empty silent-drop bug: componentOwner / clientCode /
// copyright are nullable top-level scalars that were emitted as `values.X || undefined`,
// so clearing them to '' collapsed to `undefined` → omitted from the PATCH → JSON merge
// patch "don't touch" → the clear silently never persisted (and the SaveBar never even
// went dirty). They must mirror displayName: interacted-gated value-compare, emit '' to
// clear (server stores null), omit when unchanged or pre-hydration.
const CLEARABLE_SCALARS = [
  {
    name: 'componentOwner',
    comp: (v: string | null): Partial<ComponentDetail> => ({ componentOwner: v }),
    vals: (v: string): Partial<GeneralFormValues> => ({ componentOwner: v }),
    dirty: { componentOwner: true } as DirtyFlags,
    hidden: (): FieldVisibilities => ({ ...EDITABLE, componentOwner: 'hidden' }),
    read: (r: ReturnType<typeof buildUpdateRequest>) => r.componentOwner,
  },
  {
    name: 'clientCode',
    comp: (v: string | null): Partial<ComponentDetail> => ({ clientCode: v }),
    vals: (v: string): Partial<GeneralFormValues> => ({ clientCode: v }),
    dirty: { clientCode: true } as DirtyFlags,
    hidden: (): FieldVisibilities => ({ ...EDITABLE, clientCode: 'hidden' }),
    read: (r: ReturnType<typeof buildUpdateRequest>) => r.clientCode,
  },
  {
    name: 'copyright',
    comp: (v: string | null): Partial<ComponentDetail> => ({ copyright: v }),
    vals: (v: string): Partial<GeneralFormValues> => ({ copyright: v }),
    dirty: { copyright: true } as DirtyFlags,
    hidden: (): FieldVisibilities => ({ ...EDITABLE, copyright: 'hidden' }),
    read: (r: ReturnType<typeof buildUpdateRequest>) => r.copyright,
  },
] as const

describe.each(CLEARABLE_SCALARS)(
  'buildUpdateRequest — clearable nullable scalar: $name',
  ({ comp, vals, dirty, hidden, read }) => {
    it('clear (interacted, blank, server had a value) → emits "" (server clears to null)', () => {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent(comp('old-value')),
        values: makeValues(vals('')),
        visibilities: EDITABLE,
        dirtyFields: dirty,
      })
      expect(read(req)).toBe('')
    })

    it('unchanged (interacted but equal to persisted) → omitted', () => {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent(comp('same')),
        values: makeValues(vals('same')),
        visibilities: EDITABLE,
        dirtyFields: dirty,
      })
      expect(read(req)).toBeUndefined()
    })

    it('edit (interacted, new distinct value) → emits the trimmed value', () => {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent(comp('old')),
        values: makeValues(vals('  New Value  ')),
        visibilities: EDITABLE,
        dirtyFields: dirty,
      })
      expect(read(req)).toBe('New Value')
    })

    it('set on a component whose value was null → emits the value', () => {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent(comp(null)),
        values: makeValues(vals('First Value')),
        visibilities: EDITABLE,
        dirtyFields: dirty,
      })
      expect(read(req)).toBe('First Value')
    })

    it('not interacted (dirty/touched false) → omitted regardless of value (pre-hydration safety)', () => {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent(comp('old')),
        values: makeValues(vals('')),
        visibilities: EDITABLE,
        dirtyFields: {},
      })
      expect(read(req)).toBeUndefined()
    })

    it('hidden field-config + interacted → omitted (hidden never written)', () => {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent(comp('old')),
        values: makeValues(vals('changed')),
        visibilities: hidden(),
        dirtyFields: dirty,
      })
      expect(read(req)).toBeUndefined()
    })
  },
)

describe('buildUpdateRequest — dirtyFields gating (pre-hydration safety)', () => {
  it('solution form-default false on server-null component is omitted when not dirty', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ solution: null }),
      values: makeValues({ solution: false }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.solution).toBeUndefined()
  })

  it('solution form value true with dirtyFields.solution=true is forwarded', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ solution: null }),
      values: makeValues({ solution: true }),
      visibilities: EDITABLE,
      dirtyFields: { solution: true },
    })
    expect(req.solution).toBe(true)
  })

  it('solution is omitted even when dirty if field-config marks it hidden or readonly', () => {
    for (const visibility of ['hidden', 'readonly'] as const) {
      const req = buildUpdateRequest({
      external: false,
        component: makeComponent({ solution: null }),
        values: makeValues({ solution: true }),
        visibilities: { ...EDITABLE, solution: visibility },
        dirtyFields: { solution: true },
      })
      expect(req.solution).toBeUndefined()
    }
  })

  it('systems form-default empty + had prior + NOT dirty → omits (pre-hydration guard)', () => {
    // Form default is `systems: []`. Without the dirty-gate a pre-hydration
    // Save would emit `systems: []` and wipe the server's list.
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: ['SYS1'] }),
      values: makeValues({ systems: []}),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.systems).toBeUndefined()
  })

  it('systems dirty + empty array → emits [] (explicit clear; systems is OPTIONAL, mirrors labels)', () => {
    // systems mirrors labels exactly: dirty + empty is a legitimate "clear
    // all" user intent, not an error — REPLACE-empty is emitted rather than
    // omitted.
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: ['SYS1'] }),
      values: makeValues({ systems: []}),
      visibilities: EDITABLE,
      dirtyFields: { systems: true },
    })
    expect(req.systems).toEqual([])
  })

  it('systems populated + dirty → forwards the canonicalized array on the wire', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: ['OLD'] }),
      values: makeValues({ systems: ['SYS1'] }),
      visibilities: EDITABLE,
      dirtyFields: { systems: true },
    })
    expect(req.systems).toEqual(['SYS1'])
  })

  it('systems dirty + whitespace-only value → canonicalizes to [] (explicit clear, defensive trim)', () => {
    // A paste-restore round-trip or a stale form snapshot could produce a
    // whitespace-only entry. Trim it away → effectively empty → the same
    // explicit-clear path as an empty array.
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: ['SYS1'] }),
      values: makeValues({ systems: ['   '] }),
      visibilities: EDITABLE,
      dirtyFields: { systems: true },
    })
    expect(req.systems).toEqual([])
  })

  it('empty docs + had prior + not dirty → omits; same for artifactIds', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({
        docs: [{ id: 'd-1', docComponentKey: 'docs-a', majorVersion: '1.x', sortOrder: 0 }],
        artifactIds: [{ id: 'a-1', groupPattern: 'org.x', mode: 'ALL', artifactTokens: [] }],
      }),
      values: makeValues({ docs: [], artifactIds: [] }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.docs).toBeUndefined()
    expect(req.artifactIds).toBeUndefined()
  })

  it('empty docs + had prior + dirty → emits []; same for artifactIds', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({
        docs: [{ id: 'd-1', docComponentKey: 'docs-a', majorVersion: '1.x', sortOrder: 0 }],
        artifactIds: [{ id: 'a-1', groupPattern: 'org.x', mode: 'ALL', artifactTokens: [] }],
      }),
      values: makeValues({ docs: [], artifactIds: [] }),
      visibilities: EDITABLE,
      dirtyFields: { docs: true, artifactIds: true },
    })
    expect(req.docs).toEqual([])
    expect(req.artifactIds).toEqual([])
  })
})

describe('buildUpdateRequest — autoRelease', () => {
  const run = (
    compAuto: boolean,
    formAuto: boolean,
    vis: FieldVisibilities['autoRelease'] = 'editable',
    dirty = true,
  ) =>
    buildUpdateRequest({
      external: false,
      component: makeComponent({ autoRelease: compAuto }),
      values: makeValues({ autoRelease: formAuto }),
      visibilities: { ...EDITABLE, autoRelease: vis },
      dirtyFields: { autoRelease: dirty },
    })

  it('unchanged → omitted', () => expect(run(true, true).autoRelease).toBeUndefined())
  it('toggled on → emitted true', () => expect(run(false, true).autoRelease).toBe(true))
  it('toggled off → emitted false', () => expect(run(true, false).autoRelease).toBe(false))
  it('hidden or readonly never reaches the wire', () => {
    expect(run(false, true, 'hidden').autoRelease).toBeUndefined()
    expect(run(false, true, 'readonly').autoRelease).toBeUndefined()
  })
  // A sync turned the flag on server-side while the form still holds the old false:
  // an untouched switch must not send it back off.
  it('not dirty → omitted even when the server value differs', () =>
    expect(run(true, false, 'editable', false).autoRelease).toBeUndefined())
})

describe('buildUpdateRequest — canBeParent + clearParent (items 1/2 + 4)', () => {
  // Group is server-derived now: the editor never sets or clears it. canBeParent
  // is value-compared (boolean); clearing a parent needs the explicit clearParent
  // flag because parentComponentName:null reads as "don't touch" server-side.

  it('canBeParent unchanged → omitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ canBeParent: true }),
      values: makeValues({ canBeParent: true }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.canBeParent).toBeUndefined()
  })

  it('canBeParent toggled → emitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ canBeParent: false }),
      values: makeValues({ canBeParent: true }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.canBeParent).toBe(true)
  })

  it('testComponent: unchanged → omitted, toggled → emitted (value-compared like canBeParent)', () => {
    const unchanged = buildUpdateRequest({
      external: false,
      component: makeComponent({ testComponent: true }),
      values: makeValues({ testComponent: true }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(unchanged.testComponent).toBeUndefined()
    const toggled = buildUpdateRequest({
      external: false,
      component: makeComponent({ testComponent: true }),
      values: makeValues({ testComponent: false }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(toggled.testComponent).toBe(false)
  })

  it('clearing a parent emits clearParent:true (+ parentComponentName:null)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ parentComponentName: 'parent-svc' }),
      values: makeValues({ parentComponentName: '' }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.clearParent).toBe(true)
    expect(req.parentComponentName).toBeNull()
  })

  it('setting a parent does NOT emit clearParent', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ parentComponentName: null }),
      values: makeValues({ parentComponentName: 'parent-svc' }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.clearParent).toBeUndefined()
    expect(req.parentComponentName).toBe('parent-svc')
  })

  it('no prior parent + empty value → neither clearParent nor parentComponentName', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ parentComponentName: null }),
      values: makeValues({ parentComponentName: '' }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.clearParent).toBeUndefined()
    expect(req.parentComponentName).toBeUndefined()
  })

  it('FC-hidden canBeParent is never emitted even when changed', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ canBeParent: false }),
      values: makeValues({ canBeParent: true }),
      visibilities: { ...EDITABLE, canBeParent: 'hidden' },
      dirtyFields: {},
    })
    expect(req.canBeParent).toBeUndefined()
  })

  it('group is never set or cleared from the editor (server-derived)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ group: { groupKey: 'org.example.legacy', isFake: false, role: 'MEMBER' } }),
      values: makeValues(),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.group).toBeUndefined()
    expect(req.clearGroup).toBe(false)
  })
})

describe('buildUpdateRequest — list cleanup', () => {
  it('docs rows with blank docComponentKey are dropped; majorVersion blank → null', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent(),
      values: makeValues({
        docs: [
          { docComponentKey: '  docs-a  ', majorVersion: '  ' },
          { docComponentKey: '', majorVersion: '1.x' },
          { docComponentKey: 'docs-b', majorVersion: '2.x' },
        ],
      }),
      visibilities: EDITABLE,
      dirtyFields: { docs: true },
    })
    expect(req.docs).toEqual([
      { docComponentKey: 'docs-a', majorVersion: null },
      { docComponentKey: 'docs-b', majorVersion: '2.x' },
    ])
  })

  it('artifactIds mappings with no group token are dropped; the rest map to ownership requests', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent(),
      values: makeValues({
        artifactIds: [
          { id: 'm1', base: true, range: null, groups: '  org.y  ', mode: 'EXPLICIT', tokens: ['svc-a'] },
          { id: 'm2', base: true, range: null, groups: '', mode: 'ALL', tokens: [] },
          { id: 'm3', base: false, range: '[1.0,2.0)', groups: 'org.z', mode: 'ALL', tokens: [] },
        ],
      }),
      visibilities: EDITABLE,
      dirtyFields: { artifactIds: true },
    })
    expect(req.artifactIds).toEqual([
      { versionRange: null, groupPattern: 'org.y', mode: 'EXPLICIT', artifactTokens: ['svc-a'] },
      { versionRange: '[1.0,2.0)', groupPattern: 'org.z', mode: 'ALL', artifactTokens: [] },
    ])
  })

  it('ownership NOT dirty → artifactIds omitted even when mappings are present (unrelated General save must not full-replace ownership)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({
        artifactIds: [{ id: 'a-1', groupPattern: 'org.y', mode: 'EXPLICIT', artifactTokens: ['svc-a'] }],
      }),
      // The editor hydrated mappings into the form, but the user only changed Display Name —
      // dirtyFields.artifactIds is false, so the full-replacement patch must be omitted.
      values: makeValues({
        displayName: 'Renamed',
        artifactIds: [{ id: 'm1', base: true, range: null, groups: 'org.y', mode: 'EXPLICIT', tokens: ['svc-a'] }],
      }),
      visibilities: EDITABLE,
      dirtyFields: { displayName: true },
    })
    expect(req.artifactIds).toBeUndefined()
  })
})

describe('buildUpdateRequest — name / parentComponentName', () => {
  it('unchanged name → omitted; renamed → trimmed value sent', () => {
    const req1 = buildUpdateRequest({
      external: false,
      component: makeComponent({ name: 'svc-alpha' }),
      values: makeValues({ name: 'svc-alpha' }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req1.name).toBeUndefined()
    const req2 = buildUpdateRequest({
      external: false,
      component: makeComponent({ name: 'svc-alpha' }),
      values: makeValues({ name: '  svc-beta  ' }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req2.name).toBe('svc-beta')
  })

  it('parentComponentName: unchanged → undefined, blank → null, set → value', () => {
    const stored = makeComponent({ parentComponentName: 'parent' })
    expect(
      buildUpdateRequest({
      external: false,
        component: stored,
        values: makeValues({ parentComponentName: 'parent' }),
        visibilities: EDITABLE,
        dirtyFields: {},
      }).parentComponentName,
    ).toBeUndefined()
    expect(
      buildUpdateRequest({
      external: false,
        component: stored,
        values: makeValues({ parentComponentName: '' }),
        visibilities: EDITABLE,
        dirtyFields: {},
      }).parentComponentName,
    ).toBeNull()
    expect(
      buildUpdateRequest({
      external: false,
        component: stored,
        values: makeValues({ parentComponentName: 'new-parent' }),
        visibilities: EDITABLE,
        dirtyFields: {},
      }).parentComponentName,
    ).toBe('new-parent')
  })
})

describe('buildUpdateRequest — labels + systems dirty-gate matrix (ui-swift-sloth §4)', () => {
  // labels and systems share the same contract: both forms mount with `[]`,
  // so emitting `[]` on every save would wipe server data before the
  // hydration useEffect runs. A dirtyFields gate blocks the pre-hydration
  // clobber; dirty + empty is a legitimate explicit clear for both (systems
  // is OPTIONAL server-side, same as labels).

  it('(labels-a) form mounts with labels: [], untouched, save → labels omitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ labels: ['backend', 'internal'] }),
      values: makeValues({ labels: [] }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.labels).toBeUndefined()
  })

  it('(labels-b) user toggles ALL labels off → dirty + empty → labels:[] (explicit clear, PR #44 P2 fix)', () => {
    // Labels is OPTIONAL server-side (unlike systems which is required), so
    // "clear all" is a valid user intent. The previous version silently
    // dropped this case, producing the success-toast-but-server-unchanged
    // bug. The dirty-gate still guards against the pre-hydration clobber
    // (no-dirty + empty → omit), but dirty + empty now emits [] explicitly.
    //
    // PR #44 follow-up note: ComponentDetailPage.handleSave SYNTHESISES
    // `dirtyFields.labels: true` for this case via the touched-gate +
    // server-vs-form value-compare (RHF's own dirtyFields stays false
    // when setValue('labels', []) hits the form-default []). This test
    // pins buildUpdateRequest's half of the contract: given dirty:true +
    // empty array, emit `labels: []` regardless of how the caller arrived
    // at the dirty flag.
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ labels: ['backend'] }),
      values: makeValues({ labels: [] }),
      visibilities: EDITABLE,
      dirtyFields: { labels: true },
    })
    expect(req.labels).toEqual([])
  })

  it('(labels-c) user adds a label → dirty + non-empty → array forwarded', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ labels: [] }),
      values: makeValues({ labels: ['backend'] }),
      visibilities: EDITABLE,
      dirtyFields: { labels: true },
    })
    expect(req.labels).toEqual(['backend'])
  })

  it('(systems-a) form mounts with systems: [], untouched, save → systems omitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: ['SYS1'] }),
      values: makeValues({ systems: []}),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.systems).toBeUndefined()
  })

  it('(systems-b) user removes all systems → dirty + empty → systems:[] (explicit clear)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: ['SYS1'] }),
      values: makeValues({ systems: []}),
      visibilities: EDITABLE,
      dirtyFields: { systems: true },
    })
    expect(req.systems).toEqual([])
  })

  it('(systems-c) user adds a system → dirty + non-empty → array forwarded', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ systems: [] }),
      values: makeValues({ systems: ['SYS1'] }),
      visibilities: EDITABLE,
      dirtyFields: { systems: true },
    })
    expect(req.systems).toEqual(['SYS1'])
  })

  it('non-empty labels untouched (clean) → omitted', () => {
    // Symmetry with systems: not-dirty + non-empty also omits, because the
    // pre-hydration form-default of [] would otherwise leak. The hydration
    // useEffect populates labels from the server side before any real edit,
    // so a real "user added labels" save always sets dirty.
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ labels: ['backend'] }),
      values: makeValues({ labels: ['backend'] }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.labels).toBeUndefined()
  })
})

describe('buildUpdateRequest — releaseManager / securityChampion multi-value (SYS-039)', () => {
  // These mirror the labels dirty-gate exactly: !dirty → omit (pre-hydration
  // clobber guard), dirty + non-empty → ordered/canonicalized REPLACE, dirty +
  // [] → explicit clear, hidden → omit. Order is meaningful (first = primary).

  it('pre-hydration no-clobber: form mounts [], NOT dirty, server had values → omitted', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ releaseManager: ['alice', 'bob'], securityChampion: ['carol'] }),
      values: makeValues({ releaseManager: [], securityChampion: [] }),
      visibilities: EDITABLE,
      dirtyFields: {},
    })
    expect(req.releaseManager).toBeUndefined()
    expect(req.securityChampion).toBeUndefined()
  })

  it('edit: user adds people → dirty + non-empty → ordered array forwarded', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ releaseManager: [] }),
      values: makeValues({ releaseManager: ['alice', 'bob'] }),
      visibilities: EDITABLE,
      dirtyFields: { releaseManager: true },
    })
    expect(req.releaseManager).toEqual(['alice', 'bob'])
  })

  it('reorder: dirty + reordered array → order preserved on the wire', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ releaseManager: ['alice', 'bob', 'carol'] }),
      values: makeValues({ releaseManager: ['carol', 'alice', 'bob'] }),
      visibilities: EDITABLE,
      dirtyFields: { releaseManager: true },
    })
    expect(req.releaseManager).toEqual(['carol', 'alice', 'bob'])
  })

  it('explicit clear: dirty + [] + server had values → emits [] (REPLACE-empty)', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ releaseManager: ['alice'], securityChampion: ['carol'] }),
      values: makeValues({ releaseManager: [], securityChampion: [] }),
      visibilities: EDITABLE,
      dirtyFields: { releaseManager: true, securityChampion: true },
    })
    expect(req.releaseManager).toEqual([])
    expect(req.securityChampion).toEqual([])
  })

  it('canonicalizes: trim + drop-blank + keep-first dedupe, order preserved', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ releaseManager: [] }),
      values: makeValues({ releaseManager: [' alice ', '', 'alice', 'bob', '  '] }),
      visibilities: EDITABLE,
      dirtyFields: { releaseManager: true },
    })
    expect(req.releaseManager).toEqual(['alice', 'bob'])
  })

  it('hidden visibility → omitted even when dirty + non-empty', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ releaseManager: [] }),
      values: makeValues({ releaseManager: ['alice'] }),
      visibilities: { ...EDITABLE, releaseManager: 'hidden' },
      dirtyFields: { releaseManager: true },
    })
    expect(req.releaseManager).toBeUndefined()
  })

  it('securityChampion mirrors releaseManager: edit forwards the ordered array', () => {
    const req = buildUpdateRequest({
      external: false,
      component: makeComponent({ securityChampion: [] }),
      values: makeValues({ securityChampion: ['carol', 'dave'] }),
      visibilities: EDITABLE,
      dirtyFields: { securityChampion: true },
    })
    expect(req.securityChampion).toEqual(['carol', 'dave'])
  })
})

describe('buildUpdateRequest — clearGroup invariant (ui-swift-sloth §3.5)', () => {
  // Hard guarantee: no UI path emits `clearGroup: true`. The wire contract
  // still requires the field, so it stays present but is always `false`.
  // We materialise a handful of representative request shapes and assert
  // the invariant — a regression here would 400 every save with a
  // group-mandatory server.
  const fixtures = [
    {
      name: 'untouched form',
      req: () =>
        buildUpdateRequest({
      external: false,
          component: makeComponent(),
          values: makeValues(),
          visibilities: EDITABLE,
          dirtyFields: {},
        }),
    },
    {
      name: 'parent set',
      req: () =>
        buildUpdateRequest({
      external: false,
          component: makeComponent({ parentComponentName: null }),
          values: makeValues({ parentComponentName: 'parent-svc' }),
          visibilities: EDITABLE,
          dirtyFields: {},
        }),
    },
    {
      name: 'parent cleared (clearParent path)',
      req: () =>
        buildUpdateRequest({
      external: false,
          component: makeComponent({ parentComponentName: 'parent-svc' }),
          values: makeValues({ parentComponentName: '' }),
          visibilities: EDITABLE,
          dirtyFields: {},
        }),
    },
    {
      name: 'component with an existing (server-derived) group, unchanged',
      req: () =>
        buildUpdateRequest({
      external: false,
          component: makeComponent({ group: { groupKey: 'org.example.legacy', isFake: false, role: 'MEMBER' } }),
          values: makeValues(),
          visibilities: EDITABLE,
          dirtyFields: {},
        }),
    },
  ]
  for (const fixture of fixtures) {
    it(`never emits clearGroup:true — ${fixture.name}`, () => {
      const req = fixture.req()
      expect(req.clearGroup).toBe(false)
    })
  }
})

describe('buildUpdateRequest — generateVulnerabilityIssues + autoMerge', () => {
  const run = (
    opts: {
      compGen?: boolean
      formGen?: boolean
      compAuto?: boolean
      formAuto?: boolean
      external?: boolean
      autoVis?: FieldVisibilities['autoMerge']
      dirty?: DirtyFlags
    } = {},
  ) =>
    buildUpdateRequest({
      component: makeComponent({
        generateVulnerabilityIssues: opts.compGen ?? false,
        autoMerge: opts.compAuto ?? false,
      }),
      values: makeValues({
        generateVulnerabilityIssues: opts.formGen ?? false,
        autoMerge: opts.formAuto ?? false,
      }),
      visibilities: { ...EDITABLE, autoMerge: opts.autoVis ?? 'editable' },
      dirtyFields: opts.dirty ?? { generateVulnerabilityIssues: true, autoMerge: true },
      external: opts.external ?? false,
    })

  it('external component: never sends generateVulnerabilityIssues false', () => {
    // The form still holds false (internal before this edit); the wire must not carry it.
    expect(run({ compGen: true, formGen: false, external: true }).generateVulnerabilityIssues).toBeUndefined()
    expect(run({ compGen: false, formGen: false, external: true }).generateVulnerabilityIssues).toBeUndefined()
  })

  it('internal component: toggled on is sent as true, toggled off as false', () => {
    expect(run({ compGen: false, formGen: true }).generateVulnerabilityIssues).toBe(true)
    expect(run({ compGen: true, formGen: false }).generateVulnerabilityIssues).toBe(false)
  })

  it('internal component: an unchanged or untouched value is omitted', () => {
    expect(run({ compGen: true, formGen: true }).generateVulnerabilityIssues).toBeUndefined()
    expect(run({ compGen: true, formGen: false, dirty: { autoMerge: true } }).generateVulnerabilityIssues).toBeUndefined()
  })

  it('autoMerge: toggled on and off are sent, unchanged is omitted', () => {
    expect(run({ compAuto: false, formAuto: true }).autoMerge).toBe(true)
    expect(run({ compAuto: true, formAuto: false }).autoMerge).toBe(false)
    expect(run({ compAuto: true, formAuto: true }).autoMerge).toBeUndefined()
  })

  it('autoMerge: hidden or readonly never reaches the wire', () => {
    expect(run({ compAuto: false, formAuto: true, autoVis: 'hidden' }).autoMerge).toBeUndefined()
    expect(run({ compAuto: false, formAuto: true, autoVis: 'readonly' }).autoMerge).toBeUndefined()
  })
})

describe('buildUpdateRequest — leaving External (generateVulnerabilityIssues always sent)', () => {
  const leave = (over: { formGen: boolean; compGen?: boolean; dirty?: DirtyFlags; vis?: FieldVisibilities['generateVulnerabilityIssues'] }) =>
    buildUpdateRequest({
      component: makeComponent({ distributionExternal: true, generateVulnerabilityIssues: over.compGen ?? true }),
      values: makeValues({ generateVulnerabilityIssues: over.formGen }),
      visibilities: { ...EDITABLE, generateVulnerabilityIssues: over.vis ?? 'editable' },
      dirtyFields: over.dirty ?? {},
      external: false,
    })

  it('external at load, now internal, untouched: sends the form value false', () => {
    expect(leave({ formGen: false }).generateVulnerabilityIssues).toBe(false)
  })

  it('external at load, now internal, the user turned the opt-in on: sends true', () => {
    expect(leave({ formGen: true, dirty: { generateVulnerabilityIssues: true } }).generateVulnerabilityIssues).toBe(true)
  })

  it('still external, or entering external: never sent', () => {
    const stays = buildUpdateRequest({
      component: makeComponent({ distributionExternal: true, generateVulnerabilityIssues: true }),
      values: makeValues({ generateVulnerabilityIssues: false }),
      visibilities: EDITABLE,
      dirtyFields: { generateVulnerabilityIssues: true },
      external: true,
    })
    expect(stays.generateVulnerabilityIssues).toBeUndefined()
    const enters = buildUpdateRequest({
      component: makeComponent({ distributionExternal: false, generateVulnerabilityIssues: false }),
      values: makeValues({ generateVulnerabilityIssues: false }),
      visibilities: EDITABLE,
      dirtyFields: {},
      external: true,
    })
    expect(enters.generateVulnerabilityIssues).toBeUndefined()
  })

  it('leaving External while the opt-in is readonly or hidden: never sent', () => {
    expect(leave({ formGen: false, vis: 'readonly' }).generateVulnerabilityIssues).toBeUndefined()
    expect(leave({ formGen: false, vis: 'hidden' }).generateVulnerabilityIssues).toBeUndefined()
  })
})

describe('buildUpdateRequest — autoReleaseNoImpact (same contract as autoMerge)', () => {
  const run = (compVal: boolean, formVal: boolean, vis: FieldVisibilities['autoReleaseNoImpact'] = 'editable', dirty = true) =>
    buildUpdateRequest({
      component: makeComponent({ autoReleaseNoImpact: compVal }),
      values: makeValues({ autoReleaseNoImpact: formVal }),
      visibilities: { ...EDITABLE, autoReleaseNoImpact: vis },
      dirtyFields: { autoReleaseNoImpact: dirty },
      external: false,
    })

  it('toggled on is sent true, toggled off is sent false, unchanged is omitted', () => {
    expect(run(false, true).autoReleaseNoImpact).toBe(true)
    expect(run(true, false).autoReleaseNoImpact).toBe(false)
    expect(run(true, true).autoReleaseNoImpact).toBeUndefined()
  })

  it('hidden or readonly never reaches the wire, and an untouched switch is not sent', () => {
    expect(run(false, true, 'hidden').autoReleaseNoImpact).toBeUndefined()
    expect(run(false, true, 'readonly').autoReleaseNoImpact).toBeUndefined()
    expect(run(true, false, 'editable', false).autoReleaseNoImpact).toBeUndefined()
  })
})
