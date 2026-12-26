// Takes the README's pictures of the built site, with the real map.
// Run `npm run build` first, then `node scripts/pictures.mjs <folder>`.
import { mkdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const out = process.argv[2] ?? '../docs'
mkdirSync(out, { recursive: true })
// Invented companies from Microsoft's sample data, never real applications.
const day = (days) => {
  const date = new Date(Date.now() + days * 86_400_000)
  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`
}
const pretend = [
  ['Company', 'Role', 'Location', 'Status', 'Applied', 'Notes'],
  ['Adventure Works', 'Software Engineer Intern', 'Philadelphia, PA', 'Interviewing', day(-34)],
  [
    'Fabrikam',
    'Backend Intern',
    'Wilmington, DE',
    'Interviewing',
    day(-31),
    'Transcript requested, not sent yet',
  ],
  ['Woodgrove Bank', 'Data Science Intern', 'New York, NY', 'Interviewing', day(-27)],
  [
    'Litware',
    'Machine Learning Intern',
    'Boston, MA',
    'Online assessment',
    day(-20),
    'Coding test not finished yet',
  ],
  ['Proseware', 'Software Engineer Intern', 'Princeton, NJ', 'Online assessment', day(-17)],
  ['Trey Research', 'Robotics Software Intern', 'Pittsburgh, PA', 'Offer', day(-52)],
  ['Northwind Robotics', 'Embedded Software Intern', 'Malvern, PA', 'Applied', day(-3)],
  ['Contoso Health', 'Data Engineer Intern', 'King of Prussia, PA', 'Applied', day(-5)],
  ['Tailspin Toys', 'Frontend Intern', 'Remote', 'Applied', day(-9)],
  ['Wingtip Toys', 'Game Developer Intern', 'Austin, TX', 'Applied', day(-12)],
  ['Blue Yonder Airlines', 'Cloud Engineer Intern', 'Atlanta, GA', 'Applied', day(-16)],
  ['Consolidated Messenger', 'Software Engineer Intern', 'Newark, NJ', 'Applied', day(-23)],
  ['Lucerne Publishing', 'Web Developer Intern', 'Lancaster, PA', 'Saved'],
  ['City Power & Light', 'IT Intern', 'Allentown, PA', 'Saved'],
  ['Alpine Ski House', 'Data Analyst Intern', 'Denver, CO', 'Rejected', day(-44)],
  ['Humongous Insurance', 'Security Intern', 'Hartford, CT', 'Rejected', day(-40)],
  ['Coho Winery', 'Analytics Intern', 'Sacramento, CA', 'Rejected', day(-38)],
  ['Margie Travel', 'Software Engineer Intern', 'Chicago, IL', 'No response', day(-60)],
]
const sheet = pretend.map((row) => row.join('\t')).join('\n')

const server = await preview({ preview: { port: 4180, strictPort: true } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})

async function picture(name, { width = 1440, height = 900, theme = 'light', path = '/', steps }) {
  const phone = width < 600
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: phone ? 2 : 1.5,
    colorScheme: theme,
    isMobile: phone,
    hasTouch: phone,
  })
  const failed = []
  page.on('requestfailed', (r) => failed.push(r.url()))
  await page.goto(`http://localhost:4180${path}`)
  await page.waitForTimeout(12_000)
  if (steps) await steps(page)
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 })
  console.log(name, failed.length ? `failed requests: ${failed.slice(0, 3).join(' ')}` : 'ok')
  await page.close()
}

const bringIn = async (page) => {
  await page.getByRole('button', { name: 'Bring in a spreadsheet' }).click()
  await page.getByRole('textbox', { name: 'Rows from your spreadsheet' }).fill(sheet)
  await page.getByRole('button', { name: 'Check these rows' }).click()
  await page.getByRole('button', { name: /^Bring in \d/ }).click()
  await page.getByRole('link', { name: 'Board' }).click()
  await page.waitForTimeout(9_000)
}

try {
  await picture('explore', {})
  await picture('explore-dark', { theme: 'dark' })
  await picture('expected', { path: '/#expected-fiserv' })
  await picture('phone', { width: 390, height: 844 })
  await picture('tracker', { path: '/#tracker', steps: bringIn })
} finally {
  await browser.close()
  await server.close()
}
