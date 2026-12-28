export const VISIT_STATUSES = [
  'REQUESTED',
  'UNDER_REVIEW',
  'ADDITIONAL_INFORMATION_REQUIRED',
  'QUOTATION_SENT',
  'QUOTATION_ACCEPTED',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;

export type VisitStatus = (typeof VISIT_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<VisitStatus, VisitStatus[]> = {
  REQUESTED: [
    'UNDER_REVIEW',
    'ADDITIONAL_INFORMATION_REQUIRED',
    'QUOTATION_SENT',
    'REJECTED',
    'CANCELLED',
    'EXPIRED',
  ],
  UNDER_REVIEW: [
    'ADDITIONAL_INFORMATION_REQUIRED',
    'QUOTATION_SENT',
    'REJECTED',
    'CANCELLED',
  ],
  ADDITIONAL_INFORMATION_REQUIRED: [
    'UNDER_REVIEW',
    'QUOTATION_SENT',
    'REJECTED',
    'CANCELLED',
    'EXPIRED',
  ],
  QUOTATION_SENT: [
    'QUOTATION_SENT', // quotation revision
    'QUOTATION_ACCEPTED',
    'REJECTED',
    'CANCELLED',
    'EXPIRED',
  ],
  QUOTATION_ACCEPTED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export function canTransitionStatus(from: VisitStatus, to: VisitStatus): boolean {
  const allowed = ALLOWED_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function assertValidTransition(from: VisitStatus, to: VisitStatus): void {
  if (!canTransitionStatus(from, to)) {
    throw new Error(`Invalid status transition from ${from} to ${to}`);
  }
}
