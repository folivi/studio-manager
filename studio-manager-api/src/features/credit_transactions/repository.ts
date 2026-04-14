import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { CreditTransaction, CreateCreditTransactionDto } from './types';
import { CREDITTRANSACTION_TABLE } from './types';

/**
 * `credit_transactions` is an append-only ledger. The repository deliberately
 * does NOT expose `update` or `delete` — entries are created transactionally
 * by the class_packs repository's decrement/increment helpers and never
 * mutated thereafter (audit trail).
 */
export class CreditTransactionRepository {
  private readonly table = CREDITTRANSACTION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<CreditTransaction[]> {
    const [result] = await this.db.query<CreditTransaction[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as CreditTransaction[];
  }

  async findById(id: string): Promise<CreditTransaction | null> {
    const [result] = await this.db.query<CreditTransaction[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as CreditTransaction[])[0] ?? null;
  }

  /**
   * Direct insert. Most callers should NOT use this — they should call
   * `class_packs.decrement()` / `.increment()` which insert this row inside
   * a SurrealDB transaction with the pack mutation. Exposed for admin
   * manual-adjustment paths.
   */
  async create(data: CreateCreditTransactionDto): Promise<CreditTransaction> {
    const [result] = await this.db.query<CreditTransaction[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as CreditTransaction[])[0]!;
  }
}
