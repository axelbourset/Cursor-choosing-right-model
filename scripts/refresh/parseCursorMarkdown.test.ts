import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import {
  CursorMarkdownError,
  parseCursorMarkdown,
  type CursorCatalogueRow,
} from './parseCursorMarkdown'

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures')

async function loadFixture(name: string): Promise<string> {
  return readFile(path.join(fixturesDir, name), 'utf-8')
}

function findByName(rows: readonly CursorCatalogueRow[], name: string): CursorCatalogueRow {
  const row = rows.find((r) => r.name === name)
  if (!row) {
    throw new Error(`row not found: ${name}`)
  }
  return row
}

function expectCursorMarkdownError(fn: () => unknown, pattern: RegExp) {
  expect(() => fn()).toThrow(CursorMarkdownError)
  expect(() => fn()).toThrow(pattern)
}

describe('parseCursorMarkdown', () => {
  test('1 — the small fixture with expectedRows: 5 yields 5 rows', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)

    expect(rows.length).toBe(5)
  })

  test('2 — the decoy Plans table contributes 0 rows', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)

    expect(rows.some((row) => row.name === 'Pro' || row.name === 'Ultra')).toBe(false)
    expect(rows.every((row) => !row.name.includes('Pro'))).toBe(true)
  })

  test('3 — [Claude Opus 5](https://...) in the Model cell yields name Claude Opus 5', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)
    const row = findByName(rows, 'Claude Opus 5')

    expect(row.name).toBe('Claude Opus 5')
  })

  test('4 — a row whose Notes contains Hidden by default has hidden === true', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)
    const row = findByName(rows, 'Hidden Model')

    expect(row.hidden).toBe(true)
  })

  test('5 — a row whose Notes does not contain Hidden by default has hidden === false', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)
    const row = findByName(rows, 'Claude Opus 5')

    expect(row.hidden).toBe(false)
  })

  test('6 — a Cache write cell of - yields cacheWrite === null', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)
    const row = findByName(rows, 'Cache Dash')

    expect(row.cacheWrite).toBeNull()
  })

  test('7 — an Input cell of $0.5 yields input === 0.5', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)
    const row = findByName(rows, 'Duplicate Name')

    expect(row.input).toBe(0.5)
  })

  test('8 — the duplicate name appears exactly once', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    const rows = parseCursorMarkdown(markdown, 5)
    const matches = rows.filter((row) => row.name === 'Duplicate Name')

    expect(matches.length).toBe(1)
  })

  test('9 — markdown with no models table throws matching /model catalogue not found/', () => {
    const markdown = `# Docs

| Plan | Price | Usage |
| ---- | ----- | ----- |
| Pro | $20/mo | $20 |
`

    expectCursorMarkdownError(() => parseCursorMarkdown(markdown), /model catalogue not found/)
  })

  test('10 — a row count below the truncation floor throws, naming the floor and the count', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    expectCursorMarkdownError(() => parseCursorMarkdown(markdown, 99), /below floor 99/)
    expectCursorMarkdownError(() => parseCursorMarkdown(markdown, 99), /5/)
  })

  test('10b — a catalogue larger than expected is NOT an error', async () => {
    const markdown = await loadFixture('cursor-models.fixture.md')

    // The whole point: models appearing upstream is normal, and `resolve.ts` absorbs it.
    expect(() => parseCursorMarkdown(markdown, 20)).not.toThrow()
  })

  test('10c — a header whose seven columns are reordered is not a model table', () => {
    const markdown = [
      '| Provider | Model | Input | Cache write | Cache read | Output | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| Anthropic | Claude Opus 5 | $5 | $6.25 | $0.5 | $25 | - |',
    ].join('\n')

    expectCursorMarkdownError(() => parseCursorMarkdown(markdown, 1), /model catalogue not found/)
  })

  test('10d — an extra column between the required ones is tolerated and the right cells are read', () => {
    // Upstream inserted `US data residency` between Output and Notes; the parser threw
    // `models table header not found` until the columns were located by name.
    const markdown = [
      '| Model | Provider | Input | Cache write | Cache read | Output | US data residency | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      '| [Claude Opus 5.5](https://www.anthropic.com/claude/opus) | Anthropic | $5 | $6.25 | $0.5 | $25 | No | Hidden by default |',
      '| Grok 4.7 | Cursor | $2 | - | $0.5 | $6 | Yes | Jointly trained |',
    ].join('\n')

    const rows = parseCursorMarkdown(markdown, 2)

    expect(rows).toEqual([
      {
        name: 'Claude Opus 5.5',
        provider: 'Anthropic',
        hidden: true,
        input: 5,
        cacheWrite: 6.25,
        cacheRead: 0.5,
        output: 25,
      },
      {
        name: 'Grok 4.7',
        provider: 'Cursor',
        hidden: false,
        input: 2,
        cacheWrite: null,
        cacheRead: 0.5,
        output: 6,
      },
    ])
  })

  test('10e — a row whose width differs from its own header is skipped', () => {
    const markdown = [
      '| Model | Provider | Input | Cache write | Cache read | Output | US data residency | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      '| Seven Cells | OpenAI | $1 | - | $0.1 | $4 | - |',
      '| Eight Cells | OpenAI | $1 | - | $0.1 | $4 | Yes | - |',
    ].join('\n')

    const rows = parseCursorMarkdown(markdown, 1)

    expect(rows.map((row) => row.name)).toEqual(['Eight Cells'])
  })

  test('10f — each table is read against its own header when their widths differ', () => {
    const markdown = [
      '| Model | Provider | Input | Cache write | Cache read | Output | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| Narrow | Cursor | $1 | - | $0.1 | $2 | Hidden by default |',
      '',
      '| Model | Provider | Input | Cache write | Cache read | Output | US data residency | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      '| Wide | Anthropic | $3 | $3.75 | $0.3 | $15 | No | - |',
    ].join('\n')

    const rows = parseCursorMarkdown(markdown, 2)

    expect(rows.map((row) => [row.name, row.output, row.hidden])).toEqual([
      ['Narrow', 2, true],
      ['Wide', 15, false],
    ])
  })

  test('13 — the real fixture yields the union of both seven-column tables, deduplicated', async () => {
    const markdown = await loadFixture('cursor-models.fixture.md')

    const rows = parseCursorMarkdown(markdown)

    // The "Cursor Models" pool table and the "Model pricing" table both match the header.
    expect(findByName(rows, 'Grok 4.6').provider).toBe('Cursor')
    expect(findByName(rows, 'Claude Opus 5').provider).toBe('Anthropic')
    expect(new Set(rows.map((row) => row.name)).size).toBe(rows.length)
    // Asserted as a floor, never an equality: the catalogue is expected to grow.
    expect(rows.length).toBeGreaterThanOrEqual(20)
  })

  test('13b — an unreadable price cell becomes null, never NaN', async () => {
    // NaN typed as `number` defeats the `no price source` guard and then fails snapshot
    // validation naming an array index rather than the model.
    const markdown = [
      '| Model | Provider | Input | Cache write | Cache read | Output | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| Odd Model | OpenAI | Free | - | $1 | $30 | - |',
    ].join('\n')

    const rows = parseCursorMarkdown(markdown, 1)

    expect(rows[0]!.input).toBeNull()
    expect(rows[0]!.cacheRead).toBe(1)
    expect(rows[0]!.output).toBe(30)
  })

  test('13c — a bare $ is null, never 0, and numeric literals are not accepted', async () => {
    const cell = (value: string) => {
      const markdown = [
        '| Model | Provider | Input | Cache write | Cache read | Output | Notes |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        `| M | P | ${value} | - | $1 | $30 | - |`,
      ].join('\n')
      return parseCursorMarkdown(markdown, 1)[0]!.input
    }

    // A zero substituted for missing data is the one thing this codebase must never do.
    expect(cell('$')).toBeNull()
    expect(cell('  $  ')).toBeNull()
    expect(cell('0x10')).toBeNull()
    expect(cell('1e3')).toBeNull()
    expect(cell('$1,250')).toBeNull()
    expect(cell('$2.5')).toBe(2.5)
    expect(cell('0')).toBe(0)
  })

  test('13d — a format change in one price column is caught, not absorbed', async () => {
    const markdown = await loadFixture('cursor-models.fixture.md')
    const broken = markdown
      .split('\n')
      .map((line) => {
        const cells = line.split('|')
        if (cells.length !== 9 || line.includes('| Model ') || /^\|\s*-/.test(line)) {
          return line
        }
        cells[6] = cells[6]!.replace(/\$([\d.]+)/, '$$$1/M')
        return cells.join('|')
      })
      .join('\n')

    expectCursorMarkdownError(() => parseCursorMarkdown(broken), /readable output price/)
  })

  test('13e — a format change in the cache-read column is caught: it decides Token Rate eligibility', async () => {
    const markdown = await loadFixture('cursor-models.fixture.md')
    const broken = markdown
      .split('\n')
      .map((line) => {
        const cells = line.split('|')
        if (cells.length !== 9 || line.includes('| Model ') || /^\|\s*-/.test(line)) {
          return line
        }
        cells[5] = cells[5]!.replace(/\$([\d.]+)/, '$$$1/M')
        return cells.join('|')
      })
      .join('\n')

    expectCursorMarkdownError(() => parseCursorMarkdown(broken), /readable cacheRead price/)
  })

  test('14 — the Plans table on the same page contributes 0 rows', async () => {
    const markdown = await loadFixture('cursor-models.fixture.md')

    const rows = parseCursorMarkdown(markdown)

    expect(rows.find((row) => row.name === 'Pro')).toBeUndefined()
    expect(rows.every((row) => row.provider !== 'Price')).toBe(true)
  })

  test('11 — empty string throws matching /model catalogue not found/', () => {
    expectCursorMarkdownError(() => parseCursorMarkdown(''), /model catalogue not found/)
  })

  test('12 — a row with 4 cells instead of 7 is skipped without throwing', async () => {
    const markdown = await loadFixture('cursor-models-small.fixture.md')

    expect(() => parseCursorMarkdown(markdown, 5)).not.toThrow()
  })
})

