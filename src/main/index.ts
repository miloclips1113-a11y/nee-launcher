import { app, BrowserWindow, Menu, session, shell, nativeImage } from 'electron'
import { join } from 'node:path'
import { registerIpc } from './ipc'
import { connectFriends } from './friends/client'
import { settings } from './settings'
import { setDataRoot } from './paths'

app.setName('NEE Launcher')
if (process.platform === 'win32') app.setAppUserModelId('com.nee.launcher')

// Single instance: focus the existing window instead of opening a second launcher.
if (!app.requestSingleInstanceLock()) app.quit()

function createWindow(): BrowserWindow {
  const icon = nativeImage.createFromPath(join(process.resourcesPath ?? '', 'resources', 'icon.png'))
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1024, minHeight: 680,
    frame: false, titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    backgroundColor: '#03050a', show: false, icon: icon.isEmpty() ? undefined : icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false
    }
  })
  win.once('ready-to-show', () => win.show())
  // Links open in the user's browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault() })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0]
  if (w) { if (w.isMinimized()) w.restore(); w.focus() }
})

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const custom = settings.get().dataDir
  if (custom) setDataRoot(custom)

  // Strict Content-Security-Policy for the launcher UI.
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    if (!details.url.startsWith('file://') && !details.url.startsWith('http://localhost')) return cb({})
    cb({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; " +
          "img-src 'self' data: https://cdn.modrinth.com https://media.forgecdn.net https://launchercontent.mojang.com https://*.githubusercontent.com; " +
          "connect-src 'self' ws://localhost:*"
        ]
      }
    })
  })

  registerIpc()
  createWindow()
  void connectFriends()

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
