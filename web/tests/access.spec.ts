import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { atRest, start } from './helpers'

const SAMPLE = readFileSync('tests/fixtures/sample-applications.csv', 'utf8')

/** Check a screen against WCAG 2.2 AA, contrast included. */
async function check(page: Page): Promise<void> {
  await atRest(page)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(
    violations.flatMap((v) =>
      v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} ${n.failureSummary}`),
    ),
  ).toEqual([])
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`in the ${theme} theme`, () => {
    test.use({ colorScheme: theme })

    test('Explore, a posting and a company are readable @phone', async ({ page }) => {
      await start(page)
      await expect(page.locator('.row').first()).toBeAttached()
      await page.waitForTimeout(1200)
      await check(page)
      await page.getByRole('button', { name: /Where this comes from/ }).click()
      await check(page)
      await page.keyboard.press('Escape')
      // Long enough for the map to stop moving, so what overlaps at rest is found every time.
      await page.locator('.row h3 button').first().dispatchEvent('click')
      await page.waitForTimeout(1200)
      await check(page)
      await page.locator('.panel-company button').click()
      await page.waitForTimeout(1200)
      await check(page)
    })

    test('employers not open yet are readable @phone', async ({ page }) => {
      await start(page, '/#expected')
      await page.getByRole('button', { name: /Open by now last season/ }).click()
      await page.locator('.row .save').first().dispatchEvent('click')
      await page.waitForTimeout(1200)
      await check(page)
      await page.locator('.row h3 button').first().dispatchEvent('click')
      await page.waitForTimeout(1200)
      await check(page)
    })

    test('the save button and what it opens are readable @phone', async ({ page }) => {
      await start(page, '/#tracker')
      await page.getByRole('button', { name: 'add a save button to your browser' }).click()
      await check(page)
      const link = encodeURIComponent('https://careers.example.com/jobs/1')
      await page.goto(`/#save?u=${link}&r=Data+Intern&c=Acorn+Labs&p=Exton,+PA&n=By+Friday`)
      await expect(page.getByRole('dialog', { name: 'Save this job' })).toBeVisible()
      await check(page)
      await page.locator('dialog button[type=submit]').click()
      await expect(page.getByText('Added Acorn Labs')).toBeVisible()
      await page.goto(`/#save?u=${link}`)
      await expect(page.getByRole('button', { name: /Already in your tracker/ })).toBeVisible()
      await check(page)
    })

    test('every tracker view is readable @phone', async ({ page }) => {
      await start(page, '/#tracker')
      await check(page)
      await page.getByRole('button', { name: 'Bring in a spreadsheet' }).click()
      await page.getByRole('textbox', { name: 'Rows from your spreadsheet' }).fill(SAMPLE)
      await page.getByRole('button', { name: 'Check these rows' }).click()
      await expect(page.getByText('8 rows read.')).toBeVisible()
      await check(page)
      await page.getByRole('button', { name: /^Bring in 6/ }).click()
      await page.waitForTimeout(400)
      await check(page)
      for (const tab of ['board', 'table', 'map', 'stats']) {
        await page.goto(`/#tracker-${tab}`)
        await page.waitForTimeout(tab === 'map' ? 1500 : 300)
        await check(page)
      }
      await page.goto('/#tracker')
      await page.getByRole('button', { name: 'Essay from 9/21' }).click()
      await page.waitForTimeout(400)
      await check(page)
    })
  })
}
