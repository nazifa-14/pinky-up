import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { IndexedDbComparisonReportRepository } from '../src/background/reportRepository'
import { freezeComparisonReport } from '../src/core/buildComparisonReport'
import type { ComparisonReport } from '../src/core/evidenceTypes'

let databaseCounter = 0

function repository(retentionLimit = 100) {
  return new IndexedDbComparisonReportRepository({
    indexedDB: new IDBFactory(),
    databaseName: `pinkyup-test-${++databaseCounter}`,
    retentionLimit,
  })
}

function report(
  id: string,
  requestId: string,
  createdAt: string,
): ReturnType<typeof freezeComparisonReport> {
  const value: ComparisonReport = {
    id,
    schemaVersion: 1,
    requestId,
    createdAt,
    sourceProductSnapshotId: `${id}-source`,
    productSnapshots: [],
    sameBrandCandidates: [],
    crossBrandCandidates: [],
    matching: {
      queries: [],
      matchingModes: ['same-brand-twin'],
      sameBrandNoTwinFound: true,
      crossBrandNoTwinFound: true,
    },
    discoveryStatus: 'no-twin-found',
    missingInformation: ['No candidate products were returned for comparison.'],
    limitations: [],
    evidenceRecords: [],
    conflicts: [],
  }
  return freezeComparisonReport(value)
}

describe('IndexedDB report repository', () => {
  it('stores immutable reports and retrieves them by stable ID and request ID', async () => {
    const reports = repository()
    const expected = report('report-1', 'request-1', '2026-02-01T12:00:00.000Z')
    await reports.save(expected)

    const byId = await reports.getById(expected.id)
    const byRequest = await reports.getByRequestId(expected.requestId)
    expect(byId?.id).toBe(expected.id)
    expect(byRequest?.id).toBe(expected.id)
    expect(Object.isFrozen(byId)).toBe(true)
    expect((await reports.list()).map(({ id }) => id)).toEqual(['report-1'])
  })

  it('prevents duplicate reports for a request without overwriting the first snapshot', async () => {
    const reports = repository()
    const first = report('report-first', 'same-request', '2026-02-01T12:00:00.000Z')
    const later = report('report-later', 'same-request', '2026-02-02T12:00:00.000Z')
    await reports.save(first)
    const duplicate = await reports.save(later)

    expect(duplicate.id).toBe('report-first')
    expect(await reports.getById('report-later')).toBeUndefined()
    expect(await reports.list()).toHaveLength(1)
  })

  it('retains the newest reports up to the configured limit', async () => {
    const reports = repository(2)
    await reports.save(report('old', 'request-old', '2026-02-01T10:00:00.000Z'))
    await reports.save(report('middle', 'request-middle', '2026-02-01T11:00:00.000Z'))
    await reports.save(report('new', 'request-new', '2026-02-01T12:00:00.000Z'))

    expect((await reports.list()).map(({ id }) => id)).toEqual(['new', 'middle'])
    expect(await reports.getById('old')).toBeUndefined()
  })

  it('supports user deletion of one report and complete history', async () => {
    const reports = repository()
    await reports.save(report('one', 'request-one', '2026-02-01T10:00:00.000Z'))
    await reports.save(report('two', 'request-two', '2026-02-01T11:00:00.000Z'))

    expect(await reports.deleteById('one')).toBe(true)
    expect(await reports.deleteById('missing')).toBe(false)
    expect((await reports.list()).map(({ id }) => id)).toEqual(['two'])
    await reports.deleteAll()
    expect(await reports.list()).toEqual([])
  })

  it('surfaces IndexedDB unavailability instead of returning a success-shaped fallback', async () => {
    const reports = new IndexedDbComparisonReportRepository({
      indexedDB: undefined,
      databaseName: `pinkyup-unavailable-${++databaseCounter}`,
    })
    await expect(reports.list()).rejects.toThrow('IndexedDB is unavailable')
  })
})

