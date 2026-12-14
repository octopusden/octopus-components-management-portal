import { describe, it, expect } from 'vitest'
import { initialParameterValues, takesSeveral, templateParameterErrors, templateRunBody, type TemplateParameter } from './templateParameters'

function param(name: string, overrides: Partial<TemplateParameter> = {}): TemplateParameter {
  return { name, label: name, type: 'text', required: true, multiple: false, default: [], ...overrides }
}

const errorsOf = (p: TemplateParameter, values: string[] | undefined) =>
  templateParameterErrors([p], values === undefined ? {} : { [p.name]: values })[p.name]

describe('templateParameterErrors', () => {
  describe('required (P2)', () => {
    it('fails a required parameter left empty', () => {
      expect(errorsOf(param('CODE', { label: 'Plugin code' }), [])).toBe('Plugin code is required')
    })

    it('fails a required parameter given only blank values', () => {
      expect(errorsOf(param('CODE', { label: 'Plugin code' }), ['', '  '])).toBe('Plugin code is required')
    })

    it('passes an empty optional parameter', () => {
      expect(errorsOf(param('CODE', { required: false }), undefined)).toBeUndefined()
    })

    it('lets an empty parameter take its default, so required passes', () => {
      expect(errorsOf(param('BRANCH', { default: ['main'] }), [])).toBeUndefined()
    })
  })

  describe('number of values (P3)', () => {
    it('fails two values for a single-value parameter', () => {
      expect(errorsOf(param('CODE', { label: 'Plugin code' }), ['A1', 'B2'])).toBe('Plugin code takes one value')
    })

    it('counts a value given twice once', () => {
      expect(errorsOf(param('CODE'), ['ABC', 'ABC'])).toBeUndefined()
    })

    // The registry reports the labels list as multiple, limited or not.
    it('makes a labels list limited to one value a single choice, though the registry reports it as multiple', () => {
      const one = param('DEPLOYMENT', { type: 'crs-list', list: 'labels', multiple: true, values: ['helm', 'ansible'], maxSelection: 1 })
      expect(takesSeveral(one)).toBe(false)
      expect(errorsOf(one, ['helm'])).toBeUndefined()
      expect(errorsOf(one, ['helm', 'ansible'])).toBe('DEPLOYMENT takes one value')
    })

    it('keeps a labels list with a larger or no limit several', () => {
      for (const maxSelection of [2, null as unknown as undefined]) {
        const p = param('LABELS', { type: 'crs-list', list: 'labels', multiple: true, values: ['a', 'b'], maxSelection })
        expect(takesSeveral(p)).toBe(true)
      }
      expect(errorsOf(param('LABELS', { type: 'crs-list', list: 'labels', multiple: true, values: ['a', 'b', 'c'], maxSelection: 2 }), ['a', 'b'])).toBeUndefined()
    })

    it('lets the labels list take several values even when sent without multiple', () => {
      expect(errorsOf(param('LABELS', { type: 'crs-list', list: 'labels', values: ['a', 'b'] }), ['a', 'b'])).toBeUndefined()
    })

    it('lets a multiple person parameter take several people', () => {
      expect(errorsOf(param('CHAMPIONS', { type: 'person', multiple: true }), ['jdoe', 'asmith'])).toBeUndefined()
    })
  })

  describe('text (P4, P5)', () => {
    it('fails a value longer than the maximum length', () => {
      expect(errorsOf(param('NAME', { maxLength: 5 }), ['abcdef'])).toBe('At most 5 characters')
    })

    it('shows the template message when the pattern fails', () => {
      const p = param('CODE', {
        pattern: '^[A-Z][A-Z0-9]{2,15}$',
        message: '3–16 uppercase letters or digits, starting with a letter.',
      })
      expect(errorsOf(p, ['pay'])).toBe('3–16 uppercase letters or digits, starting with a letter.')
      expect(errorsOf(p, ['PAY'])).toBeUndefined()
    })

    it('matches the whole value, as the registry does', () => {
      expect(errorsOf(param('CODE', { pattern: '[A-Z]+' }), ['ABC1'])).toBe('Must match [A-Z]+')
    })

    it('skips a pattern the browser cannot compile, leaving it to the dry run', () => {
      expect(errorsOf(param('CODE', { pattern: '\\p{Lower}+' }), ['abc'])).toBeUndefined()
    })

    it('checks only what was typed, not a default the registry fills in', () => {
      expect(errorsOf(param('CODE', { required: false, pattern: '[A-Z]+' }), [])).toBeUndefined()
    })
  })

  describe('select (P6, P9)', () => {
    const select = (overrides: Partial<TemplateParameter> = {}) =>
      param('REGION', { label: 'Region', type: 'select', options: ['eu', 'us', 'apac'], ...overrides })

    it('fails a value that is not one of the options', () => {
      expect(errorsOf(select(), ['mars'])).toBe('"mars" is not one of the options')
    })

    it('fails more options than the maximum selection', () => {
      expect(errorsOf(select({ multiple: true, maxSelection: 2 }), ['eu', 'us', 'apac'])).toBe('At most 2 may be chosen')
    })

    it('passes up to the maximum selection', () => {
      expect(errorsOf(select({ multiple: true, maxSelection: 2 }), ['eu', 'us'])).toBeUndefined()
    })
  })

  describe('as the registry sends it, unset settings as null', () => {
    const sent = (overrides: Partial<TemplateParameter>) =>
      ({ ...param('CODE'), pattern: null, message: null, maxLength: null, maxSelection: null, ...overrides }) as unknown as TemplateParameter

    it('passes a text value with no maximum length', () => {
      expect(errorsOf(sent({}), ['nbgcust'])).toBeUndefined()
    })

    it('passes a select value with no maximum length or selection', () => {
      expect(errorsOf(sent({ type: 'select', options: ['OWI_GRCNBG'] }), ['OWI_GRCNBG'])).toBeUndefined()
    })

    it('passes several values with no maximum selection', () => {
      expect(errorsOf(sent({ type: 'select', multiple: true, options: ['eu', 'us'] }), ['eu', 'us'])).toBeUndefined()
    })

    it('still enforces a limit of 0', () => {
      expect(errorsOf(sent({ maxLength: 0 }), ['a'])).toBe('At most 0 characters')
      expect(errorsOf(sent({ type: 'select', multiple: true, options: ['eu'], maxSelection: 0 }), ['eu'])).toBe('At most 0 may be chosen')
    })
  })

  it('reports each failing parameter under its own name', () => {
    const errors = templateParameterErrors(
      [param('A', { label: 'First' }), param('B', { label: 'Second' }), param('C', { required: false })],
      { A: [], B: ['x'] },
    )
    expect(errors).toEqual({ A: 'First is required' })
  })
})

