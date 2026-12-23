// Takes the README's pictures of the built site, with the real map.
// Run `npm run build` first, then `node scripts/pictures.mjs <folder>`.
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const out = process.argv[2] ?? '../docs'
mkdirSync(out, { recursive: true })
// Made-up companies and people, never real applications.
const sample = readFileSync('tests/fixtures/sample-applications.csv', 'utf8')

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
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log(name, failed.length ? `failed requests: ${failed.slice(0, 3).join(' ')}` : 'ok')
  await page.close()
}

const bringIn = async (page) => {
  await page.getByRole('button', { name: 'Bring in a spreadsheet' }).click()
  await page.getByRole('textbox', { name: 'Rows from your spreadsheet' }).fill(sample)
  await page.getByRole('button', { name: 'Check these rows' }).click()
  await page.getByRole('button', { name: /^Bring in \d/ }).click()
  await page.getByRole('link', { name: 'Board' }).click()
  await page.waitForTimeout(9_000)
}

try {
  await picture('explore', {})
  await picture('explore-dark', { theme: 'dark' })
  await picture('phone', { width: 390, height: 844 })
  await picture('tracker', { path: '/#tracker', steps: bringIn })
} finally {
  await browser.close()
  await server.close()
}
