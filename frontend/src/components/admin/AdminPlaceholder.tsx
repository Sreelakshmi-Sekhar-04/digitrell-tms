import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { ADMIN_NAV } from '@/constants/admin.constants';

/** A console page that is planned but not built yet (docs/admin/README.md has the stage plan). */
export function AdminPlaceholder({ href }: { href: string }) {
  const item = ADMIN_NAV.find((n) => n.href === href)!;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={item.label} subtitle={item.blurb} />
      <Card>
        <EmptyState title={`Coming in stage ${item.stage}`}>This page is planned. Nothing here can change a customer's data yet.</EmptyState>
      </Card>
    </div>
  );
}
