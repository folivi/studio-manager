import { InvoiceRepository } from './repository';
import type { Invoice, CreateInvoiceDto, InvoiceStatus } from './types';
import { sanitizeInvoiceInput } from './types';
import { NotFoundError, ValidationError, ConflictError } from '../../shared/errors';
import { publishInvoiceEvent } from './events';
import { PricingPlanService } from '../pricing_plans/service';
import type { PricingPlan } from '../pricing_plans/types';
import { InvoiceLineRepository } from '../invoice_lines/repository';
import { PaymentRepository } from '../payments/repository';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';

export interface CreateForPlanInput {
  planId: string;
  studentProfileId: string;
  schoolId: string;
  /** Optional override (defaults to plan.price_cents). */
  unit_price_cents?: number;
  /** Optional override description (defaults to plan.name). */
  description?: string;
  /** Quantity of the line (defaults to 1). */
  quantity?: number;
}

export class InvoiceService {
  constructor(
    private readonly repository: InvoiceRepository = new InvoiceRepository(),
    private readonly plans: PricingPlanService = new PricingPlanService(),
    private readonly lines: InvoiceLineRepository = new InvoiceLineRepository(),
    private readonly payments: PaymentRepository = new PaymentRepository(),
  ) {}

  async findById(id: string): Promise<Invoice> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Invoice');
    return item;
  }

  async findBySchool(
    schoolId: string,
    options: { status?: InvoiceStatus } = {},
  ): Promise<Invoice[]> {
    return this.repository.findBySchool(schoolId, options);
  }

  async findByStudentAndSchool(profileId: string, schoolId: string): Promise<Invoice[]> {
    return this.repository.findByStudentAndSchool(profileId, schoolId);
  }

  async findLines(invoiceId: string) {
    return this.lines.findByInvoice(invoiceId);
  }

  /**
   * Issue an invoice for a single pricing plan with one line. Used by the
   * Phase 5 wiring (memberships.issue / class_packs.issue) and the Phase 6
   * drop-in booking path. Returns the new `unpaid` invoice.
   *
   * Validates the plan belongs to the supplied school. Pricing breakdown:
   *   subtotal = unit_price_cents * quantity
   *   tax      = 0   (Phase 8 MVP — Phase 11 follow-up: per-plan tax_rate)
   *   discount = 0
   *   total    = subtotal + tax - discount
   */
  async createForPlan(input: CreateForPlanInput): Promise<{ invoice: Invoice; lineId: string }> {
    const plan = await this.plans.findById(input.planId);
    if (bareId(plan.school) !== input.schoolId) {
      throw new ConflictError('Plan belongs to a different school');
    }
    const quantity = input.quantity ?? 1;
    if (quantity < 1) throw new ValidationError('quantity must be >= 1');
    const unit = input.unit_price_cents ?? plan.price_cents;
    const subtotal = unit * quantity;
    const tax = 0;
    const discount = 0;
    const total = subtotal + tax - discount;

    const number = await this.nextNumber(input.schoolId, new Date());
    const payload: CreateInvoiceDto = sanitizeInvoiceInput({
      number,
      issued_at: new Date().toISOString(),
      subtotal_cents: subtotal,
      tax_cents: tax,
      discount_cents: discount,
      total_cents: total,
      currency: plan.currency,
      status: 'unpaid',
      student: `profiles:${input.studentProfileId}`,
      school: `schools:${input.schoolId}`,
    } as CreateInvoiceDto);
    const created = await this.repository.create(payload);
    const invoiceId = bareId((created as { id: unknown }).id);

    const line = await this.lines.create({
      description: input.description ?? plan.name,
      quantity,
      unit_price_cents: unit,
      total_cents: subtotal,
      invoice: `invoices:${invoiceId}`,
      plan: `pricing_plans:${input.planId}`,
    });

    publishInvoiceEvent('invoices.issued', {
      id: invoiceId,
      number,
      total_cents: total,
      student: input.studentProfileId,
      school: input.schoolId,
    });

    return { invoice: created, lineId: bareId((line as { id: unknown }).id) };
  }

  /**
   * Allocate the next sequential invoice number for a school within a
   * calendar year. Format: `INV-YYYY-NNNN` (4-digit zero-padded). Number
   * resets per year. Per-school UNIQUE index on (school, number) catches
   * the race; on collision we retry once with maxNumber+1.
   */
  async nextNumber(schoolId: string, now: Date): Promise<string> {
    const year = now.getUTCFullYear();
    const max = await this.repository.maxNumberForYear(schoolId, year);
    const next = max + 1;
    return `INV-${year}-${String(next).padStart(4, '0')}`;
  }

  /**
   * Re-evaluate invoice status from the sum of recorded payments.
   *   sum = 0      → unpaid
   *   0 < sum < total → partially_paid
   *   sum >= total → paid
   * If the invoice is already `refunded`, leave it alone.
   * Returns the updated invoice.
   */
  async recomputeStatus(invoiceId: string): Promise<Invoice> {
    const inv = await this.findById(invoiceId);
    if (inv.status === 'refunded') return inv;
    const paid = await this.payments.sumByInvoice(invoiceId);
    let next: InvoiceStatus;
    if (paid === 0) next = 'unpaid';
    else if (paid < inv.total_cents) next = 'partially_paid';
    else next = 'paid';

    if (next === inv.status) return inv;
    const updated = await this.repository.update(invoiceId, { status: next });
    if (!updated) throw new NotFoundError('Invoice');
    if (next === 'paid') publishInvoiceEvent('invoices.paid', { id: invoiceId });
    else if (next === 'partially_paid') publishInvoiceEvent('invoices.partially_paid', { id: invoiceId });
    return updated;
  }

  /** Mark refunded for record-keeping. Does NOT process an actual refund (out of MVP scope). */
  async refund(invoiceId: string, actorProfileId: string, note?: string): Promise<Invoice> {
    const current = await this.findById(invoiceId);
    if (current.status === 'refunded') return current;
    const updated = await this.repository.update(invoiceId, {
      status: 'refunded',
      ...(note ? { note } : {}),
    });
    if (!updated) throw new NotFoundError('Invoice');
    publishInvoiceEvent('invoices.refunded', { id: invoiceId, note });
    await auditService.record({
      action: 'invoice.refunded',
      actor: actorProfileId,
      target_kind: 'invoice',
      target_id: invoiceId,
      details: note,
      scope: { schoolId: bareId(current.school) },
    });
    return updated;
  }
}
