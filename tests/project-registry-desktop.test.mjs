import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getRegistryPage, getRegistryPhysical, normalizeRegistryPageSize, normalizeRegistrySort, sortRegistryRows } from '../src/utils/projectRegistryDesktop.ts'

const rows = [
  { id: 'a', title: 'Road 10', fundingYear: 'FY 2024', physical: 80, updatedAt: '2026-12-01T09:00:00Z' },
  { id: 'b', title: 'Road 2', fundingYear: 2026, physical: 0, updatedAt: '2026-12-03T09:00:00Z' },
  { id: 'c', title: 'School', fundingYear: null, physical: null, updatedAt: 'invalid' },
  { id: 'd', title: 'Bridge', fundingYear: '2025', physical: 100, updatedAt: '2026-11-01T09:00:00Z' },
]
const ids = (items) => items.map(item => item.id)

test('desktop sorts preserve the original array and support natural project-name ordering', () => {
  assert.deepEqual(ids(sortRegistryRows(rows, 'default')), ['a', 'b', 'c', 'd'])
  assert.deepEqual(ids(sortRegistryRows(rows, 'name')), ['d', 'b', 'a', 'c'])
  assert.deepEqual(ids(rows), ['a', 'b', 'c', 'd'])
})
test('sort funding year, modification date and physical progress; missing values come last', () => {
  assert.deepEqual(ids(sortRegistryRows(rows, 'year')), ['b', 'd', 'a', 'c'])
  assert.deepEqual(ids(sortRegistryRows(rows, 'recent')), ['b', 'a', 'd', 'c'])
  assert.deepEqual(ids(sortRegistryRows(rows, 'progress-low')), ['b', 'a', 'd', 'c'])
  assert.deepEqual(ids(sortRegistryRows(rows, 'progress-high')), ['d', 'a', 'b', 'c'])
})
test('physical progress preserves unknown vs zero and clamps valid values', () => {
  assert.equal(getRegistryPhysical(null), null)
  assert.equal(getRegistryPhysical(''), null)
  assert.equal(getRegistryPhysical('unknown'), null)
  assert.equal(getRegistryPhysical('0'), 0)
  assert.equal(getRegistryPhysical('49.25'), 49.25)
  assert.equal(getRegistryPhysical(101), 100)
  assert.equal(getRegistryPhysical(-3), 0)
})
test('paginate 1278 projects with exact final range and safe empty state', () => {
  const all = Array.from({ length: 1278 }, (_, i) => i)
  const first = getRegistryPage(all, 0, 50)
  const last = getRegistryPage(all, 99, 50)
  assert.equal(first.rows.length, 50)
  assert.equal(first.pageCount, 26)
  assert.equal(first.start, 1)
  assert.equal(first.end, 50)
  assert.equal(last.index, 25)
  assert.equal(last.start, 1251)
  assert.equal(last.end, 1278)
  assert.equal(last.rows.length, 28)
  assert.deepEqual(getRegistryPage([], 5, 50), {index:0, pageCount:1, start:0, end:0, rows:[]})
})
test('invalid persisted view values get safe defaults', () => {
  assert.equal(normalizeRegistryPageSize(100), 100)
  assert.equal(normalizeRegistryPageSize(0), 50)
  assert.equal(normalizeRegistrySort('bad'), 'default')
  assert.equal(normalizeRegistrySort('recent'), 'recent')
})