describe('templateRunBody', () => {
  it('sends each parameter cleaned of blanks and repeats, and leaves an empty one out for its default', () => {
    expect(templateRunBody({ CODE: [' PAY ', 'PAY'], NAME: ['', ' '], LABELS: ['sql', 'ui'] }, {})).toEqual({
      parameters: { CODE: ['PAY'], LABELS: ['sql', 'ui'] },
      overrides: {},
    })
  })

  it('sends overrides by create-request path', () => {
    const path = 'baseConfiguration.vcsEntries[0].vcsPath'
    expect(templateRunBody({}, { [path]: ['ssh://git@git.example.com/x.git'] }).overrides).toEqual({
      [path]: ['ssh://git@git.example.com/x.git'],
    })
  })

  it('carries no Jira task key or comment: only Create sends those', () => {
    expect(Object.keys(templateRunBody({ CODE: ['PAY'] }, {}))).toEqual(['parameters', 'overrides'])
  })
})

describe('initialParameterValues', () => {
  it('opens every parameter on its default, the person default already the logged-in user', () => {
    const parameters = [
      param('CODE'),
      param('OWNER', { type: 'person', default: ['jdoe'] }),
      param('LABELS', { type: 'crs-list', list: 'labels', default: ['sql', 'ui'] }),
    ]
    expect(initialParameterValues(parameters)).toEqual({ CODE: [], OWNER: ['jdoe'], LABELS: ['sql', 'ui'] })
  })
})
