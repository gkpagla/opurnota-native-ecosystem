'use client';

import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, Row } from '@/src/components/AccountParts';
import { loadOverview, periodRange, rpc, type Check, type Overview } from '@/src/lib/account';
import { taka } from '@/src/lib/format';
import { Badge, Notice } from '@/src/ui/primitives';

export default function Page() {
  return <RequirePermission permission="finance.read"><Owed /></RequirePermission>;
}

function Owed() {
  const [d, setD] = useState<Overview | null>(null);
  const [chk, setChk] = useState<Check | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const r = periodRange('month');
    void loadOverview(r.from, r.to).then((x) => (x.ok ? setD(x.data) : setError(x.message)));
    void rpc<Check>('admin_account_check').then((x) => x.ok && setChk(x.data));
  }, []);
  const o = d?.owed; const p = o?.pending_withdrawals;
  const v = (n: number | undefined) => (n === undefined ? '…' : taka(n));
  return (
    <AppPage title="Money owed" back="/account">
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero tone="amber" label="Total we owe (not profit)" value={v(o?.total)}>
        <p className="text-xs opacity-80">Keep this much available to pay everyone.</p>
      </Hero>
      <Group>
        <Row title="Listener wallets" value={v(o?.listener_wallets)} />
        <Row title="Pending withdrawals (web)" sub={p ? `${p.web_count} requests` : undefined} value={v(p?.web_paisa)} />
        <Row title="Pending withdrawals (app)" sub={p ? `${p.app_count} requests` : undefined} value={v(p?.app_paisa)} />
        <Row title="Guest wallets held" sub="Prepaid, refundable" value={v(o?.guest_wallets)} />
        <Row title="Other wallets" value={v(o?.other_wallets)} />
        <Row title="Reward balance held" value={v(o?.reward_held)} />
        <Row title="Listener dues (owed to us, subtracted)" value={o ? `− ${taka(o.dues_open)}` : '…'} valueTone="danger" />
      </Group>
      <Group title="Ledger check (all time)">
        <Row title="Wallets total" value={v(chk?.wallets_paisa)} />
        <Row title="Ledger total (without platform records)" value={v(chk?.ledger_paisa)} />
        <Row title="Difference" sub={chk ? `${chk.users_off} users differ` : undefined} value={v(chk?.difference_paisa)}
          trailing={chk && <Badge tone={chk.ok ? 'ok' : 'danger'}>{chk.ok ? 'Matches' : 'Does not match'}</Badge>} />
      </Group>
      <a href="/app-payouts" className="rounded-2xl bg-primary px-4 py-3 text-center text-sm font-bold text-on-primary">Go to Withdrawals</a>
    </AppPage>
  );
}
