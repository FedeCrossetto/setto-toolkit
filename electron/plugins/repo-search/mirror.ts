import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'

/**
 * Copia compacta, en la carpeta de datos de Setto, de la última versión confirmada de cada repo (sin
 * historia). git lee la historia salteado: con los repos en un disco mecánico, la primera búsqueda
 * tardaba más de 40 s; en la copia tarda unos 6. Es un repo de git aparte: de los otros sólo se lee.
 */
const ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
const FETCH_TIMEOUT_MS = 10 * 60_000
const STALE_LOCK_MS = 15 * 60_000
const MAX_PACKS = 40

const read = (f: string): Promise<string> => fs.promises.readFile(f, 'utf8').then((s) => s.trim(), () => '')

/** El commit de HEAD leyendo los archivos de git, sin abrir un proceso por repo. */
export async function headOf(dir: string): Promise<string> {
  let git = path.join(dir, '.git')
  const link = /^gitdir: (.+)$/m.exec(await read(git))
  if (link) git = path.resolve(dir, link[1]!)
  const head = await read(path.join(git, 'HEAD')), ref = /^ref: (.+)$/.exec(head)?.[1]
  if (!ref) return head
  const common = path.resolve(git, (await read(path.join(git, 'commondir'))) || '.')
  return (await read(path.join(git, ref))) || (await read(path.join(common, ref)))
    || ((await read(path.join(common, 'packed-refs'))).split('\n').find((l) => l.trim().endsWith(` ${ref}`))?.slice(0, 40) ?? '')
}

export const refOf = (dir: string): string => `refs/repos/${crypto.createHash('sha1').update(dir.toLowerCase()).digest('hex')}`

export class Mirror {
  private known = new Map<string, string>()
  private failed = new Map<string, string>()
  private loaded: Promise<void> | null = null
  private running = false
  private paused = false
  private stopped = false

  constructor(readonly dir: string, private onProgress: (p: { done: number; total: number }) => void = () => undefined) {}

  private git(args: string[], timeout = 60_000): Promise<string> {
    return new Promise((resolve, reject) => {
      const p = execFile('git', args, { cwd: this.dir, maxBuffer: 20 * 1024 * 1024, timeout, windowsHide: true, env: ENV }, (e, out) => (e ? reject(e) : resolve(out)))
      try { if (p.pid) os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* ya terminó */ }
    })
  }

  private load(): Promise<void> {
    return (this.loaded ??= (async () => {
      if (!fs.existsSync(path.join(this.dir, 'HEAD'))) return
      for (const l of (await this.git(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/repos']).catch(() => '')).split('\n')) {
        const [ref, sha] = l.trim().split(' ')
        if (ref && sha) this.known.set(ref, sha)
      }
    })())
  }

  /** La referencia de la copia si está al día; si no, null y se busca en el repo. */
  async fresh(repo: string): Promise<string | null> {
    await this.load()
    const ref = refOf(repo), sha = this.known.get(ref)
    return sha && sha === (await headOf(repo)) ? ref : null
  }

  /** Mientras se busca no se copia nada nuevo. */
  pause(on: boolean): void { this.paused = on }
  stop(): void { this.stopped = true }

  /** Pone al día los que cambiaron, de a uno (git no admite dos a la vez sobre la misma copia). */
  async sync(repos: string[]): Promise<void> {
    if (this.running || this.stopped) return
    this.running = true
    try {
      if (!repos.length) { await fs.promises.rm(this.dir, { recursive: true, force: true }); this.known.clear(); this.loaded = null; return }
      if (!fs.existsSync(path.join(this.dir, 'HEAD'))) {
        await fs.promises.mkdir(this.dir, { recursive: true })
        await this.git(['init', '-q', '--bare', '.'])
      }
      await this.load()
      const lock = path.join(this.dir, 'shallow.lock'), old = await fs.promises.stat(lock).catch(() => null)
      if (old && Date.now() - old.mtimeMs > STALE_LOCK_MS) await fs.promises.rm(lock, { force: true })
      const refs = new Set(repos.map(refOf))
      for (const ref of [...this.known.keys()]) if (!refs.has(ref)) { await this.git(['update-ref', '-d', ref]); this.known.delete(ref) }

      const todo: { repo: string; sha: string }[] = []
      for (const repo of repos) {
        const sha = await headOf(repo)
        if (sha && this.known.get(refOf(repo)) !== sha && this.failed.get(repo) !== sha) todo.push({ repo, sha })
      }
      for (const [i, { repo, sha }] of todo.entries()) {
        while (this.paused && !this.stopped) await new Promise((r) => setTimeout(r, 300))
        if (this.stopped) return
        this.onProgress({ done: i, total: todo.length })
        try {
          await this.git(['-c', 'gc.auto=0', '-c', 'fetch.unpackLimit=1', 'fetch', '-q', '--no-tags', '--no-write-fetch-head', '--depth=1', repo, `+HEAD:${refOf(repo)}`], FETCH_TIMEOUT_MS)
          this.known.set(refOf(repo), (await this.git(['rev-parse', refOf(repo)])).trim())
        } catch { this.failed.set(repo, sha) }
      }
      if (todo.length) this.onProgress({ done: todo.length, total: todo.length })
      const packs = (await fs.promises.readdir(path.join(this.dir, 'objects', 'pack')).catch(() => [])).filter((f) => f.endsWith('.pack')).length
      if (packs > MAX_PACKS && !this.paused) await this.git(['gc', '-q', '--prune=now'], FETCH_TIMEOUT_MS).catch(() => undefined)
    } finally { this.running = false }
  }
}
