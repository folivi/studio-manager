import { InvoiceLineRepository } from './repository';
import type { InvoiceLine } from './types';
import { NotFoundError } from '../../shared/errors';

/**
 * Invoice lines are managed exclusively by `invoices.createForPlan(...)`.
 * This service exposes a minimal read API (used by `/invoices/:id/lines`).
 * No create/update/delete here — lines are immutable in MVP.
 */
export class InvoiceLineService {
  constructor(
    private readonly repository: InvoiceLineRepository = new InvoiceLineRepository(),
  ) {}

  async findById(id: string): Promise<InvoiceLine> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('InvoiceLine');
    return item;
  }

  async findByInvoice(invoiceId: string): Promise<InvoiceLine[]> {
    return this.repository.findByInvoice(invoiceId);
  }
}
