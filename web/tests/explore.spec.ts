import { expect, test } from '@playwright/test'
import {
  allRows,
  atRest,
  companies,
  nearest,
  openCount,
  openToBachelors,
  postings,
  start,
} from './helpers'

const near = (range: number) =>
  postings.filter((p) => openToBachelors(p) && nearest(p) <= range).map((p) => p.id)

for (const range of [15, 30, 100]) {
  test(`within ${range} miles, the list is the same as a separate count`, async ({ page }) => {
    await start(page, `/?miles=${range}`)
    const expected = near(range)
    expect(expected.length).toBeGreaterThan(0)
    await expect(openCount(page)).toHaveText(
      `${expected.length.toLocaleString('en-US')} opening${expected.length === 1 ? '' : 's'}`,
    )
    expect((await allRows(page)).sort()).toEqual(expected.sort())
  })
}

test('rows start with the nearest and show the right distance', async ({ page }) => {
  await start(page)
  await expect(page.locator('.row').first()).toBeVisible()
  const shown = await page.locator('.row .miles b').allTextContents()
  const byDistance = postings
    .filter(openToBachelors)
    .map((p) => nearest(p))
    .sort((a, b) => a - b)
  expect(shown.length).toBeGreaterThan(3)
  expect(shown).toEqual(
    byDistance.slice(0, shown.length).map((m) => (m < 1 ? '<1' : String(Math.round(m)))),
  )
})

test('changing the place and distance changes the list, and a reload keeps both', async ({
  page,
}) => {
  await start(page)
  await page.getByRole('combobox', { name: /Starting point/ }).click()
  await page.keyboard.type('94043')
  await page.getByRole('option', { name: /Mountain View, CA/ }).click()
  await page.getByRole('button', { name: /^Distance/ }).click()
  await page.getByRole('button', { name: '15', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/miles=15/)
  const [lat, lng] = new URL(page.url()).searchParams.get('at')!.split(',').map(Number)
  const expected = postings.filter(
    (p) => openToBachelors(p) && nearest(p, { lat: lat!, lng: lng! }) <= 15,
  ).length
  expect(expected).toBeGreaterThan(50)
  await expect(openCount(page)).toHaveText(`${expected} openings`)

  await page.reload()
  await expect(page.getByRole('combobox', { name: /Starting point/ })).toHaveValue(/Mountain View/)
  await expect(openCount(page)).toHaveText(`${expected} openings`)
})

test('company size filters agree with the data', async ({ page }) => {
  await start(page, '/?miles=any&degree=any&size=large')
  const large = postings.filter((p) => {
    const size = companies.get(p.company)?.size_range
    return (size === '10001+' || size === '5001-10000') && nearest(p) < Infinity
  })
  await expect(openCount(page)).toHaveText(`${large.length.toLocaleString('en-US')} openings`)
})

test('an empty range says what is further out and offers it', async ({ page }) => {
  await start(page, '/?near=Lebanon,+KS&at=39.810,-98.556&miles=5')
  await expect(page.getByText('No openings within 5 miles.')).toBeVisible()
  const widen = page.getByRole('button', { name: /^Widen to \d+ miles$/ })
  await widen.click()
  await expect(page.locator('.row').first()).toBeVisible()
})

test('keyboard only: open a posting, go back, and land where you were', async ({ page }) => {
  await start(page)
  const title = page.locator('.row h3 button').nth(1)
  await title.focus()
  const name = await title.textContent()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 2, name: name! })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View posting' })).toHaveAttribute('href', /^https:/)
  await page.keyboard.press('Escape')
  await expect(title).toBeFocused()
})

test('the ring can be resized from the keyboard', async ({ page }) => {
  await start(page)
  const ring = page.getByRole('slider', { name: 'Distance from your starting point' })
  await ring.focus()
  await page.keyboard.press('ArrowRight')
  await expect(ring).toHaveAttribute('aria-valuetext', '35 miles')
  await expect(page.getByRole('button', { name: 'Distance: 35 miles. Change' })).toBeVisible()
})

test('dragging the ring changes the distance', async ({ page }) => {
  await start(page)
  const ring = page.getByRole('slider', { name: 'Distance from your starting point' })
  await expect(ring).toBeVisible()
  await atRest(page)
  const box = (await ring.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x - 140, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  const now = Number(await ring.getAttribute('aria-valuenow'))
  expect(now).toBeGreaterThan(5)
  expect(now).toBeLessThan(25)
  await expect(page.locator('.sentence')).toContainText(`${now} miles`)
})

test('a hidden role stays hidden after a reload, and can be brought back', async ({ page }) => {
  await start(page)
  const title = (await page.locator('.row h3 button').first().textContent())!
  const before = await openCount(page).textContent()
  await page.locator('.row h3 button').first().click()
  await page.getByRole('button', { name: 'Hide this role' }).click()
  await expect(openCount(page)).not.toHaveText(before!)
  await page.reload()
  await expect(page.locator('.row').first()).toBeVisible()
  await expect(page.locator('.row h3 button').first()).not.toHaveText(title)

  await page.getByRole('button', { name: '1 opening hidden. Change' }).click()
  await page.getByRole('button', { name: 'Show everything again' }).click()
  await expect(openCount(page)).toHaveText(before!)
})

test('a saved search counts a new opening once', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: /^Saved searches/ }).click()
  await page.getByRole('button', { name: 'Save this search' }).click()

  // The next day's data has one more opening in range.
  const model = postings.find((p) => openToBachelors(p) && nearest(p) <= 30)!
  const added = { ...model, id: 'zz-new', title: 'Brand New Intern', posted: Date.now() / 1000 }
  await page.route('**/data/postings.json', (route) =>
    route.fulfill({ json: [...postings, { ...added, links: ['https://example.com/jobs/1'] }] }),
  )
  await page.reload()
  const searches = page.getByRole('button', { name: /^Saved searches, 1 new/ })
  await searches.click()
  await page.getByRole('button', { name: /1 new$/ }).click()
  await expect(page.locator('.row h3 button').first()).toHaveText('Brand New Intern')

  await page.reload()
  await expect(page.locator('.row').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Saved searches', exact: true })).toBeVisible()
})

