// Types shared between the main process, preload bridge and renderer.

export type LoaderType = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge'

export interface AccountPublic {
  id: string // Minecraft UUID (no dashes)
  name: string
  skinUrl?: string
  capeUrl?: string
  skinModel?: 'classic' | 'slim'
  active: boolean
  needsRelogin?: boolean
}

export interface Resolution {
  width: number
  height: number
  fullscreen: boolean
}

export interface Profile {
  id: string
  name: string
  icon: string // built-in icon key ("grass", "diamond", ...) or a data: URL
  mcVersion: string
  loader: LoaderType
  loaderVersion?: string
  gameDir?: string // custom game directory; defaults to <data>/instances/<id>
  ramMinMb?: number
  ramMaxMb?: number
  javaPath?: string
  jvmArgs?: string
  gameArgs?: string
  resolution?: Resolution
  created: number
  lastPlayed?: number
  totalPlayMs?: number
}

export interface VersionManifestEntry {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
  url: string
  releaseTime: string
  sha1: string
  installed?: boolean
}

export interface InstalledVersion {
  id: string
  inheritsFrom?: string
  type?: string
  sizeBytes: number
}

export interface LoaderVersion {
  version: string
  stable: boolean
  recommended?: boolean
}

// ---------- downloads ----------
export type JobState = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled'

export interface DownloadJobInfo {
  id: string
  title: string
  state: JobState
  totalFiles: number
  doneFiles: number
  failedFiles: number
  totalBytes: number
  doneBytes: number
  speedBps: number
  etaSec: number | null
  currentFile?: string
  error?: string
  startedAt: number
  finishedAt?: number
}

// ---------- mods ----------
export type ContentKind = 'mod' | 'resourcepack' | 'shader' | 'datapack' | 'modpack'

export interface ContentSearchHit {
  source: 'modrinth' | 'curseforge'
  projectId: string
  slug: string
  title: string
  description: string
  author: string
  iconUrl?: string
  downloads: number
  categories: string[]
  latestVersion?: string
  url: string
}

export interface ContentSearchQuery {
  source: 'modrinth' | 'curseforge'
  kind: ContentKind
  query: string
  mcVersion?: string
  loader?: LoaderType
  category?: string
  sort?: 'relevance' | 'downloads' | 'updated' | 'newest'
  offset?: number
  limit?: number
}

export interface InstalledContent {
  fileName: string
  kind: ContentKind
  enabled: boolean
  sizeBytes: number
  sha1?: string
  // Metadata read from the jar or the launcher index
  modId?: string
  displayName?: string
  version?: string
  loaders?: string[]
  source?: 'modrinth' | 'curseforge' | 'local'
  projectId?: string
  versionId?: string
  iconDataUrl?: string
  world?: string // for datapacks
}

export interface ModUpdate {
  fileName: string
  currentVersion?: string
  newVersion: string
  newVersionId: string
}

export interface ModIssue {
  severity: 'error' | 'warning'
  fileName?: string
  message: string
}

// ---------- servers ----------
export interface SavedServer {
  id: string
  name: string
  address: string // host[:port]
  favorite: boolean
  profileId?: string
  lastJoined?: number
  added: number
}

export interface ServerStatus {
  online: boolean
  error?: string
  pingMs?: number
  versionName?: string
  protocol?: number
  playersOnline?: number
  playersMax?: number
  playerSample?: string[]
  motd?: string // § formatted plain text
  favicon?: string // data URL
  checkedAt: number
}

// ---------- friends ----------
export interface FriendPresence {
  state: 'offline' | 'online' | 'in-game'
  version?: string
  server?: string
  since?: number
}

export interface Friend {
  uuid: string
  name: string
  presence: FriendPresence
  lastPlayedTogether?: number
}

export interface FriendRequest {
  uuid: string
  name: string
  direction: 'incoming' | 'outgoing'
  at: number
}

export interface ServerInvite {
  id: string
  fromUuid: string
  fromName: string
  address: string
  at: number
}

export interface FriendsState {
  configured: boolean
  connected: boolean
  error?: string
  friends: Friend[]
  requests: FriendRequest[]
  invites: ServerInvite[]
  recentlyPlayedWith: { uuid: string; name: string; at: number; server: string }[]
}

// ---------- news ----------
export interface NewsItem {
  id: string
  title: string
  tag?: string
  category?: string
  date: string
  text: string
  imageUrl?: string
  url?: string
}

// ---------- java ----------
export interface JavaInstall {
  path: string
  version: string
  major: number
  arch?: string
  source: 'system' | 'mojang' | 'custom'
}

// ---------- settings ----------
export interface Settings {
  language: 'en' | 'es' | 'fr' | 'de' | 'pt'
  accentColor: string
  glow: number // 0..1
  animations: boolean
  compactSidebar: boolean
  dataDir?: string
  concurrentDownloads: number
  downloadRetries: number
  defaultJavaPath?: string
  autoDownloadJava: boolean
  defaultRamMinMb: number
  defaultRamMaxMb: number
  defaultJvmArgs: string
  notifyDownloads: boolean
  notifyFriends: boolean
  launchOnStartup: boolean
  afterLaunch: 'keep' | 'minimize' | 'close'
  showGameConsole: boolean
  checkUpdates: boolean
  updateRepo: string // owner/repo on GitHub for release checks
  msClientId: string // Azure application (client) ID
  curseforgeApiKey: string
  friendsServerUrl: string
}

// Options written to the game's options.txt (per profile)
export interface GameOptions {
  maxFps?: number
  enableVsync?: boolean
  fullscreen?: boolean
  renderDistance?: number
  simulationDistance?: number
  graphicsMode?: 0 | 1 | 2
  particles?: 0 | 1 | 2
  entityShadows?: boolean
  biomeBlendRadius?: number
  mipmapLevels?: number
  guiScale?: number
}

export interface SystemInfo {
  platform: string
  arch: string
  totalMemMb: number
  freeMemMb: number
  cpus: number
  appVersion: string
  dataDir: string
  recommendedRam: { vanillaMb: number; moddedMb: number; maxSafeMb: number }
}

export interface LaunchState {
  profileId: string
  stage: 'preparing' | 'auth' | 'installing' | 'java' | 'starting' | 'running' | 'exited' | 'error'
  message?: string
  pid?: number
  exitCode?: number | null
  logTail?: string[]
}

export interface UpdateInfo {
  available: boolean
  current: string
  latest?: string
  url?: string
  error?: string
}

// Events pushed from main → renderer
export type PushEvent =
  | { type: 'downloads'; jobs: DownloadJobInfo[] }
  | { type: 'launch'; state: LaunchState }
  | { type: 'gameLog'; profileId: string; lines: string[] }
  | { type: 'friends'; state: FriendsState }
  | { type: 'accounts'; accounts: AccountPublic[] }
  | { type: 'toast'; level: 'info' | 'success' | 'error'; message: string }
