import { prisma } from '../../../lib/prisma';
import { toNumber } from '../../../utils/number.utils';

/**
 * Overdue invoices for the "Follow up" step of the OVERDUE_INVOICES insight: this carrier's own unpaid invoices past
 * their due date, with when the last payment reminder went out. Read only. The reminder itself is the existing
 * POST /carrier/loads/:id/invoice/remind (owner or accounts, one a day, audit row, bell to the shipper).
 * Only this carrier's invoices; nothing about other carriers, quotes or budgets.
 */
export async function overdueInvoices(carrierId: string) {
  const rows = await prisma.invoice.findMany({
    where: { carrierId, status: { in: ['RECEIVED', 'APPROVED'] }, dueDate: { lt: new Date() }, trip: { status: 'INVOICED' } },
    orderBy: { dueDate: 'asc' },
    take: 20,
    select: {
      number: true,
      total: true,
      dueDate: true,
      trip: { select: { id: true, number: true, shipper: { select: { name: true } } } },
    },
  });
  const reminders = await prisma.auditLog.findMany({
    where: { action: 'PAYMENT_REMINDER', tripId: { in: rows.map((r) => r.trip.id) } },
    orderBy: { createdAt: 'desc' },
    select: { tripId: true, createdAt: true },
  });
  const last = new Map<string, Date>();
  for (const r of reminders) if (r.tripId && !last.has(r.tripId)) last.set(r.tripId, r.createdAt);
  return rows.map((r) => ({
    tripId: r.trip.id,
    shipment: r.trip.number,
    shipper: r.trip.shipper.name,
    invoice: r.number,
    total: toNumber(r.total) ?? 0,
    dueDate: r.dueDate.toISOString(),
    remindedAt: last.get(r.trip.id)?.toISOString() ?? null,
  }));
}
