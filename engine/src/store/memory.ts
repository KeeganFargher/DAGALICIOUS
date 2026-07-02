import { quoteRecordSchema, type QuoteRecord, type QuoteStore } from './store.js';

// Rows are held serialized and re-parsed through Zod on every read: the exact trust boundary
// a database adapter will have, exercised from day one so "parse what persistence returns"
// is a tested behavior rather than an aspiration.
export class MemoryQuoteStore implements QuoteStore {
  private readonly rows = new Map<string, string>();

  create(record: QuoteRecord): Promise<void> {
    if (this.rows.has(record.id)) {
      return Promise.reject(new Error(`quote ${record.id} already exists`));
    }
    this.rows.set(record.id, JSON.stringify(quoteRecordSchema.parse(record)));
    return Promise.resolve();
  }

  get(id: string): Promise<QuoteRecord | undefined> {
    const row = this.rows.get(id);
    if (row === undefined) {
      return Promise.resolve(undefined);
    }
    return Promise.resolve(quoteRecordSchema.parse(JSON.parse(row)));
  }

  put(record: QuoteRecord): Promise<void> {
    if (!this.rows.has(record.id)) {
      return Promise.reject(new Error(`quote ${record.id} does not exist — create it first`));
    }
    this.rows.set(record.id, JSON.stringify(quoteRecordSchema.parse(record)));
    return Promise.resolve();
  }
}
