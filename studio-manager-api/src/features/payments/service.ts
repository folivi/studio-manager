import { PaymentRepository } from './repository';
import type { Payment, CreatePaymentDto, PaymentMethod } from './types';
import { sanitizePaymentInput } from './types';
import { NotFoundError, ValidationError, ConflictError } from '../../shared/errors';
import { publishPaymentEvent } from './events';
import { InvoiceService } from '../invoices/service';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';

export interface RecordPaymentInput {
  amountCents: number;
  currency: string;
  method: PaymentMethod;
  receivedAt?: string;
  note?: string;
  invoiceId?: string;
  schoolId: string;
  recordedByProfileId: string;
}

export class PaymentService {
  constructor(
    private readonly repository: PaymentRepository = new PaymentRepository(),
    private readonly invoices: InvoiceService = new InvoiceService(),
  ) {}

  async findById(id: string): Promise<Payment> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Payment');
    return item;
  }

  async findBySchool(
    schoolId: string,
    options: { from?: Date; to?: Date } = {},
  ): Promise<Payment[]> {
    return this.repository.findBySchool(schoolId, options);
  }

  async findByInvoice(invoiceId: string): Promise<Payment[]> {
    return this.repository.findByInvoice(invoiceId);
  }

  /**
   * Record a payment. If `invoiceId` is supplied, validates the invoice
   * belongs to the same school and currency, then triggers
   * `invoices.recomputeStatus(invoiceId)` so the invoice flips to
   * `partially_paid` / `paid` based on the new sum of recorded payments.
   * Audit-logs the action with the recorder's profile id.
   */
  async record(input: RecordPaymentInput): Promise<Payment> {
    if (input.amountCents < 1) throw new ValidationError('amount_cents must be > 0');
    const currency = input.currency.toUpperCase();

    if (input.invoiceId) {
      const inv = await this.invoices.findById(input.invoiceId);
      if (bareId(inv.school) !== input.schoolId) {
        throw new ConflictError('Invoice belongs to a different school');
      }
      if (inv.currency.toUpperCase() !== currency) {
        throw new ValidationError(
          `Currency mismatch: payment ${currency} vs invoice ${inv.currency}`,
        );
      }
      if (inv.status === 'refunded') {
        throw new ConflictError('Cannot record a payment against a refunded invoice');
      }
    }

    const payload: CreatePaymentDto = sanitizePaymentInput({
      amount_cents: input.amountCents,
      currency,
      method: input.method,
      status: 'recorded',
      received_at: input.receivedAt ?? new Date().toISOString(),
      note: input.note,
      invoice: input.invoiceId ? `invoices:${input.invoiceId}` : undefined,
      recorded_by: `profiles:${input.recordedByProfileId}`,
      school: `schools:${input.schoolId}`,
    } as CreatePaymentDto);
    const created = await this.repository.create(payload);
    const id = bareId((created as { id: unknown }).id);

    if (input.invoiceId) {
      await this.invoices.recomputeStatus(input.invoiceId);
    }

    publishPaymentEvent('payments.recorded', {
      id,
      amount_cents: input.amountCents,
      method: input.method,
      invoice: input.invoiceId,
      school: input.schoolId,
    });

    await auditService.record({
      action: 'payment.recorded',
      actor: input.recordedByProfileId,
      target_kind: 'payment',
      target_id: id,
      details: JSON.stringify({
        amount_cents: input.amountCents,
        method: input.method,
        invoice_id: input.invoiceId,
      }),
      scope: { schoolId: input.schoolId },
    });

    return created;
  }

  /**
   * Mark an invoice as refunded for record-keeping. Delegates to
   * `invoices.refund` which sets `status='refunded'`, emits the event, and
   * audit-logs. Does NOT process an actual money movement (out of MVP scope).
   */
  async refundInvoice(invoiceId: string, actorProfileId: string, note?: string) {
    return this.invoices.refund(invoiceId, actorProfileId, note);
  }
}
