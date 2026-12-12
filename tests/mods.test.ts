import { describe, it, expect, beforeAll } from 'vitest'
import yazl from 'yazl'
import { createWriteStream, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { readModMeta, parseModsToml } from '../src/main/mods/jarmeta'
import { analyzeMods } from '../src/main/mods/conflicts'

const dir = mkdtempSync(join(tmpdir(), 'nee-mods-'))
async function jar(name: string, files: Record<string, string | Buffer>) {
  const z = new yazl.ZipFile()
  for (const [n, c] of Object.entries(files)) z.addBuffer(Buffer.isBuffer(c) ? c : Buffer.from(c), n)
  z.end()
  const p = join(dir, name)
  await pipeline(z.outputStream, createWriteStream(p))
  return p
}
async function innerJar(files: Record<string, string>) {
  const z = new yazl.ZipFile()
  for (const [n, c] of Object.entries(files)) z.addBuffer(Buffer.from(c), n)
  z.end()
  const chunks: Buffer[] = []
  for await (const c of z.outputStream) chunks.push(c as Buffer)
  return Buffer.concat(chunks)
}

let sodium: string, iris: string, api: string, forgeMod: string, dup: string
beforeAll(async () => {
  sodium = await jar('sodium.jar', { 'fabric.mod.json': JSON.stringify({ id: 'sodium', name: 'Sodium', version: '0.6.0', depends: { minecraft: '~1.21.4', fabricloader: '>=0.16' }, breaks: { optifabric: '*' } }) })
  iris = await jar('iris.jar', { 'fabric.mod.json': JSON.stringify({ id: 'iris', name: 'Iris', version: '1.8.0', depends: { minecraft: '1.21.4', sodium: '>=0.6.0', 'fabric-resource-loader-v0': '*' } }) })
  api = await jar('fabric-api.jar', {
    'fabric.mod.json': JSON.stringify({ id: 'fabric-api', name: 'Fabric API', version: '0.110.0', jars: [{ file: 'META-INF/jars/rl.jar' }] }),
    'META-INF/jars/rl.jar': await innerJar({ 'fabric.mod.json': JSON.stringify({ id: 'fabric-resource-loader-v0', version: '3.0.0' }) })
  })
  forgeMod = await jar('jei-forge.jar', {
    'META-INF/mods.toml': `modLoader="javafml"\nloaderVersion="[47,)"\n[[mods]]\nmodId="jei"\nversion="15.0.0"\ndisplayName="Just Enough Items"\ndescription='''\nmulti\nline'''\n[[dependencies.jei]]\nmodId="minecraft"\nmandatory=true\nversionRange="[1.20.1,1.20.2)"\n`
  })
  dup = await jar('sodium-old.jar', { 'fabric.mod.json': JSON.stringify({ id: 'sodium', version: '0.5.0' }) })
})

describe('jar metadata', () => {
  it('reads fabric.mod.json and nested jars', async () => {
    const m = await readModMeta(api)
    expect(m.modId).toBe('fabric-api')
    expect(m.provides).toContain('fabric-resource-loader-v0')
    expect(m.loaders).toEqual(expect.arrayContaining(['fabric', 'quilt']))
  })
  it('reads mods.toml', async () => {
    const m = await readModMeta(forgeMod)
    expect(m.modId).toBe('jei'); expect(m.name).toBe('Just Enough Items'); expect(m.loaders).toContain('forge')
    expect(m.depends[0]).toMatchObject({ id: 'minecraft', range: '[1.20.1,1.20.2)', mandatory: true })
  })
  it('toml parser handles multi-line strings', () => {
    expect(parseModsToml(`[[mods]]\nmodId="a"\ndescription='''x\ny'''\nversion="1"`).mods[0]).toMatchObject({ modId: 'a', version: '1' })
  })
})

describe('conflict detection', () => {
  it('healthy set has no issues', async () => {
    const mods = [{ fileName: 'sodium.jar', meta: await readModMeta(sodium) }, { fileName: 'iris.jar', meta: await readModMeta(iris) }, { fileName: 'fabric-api.jar', meta: await readModMeta(api) }]
    expect(analyzeMods(mods, 'fabric', '1.21.4', '0.16.9')).toEqual([])
  })
  it('finds missing deps, wrong loader, MC mismatch and duplicates', async () => {
    const mods = [
      { fileName: 'iris.jar', meta: await readModMeta(iris) },
      { fileName: 'jei-forge.jar', meta: await readModMeta(forgeMod) },
      { fileName: 'sodium.jar', meta: await readModMeta(sodium) },
      { fileName: 'sodium-old.jar', meta: await readModMeta(dup) }
    ]
    const msgs = analyzeMods(mods, 'fabric', '1.21.5').map((i) => i.message).join('\n')
    expect(msgs).toMatch(/needs "fabric-resource-loader-v0"/)
    expect(msgs).toMatch(/forge mod and will not load on fabric/)
    expect(msgs).toMatch(/requires Minecraft 1.21.4/)
    expect(msgs).toMatch(/Duplicate mod "sodium"/)
  })
  it('warns about mods in a vanilla profile', async () => {
    expect(analyzeMods([{ fileName: 'sodium.jar', meta: await readModMeta(sodium) }], 'vanilla', '1.21.4')[0].severity).toBe('error')
  })
})
