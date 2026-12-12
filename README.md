# NEE Launcher

A custom Minecraft: Java Edition launcher with a black and electric-blue design. Built with Electron, React and TypeScript.

> Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.

## What it does

| Area | How it works |
|---|---|
| **Accounts** | Official Microsoft → Xbox Live → XSTS → Minecraft Services sign-in, run in an isolated login window. The launcher checks that you own the game and never sees your password. Refresh tokens are encrypted with the OS keychain (Electron `safeStorage`). They are never stored as plain text. You can add, remove and switch accounts. Your skin is shown in 3D, with a 2D fallback when the PC has no WebGL. |
| **Versions** | Uses Mojang's official `version_manifest_v2.json`. Covers releases, snapshots, betas and alphas. Install, uninstall, and "verify & repair" (a full SHA-1 re-check). |
| **Mod loaders** | **Fabric** and **Quilt** use their official meta APIs. **Forge** and **NeoForge** use their official installers, run headless (`--installClient`). |
| **Launching** | Builds the real Java command line from the version JSON: rules, natives, classpath, the asset index (including legacy/virtual assets), log4j configs and Quick Play server join. Access tokens are hidden in logs. Includes a live game console and crash detection. |
| **Java** | Detects installed Java. If the right version is missing, it downloads **Mojang's own Java runtime** for that Minecraft version, the same runtimes the official launcher uses. |
| **Downloads** | Parallel queue showing speed, percent, ETA, current file and queue position. Supports pause and resume (HTTP Range), cancel, and retry after a failure. Every file is checked against its SHA-1 hash. |
| **Mods** | Search, install (with required dependencies), enable/disable, remove and update mods from **Modrinth** and **CurseForge**. The same works for resource packs, shader packs and per-world data packs. |
| **Compatibility check** | Reads `fabric.mod.json`, `quilt.mod.json` and `mods.toml`, including jar-in-jar files. Finds wrong-loader mods, Minecraft version mismatches, missing dependencies, duplicate mods and declared incompatibilities. |
| **Modpacks** | Import `.mrpack` and CurseForge zip files, install packs from search, and export a profile as `.mrpack`. |
| **Profiles** | Name, icon (built-in or custom image), version, loader and loader version, RAM, Java, JVM and game arguments, game folder and resolution. Duplicate, rename, edit or delete. |
| **Performance** | RAM suggestions based on your PC's memory. Java selection, JVM presets and window/fullscreen. In-game options (FPS limit, VSync, render/simulation distance, graphics, particles…) are written to the profile's `options.txt`. |
| **Servers** | Live status from the real Server List Ping protocol: MOTD, icon, players, version and ping. Favorites, recently joined, and one-click join. |
| **Friends** | Friend requests, online and in-game status, "recently played with", invites and join buttons. Runs through the included `friends-server` (see below). |
| **Home** | Account and skin, play button, recent profiles, friends online, favorite servers, installed versions, download activity, and the official Minecraft news feed. |
| **Settings** | General, Appearance (accent color, glow, animations), Accounts, Downloads, Java, Memory, Notifications, Startup, Friends, Updates. The interface is in English, Spanish, French, German and Portuguese. |

## Microsoft login setup (required once)

Microsoft requires every third-party launcher to use **its own** Azure application ID. That ID must also be **approved by Mojang** before Minecraft sign-in will work.

1. Go to <https://portal.azure.com> → **App registrations** → **New registration**.
   - Supported account types: **Personal Microsoft accounts only**.
   - Redirect URI: platform **Public client/native (mobile & desktop)** → `https://login.microsoftonline.com/common/oauth2/nativeclient`
2. Under **Authentication**, set **Allow public client flows** to **Yes**.
3. Copy the **Application (client) ID**.
4. Ask Mojang to approve it for Minecraft: <https://aka.ms/mce-reviewappid>. Until they approve it, sign-in stops at the last step with a clear "rejected this app ID" message.
5. In NEE Launcher, open **Settings → Accounts → Azure application (client) ID**, paste the ID, then click **Add Microsoft account**.

You can also set the ID with the `NEE_MS_CLIENT_ID` environment variable.

## CurseForge

Under CurseForge's terms, each app needs its own API key. Get one free at <https://console.curseforge.com/> and paste it in **Settings → Downloads**. Some mod authors block downloads from outside CurseForge. The launcher respects that and tells you which files to download manually. Modrinth needs no key.

## Friends server

```bash
npm run friends-server          # PORT=8787 by default, data in friends-server/friends-data.json
```

For real use, put it behind HTTPS (for example with Caddy, nginx or a Cloudflare Tunnel). Then set the URL in **Settings → Friends**. Everyone who should see each other must use the same URL.

The server checks identity through Mojang's session server, using the same `join`/`hasJoined` check that Minecraft servers use. **Your Minecraft token never reaches the friends server.**

## Build from source

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev            # run with hot reload
npm test               # unit tests (rules, version ranges, mod metadata/conflicts, server ping)
npm run typecheck
```

### Installers

| Platform | Command | Output |
|---|---|---|
| Windows (on Windows) | `npm run dist:win` | `dist/NEE-Launcher-Setup-<ver>.exe` |
| Windows (from Linux) | `npm run dist:win:from-linux` (needs `makensis`) | same |
| Linux | `npm run dist:linux` | `dist/NEE-Launcher-<ver>.AppImage` |
| macOS (on a Mac) | `npm run dist:mac` | `dist/NEE-Launcher-<ver>.dmg` |

The installers are **not code-signed**. On first run, Windows SmartScreen will say "Windows protected your PC". Click **More info → Run anyway**. The macOS build must be made on a Mac. Without an Apple Developer ID, Gatekeeper will warn the same way: right-click the app → **Open**.

## Where data lives

- Settings, accounts (encrypted), profiles, servers: `%APPDATA%\NEE Launcher` (Windows), `~/Library/Application Support/NEE Launcher` (macOS), `~/.config/NEE Launcher` (Linux)
- Game files (versions, libraries, assets, Java, instances): `<that folder>/data`. You can change this in **Settings → General**.

## Project layout

```
src/main/            Electron main process (all real work)
  auth/microsoft.ts  MS → Xbox → XSTS → Minecraft auth chain
  accounts.ts        account store, token refresh, skins
  download/          download queue (SHA-1, resume, retry)
  minecraft/         version JSON, rules, install, launch
  loaders/           Fabric / Quilt / Forge / NeoForge
  java.ts            Java detection + Mojang runtimes
  mods/              Modrinth/CurseForge, jar metadata, conflicts, modpacks
  servers/           Server List Ping + saved servers
  friends/           friends client
src/preload/         narrow, typed IPC bridge (context isolation, sandbox)
src/renderer/        React UI
friends-server/      optional friends backend
tests/               vitest unit tests
```
