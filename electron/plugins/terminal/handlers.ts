import { app } from 'electron'
import type { IpcMain, WebContents } from 'electron'
import type { PluginHandlers, CoreServices } from '../../core/types'
import type { TerminalSession, TerminalPrefs } from '../../../src/plugins/terminal/types'
import { DEFAULT_PREFS } from '../../../src/plugins/terminal/types'
import os from 'os'
import fs from 'fs'
import path from 'path'
import { registerHandler } from '../../core/ipc-handler'
import { logger } from '../../core/logger'
import { folderScripts, installedShells, tracked, unixShell } from './shell'

const SESSIONS_FILE = 'terminal-sessions.json'
const PREFS_FILE    = 'terminal-prefs.json'
const STARTUP_FILE  = 'terminal-startup.json'
const MAX_HISTORY   = 50  // keep last 50 sessions in history

interface StartupSession { shell: string; name?: string; cwd?: string }

// ── Helpers ────────────────────────────────────────────────────────────────────

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function getDefaultShell(): string {
  if (process.platform === 'win32') {
    return process.env['COMSPEC'] || 'cmd.exe'
  }
  return unixShell()
}

// ── Runtime session state (not persisted) ──────────────────────────────────────

interface LiveSession {
  pty: import('node-pty').IPty
  wc: WebContents
  flushTimer: ReturnType<typeof setTimeout> | null
  buffer: string
}

const liveSessions = new Map<string, LiveSession>()

/** Consolas cuyo proceso todavía no avisó que terminó, incluidas las que ya se mandaron a cerrar. */
const running = new Set<string>()
const whenIdle: (() => void)[] = []
function ended(id: string): void {
  running.delete(id)
  if (!running.size) whenIdle.splice(0).forEach((done) => done())
}

/**
 * Cierra las consolas y espera a que avisen que terminaron. Hay que hacerlo antes de salir: si el aviso
 * llega con la app a medio desarmar, node-pty no puede entregarlo y tumba el proceso (0xc0000409).
 */
export function closeTerminals(maxMs = 3000): Promise<void> {
  killAllTerminals()
  if (!running.size) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => { logger.warn('terminal', `${running.size} consola(s) no terminaron a tiempo`); resolve() }, maxMs)
    whenIdle.push(() => { clearTimeout(timer); resolve() })
  })
}

/** Cierra todas las consolas vivas (al salir: que no queden shells huérfanas). */
function killAllTerminals(): void {
  for (const [id, live] of liveSessions) {
    if (live.flushTimer) clearTimeout(live.flushTimer)
    try { live.pty.kill() } catch { /* ya terminó */ }
    liveSessions.delete(id)
  }
}

/** Ventanas ya vigiladas: al recargarse o cerrarse, sus consolas no quedan vivas sin nadie que las muestre. */
const watched = new WeakSet<WebContents>()
function killWithWindow(wc: WebContents): void {
  if (watched.has(wc)) return
  watched.add(wc)
  const kill = (): void => {
    for (const [id, live] of liveSessions) {
      if (live.wc !== wc) continue
      if (live.flushTimer) clearTimeout(live.flushTimer)
      try { live.pty.kill() } catch { /* ya terminó */ }
      liveSessions.delete(id)
    }
  }
  wc.on('did-navigate', kill)
  wc.on('render-process-gone', kill)
  wc.on('destroyed', kill)
}

// ── Handlers ───────────────────────────────────────────────────────────────────