// Upstream replaced the tables with one list line per model in December 2026.
describe('parseCursorMarkdown, list format', () => {
  const listPage = (older: string) =>
    [
      '## Plans',
      '',
      '* **Plus** (Base): not a price line',
      '',
      '### Included models',
      '',
      '* Composer 2.5 (Fast) (SpaceXSI): input $3/M, cache write -, cache read $0.5/M, output $15/M',
      '',
      '### Model pricing',
      '',
      '* [Claude Opus 5.5](https://example.com) (Anthropic): input $4/M, cache write $5/M, cache read $0.2/M, output $20/M',
      '',
      '### Older models',
      '',
      older,
      '',
      '## Top-ups',
      '',
      '* Gemini 3.8 Flash (Google): input $0.75/M, cache write -, cache read $0.075/M, output $3.75/M',
    ].join('\n')
  const OLDER =
    '* Claude 4.5 Opus (Anthropic): input $5/M, cache write $6.25/M, cache read $0.5/M, output $25/M'

  test('15 — the December 2026 page yields every model price line, prices readable', async () => {
    const markdown = await loadFixture('cursor-models-list.fixture.md')

    const rows = parseCursorMarkdown(markdown)

    expect(rows.length).toBe(57)
    expect(rows.filter((row) => row.hidden).length).toBe(29)
    expect(
      rows.every((row) => row.input !== null && row.output !== null && row.cacheRead !== null),
    ).toBe(true)
  })

  test('15b — the provider is the last parenthesised group, so a (Fast) name survives', () => {
    const row = findByName(parseCursorMarkdown(listPage(OLDER), 1), 'Composer 2.5 (Fast)')

    expect(row).toEqual({
      name: 'Composer 2.5 (Fast)',
      provider: 'SpaceXSI',
      hidden: false,
      input: 3,
      cacheWrite: null,
      cacheRead: 0.5,
      output: 15,
    })
  })

  test('15c — a linked name is stripped of its link', () => {
    const row = findByName(parseCursorMarkdown(listPage(OLDER), 1), 'Claude Opus 5.5')

    expect(row.provider).toBe('Anthropic')
    expect(row.cacheWrite).toBe(5)
  })

  test('15d — only lines under "Older models" are hidden, and the next heading ends it', () => {
    const rows = parseCursorMarkdown(listPage(OLDER), 1)

    expect(findByName(rows, 'Claude 4.5 Opus').hidden).toBe(true)
    expect(findByName(rows, 'Claude Opus 5.5').hidden).toBe(false)
    expect(findByName(rows, 'Gemini 3.8 Flash').hidden).toBe(false)
  })

  test('15e — a bullet that is not a model price contributes no row', () => {
    const rows = parseCursorMarkdown(listPage(OLDER), 1)

    expect(rows.map((row) => row.name)).not.toContain('**Plus**')
    expect(rows.length).toBe(4)
  })

  test('15f — a price that is not $N/M becomes null, never a number', () => {
    const odd = '* Odd (OpenAI): input $5/1M, cache write -, cache read 0x10, output $25/M'
    const row = findByName(parseCursorMarkdown(listPage(odd), 1), 'Odd')

    expect(row.input).toBeNull()
    expect(row.cacheRead).toBeNull()
    expect(row.output).toBe(25)
  })
})
