import { expect, it } from 'vitest'
import { analyzeLog } from './logReport'

it('groups repeated exceptions and retains line numbers and the first trace', () => {
  const report = analyzeLog('12:00:00 ERROR System.TimeoutException: id 12345\r\n   at Test.Run()\n\nINFO ok\n12:00:01 ERROR System.TimeoutException: id 67890\n[WARN] slow')
  expect(report).toMatchObject({ errors: 2, warnings: 1 })
  expect(report.groups[0]).toMatchObject({ first: 1, last: 5, count: 2, trace: ['   at Test.Run()'] })
})

it('keeps different HTTP status codes separate and ignores normal messages', () => {
  expect(analyzeLog('ERROR HTTP 401\nERROR HTTP 404\nDEBUG ok').groups).toHaveLength(2)
  expect(analyzeLog('').groups).toEqual([])
})
