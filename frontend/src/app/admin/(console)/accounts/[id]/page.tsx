import { AccountDetail } from '@/components/admin/accounts/AccountDetail';

export default function Page({ params }: { params: { id: string } }) {
  return <AccountDetail id={params.id} />;
}
