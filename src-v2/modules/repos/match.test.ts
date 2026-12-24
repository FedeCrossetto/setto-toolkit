import { describe, expect, it } from 'vitest'
import { nearestLine, toRegex } from './match'

const off = { matchCase: false, wholeWord: false, useRegex: false }
describe('marcar y ubicar lo encontrado', () => {
  it('trata el texto como texto y respeta las opciones', () => {
    expect(toRegex('a.b(', off)!.exec('xA.B(')?.index).toBe(1)
    expect(toRegex('Caja', { ...off, matchCase: true })!.test('caja')).toBe(false)
    expect(toRegex('caja', { ...off, wholeWord: true })!.test('cajas')).toBe(false)
    expect(toRegex('(', { ...off, useRegex: true })).toBeNull()
  })
  it('encuentra la línea aunque se haya corrido', () => {
    const hit = { path: 'a', line: 2, text: 'uno' }
    expect(nearestLine('x\nuno', hit)).toBe(2)
    expect(nearestLine('x\r\ny\r\nz\r\n  uno', hit)).toBe(4)
    expect(nearestLine('nada', hit)).toBe(2)
  })
})
