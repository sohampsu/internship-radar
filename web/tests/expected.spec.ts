import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { ExpectedFile } from '../src/data/types'
import { companies, HOME, miles, openCount, places, postings, start } from './helpers'

const file = JSON.parse(readFileSync('public/data/expected.json', 'utf8')) as ExpectedFile
const towns = new Map(file.places.map((p) => [p.id, { lat: p.lat!, lng: p.lng!, label: p.label }]))
const names = new Map(file.companies.map((c) => [c.id, c.name]))

/** The first day each employer listed something within 30 miles of Glen Mills, worked out here. */
const firstDays = new Map<string, string>()
for (const { company, places: at, listed } of file.openings)
  if (at.some((id) => miles(HOME, towns.get(id)!) <= 30))
    firstDays.set(company, [firstDays.get(company) ?? '9999', listed].sort()[0]!)

// The pinned list is from December, so these always run on the day after Christmas.
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-26T12:00:00-05:00')))
const ahead = [...firstDays].filter(([, day]) => day > '2025-12-26')
const tab = (page: Page) => page.getByRole('link', { name: `${firstDays.size} not open yet` })

/** Every employer in the list, by scrolling through it. */
async function listed(page: Page): Promise<string[]> {
  const seen = new Set<string>()
  const sheet = page.locator('.sheet')
  await expect(page.locator('.row').first()).toBeVisible()
  for (;;) {
    const rows = page.locator('.row')
    for (const id of await rows.evaluateAll((all) =>
      all.map((r) => r.getAttribute('data-employer')),
    ))
      seen.add(id!)
    const done = await sheet.evaluate((el) => {
      const before = el.scrollTop
      el.scrollTop += el.clientHeight * 0.6
      return el.scrollTop === before
    })
    if (done) return [...seen]
    await page.waitForTimeout(80)
  }
}

test('employers from last season are listed by the date they opened, wherever none has', async ({
  page,
}) => {
  await start(page)
  await tab(page).click()
  await expect(page).toHaveURL(/#expected$/)
  await page.getByRole('button', { name: /Open by now last season/ }).click()
  const shown = await listed(page)
  expect(shown.toSorted()).toEqual([...firstDays.keys()].toSorted())
  const days = shown.map((id) => firstDays.get(id)!)
  expect(days).toEqual(days.toSorted())
})

test('nobody listed as not open yet has an opening near the same town', () => {
  const wrong = file.openings.filter((past) =>
    postings.some(
      (p) =>
        companies.get(p.company)?.name === names.get(past.company) &&
        p.places.some((id) => past.places.includes(id)),
    ),
  )
  expect(wrong).toEqual([])
})

test('only filters that fit last season are offered, and they narrow the list @phone', async ({
  page,
}) => {
  await start(page, '/#expected')
  await expect(tab(page)).toHaveAttribute('aria-current', 'page')
  const filters = page.getByRole('group', { name: 'Filters' })
  await expect(filters.getByRole('button')).toHaveText(['Role', 'Company size'])
  await expect(page.getByRole('button', { name: /^Sort/ })).toHaveCount(0)
  await filters.getByRole('button', { name: 'Role' }).click()
  await page.getByRole('checkbox', { name: 'Hardware' }).check()
  await page.keyboard.press('Escape')
  const hardware = new Set(
    file.openings
      .filter((o) => o.roles.includes('hardware'))
      .filter((o) => o.places.some((id) => miles(HOME, towns.get(id)!) <= 30))
      .map((o) => o.company),
  )
  await expect(
    page.getByRole('link', { name: `${hardware.size} not open yet`, exact: true }),
  ).toBeVisible()
})

test('a reminder lands in the tracker, and can be taken off again @phone', async ({ page }) => {
  const [id] = ahead.toSorted((a, b) => b[1].localeCompare(a[1]))[0]!
  const name = names.get(id)!
  await start(page, `/#expected-${id}`)
  const panel = page.getByRole('region', { name, exact: true })
  await expect(panel.getByRole('link', { name: /openings page|Search the web/ })).toBeVisible()
  await panel.getByRole('button', { name: /^Remind me/ }).click()
  await panel.getByRole('button', { name: /^Reminder set for/ }).click()
  await expect(page.getByRole('button', { name: 'Look for openings', exact: true })).toBeVisible()
  await expect(page.locator('.due-item')).toContainText(name)

  await page.goto('/#expected')
  await page.getByPlaceholder('Title or company').fill(name)
  const row = page.locator(`[data-employer="${id}"]`)
  const button = row.getByRole('button', { name: `Remind me about ${name}` })
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('link', { name: 'Tracker' }).click()
  await expect(page.getByRole('heading', { name: 'Keep track of where' })).toBeVisible()
})

test('when an employer opens, the tracker says so before the reminder is due', async ({ page }) => {
  const [id] = ahead[0]!
  const name = names.get(id)!
  const near = file.openings
    .filter((o) => o.company === id)
    .flatMap((o) => o.places)
    .find((place) => miles(HOME, towns.get(place)!) <= 30)!
  await start(page, `/#expected-${id}`)
  await page.getByRole('button', { name: /^Remind me [A-Z][a-z]+ \d/ }).click()
  await expect(page.getByRole('link', { name: 'Tracker', exact: true })).toBeVisible()

  // The next morning's update has an opening from them.
  const answer = (name: string, json: object[]) =>
    page.route(`**/data/${name}.json`, (route) => route.fulfill({ json }))
  await answer('companies', [...[...companies.values()].filter((c) => c.id !== id), { id, name }])
  await answer('locations', [...places.values(), file.places.find((p) => p.id === near)!])
  await answer('postings', [
    ...postings.filter((p) => p.company !== id),
    {
      id: 'justopened',
      title: 'Software Engineer Intern',
      company: id,
      places: [near],
      roles: ['software'],
      posted: Date.now() / 1000,
      links: ['https://example.com/jobs/1'],
    },
  ])
  await page.goto('/#tracker')
  await page.reload()
  await expect(page.getByRole('link', { name: /^Tracker 1/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Now open: 1 opening' })).toBeVisible()
  await page.getByRole('button', { name: `See ${name}` }).click()
  await expect(page.getByRole('heading', { name: '1 open role' })).toBeVisible()
})

test('without last season’s file, the list isn’t offered and a link to it can be retried', async ({
  page,
}) => {
  await page.route('**/data/expected.json', (route) => route.fulfill({ status: 404 }))
  await start(page)
  await expect(page.locator('.row').first()).toBeVisible()
  await expect(page.getByRole('link', { name: /not open yet/i })).toHaveCount(0)
  await page.goto('/#expected')
  await expect(page.getByText("Last season's employers didn't load.")).toBeVisible()
  await page.unroute('**/data/expected.json')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(tab(page)).toBeVisible()
})

test('choosing a town narrows only the list that is showing', async ({ page }) => {
  await start(page, '/#expected')
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await page.waitForTimeout(2500)
  const canvas = (await page.locator('.map-canvas').boundingBox())!
  // Philadelphia, by its place between the ring's center and its edge.
  const inside = openCount(page)
  const before = await inside.textContent()
  await page.mouse.click(canvas.x + 706, canvas.y + 379)
  await expect(page.locator('.town-shown')).toContainText('In Philadelphia, PA.')
  await expect(inside).toHaveText(before!)
  await page.getByRole('button', { name: `Show all ${firstDays.size}` }).click()
  await expect(tab(page)).toBeVisible()
})
