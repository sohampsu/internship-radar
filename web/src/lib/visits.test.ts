import { beforeEach, expect, it } from 'vitest'
import type { Posting } from '../data/types'
import { newSinceLastVisit } from './visits'

const list = (...ids: string[]) => ids.map((id) => ({ id }) as Posting)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

it('marks nothing on the first visit', () => {
  expect(newSinceLastVisit(list('a', 'b')).size).toBe(0)
})

it('marks a new posting for one whole visit, and never again', () => {
  newSinceLastVisit(list('a', 'b'))
  sessionStorage.clear()
  expect([...newSinceLastVisit(list('a', 'b', 'c'))]).toEqual(['c'])
  expect([...newSinceLastVisit(list('a', 'b', 'c'))]).toEqual(['c'])
  sessionStorage.clear()
  expect(newSinceLastVisit(list('a', 'b', 'c')).size).toBe(0)
})

it('carries on without a label when the browser blocks saving', () => {
  const broken = {
    getItem: () => {
      throw new Error('blocked')
    },
  } as unknown as Storage
  expect(newSinceLastVisit(list('a'), broken, broken).size).toBe(0)
})
