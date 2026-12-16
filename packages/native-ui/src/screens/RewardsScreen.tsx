import { useCallback, useEffect, useState } from 'react';
import { useSignedIn } from '../auth';
import { taka } from '../format';
import { Banner, Button, Card, Field, H2, P, Row, Screen } from '../ui';
import { ReferralClaimCard } from '../v3-screens';
import { useV3, v3ErrorText } from '../v3';

type Task = { task_id: string; title_bn: string; instructions_bn: string; proof_kind: string; requires_usage_consent: boolean; my_status: string | null; my_rejection_reason: string | null };
type Sum = { held: number; kyc: number; released: number };

const statusText: Record<string, string> = {
  started: 'শুরু করেছেন', submitted: 'যাচাইয়ের অপেক্ষায়', approved: 'অনুমোদিত', rejected: 'বাতিল', appealed: 'আপিল করা হয়েছে',
};

/** "রিওয়ার্ড ও টাস্ক": reward balance, tasks and referral. Guests only see the referral code box. */
export function RewardsScreen() {
  const { supabase, profile } = useSignedIn();
  const { flag } = useV3();
  const centre = flag('opportunity.centre_enabled');
  const cash = flag('opportunity.cash_rewards_enabled') || flag('opportunity.referral_rewards_enabled');
  const referral = flag('opportunity.referral_rewards_enabled');
  const isListener = profile.role === 'b';
  const [sum, setSum] = useState<Sum | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [proof, setProof] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isListener) return;
    if (centre && cash) {
      const { data } = await supabase.rpc('v3_my_rewards');
      const r = (Array.isArray(data) ? data[0] : null) as { held_paisa?: number; awaiting_kyc_paisa?: number; released_paisa?: number } | null;
      if (r) setSum({ held: Number(r.held_paisa ?? 0), kyc: Number(r.awaiting_kyc_paisa ?? 0), released: Number(r.released_paisa ?? 0) });
    }
    if (referral) { const { data } = await supabase.rpc('v3_my_referral_code'); if (typeof data === 'string') setCode(data); }
    if (centre) { const { data } = await supabase.rpc('v3_opportunity_tasks'); setTasks((data as Task[] | null) ?? []); }
  }, [supabase, isListener, centre, cash, referral]);
  useEffect(() => { void load(); }, [load]);

  const act = async (id: string, fn: () => PromiseLike<{ error: { message?: string } | null }>) => {
    setBusy(id); setMsg('');
    const { error } = await fn();
    setBusy(null);
    if (error) setMsg(v3ErrorText(error)); else await load();
  };

  if (!isListener) {
    return (
      <Screen title="রিওয়ার্ড ও রেফারেল">
        {referral ? <ReferralClaimCard /> : <Card><P soft>এই সুবিধা এখন চালু নেই।</P></Card>}
      </Screen>
    );
  }
  return (
    <Screen title="রিওয়ার্ড ও টাস্ক">
      {msg ? <Banner text={msg} /> : null}
      {sum ? (
        <Card>
          <H2>পুরস্কার ব্যালেন্স</H2>
          <P soft small>অপেক্ষার সময় ও যাচাই শেষে একবারে মূল ওয়ালেটে যাবে।</P>
          <Row left="অপেক্ষায়" right={taka(sum.held)} />
          {sum.kyc > 0 && <Row left="KYC যাচাইয়ের অপেক্ষায়" right={taka(sum.kyc)} />}
          <Row left="ওয়ালেটে পাঠানো হয়েছে" right={taka(sum.released)} />
        </Card>
      ) : null}
      {code ? <Card><H2>আমার রেফারেল কোড</H2><P soft small>গেস্টকে এই কোড দিন।</P><Row left="কোড" right={code} /></Card> : null}
      {centre ? (
        <Card>
          <H2>টাস্ক</H2>
          {tasks.length === 0 ? <P soft>এখন কোনো টাস্ক নেই।</P> : tasks.map((t) => (
            <Card key={t.task_id}>
              <P bold>{t.title_bn}</P>
              <P soft small>{t.instructions_bn}</P>
              {t.my_status ? <P small>অবস্থা: {statusText[t.my_status] ?? t.my_status}</P> : null}
              {t.my_rejection_reason ? <Banner text={t.my_rejection_reason} /> : null}
              {!t.my_status ? <Button label="শুরু করুন" busy={busy === t.task_id} onPress={() => void act(t.task_id, () => supabase.rpc('v3_start_task', { p_task_id: t.task_id }))} /> : null}
              {t.my_status === 'started' || t.my_status === 'rejected' ? (
                <>
                  <Field label="প্রমাণ (লিংক বা বিবরণ)" value={proof[t.task_id] ?? ''} onChangeText={(v) => setProof((p) => ({ ...p, [t.task_id]: v }))} />
                  <Button label="জমা দিন" disabled={!(proof[t.task_id] ?? '').trim()} busy={busy === t.task_id}
                    onPress={() => void act(t.task_id, () => supabase.rpc('v3_submit_task', { p_task_id: t.task_id, p_proof: (proof[t.task_id] ?? '').trim(), p_usage_consent: true }))} />
                </>
              ) : null}
            </Card>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
