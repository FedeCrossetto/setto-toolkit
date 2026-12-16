import { expect, test } from '@playwright/test'
import { cleanupDataDir, launchApp } from './helpers'

test('restores a missing file as a draft and analyzes it locally', async () => {
  const { app, page, userDataDir } = await launchApp()
  try {
    await page.evaluate(() => {
      const path = 'C:/setto-test-missing-97bb3/log.txt'
      localStorage.setItem('file-editor:session', JSON.stringify({
        activePath: path, tabs: [{ path, name: 'log.txt', dirtyContent: 'ERROR Timeout\nWARN delay\nERROR Timeout' }],
      }))
    })
    await page.locator('.home-launch').getByText('Editor').click()
    await expect(page.locator('.cm-content').first()).toContainText('Timeout')
    await page.reload()
    await expect(page.locator('.cm-content').first()).toContainText('Timeout')
    await page.getByRole('button', { name: 'Analizar log' }).click()
    await expect(page.getByText('2 errores', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Línea 3' }).click()
    await expect(page.getByText('Análisis de log')).toBeHidden()
  } finally {
    await app.close()
    cleanupDataDir(userDataDir)
  }
})
