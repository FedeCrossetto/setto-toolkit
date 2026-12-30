import { describe, expect, it } from 'vitest'
import { buildConnectionString, buildSqlcmd, csValue, parseConnectionString, serverTarget, type SqlProfileDraft, validateDraft } from './sql'

const base: SqlProfileDraft = { name: 'Local', server: 'CROSSETTO\\MSSQLSERVER02', database: 'wgdb_000', auth: 'sql', user: 'sa', tag: '', trustCert: true }

describe('csValue', () => {
  it('comillas sólo cuando hace falta', () => {
    expect(csValue('wgdb_000')).toBe('wgdb_000')
    expect(csValue('pa;ss')).toBe('"pa;ss"')
    expect(csValue('a"b=c')).toBe('"a""b=c"')
    expect(csValue(' x')).toBe('" x"')
  })
})

describe('buildConnectionString', () => {
  it('SQL auth con contraseña', () => {
    expect(buildConnectionString(base, 'Secreta;1')).toBe(
      'Data Source=CROSSETTO\\MSSQLSERVER02;Initial Catalog=wgdb_000;User ID=sa;Password="Secreta;1";TrustServerCertificate=True;')
  })
  it('sin contraseña para compartir', () => {
    expect(buildConnectionString(base, null)).not.toContain('Password')
  })
  it('Windows auth, sin base y con timeout de prueba', () => {
    expect(buildConnectionString({ ...base, auth: 'windows', database: '', trustCert: false }, 'x', { timeoutSec: 8 }))
      .toBe('Data Source=CROSSETTO\\MSSQLSERVER02;Integrated Security=True;Connect Timeout=8;')
  })
})

describe('buildSqlcmd', () => {
  it('nunca lleva la contraseña', () => {
    expect(buildSqlcmd(base)).toBe('sqlcmd -S "CROSSETTO\\MSSQLSERVER02" -d "wgdb_000" -U "sa"')
    expect(buildSqlcmd({ ...base, auth: 'windows' })).toBe('sqlcmd -S "CROSSETTO\\MSSQLSERVER02" -d "wgdb_000" -E')
  })
})

describe('validateDraft', () => {
  it('pide lo mínimo según la autenticación', () => {
    expect(validateDraft(base, false)).toEqual({ password: 'Falta la contraseña' })
    expect(validateDraft(base, true)).toEqual({})
    expect(validateDraft({ ...base, auth: 'windows', user: '' }, false)).toEqual({})
    expect(Object.keys(validateDraft({ ...base, name: ' ', server: 'host db' }, true))).toEqual(['name', 'server'])
  })
})

describe('conectarse sin SqlClient', () => {
  it('lee la cadena que arma buildConnectionString, con cualquier contraseña', () => {
    for (const secret of ['simple', 'a;b="c"\'d', ' con espacios ', '=;"";=']) {
      const cs = buildConnectionString({ server: 'HOST\\INST', database: 'mi;base', auth: 'sql', user: 'u=1', trustCert: true }, secret, { timeoutSec: 8, appName: 'Setto' })
      expect(parseConnectionString(cs)).toEqual({ server: 'HOST\\INST', database: 'mi;base', user: 'u=1', password: secret, windowsAuth: false, trustCert: true, timeoutSec: 8, appName: 'Setto' })
    }
    expect(parseConnectionString(buildConnectionString({ server: 'h', database: '', auth: 'windows', user: '', trustCert: false }, null))).toMatchObject({ windowsAuth: true, trustCert: false, password: '' })
  })
  it('separa host, puerto e instancia', () => {
    expect(serverTarget('10.0.0.5,1500')).toEqual({ host: '10.0.0.5', port: 1500 })
    expect(serverTarget('tcp:HOST\\INST')).toEqual({ host: 'HOST', instance: 'INST' })
    expect(serverTarget('HOST\\INST,1500')).toEqual({ host: 'HOST', port: 1500 })
    expect(serverTarget('.')).toEqual({ host: 'localhost' })
    expect(serverTarget('(local)\\MSSQLSERVER')).toEqual({ host: 'localhost' })
  })
})
