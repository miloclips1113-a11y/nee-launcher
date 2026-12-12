import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import os from 'node:os'
import { existsSync } from 'node:fs'
import type { NeeApi } from '../shared/api'
import { API_METHODS } from '../shared/api'
import { dataRoot } from './paths'
import { settings, recommendedRam } from './settings'
import * as accounts from './accounts'
import * as versions from './minecraft/version'
import * as loaders from './loaders'
import * as profiles from './profiles'
import * as launch from './minecraft/launch'
import * as java from './java'
import { downloads } from './download/manager'
import * as content from './mods/content'
import * as modpack from './mods/modpack'
import { search } from './mods/sources'
import * as servers from './servers/servers'
import * as friends from './friends/client'
import { news } from './news'
import { checkForUpdates } from './updates'

const win = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]

const handlers: NeeApi = {
  winMinimize: async () => win()?.minimize(),
  winMaximize: async () => { const w = win(); if (w) { if (w.isMaximized()) w.unmaximize(); else w.maximize() } },
  winClose: async () => win()?.close(),
  openExternal: async (url) => { if (/^https:\/\//.test(url)) await shell.openExternal(url) },
  openPath: async (p) => { if (existsSync(p)) await shell.openPath(p) },
  pickFile: async ({ title, filters }) => {
    const r = await dialog.showOpenDialog(win(), { title, filters, properties: ['openFile'] })
    return r.canceled ? null : r.filePaths[0]
  },
  pickFolder: async (title) => {
    const r = await dialog.showOpenDialog(win(), { title, properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  },

  systemInfo: async () => ({
    platform: process.platform, arch: process.arch, cpus: os.cpus().length,
    totalMemMb: Math.round(os.totalmem() / 1048576), freeMemMb: Math.round(os.freemem() / 1048576),
    appVersion: app.getVersion(), dataDir: dataRoot(), recommendedRam: recommendedRam()
  }),
  getSettings: async () => settings.get(),
  setSettings: async (patch) => {
    const before = settings.get().friendsServerUrl
    const next = settings.set(patch)
    if (patch.friendsServerUrl !== undefined && patch.friendsServerUrl !== before) void friends.connectFriends(true)
    return next
  },
  checkForUpdates,

  listAccounts: async () => accounts.listAccounts(),
  loginMicrosoft: async () => { const a = await accounts.loginMicrosoft(win()); void friends.connectFriends(true); return a },
  removeAccount: async (id) => { accounts.removeAccount(id); void friends.connectFriends(true) },
  setActiveAccount: async (id) => { accounts.setActiveAccount(id); void friends.connectFriends(true) },
  getSkinDataUrl: (uuid) => accounts.getSkinDataUrl(uuid),

  versionManifest: (refresh) => versions.versionManifestWithInstalled(refresh),
  installedVersions: async () => versions.listInstalled(),
  installVersion: async (id) => { await versions.installVersion(id) },
  uninstallVersion: (id) => versions.uninstallVersion(id),
  verifyVersion: async (id) => ({ repaired: await versions.installVersion(id, true) }),
  versionDetails: async (id) => {
    const v = await versions.resolveVersion(id)
    return { id: v.id, javaMajor: v.javaVersion?.majorVersion, mainClass: v.mainClass, releaseTime: v.releaseTime, type: v.type, libraries: v.libraries.length }
  },
  loaderVersions: (l, mc) => loaders.loaderVersions(l, mc),
  loaderGameVersions: (l) => loaders.loaderGameVersions(l),

  listProfiles: async () => profiles.listProfiles(),
  saveProfile: async (p) => profiles.saveProfile(p),
  createProfile: async (p) => profiles.createProfile(p),
  duplicateProfile: async (id) => profiles.duplicateProfile(id),
  deleteProfile: (id, del) => profiles.deleteProfile(id, del),
  profileGameDir: async (id) => profiles.gameDirOf(profiles.getProfile(id)),
  getGameOptions: async (id) => profiles.getGameOptions(id),
  setGameOptions: async (id, o) => profiles.setGameOptions(id, o),

  launchProfile: (id, opts) => launch.launchProfile(id, opts),
  killGame: async (id) => launch.killGame(id),
  launchStates: async () => launch.launchStates(),

  detectJava: () => java.detectJava(),
  testJava: (p) => java.probeJava(p, 'custom'),

  listDownloads: async () => downloads.list(),
  pauseDownload: async (id) => downloads.pause(id),
  resumeDownload: async (id) => downloads.resume(id),
  cancelDownload: async (id) => downloads.cancel(id),
  retryDownload: async (id) => downloads.retry(id),
  clearFinishedDownloads: async () => downloads.clearFinished(),

  searchContent: (q) => search(q),
  installContent: (pid, src, kind, proj, world) => content.installContent(pid, src, kind, proj, world),
  listContent: (pid, kind, world) => content.listContent(pid, kind, world),
  toggleContent: async (pid, kind, f, en, world) => content.toggleContent(pid, kind, f, en, world),
  removeContent: (pid, kind, f, world) => content.removeContent(pid, kind, f, world),
  addLocalContent: async (pid, kind, world) => {
    const ext = kind === 'mod' ? ['jar'] : ['zip']
    const r = await dialog.showOpenDialog(win(), { title: `Add ${kind} files`, properties: ['openFile', 'multiSelections'], filters: [{ name: kind, extensions: ext }] })
    return r.canceled ? [] : content.addLocalFiles(pid, kind, r.filePaths, world)
  },
  listWorlds: async (pid) => content.listWorlds(pid),
  checkModUpdates: (pid) => content.checkModUpdates(pid),
  applyModUpdates: (pid, u) => content.applyModUpdates(pid, u),
  analyzeMods: (pid) => content.analyzeMods(pid),
  importModpack: async () => {
    const r = await dialog.showOpenDialog(win(), { title: 'Import modpack', properties: ['openFile'], filters: [{ name: 'Modpack', extensions: ['mrpack', 'zip'] }] })
    return r.canceled ? null : modpack.importModpackFile(r.filePaths[0])
  },
  installModpack: (src, id) => modpack.installModpack(src, id),
  exportModpack: async (pid) => {
    const p = profiles.getProfile(pid)
    const r = await dialog.showSaveDialog(win(), { title: 'Export modpack', defaultPath: `${p.name.replace(/[^\w.-]+/g, '_')}.mrpack`, filters: [{ name: 'Modrinth pack', extensions: ['mrpack'] }] })
    return r.canceled || !r.filePath ? null : modpack.exportMrpack(pid, r.filePath)
  },

  listServers: async () => servers.listServers(),
  saveServer: async (s) => servers.saveServer(s),
  removeServer: async (id) => servers.removeServer(id),
  pingServer: (a) => servers.pingServer(a),
  joinServer: async (sid, pid) => {
    const s = servers.getServer(sid)
    servers.markJoined(sid, pid)
    await launch.launchProfile(pid, { server: s.address })
  },

  friendsState: async () => friends.friendsState(),
  friendsConnect: () => friends.connectFriends(true),
  friendsAdd: async (n) => friends.friendsAdd(n),
  friendsRemove: async (u) => friends.friendsRemove(u),
  friendsRespond: async (u, a) => friends.friendsRespond(u, a),
  friendsInvite: async (u, a) => friends.friendsInvite(u, a),
  friendsDismissInvite: async (id) => friends.friendsDismissInvite(id),

  news
}

export function registerIpc(): void {
  for (const m of API_METHODS) {
    const fn = handlers[m] as (...a: unknown[]) => Promise<unknown>
    ipcMain.handle(`nee:${m}`, async (_e, ...args) => {
      try { return await fn(...args) } catch (err) {
        // Send a clean message to the renderer; never include tokens.
        const msg = (err as Error)?.message ?? String(err)
        throw new Error(msg.replace(/(eyJ[\w-]{10,}\.[\w-]+\.[\w-]+)/g, '********'))
      }
    })
  }
  launch.addLaunchListener((s, version, server) => friends.onLaunchState(s, version, server))
}
