import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { postings, companies, start } from './helpers'

/** The code behind the save button, read from the setup screen like a person would drag it. */
async function saveButton(page: Page): Promise<string> {
  await start(page, '/#tracker')
  await page.getByRole('button', { name: 'add a save button to your browser' }).click()
  const code = await page.getByRole('link', { name: 'Save to Radar' }).getAttribute('href')
  return code!
}

/** Stand in for a page on another site. The blank icon stops the browser asking for a real one. */
const pretend = (context: BrowserContext, url: string, html: string) =>
  context.route(`${new URL(url).origin}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: `<link rel="icon" href="data:,">${html}` }),
  )

/** Open a job's page on another site, with invented content, and press the bookmark there. */
async function press(context: BrowserContext, code: string, url: string, html: string) {
  await pretend(context, url, html)
  const job = await context.newPage()
  await job.goto(url)
  const opened = context.waitForEvent('page')
  await job.evaluate((address) => {
    getSelection()?.selectAllChildren(document.querySelector('em') ?? document.head)
    location.href = address
  }, code)
  const app = await opened
  await app.waitForLoadState()
  return { job, app }
}

const details = (job: object) =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, job] })}</script>`

const JOB = {
  '@type': 'JobPosting',
  title: 'Robotics Software Intern',
  hiringOrganization: { '@type': 'Organization', name: 'Acorn Robotics' },
  jobLocation: [
    { address: { addressLocality: 'Exton', addressRegion: 'Pennsylvania' } },
    { address: { addressLocality: 'Boston', addressRegion: 'MA' } },
  ],
}

test('pressing the save button on a job’s page fills in the tracker’s form', async ({
  page,
  context,
}) => {
  const code = await saveButton(page)
  const { app } = await press(
    context,
    code,
    'https://careers.acorn-robotics.test/jobs/31',
    `<title>Join us</title>${details(JOB)}<p>Hello <em>Apply by January 15</em></p>`,
  )
  const form = app.getByRole('dialog', { name: 'Save this job' })
  await expect(form.getByLabel('Company')).toHaveValue('Acorn Robotics')
  await expect(form.getByLabel('Role')).toHaveValue('Robotics Software Intern')
  await expect(form.getByLabel('Location')).toHaveValue('Exton, PA')
  await expect(form.getByRole('button', { name: 'Add application' })).toBeFocused()
  // Nothing is saved until a person says so.
  expect(await app.evaluate(() => localStorage.getItem('internship-radar'))).toBeNull()
  await app.keyboard.press('Enter')

  await expect(app.getByRole('textbox', { name: 'Notes' })).toHaveValue('Apply by January 15')
  await expect(app).toHaveURL(/#tracker\/\w+$/)
  // Placed by its town, so it can be on the map.
  const [saved] = await app.evaluate(
    () => JSON.parse(localStorage.getItem('internship-radar')!).applications,
  )
  expect(saved).toMatchObject({
    stage: 'saved',
    link: 'https://careers.acorn-robotics.test/jobs/31',
  })
  expect(saved.lat).toBeCloseTo(40.03, 1)
})

test('on LinkedIn it takes the address and title, and nothing else', async ({ page, context }) => {
  const code = await saveButton(page)
  const { app } = await press(
    context,
    code,
    'https://www.linkedin.com/jobs/view/4000000001/',
    `<title>Acorn Robotics hiring Data Intern in Media, Pennsylvania, United States | LinkedIn</title>
     ${details({ ...JOB, title: 'Never read' })}<em>Never copied</em>`,
  )
  const sent = new URLSearchParams(new URL(app.url()).hash.replace('#save?', ''))
  expect([...sent.keys()]).toEqual(['u', 't'])
  const form = app.getByRole('dialog', { name: 'Save this job' })
  await expect(form.getByLabel('Company')).toHaveValue('Acorn Robotics')
  await expect(form.getByLabel('Role')).toHaveValue('Data Intern')
  await expect(form.getByLabel('Location')).toHaveValue('Media, PA')
})

test('a job that is in the listings is filled in from there, and never added twice', async ({
  page,
  context,
}) => {
  const code = await saveButton(page)
  const posting = postings.find((p) => p.links[0]!.startsWith('https://job-boards.greenhouse.io/'))!
  const { app } = await press(context, code, posting.links[0]!, '<title>Careers</title>')
  const form = app.getByRole('dialog', { name: 'Save this job' })
  await expect(form.getByText('Found it in the listings')).toBeVisible()
  await expect(form.getByLabel('Company')).toHaveValue(companies.get(posting.company)!.name)
  await expect(form.getByLabel('Role')).toHaveValue(posting.title)
  await form.getByRole('button', { name: 'Applied', exact: true }).click()
  await form.getByRole('button', { name: 'Add application' }).click()

  // Pressing it again on the same page opens the one that's there.
  const hash = `#save?u=${encodeURIComponent(posting.links[0]!)}&t=Careers`
  await app.goto(`/${hash}`)
  await app.getByRole('button', { name: /Already in your tracker as applied/ }).click()
  await expect(app).toHaveURL(/#tracker\/\w+$/)
  await app.goBack()
  await expect(app.getByRole('dialog')).toHaveCount(0)
})

test('when no new tab is allowed, the job opens in the same one', async ({ page, context }) => {
  const code = await saveButton(page)
  const url = 'https://careers.acorn-robotics.test/jobs/32'
  await pretend(context, url, `<title>x</title>${details(JOB)}`)
  await page.goto(url)
  await page.evaluate((address) => {
    window.open = () => null
    location.href = address
  }, code)
  await expect(page.getByRole('dialog', { name: 'Save this job' })).toBeVisible()
})

test('the button explains itself when pressed here, and its code can be copied @phone', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const code = await saveButton(page)
  await page.getByRole('link', { name: 'Save to Radar' }).click()
  await expect(page.getByText('Drag it to your bookmarks bar')).toBeVisible()
  await page.getByRole('button', { name: 'Copy the code' }).click()
  await expect(page.getByText('Code copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code)
})
