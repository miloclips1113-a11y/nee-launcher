import type {
  AccountPublic, ContentKind, ContentSearchHit, ContentSearchQuery, DownloadJobInfo, FriendsState,
  GameOptions, InstalledContent, InstalledVersion, JavaInstall, LoaderType, LoaderVersion, ModIssue,
  ModUpdate, NewsItem, Profile, PushEvent, SavedServer, ServerStatus, Settings, SystemInfo,
  UpdateInfo, VersionManifestEntry, LaunchState
} from './types'

/** Every method here is an IPC handler in the main process (see src/main/ipc.ts). */
export interface NeeApi {
  // window
  winMinimize(): Promise<void>
  winMaximize(): Promise<void>
  winClose(): Promise<void>
  openExternal(url: string): Promise<void>
  openPath(path: string): Promise<void>
  pickFile(opts: { title: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null>
  pickFolder(title: string): Promise<string | null>

  // system / settings
  systemInfo(): Promise<SystemInfo>
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  checkForUpdates(): Promise<UpdateInfo>

  // accounts
  listAccounts(): Promise<AccountPublic[]>
  loginMicrosoft(): Promise<AccountPublic>
  removeAccount(id: string): Promise<void>
  setActiveAccount(id: string): Promise<void>
  getSkinDataUrl(uuid: string): Promise<{ dataUrl: string; model: 'classic' | 'slim' } | null>

  // versions
  versionManifest(refresh?: boolean): Promise<VersionManifestEntry[]>
  installedVersions(): Promise<InstalledVersion[]>
  installVersion(id: string): Promise<void>
  uninstallVersion(id: string): Promise<void>
  verifyVersion(id: string): Promise<{ repaired: number }>
  versionDetails(id: string): Promise<{ id: string; javaMajor?: number; mainClass: string; releaseTime?: string; type?: string; libraries: number }>
  loaderVersions(loader: LoaderType, mcVersion: string): Promise<LoaderVersion[]>
  loaderGameVersions(loader: LoaderType): Promise<string[]>

  // profiles
  listProfiles(): Promise<Profile[]>
  saveProfile(p: Profile): Promise<Profile>
  createProfile(p: Partial<Profile>): Promise<Profile>
  duplicateProfile(id: string): Promise<Profile>
  deleteProfile(id: string, deleteFiles: boolean): Promise<void>
  profileGameDir(id: string): Promise<string>
  getGameOptions(profileId: string): Promise<GameOptions>
  setGameOptions(profileId: string, opts: GameOptions): Promise<void>

  // launching
  launchProfile(profileId: string, opts?: { server?: string }): Promise<void>
  killGame(profileId: string): Promise<void>
  launchStates(): Promise<LaunchState[]>

  // java
  detectJava(): Promise<JavaInstall[]>
  testJava(path: string): Promise<JavaInstall | null>

  // downloads
  listDownloads(): Promise<DownloadJobInfo[]>
  pauseDownload(id: string): Promise<void>
  resumeDownload(id: string): Promise<void>
  cancelDownload(id: string): Promise<void>
  retryDownload(id: string): Promise<void>
  clearFinishedDownloads(): Promise<void>

  // content (mods, packs, shaders, datapacks)
  searchContent(q: ContentSearchQuery): Promise<{ hits: ContentSearchHit[]; total: number }>
  installContent(profileId: string, source: 'modrinth' | 'curseforge', kind: ContentKind, projectId: string, world?: string): Promise<string[]>
  listContent(profileId: string, kind: ContentKind, world?: string): Promise<InstalledContent[]>
  toggleContent(profileId: string, kind: ContentKind, fileName: string, enabled: boolean, world?: string): Promise<void>
  removeContent(profileId: string, kind: ContentKind, fileName: string, world?: string): Promise<void>
  addLocalContent(profileId: string, kind: ContentKind, world?: string): Promise<string[]>
  listWorlds(profileId: string): Promise<string[]>
  checkModUpdates(profileId: string): Promise<ModUpdate[]>
  applyModUpdates(profileId: string, updates: ModUpdate[]): Promise<number>
  analyzeMods(profileId: string): Promise<ModIssue[]>
  importModpack(): Promise<Profile | null>
  installModpack(source: 'modrinth' | 'curseforge', projectId: string): Promise<Profile>
  exportModpack(profileId: string): Promise<string | null>

  // servers
  listServers(): Promise<SavedServer[]>
  saveServer(s: Partial<SavedServer> & { name: string; address: string }): Promise<SavedServer>
  removeServer(id: string): Promise<void>
  pingServer(address: string): Promise<ServerStatus>
  joinServer(serverId: string, profileId: string): Promise<void>

  // friends
  friendsState(): Promise<FriendsState>
  friendsConnect(): Promise<void>
  friendsAdd(username: string): Promise<void>
  friendsRemove(uuid: string): Promise<void>
  friendsRespond(uuid: string, accept: boolean): Promise<void>
  friendsInvite(uuid: string, address: string): Promise<void>
  friendsDismissInvite(id: string): Promise<void>

  // news
  news(): Promise<NewsItem[]>
}

export type NeeBridge = NeeApi & {
  on(listener: (e: PushEvent) => void): () => void
}

export const API_METHODS: (keyof NeeApi)[] = [
  'winMinimize', 'winMaximize', 'winClose', 'openExternal', 'openPath', 'pickFile', 'pickFolder',
  'systemInfo', 'getSettings', 'setSettings', 'checkForUpdates',
  'listAccounts', 'loginMicrosoft', 'removeAccount', 'setActiveAccount', 'getSkinDataUrl',
  'versionManifest', 'installedVersions', 'installVersion', 'uninstallVersion', 'verifyVersion', 'versionDetails',
  'loaderVersions', 'loaderGameVersions',
  'listProfiles', 'saveProfile', 'createProfile', 'duplicateProfile', 'deleteProfile', 'profileGameDir',
  'getGameOptions', 'setGameOptions',
  'launchProfile', 'killGame', 'launchStates',
  'detectJava', 'testJava',
  'listDownloads', 'pauseDownload', 'resumeDownload', 'cancelDownload', 'retryDownload', 'clearFinishedDownloads',
  'searchContent', 'installContent', 'listContent', 'toggleContent', 'removeContent', 'addLocalContent', 'listWorlds',
  'checkModUpdates', 'applyModUpdates', 'analyzeMods', 'importModpack', 'installModpack', 'exportModpack',
  'listServers', 'saveServer', 'removeServer', 'pingServer', 'joinServer',
  'friendsState', 'friendsConnect', 'friendsAdd', 'friendsRemove', 'friendsRespond', 'friendsInvite', 'friendsDismissInvite',
  'news'
]
