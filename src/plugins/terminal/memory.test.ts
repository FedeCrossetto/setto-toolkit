import { expect, it } from 'vitest'
import { cdCommand, cleanPath, findIn, forget, memorable, quotePath, rank, remember, togglePin, type Used } from './memory'

const D = 86_400_000

it('no recuerda lo trivial ni lo que lleva claves', () => {
  for (const c of ['cd ..', 'cd..', 'ls', 'cls', 'exit', 'g', 'mysql -uroot -pHola123', 'set TOKEN=abc', 'git clone https://yo:abc@host/x', 'curl -H "Authorization: Bearer x"', '$env:API_KEY="x"', 'login --password x']) expect(memorable(c), c).toBe(false)
  for (const c of ['npm run dev', 'git status', 'dotnet build -p Release', 'cdk deploy', 'lsof -i']) expect(memorable(c), c).toBe(true)
})

it('cuenta, ordena por uso reciente y por carpeta, y deja lo fijado arriba', () => {
  let l: Used[] = []
  for (let i = 0; i < 3; i++) l = remember(l, 'git status', 0, 'C:\\a')
  l = remember(l, 'npm test', 0, 'C:\\b')
  expect(l.find((x) => x.text === 'git status')!.n).toBe(3)
  expect(rank(l, 0).map((x) => x.text)).toEqual(['git status', 'npm test'])
  expect(rank(l, 0, 'c:\\B').map((x) => x.text)).toEqual(['npm test', 'git status'])
  l = remember(l, 'nuevo', 60 * D)
  expect(rank(l, 60 * D)[0]!.text).toBe('nuevo')
  l = togglePin(l, 'npm test', 0)
  expect(rank(l, 60 * D)[0]!.text).toBe('npm test')
  expect(remember(l, 'npm test', 1)[0]!.pin).toBe(true)
  expect(forget(l, 'NPM TEST').length).toBe(2)
})

it('se queda con las mejores cuando son muchas, sin perder lo fijado', () => {
  let l = togglePin([], 'fijado', 0)
  for (let i = 0; i < 300; i++) l = remember(l, `cmd ${i}`, i * D)
  expect(l.length).toBe(150)
  expect(l.some((x) => x.text === 'fijado')).toBe(true)
})

it('rutas', () => {
  expect(cleanPath('c:/Repos/app/')).toBe('C:\\Repos\\app')
  expect(cleanPath('c:')).toBe('C:\\')
  expect(cdCommand('cmd.exe', 'D:\\a b')).toBe('cd /d "D:\\a b"')
  expect(cdCommand('powershell.exe', "C:\\d'x")).toBe("Set-Location -LiteralPath 'C:\\d''x'")
  expect(cdCommand('C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\a b')).toBe("cd 'C:/a b'")
  expect(quotePath('C:\\a b\\c.txt')).toBe('"C:\\a b\\c.txt"')
  expect(quotePath('C:\\a\\c.txt')).toBe('C:\\a\\c.txt')
})

it('rutas de Mac y Linux', () => {
  expect(cleanPath('/Users/yo/app/')).toBe('/Users/yo/app')
  expect(cleanPath('/')).toBe('/')
  expect(cleanPath('//equipo/datos')).toBe('\\\\equipo\\datos')
  expect(cdCommand('/bin/zsh', "/Users/yo/d'x")).toBe("cd '/Users/yo/d'\\''x'")
  expect(cdCommand('/usr/local/bin/pwsh', '/a b')).toBe("Set-Location -LiteralPath '/a b'")
  expect(quotePath('/Users/yo/a.txt')).toBe('/Users/yo/a.txt')
  expect(quotePath('/Users/yo/a $b')).toBe("'/Users/yo/a $b'")
})

it('buscar en la pantalla', () => {
  expect(findIn(['Error uno', 'ok', 'error Error'], 'error')).toEqual([{ row: 0, col: 0 }, { row: 2, col: 0 }, { row: 2, col: 6 }])
  expect(findIn(['x'], '')).toEqual([])
})
