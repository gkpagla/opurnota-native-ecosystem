// Preview-only entry: renders the real admin pages with an in-page router.
import { createRoot } from 'react-dom/client';
import { AdminSessionProvider } from '@/src/lib/admin-session';
import AdminLayout from '@/app/(admin)/layout';
import Dashboard from '@/app/(admin)/page';
import Users from '@/app/(admin)/users/page';
import UserDetail from '@/app/(admin)/users/[id]/page';
import Rates from '@/app/(admin)/rates/page';
import Notices from '@/app/(admin)/notices/page';
import Flags from '@/app/(admin)/flags/page';
import Maintenance from '@/app/(admin)/maintenance/page';
import Audit from '@/app/(admin)/audit/page';
import Staff from '@/app/(admin)/staff/page';
import Login from '@/app/login/page';
import { ParamsContext, usePath } from './router';

const pages: Record<string, () => JSX.Element> = {
  '/': Dashboard, '/users': Users, '/rates': Rates, '/notices': Notices, '/flags': Flags,
  '/maintenance': Maintenance, '/audit': Audit, '/staff': Staff,
};

function App() {
  const path = usePath();
  if (path === '/login') return <Login />;
  const m = /^\/users\/([^/]+)$/.exec(path);
  if (m) return <ParamsContext.Provider value={{ id: decodeURIComponent(m[1]) }}><AdminLayout><UserDetail key={m[1]} /></AdminLayout></ParamsContext.Provider>;
  const Page = pages[path] ?? Dashboard;
  return <AdminLayout><Page key={path} /></AdminLayout>;
}

createRoot(document.getElementById('root')!).render(<AdminSessionProvider><App /></AdminSessionProvider>);
