import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import type { CompanyFile, PlaceFile, PostingFile } from '../src/data/types'

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(`public/data/${name}.json`, 'utf8')) as T

export const postings = read<PostingFile[]>('postings')
export const companies = new Map(read<CompanyFile[]>('companies').map((c) => [c.id, c]))
export const places = new Map(read<PlaceFile[]>('locations').map((p) => [p.id, p]))

/** Glen Mills, PA: the app's starting point, written out again on purpose. */
export const HOME = { lat: 39.902, lng: -75.505 }

/**
 * Miles by the spherical law of cosines. The app uses the haversine formula, so agreeing with
 * this is a real check instead of the same sum done twice.
 */
export function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180
  const cosine =
    Math.sin(a.lat * rad) * Math.sin(b.lat * rad) +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad)
  return 3958.7613 * Math.acos(Math.min(1, cosine))
}

export function nearest(posting: PostingFile, from = HOME): number {
  return Math.min(
    ...posting.places.map((id) => {
      const place = places.get(id)
      return place?.lat === undefined || place.lng === undefined
        ? Infinity
        : miles(from, { lat: place.lat, lng: place.lng })
    }),
  )
}

export const openToBachelors = (p: PostingFile) =>
  !p.degrees?.length || p.degrees.includes("Bachelor's")

/** Keep tests off the public map service. The app then draws its own map. */
export async function start(page: Page, path = '/'): Promise<void> {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto(path)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}

/**
 * Wait until nothing is moving. This counts screen updates instead of milliseconds, because a busy
 * test machine can take half a second over one.
 */
export async function atRest(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const places = () =>
      [...document.querySelectorAll('.panel, .sheet, .sheet-body, .map-canvas [role]')]
        .map((part) => {
          const { x, y, width, height } = part.getBoundingClientRect()
          return [x, y, width, height].map(Math.round).join(' ')
        })
        .join()
    const moving = () =>
      document
        .getAnimations()
        .some(
          (a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
        )
    let last = ''
    for (let still = 0; still < 6;) {
      await new Promise(requestAnimationFrame)
      const now = places()
      still = now === last && !moving() ? still + 1 : 0
      last = now
    }
  })
}

/** The tab that says how many openings match. */
export const openCount = (page: Page) => page.locator('.list-head .tabs a').first()

/**
 * What every row in the list stands for, in order. Only the visible ones are drawn, so this scrolls
 * through the list and waits for the rows to reach both edges of the screen before reading them.
 */
export async function allRows(page: Page, attribute = 'data-posting'): Promise<string[]> {
  const seen = new Map<number, string | null>()
  const sheet = page.locator('.sheet')
  const drawn = page.locator('.rows > [role=listitem]')
  const total = async () => Number(await drawn.first().getAttribute('aria-setsize'))
  await expect(page.locator('.row').first()).toBeVisible()
  for (;;) {
    await expect
      .poll(() => sheet.evaluate(isFilled), 'rows are drawn where it was scrolled')
      .toBe(true)
    for (const [position, id] of await drawn.evaluateAll(
      (items, attribute) =>
        items.map((item) => {
          const row = item.querySelector(`[${attribute}]`)
          return [Number(item.getAttribute('aria-posinset')), row?.getAttribute(attribute) ?? null]
        }) as [number, string | null][],
      attribute,
    ))
      seen.set(position, id)
    const done = await sheet.evaluate((el) => {
      const before = el.scrollTop
      el.scrollTop += el.clientHeight * 0.6
      return el.scrollTop === before
    })
    if (done) break
  }
  expect(seen.size, 'every place in the list was reached').toBe(await total())
  const inOrder = [...seen].toSorted(([a], [b]) => a - b)
  return inOrder.flatMap(([, id]) => id ?? [])
}

/** Whether the rows drawn cover the part of the list that is on screen. */
function isFilled(sheet: Element): boolean {
  const items = [...sheet.querySelectorAll('.rows > [role=listitem]')].toSorted(
    (a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
  )
  const [first, last] = [items.at(0), items.at(-1)]
  if (!first || !last) return false
  const screen = sheet.getBoundingClientRect()
  const startsAbove = first.getBoundingClientRect().top <= screen.top
  const endsBelow = last.getBoundingClientRect().bottom >= screen.bottom
  return (
    (startsAbove || first.getAttribute('aria-posinset') === '1') &&
    (endsBelow || last.getAttribute('aria-posinset') === last.getAttribute('aria-setsize'))
  )
}
