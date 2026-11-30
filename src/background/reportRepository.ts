import { freezeComparisonReport } from '../core/buildComparisonReport'
import type {
  ComparisonReport,
  DeepReadonly,
  ReportHistoryEntry,
} from '../core/evidenceTypes'

export const reportRetentionLimit = 100
const databaseVersion = 1
const reportStoreName = 'reports'

export interface ComparisonReportRepository {
  save(report: DeepReadonly<ComparisonReport>): Promise<DeepReadonly<ComparisonReport>>
  getById(id: string): Promise<DeepReadonly<ComparisonReport> | undefined>
  getByRequestId(requestId: string): Promise<DeepReadonly<ComparisonReport> | undefined>
  list(limit?: number): Promise<ReportHistoryEntry[]>
  deleteById(id: string): Promise<boolean>
  deleteAll(): Promise<void>
}

export interface IndexedDbReportRepositoryOptions {
  indexedDB?: IDBFactory
  databaseName?: string
  retentionLimit?: number
}

export class IndexedDbComparisonReportRepository
implements ComparisonReportRepository {
  private readonly factory: IDBFactory | undefined
  private readonly databaseName: string
  private readonly retentionLimit: number
  private databasePromise?: Promise<IDBDatabase>

  constructor(options: IndexedDbReportRepositoryOptions = {}) {
    this.factory = options.indexedDB || globalThis.indexedDB
    this.databaseName = options.databaseName || 'pinkyup-comparison-reports'
    this.retentionLimit = Math.max(1, options.retentionLimit || reportRetentionLimit)
  }

  async save(
    report: DeepReadonly<ComparisonReport>,
  ): Promise<DeepReadonly<ComparisonReport>> {
    const database = await this.openDatabase()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(reportStoreName, 'readwrite')
      const store = transaction.objectStore(reportStoreName)
      let savedReport: ComparisonReport | undefined
      const existingRequest = store.index('requestId').get(report.requestId)

      existingRequest.onsuccess = () => {
        if (existingRequest.result) {
          savedReport = existingRequest.result as ComparisonReport
          return
        }
        const addRequest = store.add(report)
        addRequest.onsuccess = () => {
          savedReport = report as ComparisonReport
          pruneReports(store, this.retentionLimit)
        }
      }

      transaction.oncomplete = () => {
        if (!savedReport) {
          reject(new Error('Report storage completed without returning a report.'))
          return
        }
        resolve(freezeComparisonReport(savedReport))
      }
      transaction.onerror = () => reject(
        transaction.error || new Error('Could not save the comparison report.'),
      )
      transaction.onabort = () => reject(
        transaction.error || new Error('Comparison report storage was aborted.'),
      )
    })
  }

  async getById(id: string): Promise<DeepReadonly<ComparisonReport> | undefined> {
    const database = await this.openDatabase()
    const report = await readReport(
      database,
      (store) => store.get(id),
    )
    return report ? freezeComparisonReport(report) : undefined
  }

  async getByRequestId(
    requestId: string,
  ): Promise<DeepReadonly<ComparisonReport> | undefined> {
    const database = await this.openDatabase()
    const report = await readReport(
      database,
      (store) => store.index('requestId').get(requestId),
    )
    return report ? freezeComparisonReport(report) : undefined
  }

  async list(
    limit = reportRetentionLimit,
  ): Promise<ReportHistoryEntry[]> {
    const database = await this.openDatabase()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(reportStoreName, 'readonly')
      const store = transaction.objectStore(reportStoreName)
      const reports: ReportHistoryEntry[] = []
      const maximum = Math.max(0, Math.floor(limit))
      const cursorRequest = store.index('createdAt').openCursor(null, 'prev')
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor || reports.length >= maximum) return
        reports.push(toHistoryEntry(cursor.value as ComparisonReport))
        cursor.continue()
      }
      transaction.oncomplete = () => resolve(reports)
      transaction.onerror = () => reject(
        transaction.error || new Error('Could not list comparison reports.'),
      )
      transaction.onabort = () => reject(
        transaction.error || new Error('Comparison report listing was aborted.'),
      )
    })
  }

  async deleteById(id: string): Promise<boolean> {
    const database = await this.openDatabase()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(reportStoreName, 'readwrite')
      const store = transaction.objectStore(reportStoreName)
      const request = store.getKey(id)
      let exists = false
      request.onsuccess = () => {
        exists = request.result !== undefined
        if (exists) store.delete(id)
      }
      transaction.oncomplete = () => resolve(exists)
      transaction.onerror = () => reject(
        transaction.error || new Error('Could not delete the comparison report.'),
      )
      transaction.onabort = () => reject(
        transaction.error || new Error('Comparison report deletion was aborted.'),
      )
    })
  }

  async deleteAll(): Promise<void> {
    const database = await this.openDatabase()
    await runWriteTransaction(database, (store) => store.clear())
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise
    if (!this.factory) {
      return Promise.reject(new Error('IndexedDB is unavailable in this extension context.'))
    }

    this.databasePromise = new Promise((resolve, reject) => {
      const request = this.factory!.open(this.databaseName, databaseVersion)
      request.onupgradeneeded = () => {
        const database = request.result
        const store = database.createObjectStore(reportStoreName, { keyPath: 'id' })
        store.createIndex('requestId', 'requestId', { unique: true })
        store.createIndex('createdAt', 'createdAt', { unique: false })
      }
      request.onsuccess = () => {
        const database = request.result
        database.onversionchange = () => database.close()
        resolve(database)
      }
      request.onerror = () => {
        this.databasePromise = undefined
        reject(request.error || new Error('Could not open comparison report storage.'))
      }
      request.onblocked = () => {
        this.databasePromise = undefined
        reject(new Error('Comparison report storage upgrade is blocked by another tab.'))
      }
    })
    return this.databasePromise
  }
}

