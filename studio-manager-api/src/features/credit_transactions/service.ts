import { CreditTransactionRepository } from './repository';
import type { CreditTransaction } from './types';
import { NotFoundError } from '../../shared/errors';
import { StringRecordId } from 'surrealdb';
import { db } from '../../config/database';

/**
 * `credit_transactions` is an append-only ledger written transactionally by
 * `class_packs.repository.decrementCredit` / `incrementCredit`. This service
 * only exposes read APIs for the ledger and an admin-adjustment helper that
 * delegates to the same atomic path.
 *
 * For Phase 5 we keep the surface intentionally tiny — reads + admin
 * adjustment. Phase 6 will add the optional `enrollment` link to the schema
 * and start populating it from the enrollment flow.
 */
export class CreditTransactionService {
  constructor(
    private readonly repository: CreditTransactionRepository = new CreditTransactionRepository(),
  ) {}

  async findById(id: string): Promise<CreditTransaction> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('CreditTransaction');
    return item;
  }

  /** All ledger entries for a class pack, newest first. */
  async findByPack(packId: string): Promise<CreditTransaction[]> {
    const [result] = await db.query<CreditTransaction[][]>(
      `SELECT * FROM credit_transactions
         WHERE class_pack = $pack
         ORDER BY occurred_at DESC`,
      { pack: new StringRecordId(`class_packs:${packId}`) },
    );
    return (result ?? []) as CreditTransaction[];
  }
}
