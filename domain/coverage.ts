import type { ModelRow, Coverage } from '@schema/snapshot'

/** How many of `rows` have an Intelligence score. */
export function countWithIntelligence(rows: readonly ModelRow[]): number {
  let count = 0
  for (const row of rows) {
    if (row.intelligence !== null) {
      count++
    }
  }
  return count
}

/** How many of `rows` have a non-null aaCostPerTask. */
export function countWithCost(rows: readonly ModelRow[]): number {
  let count = 0
  for (const row of rows) {
    if (row.aaCostPerTask !== null) {
      count++
    }
  }
  return count
}

/** Dataset-level counts for the snapshot's coverage block. */
export function computeCoverage(rows: readonly ModelRow[]): Coverage {
  let resolved = 0
  for (const row of rows) {
    if (row.aaSlug !== null) {
      resolved++
    }
  }

  return {
    totalRows: rows.length,
    resolved,
    intelligence: countWithIntelligence(rows),
    aaCostPerTask: countWithCost(rows),
  }
}
