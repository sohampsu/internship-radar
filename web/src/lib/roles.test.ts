import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { roleLabeler, type RoleRules } from './roles'

const rules = JSON.parse(readFileSync('public/data/roles.json', 'utf8')) as RoleRules
const examples = JSON.parse(readFileSync('../tests/fixtures/role_examples.json', 'utf8')) as [
  string,
  string,
][]

test.each(examples)('%s is labeled the same as in the pipeline', (title, role) => {
  expect(roleLabeler(rules)(title)).toBe(role)
})
