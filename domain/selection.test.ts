import { describe, expect, test } from 'vitest'
import type { ModelRow } from '@schema/snapshot'
import { DEFAULT_FILTERS, selectPlottable, type Filters } from './selection'

function makeRow(overrides: Partial<ModelRow> = {}): ModelRow {
  return {
    cursorName: 'Test Model',
    cursorSlug: 'test-model',
    provider: 'Test Provider',
    hidden: false,
    aaSlug: 'test-aa-slug',
    aaName: 'Test AA Name',
    aaVariantNote: 'explicit variant',
    intelligence: 50,
    aaCostPerTask: 1.0,
    priceInput: 1.0,
    priceOutput: 0.02,
    priceCacheRead: 0.003,
    priceCacheWrite: 0.004,
    cursorTokenRateEligible: false,
    ...overrides,
  }
}

function makeFiveRows(): ModelRow[] {
  return [
    makeRow({ cursorName: 'A', cursorSlug: 'a', provider: 'Anthropic' }),
    makeRow({ cursorName: 'B', cursorSlug: 'b', provider: 'Anthropic' }),
    makeRow({ cursorName: 'C', cursorSlug: 'c', provider: 'OpenAI', hidden: true }),
    makeRow({ cursorName: 'D', cursorSlug: 'd', provider: 'Google', hidden: true }),
    makeRow({ cursorName: 'E', cursorSlug: 'e', provider: 'Google', hidden: true }),
  ]
}

describe('selectPlottable filters', () => {
  test('1 — hidden models stay visible', () => {
    const selection = selectPlottable(makeFiveRows(), DEFAULT_FILTERS)
    expect(selection.total).toBe(5)
    expect(selection.shown).toBe(5)
  })

  test('2 — a row without an Intelligence score counts in total but is not plotted', () => {
    const rows = [...makeFiveRows().slice(0, 4), makeRow({ cursorSlug: 'e', intelligence: null })]
    const selection = selectPlottable(rows, DEFAULT_FILTERS)
    expect(selection.total).toBe(5)
    expect(selection.shown).toBe(4)
  })

  test("3 — provider: 'Anthropic' with 2 of 5 Anthropic", () => {
    const filters: Filters = { ...DEFAULT_FILTERS, provider: 'Anthropic' }
    const selection = selectPlottable(makeFiveRows(), filters)
    expect(selection.total).toBe(2)
    expect(selection.shown).toBe(2)
  })

  test("4 — provider: 'Nonexistent'", () => {
    const filters: Filters = { ...DEFAULT_FILTERS, provider: 'Nonexistent' }
    const selection = selectPlottable(makeFiveRows(), filters)
    expect(selection.shown).toBe(0)
    expect(selection.total).toBe(0)
  })

  test('5 — DEFAULT_FILTERS', () => {
    expect(DEFAULT_FILTERS).toEqual({
      provider: null,
      paretoOnly: false,
      tokenRateExemptOnly: false,
    })
  })

  test('6 — an Intelligence score of 0 is a score, and is plotted', () => {
    const selection = selectPlottable([makeRow({ intelligence: 0 })], DEFAULT_FILTERS)
    expect(selection.plottable).toHaveLength(1)
    expect(selection.shown).toBe(1)
  })
})

describe('selectPlottable', () => {
  test('1 — paretoOnly: chartRows is frontier subset of plottable', () => {
    const rows = [
      makeRow({ cursorName: 'A', intelligence: 60, priceInput: 1 }),
      makeRow({ cursorName: 'B', intelligence: 50, priceInput: 2 }),
      makeRow({ cursorName: 'C', intelligence: 70, priceInput: 3 }),
      makeRow({ cursorName: 'D', intelligence: 60, priceInput: 4 }),
    ]
    const all = selectPlottable(rows, DEFAULT_FILTERS)
    expect(all.plottable).toHaveLength(4)
    expect(all.chartRows).toHaveLength(4)

    const frontierOnly = selectPlottable(rows, {
      ...DEFAULT_FILTERS,
      paretoOnly: true,
    })
    expect(frontierOnly.chartRows).toHaveLength(2)
    expect(frontierOnly.shown).toBe(2)
  })

  test('2 — rows without input price are excluded from plottable', () => {
    const rows = [
      makeRow({ cursorSlug: 'a', priceInput: 1 }),
      makeRow({ cursorSlug: 'b', priceInput: null }),
    ]
    const selection = selectPlottable(rows, DEFAULT_FILTERS)
    expect(selection.plottable).toHaveLength(1)
    expect(selection.total).toBe(2)
  })

  test('3 — output cost axis: rows without output price are excluded from plottable', () => {
    const rows = [
      makeRow({ cursorSlug: 'a', priceOutput: 2 }),
      makeRow({ cursorSlug: 'b', priceOutput: null }),
    ]
    const selection = selectPlottable(rows, DEFAULT_FILTERS, 'output')
    expect(selection.plottable).toHaveLength(1)
    expect(selection.total).toBe(2)
  })

  test('4 — cache read cost axis: rows without cache read price are excluded from plottable', () => {
    const rows = [
      makeRow({ cursorSlug: 'a', priceCacheRead: 0.2 }),
      makeRow({ cursorSlug: 'b', priceCacheRead: null }),
    ]
    const selection = selectPlottable(rows, DEFAULT_FILTERS, 'cacheRead')
    expect(selection.plottable).toHaveLength(1)
    expect(selection.total).toBe(2)
  })

  test('5 — tokenRateExemptOnly keeps exempt models and recomputes the frontier among them', () => {
    const rows = [
      // The best model overall pays the rate, so it must not shadow the exempt ones.
      makeRow({
        cursorName: 'Paid',
        intelligence: 90,
        priceInput: 1,
        cursorTokenRateEligible: true,
      }),
      makeRow({ cursorName: 'Cheap', intelligence: 50, priceInput: 2 }),
      makeRow({ cursorName: 'Strong', intelligence: 70, priceInput: 3 }),
      makeRow({ cursorName: 'Weak', intelligence: 40, priceInput: 4 }),
    ]

    const all = selectPlottable(rows, DEFAULT_FILTERS)
    const exempt = selectPlottable(rows, {
      ...DEFAULT_FILTERS,
      tokenRateExemptOnly: true,
    })

    expect(all.pareto.frontier.map((row) => row.cursorName)).toEqual(['Paid'])
    expect(exempt.filtered.map((row) => row.cursorName)).toEqual(['Cheap', 'Strong', 'Weak'])
    expect(exempt.pareto.frontier.map((row) => row.cursorName)).toEqual(['Cheap', 'Strong'])
    expect(exempt.total).toBe(3)
  })
})