test('without a map, the list takes the whole width', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await start(page)
  await expect(page.locator('.no-map')).toBeVisible()
  await expect(page.locator('.row').first()).toBeVisible()
})

test('a failed download explains itself and can be retried', async ({ page }) => {
  let fail = true
  await page.route('**/data/postings.json', (route) => (fail ? route.abort() : route.continue()))
  await start(page)
  await expect(page.getByRole('heading', { name: "The openings didn't load" })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.row').first()).toBeVisible()
})

test('old data says so', async ({ page }) => {
  await page.route('**/data/status.json', async (route) => {
    const status = await (await route.fetch()).json()
    await route.fulfill({ json: { ...status, built_at: Date.now() / 1000 - 5 * 86_400 } })
  })
  await start(page)
  await expect(page.getByText('Last updated 5 days ago')).toBeVisible()
})

test('phone: the list pulls up over the map and a posting opens over it @phone', async ({
  page,
}) => {
  await start(page)
  await expect(page.locator('.row').first()).toBeAttached()
  await page.locator('.sheet').evaluate((el) => el.scrollTo(0, el.clientHeight))
  await page.locator('.row h3 button').first().click()
  await expect(page.getByRole('link', { name: 'View posting' })).toBeInViewport()
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  // Nothing should make the page scroll sideways.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(wide).toBeLessThanOrEqual(0)
})

test('nearby employers that cannot be read are linked to instead', async ({ page }) => {
  await start(page)
  await page.locator('.sheet').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await page.getByRole('button', { name: /^Check these yourself/ }).click()
  await page.locator('.sheet').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(page.getByRole('link', { name: 'Main Line Health' })).toHaveAttribute(
    'href',
    /^https:/,
  )
})

test('phone: filters open where they can be reached @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only on a phone')
  await start(page)
  await page.getByRole('button', { name: 'Company size' }).click()
  await expect(page.getByRole('checkbox', { name: /Startup/ })).toBeInViewport({ ratio: 1 })
  await page.getByRole('checkbox', { name: /Large/ }).check()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/size=large/)

  await page.getByRole('combobox', { name: /Starting point/ }).tap()
  await page.keyboard.type('state coll')
  await expect(page.getByRole('option', { name: 'State College, PA' })).toBeInViewport()
})

test('the sources are credited, and the note fits the screen @phone', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: /Where this comes from/ }).click()
  const list = page.getByRole('link', { name: 'Summer 2027 Tech Internships' })
  await expect(list).toHaveAttribute(
    'href',
    'https://github.com/SimplifyJobs/Summer2027-Internships',
  )
  await expect(page.getByRole('link', { name: 'GeoNames' })).toBeVisible()
  const note = (await page.locator('.about .pop').boundingBox())!
  expect(note.x).toBeGreaterThanOrEqual(0)
  expect(note.x + note.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
})

test('openings that never name their season say so, and can be left out @phone', async ({
  page,
}) => {
  const near = postings.filter((p) => openToBachelors(p) && nearest(p) <= 30)
  const unstated = near.filter((p) => p.season)
  expect(unstated.length).toBeGreaterThan(0)
  expect(unstated.length).toBeLessThan(near.length)
  await start(page)
  const count = openCount(page)
  await expect(count).toHaveText(`${near.length} openings`)
  await page.getByPlaceholder('Title or company').fill(unstated[0]!.title)
  await expect(page.locator(`[data-posting="${unstated[0]!.id}"]`)).toContainText(
    'Season not stated',
  )
  await page.getByPlaceholder('Title or company').fill('')
  await page.getByRole('button', { name: 'Says Summer 2027' }).click()
  await expect(count).toHaveText(`${near.length - unstated.length} openings`)
  await expect(page).toHaveURL(/season=stated/)

  await page.goto(`/#role-${unstated[0]!.id}`)
  await expect(page.getByText("The title doesn't say.")).toBeVisible()
  await page.goto(`/#role-${near.find((p) => !p.season)!.id}`)
  await expect(page.getByRole('link', { name: 'View posting' })).toBeVisible()
  await expect(page.getByText("The title doesn't say.")).toHaveCount(0)
})

test('visiting the tracker changes nothing here, though it brings its own styles @phone', async ({
  page,
}) => {
  const layout = async () => {
    // On a phone the list keeps its place under the panel, so measure from the same one.
    await page.locator('.sheet').evaluate((sheet) => sheet.scrollTo(0, 0))
    return page.locator('.bar *, .sheet .search *, .list-head *, .panel *').evaluateAll((parts) =>
      parts.map((part) => {
        const { x, y, width, height } = part.getBoundingClientRect()
        return `${part.tagName} ${[x, y, width, height].map(Math.round).join(' ')}`
      }),
    )
  }
  await start(page)
  // The second tab gets wider once its count is in.
  await expect(page.getByRole('link', { name: /^\d+ not open yet/ })).toBeVisible()
  await page.locator('.row h3 button').first().click()
  await expect(page.getByRole('link', { name: 'View posting' })).toBeVisible()
  await atRest(page)
  const before = await layout()
  await page.getByRole('link', { name: 'Tracker' }).click()
  await expect(page.getByRole('button', { name: 'Bring in a spreadsheet' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('link', { name: 'View posting' })).toBeVisible()
  await atRest(page)
  expect(await layout()).toEqual(before)
})
