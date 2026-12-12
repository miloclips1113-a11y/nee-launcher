import { app } from 'electron'
import { getJson } from './http'
import { settings } from './settings'
import { compareVersions } from './semver'
import type { UpdateInfo } from '../shared/types'

/** Checks GitHub Releases of the configured repo (Settings → Updates). Nothing is installed silently. */
export async function checkForUpdates(): Promise<UpdateInfo> {
  const current = app.getVersion()
  const repo = settings.get().updateRepo.trim()
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { available: false, current, error: 'Set your GitHub repository (owner/name) in Settings → Updates to enable update checks.' }
  try {
    const r = await getJson<{ tag_name: string; html_url: string }>(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    const latest = r.tag_name.replace(/^v/, '')
    return { available: compareVersions(latest, current) > 0, current, latest, url: r.html_url }
  } catch (e) {
    return { available: false, current, error: (e as Error).message }
  }
}
