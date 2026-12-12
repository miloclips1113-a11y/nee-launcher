import { describe, it, expect } from 'vitest'
import { compareVersions, matchesFabricRange, matchesMavenRange } from '../src/main/semver'

describe('compareVersions', () => {
  it('orders versions', () => {
    expect(compareVersions('1.21.4', '1.21.10')).toBeLessThan(0)
    expect(compareVersions('1.21', '1.21-pre1')).toBeGreaterThan(0)
    expect(compareVersions('1.21', '1.21.1')).toBeLessThan(0)
    expect(compareVersions('26.2', '1.21.11')).toBeGreaterThan(0)
  })
})
describe('fabric ranges', () => {
  it.each([
    ['1.21.4', '>=1.21', true], ['1.20.6', '>=1.21', false], ['1.21.4', '~1.21.4', true], ['1.21.5', '~1.21.4', true],
    ['1.22', '~1.21.4', false], ['1.21.4', '1.21.x', true], ['1.20.4', '1.21.x', false], ['1.21.4', '*', true],
    ['1.21.4', '>=1.21 <1.21.2', false], ['1.21.1', '>=1.21 <1.21.2', true], ['1.21.4', ['1.20.x', '1.21.x'], true]
  ])('%s matches %s → %s', (v, r, want) => expect(matchesFabricRange(v as string, r as string)).toBe(want))
})
describe('maven ranges', () => {
  it.each([
    ['1.21.1', '[1.21,1.22)', true], ['1.22', '[1.21,1.22)', false], ['1.20.1', '[1.20.1]', true],
    ['1.20.2', '[1.20.1]', false], ['47.2.0', '[47,)', true], ['46.0.1', '[47,)', false], ['1.21', '1.21', true]
  ])('%s in %s → %s', (v, r, want) => expect(matchesMavenRange(v, r)).toBe(want))
})
