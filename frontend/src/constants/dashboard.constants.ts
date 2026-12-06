/** Copy and link for each first-time setup step on Home. */
export const SETUP_TEXT: Record<string, { text: string; href: string; cta: string }> = {
  addresses: {
    text: 'Pickup and drop points, with a contact for each.',
    href: '/masters?tab=addresses',
    cta: 'Add addresses',
  },
  lanes: {
    text: 'City pairs you ship on, with truck type and the carriers you trust on each.',
    href: '/masters?tab=lanes',
    cta: 'Add lanes',
  },
  carriers: {
    text: 'Quote requests go only to carriers you approve per lane.',
    href: '/masters?tab=lanes',
    cta: 'Approve carriers',
  },
  limits: { text: 'Who approves awards and payments, and up to what amount.', href: '/policies', cta: 'Check limits' },
  booking: { text: 'Book your first truck. The shipment shows up here.', href: '/shipments/new', cta: 'Book now' },
};
