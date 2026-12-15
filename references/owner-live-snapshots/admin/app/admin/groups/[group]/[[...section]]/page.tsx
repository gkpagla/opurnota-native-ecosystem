import { notFound } from 'next/navigation';
import AdminPage from '../../../page';

export default async function GroupPage({ params }: { params: Promise<{ group: string; section?: string[] }> }) {
  const { group, section = [] } = await params;
  if (!['a', 'b'].includes(group) || section.length > 1 || (section.length === 1 && !['users', 'ledger'].includes(section[0]))) notFound();
  return <AdminPage />;
}
