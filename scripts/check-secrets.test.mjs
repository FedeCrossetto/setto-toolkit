import { describe, it, expect } from 'vitest'
import { findSecrets, isPrivateFile } from './check-secrets.mjs'

// Claves de mentira armadas por partes, para que ni este control ni el de GitHub las tomen por reales.
const x = (n) => 'aB3d'.repeat(20).slice(0, n)
const SUPABASE = ['sb', 'secret', x(31)].join('_')
const JWT = [`eyJ${x(20)}`, `eyJ${x(80)}`, x(43)].join('.')
const GOOGLE = ['GOCSPX', x(28)].join('-')

describe('findSecrets', () => {
  it('encuentra las claves y dice en qué línea', () => {
    expect(findSecrets(`a\nconst k = '${SUPABASE}'`)).toEqual([{ line: 2, kind: 'clave secreta de Supabase' }])
    expect(findSecrets(JWT)).toHaveLength(1)
    for (const k of [['ghp', x(36)].join('_'), ['glpat', x(20)].join('-'), ['sk', 'ant', x(40)].join('-'), `AKIA${'A1'.repeat(8)}`]) {
      expect(findSecrets(k), k.slice(0, 5)).toHaveLength(1)
    }
  })
  it('encuentra varias en la misma línea, como en un archivo compilado', () => {
    expect(findSecrets(`${SUPABASE};${JWT}`, { bundle: true })).toHaveLength(2)
  })
  it('el client secret de Google puede ir en lo compilado, no en el repo', () => {
    expect(findSecrets(GOOGLE)).toHaveLength(1)
    expect(findSecrets(GOOGLE, { bundle: true })).toHaveLength(0)
  })
  it('deja pasar ejemplos, prefijos y la clave pública', () => {
    for (const t of ['sb_secret_…', 'GOCSPX-xxxxxxxxxxxxxxxxxxxxxxxxxxxx', `sb_publishable_${x(31)}`, 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk']) {
      expect(findSecrets(t), t).toEqual([])
    }
  })
})

describe('isPrivateFile', () => {
  it('reconoce los que no van en el repo', () => {
    for (const f of ['.env', '.env.local', 'gastos-supabase.local.json', 'x/mio.settobackup', 'a\\b.vault', 'supabase/seed/generated/002.sql']) expect(isPrivateFile(f), f).toBe(true)
    for (const f of ['.env.example', 'gastos-supabase.local.example.json', 'electron/core/backup.ts', 'src/env.d.ts']) expect(isPrivateFile(f), f).toBe(false)
  })
})