function toHistoryEntry(report: ComparisonReport): ReportHistoryEntry {
  const source = report.productSnapshots.find(
    ({ id }) => id === report.sourceProductSnapshotId,
  )
  return {
    id: report.id,
    requestId: report.requestId,
    createdAt: report.createdAt,
    sourceProductTitle: source?.rawProduct.title,
    sourceProductIdentifier: report.matching.sourceProductIdentifier,
    discoveryStatus: report.discoveryStatus,
    sameBrandCandidateCount: report.sameBrandCandidates.length,
    crossBrandCandidateCount: report.crossBrandCandidates.length,
  }
}

function readReport(
  database: IDBDatabase,
  getRequest: (store: IDBObjectStore) => IDBRequest,
): Promise<ComparisonReport | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(reportStoreName, 'readonly')
    const request = getRequest(transaction.objectStore(reportStoreName))
    let report: ComparisonReport | undefined
    request.onsuccess = () => {
      report = request.result as ComparisonReport | undefined
    }
    transaction.oncomplete = () => resolve(report)
    transaction.onerror = () => reject(
      transaction.error || new Error('Could not retrieve the comparison report.'),
    )
    transaction.onabort = () => reject(
      transaction.error || new Error('Comparison report retrieval was aborted.'),
    )
  })
}

function runWriteTransaction(
  database: IDBDatabase,
  operation: (store: IDBObjectStore) => IDBRequest,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(reportStoreName, 'readwrite')
    operation(transaction.objectStore(reportStoreName))
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(
      transaction.error || new Error('Could not update comparison report storage.'),
    )
    transaction.onabort = () => reject(
      transaction.error || new Error('Comparison report storage update was aborted.'),
    )
  })
}

function pruneReports(store: IDBObjectStore, retentionLimit: number): void {
  const countRequest = store.count()
  countRequest.onsuccess = () => {
    let excess = countRequest.result - retentionLimit
    if (excess <= 0) return
    const cursorRequest = store.index('createdAt').openCursor()
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result
      if (!cursor || excess <= 0) return
      cursor.delete()
      excess -= 1
      cursor.continue()
    }
  }
}
