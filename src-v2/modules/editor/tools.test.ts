import { Text } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { filterLines, sqlList } from './lines'
import { badName, kindOf } from './names'
import { symbols } from './symbols'

const of = (lang: Parameters<typeof symbols>[1], t: string): string[] => symbols(Text.of(t.split('\n')), lang).map((s) => `${s.line} ${s.name}`)
describe('símbolos', () => {
  it('C#: clases, métodos y regiones, no los llamados', () => {
    expect(of('csharp', 'namespace X {\n  public partial class Uno : Base {\n    #region Datos\n    private static Dictionary<string, int> Leer(int a)\n    {\n      return Otro(a);\n      foo.Bar(a);\n      if (x) {\n      var z = new Cosa(1);\n      Metodo(a);\n    }\n    public Uno(int a) : base(a) { }\n    void Suelto()\n    {\n    }\n    public int Total { get; set; }'))
      .toEqual(['2 Uno', '3 Datos', '4 Leer', '12 Uno', '13 Suelto'])
  })
  it('VB, SQL, JavaScript y Markdown', () => {
    expect(of('vb', "Public Class Form1\n  Private Sub Cargar(ByVal a As Integer)\n    Call Otro()\n  End Sub\n  Public Overrides Function Total() As Decimal\n  Exit Sub")).toEqual(['1 Form1', '2 Cargar', '5 Total'])
    expect(of('sql', 'CREATE PROCEDURE [dbo].[Uno]\nAS\nSELECT 1\nALTER FUNCTION dbo.Dos()\ncreate table #t (a int)')).toEqual(['1 [dbo].[Uno]', '4 dbo.Dos', '5 #t'])
    expect(of('typescript', 'export function uno(a: number) {\n  if (a) {\n  }\n}\nconst dos = (a: string): void => {}\nclass X {\n  async tres(a) {\n    llamar(a)')).toEqual(['1 uno', '5 dos', '6 X', '7 tres'])
    expect(of('markdown', '# Uno\n```\n# no\n```\n## Dos ##')).toEqual(['1 Uno', '5 Dos'])
    expect(of('text', 'class X')).toEqual([])
  })
})
it('nombres que Windows acepta y tipo de archivo', () => {
  for (const ok of ['uno.cs', '.gitignore', 'ñandú (1).sql', 'console.txt', 'sin extension']) expect(badName(ok)).toBeNull()
  for (const no of ['', '  ', 'a/b', 'a?.cs', 'uno.', 'uno ', 'CON', 'nul.txt', 'com1.cs']) expect(badName(no)).not.toBeNull()
  expect(['a.CS', 'b.vb', 'x.config', '.gitignore', 'Leeme'].map(kindOf)).toEqual(['cs', 'code', 'xml', 'data', 'other'])
})
describe('líneas', () => {
  it('lista para SQL: números, textos y códigos con cero', () => {
    expect(sqlList(['1', ' 2,', '', '2', '-3.5'])).toEqual(['(1, 2, -3.5)'])
    expect(sqlList(['007', "O'Brien"])).toEqual(["('007', 'O''Brien')"])
    expect(sqlList([''])).toEqual([''])
    const long = sqlList(Array.from({ length: 100 }, (_, i) => String(1000 + i)))
    expect(long.every((x) => x.length <= 120)).toBe(true)
    expect(long.join('').replace(/[()\s]/g, '').split(',')).toHaveLength(100)
  })
  it('filtra con varias opciones', () => {
    const l = ['Error: a', 'todo bien', 'WARN b']
    expect(filterLines(l, 'error | warn', true)).toEqual(['Error: a', 'WARN b'])
    expect(filterLines(l, 'error', false)).toEqual(['todo bien', 'WARN b'])
  })
})
