"""Build reviewable production SQL from the staging dependency order; never connects to a DB."""
from pathlib import Path
import re,json,hashlib
root=Path(__file__).resolve().parents[2]
migrations=sorted((root/'supabase/sandbox/migrations').glob('*.sql'))
v3=sorted((root/'supabase/sandbox/v3').glob('*.sql'))
order=[p for p in migrations if p.name<'20261215']+[p for p in v3 if 'grants' not in p.name]+[p for p in v3 if 'grants' in p.name]+[p for p in migrations if p.name>='20261215']+sorted((root/'supabase/sandbox/push').glob('*.sql'))
assert len(order)==24
booking=(root/'supabase/sandbox/migrations/20261216010000_booking_backend.sql').read_text()
names=set(re.findall(r'create function public\.((?:admin_)?booking_\w+)\(',booking,re.I))
entries=[]
for i,p in enumerate(order,1):
 source=p.read_text(); sql=re.sub(r'^\s*(BEGIN|COMMIT);\s*$','',source,flags=re.M|re.I)
 for name in sorted(names,key=len,reverse=True): sql=re.sub(r'\b'+name+r'\b','native_'+name,sql)
 # Preserve existing live admin web access. Install checked wrappers, not the staging-only grant lock invocation.
 if p.name=='20261217000200_admin_rbac_live_rpcs.sql':
  assert sql.count('select admin_core.lock_live_admin_rpcs();')==1
  sql=sql.replace('select admin_core.lock_live_admin_rpcs();','-- Production: retain original live admin RPC grants.')
 if p.name=='20261217000000_listener_payout.sql':
  sql="INSERT INTO growth.feature_flags(key,enabled,allowed_roles,description,locked_off) VALUES ('payout.native_enabled',false,ARRAY['b','admin'],'Native payout',false);\n"+sql
  start=sql.index('create function payout_private.listener()'); end=sql.index('$$;',start)
  body=sql[start:end]; assert body.count('  return uid;')==1
  sql=sql[:start]+body.replace('  return uid;',"  perform growth.require_flag('payout.native_enabled',uid);\n  return uid;")+sql[end:]
  start=sql.index('create function payout_private.admin_lock('); end=sql.index('$$;',start)
  body=sql[start:end]; assert body.count('begin\n')==1
  sql=sql[:start]+body.replace('begin\n',"begin\n  perform growth.require_flag('payout.native_enabled',p_actor);\n",1)+sql[end:]
 # OFF at transaction boundary; existing public.booking_settings is never changed.
 if i>=5:
  sql+="\nDO $off$ BEGIN IF to_regclass('growth.feature_flags') IS NOT NULL THEN UPDATE growth.feature_flags SET enabled=false WHERE key IN ('calls.scheduled_bookings','chat.paid_messages','payout.native_enabled'); END IF; IF to_regclass('native_push.broadcast_settings') IS NOT NULL THEN UPDATE native_push.broadcast_settings SET enabled=false; END IF; END $off$;\n"
 entries.append(dict(number=i,source=str(p.relative_to(root)),name=f'native_prod_20261216_{i:02d}',sha256=hashlib.sha256(sql.encode()).hexdigest(),sql=sql))
Path('/tmp/opurnota-production-bundle.json').write_text(json.dumps(entries))
manifest=[{k:v for k,v in e.items() if k!='sql'} for e in entries]
(root/'supabase/production/apply-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
# Every table compared against the start of this dry-run, not a stale data snapshot.
prefix="""BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';
CREATE TEMP TABLE pre_auth_users AS SELECT id,md5(to_jsonb(u)::text) AS digest FROM auth.users u;
CREATE TEMP TABLE pre_auth_identities AS SELECT id,md5(to_jsonb(u)::text) AS digest FROM auth.identities u;
"""
suffix="""
DO $guard$ BEGIN
IF EXISTS (SELECT 1 FROM pre_auth_users b LEFT JOIN auth.users u ON u.id=b.id WHERE u.id IS NULL OR md5(to_jsonb(u)::text)<>b.digest)
OR EXISTS (SELECT 1 FROM pre_auth_identities b LEFT JOIN auth.identities u ON u.id=b.id WHERE u.id IS NULL OR md5(to_jsonb(u)::text)<>b.digest) THEN RAISE EXCEPTION 'Existing auth data changed'; END IF;
IF EXISTS (SELECT 1 FROM growth.feature_flags WHERE key IN ('calls.scheduled_bookings','chat.paid_messages','payout.native_enabled') AND enabled)
OR EXISTS (SELECT 1 FROM native_push.broadcast_settings WHERE enabled) THEN RAISE EXCEPTION 'Native flag enabled'; END IF;
END $guard$;
ROLLBACK;
"""
Path('/tmp/opurnota-production-dryrun.sql').write_text(prefix+'\n'.join('-- STEP '+str(e['number'])+' '+e['source']+'\n'+e['sql'] for e in entries)+suffix)
print('Prepared 24 files; no database connection or apply.')
