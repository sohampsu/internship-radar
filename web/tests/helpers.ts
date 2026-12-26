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

/** The tab that says how many openings match. */
export const openCount = (page: Page) => page.locator('.list-head .tabs a').first()

/** Every row in the list, by scrolling through it, since only the visible ones are drawn. */
export async function allRows(page: Page): Promise<string[]> {
  const seen = new Set<string>()
  const sheet = page.locator('.sheet')
  await expect(page.locator('.row').first()).toBeVisible()
  for (;;) {
    for (const row of await page
      .locator('.row')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-posting')!)))
      seen.add(row)
    const done = await sheet.evaluate((el) => {
      const before = el.scrollTop
      el.scrollTop += el.clientHeight * 0.7
      return el.scrollTop === before
    })
    if (done) return [...seen]
    await page.waitForTimeout(80)
  }
}
