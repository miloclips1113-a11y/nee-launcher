import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

let root: string | null = null

/** Root folder for all launcher-managed game data (versions, libraries, assets, runtimes, instances). */
export function dataRoot(): string {
  if (!root) {
    root = process.env.NEE_DATA_DIR || join(app.getPath('userData'), 'data')
    mkdirSync(root, { recursive: true })
  }
  return root
}
export function setDataRoot(dir: string): void { root = dir; mkdirSync(dir, { recursive: true }) }

export const paths = {
  config: () => app.getPath('userData'),
  versions: () => join(dataRoot(), 'versions'),
  libraries: () => join(dataRoot(), 'libraries'),
  assets: () => join(dataRoot(), 'assets'),
  runtimes: () => join(dataRoot(), 'runtimes'),
  instances: () => join(dataRoot(), 'instances'),
  natives: () => join(dataRoot(), 'natives'),
  cache: () => join(dataRoot(), 'cache'),
  logs: () => join(dataRoot(), 'logs')
}

export function osName(): 'windows' | 'osx' | 'linux' {
  return process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux'
}
export const classpathSep = process.platform === 'win32' ? ';' : ':'
