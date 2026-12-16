import { expect, test } from '@playwright/test'
import { cleanupDataDir, launchApp } from './helpers'

test('Inicio, editor, snippets y SQL en paneles', async () => {
  const { app, page, userDataDir } = await launchApp()
  try {
    const home = page.locator('.home-launch')
    await expect(home.getByText('Snippets')).toBeVisible()
    await expect(home.getByText('SQL')).toBeVisible()
    await home.getByText('Editor').click()
    await page.locator('.editor-actions').getByText('Nuevo archivo').click()
    await expect(page.locator('.editor-actions')).toHaveCount(0)
    await page.getByRole('button', { name: 'Dividir pantalla' }).click()
    await page.getByRole('button', { name: 'Snippets', exact: true }).last().click()
    const library = page.locator('.snippet-studio')
    await expect(library.getByLabel('Buscar snippets')).toBeVisible()
    await library.getByText('Filtros', { exact: true }).click()
    await expect(library.getByText('Fijados', { exact: true })).toBeVisible()
    await library.getByText('Lista', { exact: true }).click()
    await library.getByLabel('Buscar snippets').fill('prueba')
    await expect(library.getByText('Sin resultados')).toBeVisible()
    const panel = (await library.boundingBox())!
    const list = (await library.locator('section.pane-list').boundingBox())!
    if (panel.width <= 680) expect(list.width).toBeCloseTo(panel.width, 0)
    expect((await library.locator('.snippet-switch').boundingBox())!.y).toBeGreaterThanOrEqual(panel.y)
    await page.screenshot({ path: 'test-results/daily.png' })
    await page.getByLabel('Cerrar división').click()
    await page.locator('aside').getByTitle('SQL', { exact: true }).first().click()
    await expect(page.getByText('Primero, una conexión')).toBeVisible()
  } finally {
    await app.close()
    cleanupDataDir(userDataDir)
  }
})
