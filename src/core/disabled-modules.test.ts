import { expect, it } from 'vitest'
import { notesPlugin } from '../plugins/notes'
import { snippetsPlugin } from '../plugins/snippets'
import { matchDisabledModules } from './disabled-modules'

const search = (query: string) =>
  matchDisabledModules([notesPlugin, snippetsPlugin], ['notes'], query).map(({ plugin }) => plugin.id)

it('lists only disabled modules when requesting activation', () => {
  expect(search('activar')).toEqual(['notes'])
  expect(search('Activar Notas')).toEqual(['notes'])
  expect(search('Snippets')).toEqual([])
})

it('finds a disabled module by name or keyword', () => {
  expect(search('nota')).toEqual(['notes'])
  expect(search('apuntes')).toEqual(['notes'])
})

it('keeps disabled modules out of empty and unrelated searches', () => {
  expect(search('')).toEqual([])
  expect(search('n')).toEqual([])
  expect(search('terminal')).toEqual([])
})
