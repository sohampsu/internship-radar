import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { postings, start } from './helpers'

// Made-up companies and people.
const SAMPLE = readFileSync('tests/fixtures/sample-applications.csv', 'utf8')

async function bringIn(page: Page, text = SAMPLE): Promise<void> {
  await start(page, '/#tracker')
  await page.getByRole('button', { name: 'Bring in a spreadsheet' }).click()
  await page.getByRole('textbox', { name: 'Rows from your spreadsheet' }).fill(text)
  await page.getByRole('button', { name: 'Check these rows' }).click()
}

test('a sheet is checked before it is brought in, and every row is explained', async ({ page }) => {
  await bringIn(page)
  await expect(page.getByText('8 rows read.')).toBeVisible()
  await expect(page.getByText('6 new, 1 repeated in the sheet, 1 with nothing')).toBeVisible()
  await expect(page.getByText('Same as row 2')).toBeVisible()
  await page.getByRole('button', { name: 'Bring in 6 applications' }).click()

  await expect(page.getByRole('heading', { name: 'No date set 2' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Questionnaire from 10/12' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Questionnaire from 10/12' })).toBeVisible()
})

test('nothing about an application ever leaves the browser', async ({ page }) => {
  const sent: string[] = []
  page.on('request', (request) => {
    sent.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`)
  })
  await bringIn(page)
  await page.getByRole('button', { name: /^Bring in 6/ }).click()
  await page.getByRole('button', { name: 'Questionnaire from 10/12' }).click()
  await page.getByRole('textbox', { name: 'Notes' }).fill('a private note about pay')
  for (const tab of ['Board', 'Table', 'Map', 'Stats', 'Due'])
    await page.getByRole('link', { name: tab, exact: true }).click()
  await page.getByRole('link', { name: 'Explore' }).click()
  await page.waitForTimeout(1500)

  const outside = sent.filter((line) => !/^GET (http:\/\/localhost:4173\/|blob:|data:)/.test(line))
  // The map service is the only other address, and it is only ever asked for map tiles.
  expect(outside.filter((line) => !line.startsWith('GET https://tiles.openfreemap.org/'))).toEqual(
    [],
  )
  for (const word of ['Fabrikam', 'Contoso', 'Litware', 'private', 'Atlantis'])
    expect(sent.join('\n')).not.toContain(word)
})

test('a role applied to on Explore is marked there and counted in the tracker', async ({
  page,
}) => {
  await start(page)
  const title = (await page.locator('.row h3 button').first().textContent())!
  await page.locator('.row h3 button').first().click()
  await page.getByRole('button', { name: 'I applied' }).click()
  await expect(page.getByRole('button', { name: /In your tracker as applied/ })).toBeVisible()
  await page.getByRole('button', { name: 'All openings' }).click()
  await expect(page.locator('.row').first()).toContainText('Applied')
  await page.goto('/#tracker-table')
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible()
})

test('dragging a ticket moves its stage, and Undo puts it back', async ({ page }) => {
  await bringIn(page)
  await page.getByRole('button', { name: /^Bring in 6/ }).click()
  await page.getByRole('link', { name: 'Board' }).click()
  const ticket = page.locator('.ticket').filter({ hasText: 'Tailspin Toys' })
  await ticket.dragTo(page.getByRole('region', { name: /^Offer/ }))
  await expect(page.getByRole('region', { name: 'Offer, 1' })).toContainText('Tailspin Toys')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('region', { name: 'Offer, 0' })).toBeVisible()
})

test('a full copy and a spreadsheet can be saved, and the copy brought back', async ({ page }) => {
  await bringIn(page)
  await page.getByRole('button', { name: /^Bring in 6/ }).click()
  await page.getByRole('button', { name: 'Import and export' }).click()
  const [copy] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save a full copy' }).click(),
  ])
  const text = readFileSync(await copy.path(), 'utf8')

  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('button', { name: 'Bring in a spreadsheet' }).click()
  await page.getByLabel(/choose a file/).setInputFiles({
    name: copy.suggestedFilename(),
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  })
  await expect(page.getByText('Brought back 6 applications')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Questionnaire from 10/12' })).toBeVisible()
})

test('dates can be set and saved for a calendar', async ({ page }) => {
  await bringIn(page)
  await page.getByRole('button', { name: /^Bring in 6/ }).click()
  const due = new Date(Date.now() + 3 * 86_400_000)
  const day = [due.getFullYear(), due.getMonth() + 1, due.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
  await page.getByLabel('When Questionnaire from 10/12 is due').fill(day)
  await expect(page.getByRole('heading', { name: 'Next 7 days 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Import and export' }).click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Save dates for your calendar/ }).click(),
  ])
  const text = readFileSync(await file.path(), 'utf8')
  expect(text).toContain(`DTSTART;VALUE=DATE:${day.replaceAll('-', '')}`)
  expect(text).toContain('SUMMARY:Questionnaire from 10/12 (Fabrikam)')
})

test('a link from the listings fills in the rest', async ({ page }) => {
  const posting = postings.find((p) => p.links[0]!.includes('greenhouse.io'))!
  await start(page, '/#tracker')
  await page.getByRole('button', { name: 'Add one application' }).click()
  await page.getByLabel('Link to the posting').fill(`${posting.links[0]}?utm_source=email`)
  await expect(page.getByText('Found it in the listings')).toBeVisible()
  await expect(page.getByLabel('Role')).toHaveValue(posting.title)
  await page.getByRole('button', { name: 'Add application', exact: true }).last().click()
  await expect(page.getByRole('complementary')).toBeVisible()
})