export const handlers: PluginHandlers = {
  pluginId: 'terminal',

  register(ipcMain: IpcMain, { db }: CoreServices): void {
    // Lazy-load node-pty to avoid hard crash if native module isn't rebuilt yet
    let pty: typeof import('node-pty') | null = null
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      pty = require('node-pty') as typeof import('node-pty')
    } catch (err) {
      console.error('[terminal] node-pty not available — run: npm run rebuild', err)
    }

    // `app.exit` no repite will-quit: los demás cierres ya corrieron en esta misma vuelta.
    let leaving = false
    app.on('will-quit', (e) => {
      if (!running.size) return
      e.preventDefault()
      if (leaving) return
      leaving = true
      void closeTerminals().then(() => app.exit(0))
    })

    // ── terminal:create ──────────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:create', (event, opts: { shell?: string; cwd?: string; cols?: number; rows?: number; track?: boolean }) => {
      if (!pty) {
        return {
          ok: false,
          error:
            'node-pty no está disponible (módulo nativo sin compilar). '
            + 'En la UI del Terminal verás los pasos: herramientas de build en Windows y `npm run rebuild`.',
        }
      }

      const prefs = db.readJSON<TerminalPrefs>(PREFS_FILE) ?? DEFAULT_PREFS
      const rawShell = opts.shell || prefs.shell || getDefaultShell()
      // Whitelist: only allow known shell executables — block shell injection via opts.shell
      const ALLOWED_SHELLS = /^(bash|bash\.exe|zsh|fish|sh|dash|cmd\.exe|powershell\.exe|pwsh\.exe|powershell|pwsh|nu)$/i
      const shellBasename = path.basename(rawShell)
      if (!ALLOWED_SHELLS.test(shellBasename)) {
        return { ok: false, error: `Shell not allowed: ${shellBasename}` }
      }
      const shell = rawShell
      // Una carpeta recordada pudo borrarse o estar en una unidad que no está conectada.
      const cwd    = opts.cwd && fs.existsSync(opts.cwd) ? opts.cwd : os.homedir()
      const spawn  = opts.track ? tracked(shell, process.env, app.getPath('userData')) : { args: [], env: process.env as Record<string, string> }
      const cols   = opts.cols  ?? 120
      const rows   = opts.rows  ?? 30

      const sessionId = uid()

      let ptyProcess: import('node-pty').IPty
      try {
        ptyProcess = pty.spawn(shell, spawn.args, {
          name: 'xterm-256color',
          cols,
          rows,
          cwd,
          env: spawn.env,
          useConpty: process.platform === 'win32',
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        return { ok: false, error: `Failed to spawn shell: ${msg}` }
      }

      const wc = event.sender
      killWithWindow(wc)
      const live: LiveSession = { pty: ptyProcess, wc, flushTimer: null, buffer: '' }
      liveSessions.set(sessionId, live)
      running.add(sessionId)

      // Batched data push (16ms flush)
      ptyProcess.onData((data) => {
        live.buffer += data
        if (!live.flushTimer) {
          live.flushTimer = setTimeout(() => {
            if (!wc.isDestroyed()) wc.send('terminal:data', { sessionId, chunk: live.buffer })
            live.buffer = ''
            live.flushTimer = null
          }, 16)
        }
      })

      ptyProcess.onExit(({ exitCode }) => {
        ended(sessionId)
        // Flush remaining buffer
        if (live.flushTimer) { clearTimeout(live.flushTimer); live.flushTimer = null }
        if (live.buffer && !wc.isDestroyed()) {
          wc.send('terminal:data', { sessionId, chunk: live.buffer })
          live.buffer = ''
        }
        if (!wc.isDestroyed()) wc.send('terminal:exit', { sessionId, exitCode })
        liveSessions.delete(sessionId)

        // Persist session to history (callback de node-pty: un error acá no puede tumbar el proceso)
        try {
          const now = new Date().toISOString()
          const sessions = db.readJSON<TerminalSession[]>(SESSIONS_FILE) ?? []
          const existing = sessions.findIndex((s) => s.id === sessionId)
          if (existing >= 0) {
            sessions[existing] = { ...sessions[existing]!, closedAt: now, exitCode }
          } else {
            sessions.unshift({ id: sessionId, title: shell, shell, cwd, createdAt: now, closedAt: now, exitCode })
          }
          // Trim history
          if (sessions.length > MAX_HISTORY) sessions.splice(MAX_HISTORY)
          db.writeJSON(SESSIONS_FILE, sessions)
        } catch (err) {
          logger.warn('terminal', 'could not save session history', err instanceof Error ? err.message : String(err))
        }
      })

      // Save session start to history
      const sessions = db.readJSON<TerminalSession[]>(SESSIONS_FILE) ?? []
      sessions.unshift({ id: sessionId, title: shell, shell, cwd, createdAt: new Date().toISOString() })
      if (sessions.length > MAX_HISTORY) sessions.splice(MAX_HISTORY)
      db.writeJSON(SESSIONS_FILE, sessions)

      return { ok: true, sessionId, shell, cwd, build: Number(os.release().split('.')[2]) || 0 }
    })

    // ── terminal:input (fire-and-forget via send) ────────────────────────────
    ipcMain.on('terminal:input', (_e, { sessionId, data }: { sessionId: string; data: string }) => {
      const live = liveSessions.get(sessionId)
      if (!live) return
      try { live.pty.write(data) } catch { /* PTY may have already exited (EPIPE) */ }
    })

    // ── terminal:resize (fire-and-forget via send) ───────────────────────────
    ipcMain.on('terminal:resize', (_e, { sessionId, cols, rows }: { sessionId: string; cols: number; rows: number }) => {
      const live = liveSessions.get(sessionId)
      if (!live) return
      try { live.pty.resize(cols, rows) } catch { /* ignore */ }
    })

    // ── terminal:kill ────────────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:kill', (_e, sessionId: string) => {
      const live = liveSessions.get(sessionId)
      if (live) {
        try { live.pty.kill() } catch { /* ignore */ }
        liveSessions.delete(sessionId)
      }
      return { ok: true }
    })

    // ── terminal:sessions-get ────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:sessions-get', () => {
      return db.readJSON<TerminalSession[]>(SESSIONS_FILE) ?? []
    })

    // ── terminal:session-delete ──────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:session-delete', (_e, id: string) => {
      const sessions = db.readJSON<TerminalSession[]>(SESSIONS_FILE) ?? []
      db.writeJSON(SESSIONS_FILE, sessions.filter((s) => s.id !== id))
      return { ok: true }
    })

    // ── terminal:prefs-get ───────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:prefs-get', () => {
      return { ...DEFAULT_PREFS, ...(db.readJSON<Partial<TerminalPrefs>>(PREFS_FILE) ?? {}) }
    })

    // ── terminal:prefs-set ───────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:prefs-set', (_e, prefs: Partial<TerminalPrefs>) => {
      const current = db.readJSON<TerminalPrefs>(PREFS_FILE) ?? DEFAULT_PREFS
      db.writeJSON(PREFS_FILE, { ...current, ...prefs })
      return { ok: true }
    })

    // ── terminal:startup-get ─────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:startup-get', () => {
      return db.readJSON<StartupSession[]>(STARTUP_FILE) ?? []
    })

    // ── terminal:startup-set ─────────────────────────────────────────────────
    registerHandler(ipcMain, 'terminal:startup-set', (_e, sessions: StartupSession[]) => {
      db.writeJSON(STARTUP_FILE, sessions)
      return { ok: true }
    })

    registerHandler(ipcMain, 'terminal:shells', () => installedShells())
    registerHandler(ipcMain, 'terminal:scripts', (_e, dir: string) => (typeof dir === 'string' ? folderScripts(dir) : []))

    // ── terminal:claude-usage ────────────────────────────────────────────────
    // Reads the most recently modified Claude Code session JSONL file and
    // extracts the last assistant message's context window usage.
    // Returns a percentage (0-100) or null if unavailable.
    registerHandler(ipcMain, 'terminal:claude-usage', (): number | null => {
      try {
        const projectsDir = path.join(os.homedir(), '.claude', 'projects')
        if (!fs.existsSync(projectsDir)) return null

        // Walk all project dirs to find the most recently modified .jsonl file
        let latestFile: string | null = null
        let latestMtime = 0

        for (const proj of fs.readdirSync(projectsDir)) {
          const projPath = path.join(projectsDir, proj)
          try {
            if (!fs.statSync(projPath).isDirectory()) continue
            for (const file of fs.readdirSync(projPath)) {
              if (!file.endsWith('.jsonl')) continue
              const fp = path.join(projPath, file)
              const mtime = fs.statSync(fp).mtimeMs
              if (mtime > latestMtime) { latestMtime = mtime; latestFile = fp }
            }
          } catch { /* skip unreadable dirs */ }
        }

        if (!latestFile) return null

        const lines = fs.readFileSync(latestFile, 'utf-8').split('\n')
        let lastUsage: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } | null = null

        for (const line of lines) {
          if (!line.trim()) continue
          try {
            const entry = JSON.parse(line) as { message?: { role?: string; usage?: Record<string, number> } }
            const msg = entry?.message
            if (msg?.role === 'assistant' && msg?.usage) lastUsage = msg.usage
          } catch { /* skip malformed lines */ }
        }

        if (!lastUsage) return null

        const total = (lastUsage.input_tokens ?? 0)
          + (lastUsage.cache_creation_input_tokens ?? 0)
          + (lastUsage.cache_read_input_tokens ?? 0)

        return Math.min(Math.round((total / 200_000) * 100), 100)
      } catch {
        return null
      }
    })
  },
}
