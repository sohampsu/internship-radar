import { describe, expect, it } from 'vitest'
import { employerIn } from '../tracker/fromLink'
import { readPage } from './page'
import { saveButton } from './button'

const read = (values: Record<string, string>) => readPage(new URLSearchParams(values).toString())!

describe('a page’s title', () => {
  it.each([
    [
      'https://www.linkedin.com/jobs/view/4000000001/',
      'Acorn Labs hiring Data Intern in Exton, Pennsylvania, United States | LinkedIn',
      ['Acorn Labs', 'Data Intern', 'Exton, PA', 'LinkedIn'],
    ],
    [
      'https://www.linkedin.com/jobs/view/4000000001/',
      '(3) Data Intern - Summer 2027 | Acorn Labs | LinkedIn',
      ['Acorn Labs', 'Data Intern - Summer 2027', undefined, 'LinkedIn'],
    ],
    [
      'https://app.joinhandshake.com/public/jobs/12345678',
      'Software Engineer Intern Spring/Summer 2027 | Acorn Labs | Handshake',
      ['Acorn Labs', 'Software Engineer Intern Spring/Summer 2027', undefined, 'Handshake'],
    ],
    [
      'https://www.indeed.com/viewjob?jk=0a1b2c3d4e5f6a7b',
      'Full-Stack Development Intern - Exton, PA 19341 - Indeed.com',
      [undefined, 'Full-Stack Development Intern', 'Exton, PA', 'Indeed'],
    ],
    [
      'https://job-boards.greenhouse.io/acorn/jobs/1',
      'Job Application for Data Intern at Large Scale at Acorn Labs',
      ['Acorn Labs', 'Data Intern at Large Scale', undefined, undefined],
    ],
    [
      'https://jobs.ashbyhq.com/acorn/57f1b666',
      'Software Engineer Intern - (Summer 2027) @ The Acorn Group',
      ['The Acorn Group', 'Software Engineer Intern - (Summer 2027)', undefined, undefined],
    ],
    [
      'https://jobs.lever.co/acorn/1b50836b',
      'Acorn Labs - Firmware Intern - Robotics',
      ['Acorn Labs', 'Firmware Intern - Robotics', undefined, undefined],
    ],
    [
      'https://acorn.wd5.myworkdayjobs.com/careers/job/Exton/Data-Intern_R1',
      'Data Intern - Summer 2027',
      [undefined, 'Data Intern - Summer 2027', undefined, undefined],
    ],
    [
      'https://careers.acorn.com/job/1',
      'Data Intern | Exton, PA | Acorn Labs Careers',
      ['Acorn Labs', 'Data Intern', 'Exton, PA', undefined],
    ],
  ])('%s: %s', (u, t, [company, title, place, foundOn]) => {
    expect(read({ u, t })).toMatchObject({ company, title, place, foundOn })
  })

  it('is ignored on a search page, which is titled after the search', () => {
    const page = read({
      u: 'https://www.linkedin.com/jobs/search/?currentJobId=4000000001&keywords=intern',
      t: '(3) Data Intern Jobs | LinkedIn',
    })
    expect(page).toMatchObject({ company: undefined, title: undefined, foundOn: 'LinkedIn' })
    expect(page.link).toBe('https://www.linkedin.com/jobs/view/4000000001/')
    expect(read({ u: 'https://www.indeed.com/jobs?q=intern&vjk=0a1b2c3d4e5f6a7b' }).link).toBe(
      'https://www.indeed.com/viewjob?jk=0a1b2c3d4e5f6a7b',
    )
  })
})

describe('a page’s own job details', () => {
  it('win over its title, and are tidied', () => {
    const page = read({
      u: 'https://acorn.wd5.myworkdayjobs.com/careers/job/Exton/Data-Intern_R1',
      t: 'Something else',
      r: 'Data &amp; Analytics  Intern',
      c: '2100 Acorn Labs USA',
      p: 'Exton, Pennsylvania',
      n: '  Apply by January 15.\nBring a transcript.  ',
    })
    expect(page).toEqual({
      link: 'https://acorn.wd5.myworkdayjobs.com/careers/job/Exton/Data-Intern_R1',
      company: 'Acorn Labs USA',
      title: 'Data & Analytics Intern',
      place: 'Exton, PA',
      notes: 'Apply by January 15.\nBring a transcript.',
      foundOn: undefined,
    })
  })

  it('keep places outside the US as they are, and drop what is missing', () => {
    const u = 'https://careers.acorn.com/job/1'
    expect(read({ u, p: 'Leeds, England' }).place).toBe('Leeds, England')
    expect(read({ u, p: 'Exton, ' }).place).toBe('Exton')
    expect(read({ u, p: 'Remote' }).place).toBe('Remote')
    expect(read({ u })).toMatchObject({ company: undefined, title: undefined, place: undefined })
  })

  it('can never carry a link that runs code, or markup', () => {
    expect(readPage('u=javascript:alert(1)&t=Data+Intern')).toBeNull()
    expect(readPage('')).toBeNull()
    const u = 'https://careers.acorn.com/job/1'
    expect(read({ u, r: '<img src=x onerror=alert(1)>Data Intern' }).title).toBe('Data Intern')
  })
})

it('never takes a job site for the employer', () => {
  expect(employerIn('https://www.linkedin.com/jobs/view/4000000001/')).toBeNull()
  expect(employerIn('https://app.joinhandshake.com/public/jobs/12345678')).toBeNull()
  expect(employerIn('https://www.indeed.com/viewjob?jk=1')).toBeNull()
  expect(employerIn('https://jobs.lever.co/acorn/1b50836b')).toBe('acorn')
})

it('is a bookmark that opens the app it came from', () => {
  const button = saveButton('https://example.com/radar/')
  expect(button).toMatch(/^javascript:[^\s"'<>]+$/)
  const code = decodeURIComponent(button.slice('javascript:'.length))
  expect(code).toContain("'https://example.com/radar/#save?'")
  expect(code).not.toMatch(/__APP__|\/\*|^\s*\/\//m)
  expect(() => new Function(code)).not.toThrow()
  expect(button.length).toBeLessThan(4000)
})
