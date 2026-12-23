import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { jobKey, safeLink } from './jobKey'

const file = resolve(process.cwd(), '../tests/fixtures/job_keys.json')
const { cases } = JSON.parse(readFileSync(file, 'utf8')) as {
  cases: { why: string; key: string; links: string[] }[]
}

describe('jobKey agrees with the pipeline', () => {
  it.each(cases)('$why', ({ key, links }) => {
    expect(links.map(jobKey)).toEqual(links.map(() => key))
  })
})

it('refuses anything that is not a web link', () => {
  for (const bad of ['', 'Waiting to hear', 'javascript:alert(1)', 'mailto:a@b.co']) {
    expect(jobKey(bad)).toBeNull()
    expect(safeLink(bad)).toBeUndefined()
  }
})
