import { describe, it, expect } from 'vitest'
import { rulesAllow, mavenPath, expandArgs, splitArgs, redactArgs, libraryKey } from '../src/main/minecraft/rules'

const win = { os: 'windows' as const, arch: 'x64', osVersion: '10.0.22631' }
const mac = { os: 'osx' as const, arch: 'arm64', osVersion: '23.1.0' }

describe('rules', () => {
  it('allows when there are no rules', () => expect(rulesAllow(undefined, win)).toBe(true))
  it('last matching rule wins (LWJGL osx exclusion pattern)', () => {
    const rules = [{ action: 'allow' as const }, { action: 'disallow' as const, os: { name: 'osx' } }]
    expect(rulesAllow(rules, win)).toBe(true)
    expect(rulesAllow(rules, mac)).toBe(false)
  })
  it('os-only allow', () => {
    const rules = [{ action: 'allow' as const, os: { name: 'osx' } }]
    expect(rulesAllow(rules, win)).toBe(false)
    expect(rulesAllow(rules, mac)).toBe(true)
  })
  it('x86 arch rule only matches 32-bit', () => {
    const rules = [{ action: 'allow' as const, os: { arch: 'x86' } }]
    expect(rulesAllow(rules, win)).toBe(false)
    expect(rulesAllow(rules, { ...win, arch: 'ia32' })).toBe(true)
  })
  it('features', () => {
    const rules = [{ action: 'allow' as const, features: { has_custom_resolution: true } }]
    expect(rulesAllow(rules, win, {})).toBe(false)
    expect(rulesAllow(rules, win, { has_custom_resolution: true })).toBe(true)
  })
})

describe('maven', () => {
  it('builds paths', () => {
    expect(mavenPath('net.fabricmc:fabric-loader:0.16.9')).toBe('net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar')
    expect(mavenPath('org.lwjgl:lwjgl:3.3.3:natives-windows')).toBe('org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar')
    expect(mavenPath('de.oceanlabs.mcp:mcp_config:1.20.1@zip')).toBe('de/oceanlabs/mcp/mcp_config/1.20.1/mcp_config-1.20.1.zip')
  })
  it('dedupe key ignores version', () => {
    expect(libraryKey('org.ow2.asm:asm:9.6')).toBe(libraryKey('org.ow2.asm:asm:9.7'))
    expect(libraryKey('org.lwjgl:lwjgl:3.3.3:natives-linux')).not.toBe(libraryKey('org.lwjgl:lwjgl:3.3.3'))
  })
})

describe('arguments', () => {
  it('expands modern args with rules and variables', () => {
    const args = [
      '--username', '${auth_player_name}',
      { rules: [{ action: 'allow' as const, features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}'] },
      { rules: [{ action: 'allow' as const, os: { name: 'osx' } }], value: '-XstartOnFirstThread' }
    ]
    expect(expandArgs(args, win, { has_custom_resolution: true }, { auth_player_name: 'neeiiznee', resolution_width: '1280' }))
      .toEqual(['--username', 'neeiiznee', '--width', '1280'])
  })
  it('splits quoted user args', () => {
    expect(splitArgs('-Xss2M "-Dfoo=a b" -Dbar=\'c d\'')).toEqual(['-Xss2M', '-Dfoo=a b', '-Dbar=c d'])
  })
  it('redacts tokens', () => {
    expect(redactArgs(['--accessToken', 'secret123', 'x=secret123'], ['secret123'])).toEqual(['--accessToken', '********', 'x=********'])
  })
})
