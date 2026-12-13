/** Additive V3 rules. Existing live session settlement is authoritative. */
export const defaultFeatures = Object.freeze({opportunities:false, referrals:false, paidRewards:false});
export const sessionCategories = Object.freeze(['friendly-talk','daily-stories','expat-life','hobbies','language-practice']);
export const serviceCopy = Object.freeze({title:'Friendly Talk Session',start:'সেশন শুরু করুন',end:'সেশন শেষ করুন',earnings:'সেশন আয়',disclosure:'বন্ধুত্বপূর্ণ কথোপকথন। চিকিৎসা বা পেশাদার থেরাপি নয়।',safety:'সম্মানজনক কথোপকথন বজায় রাখুন। যেকোনো সময় সেশন শেষ করতে পারবেন।'});
export const taskTypes = Object.freeze(['guest-referral','listener-referral','original-content','training','service-quality']);
function money(value) { if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid paisa'); return value; }
/** Basis points permit exact integer arithmetic. Negative contributions earn no reward. */
export function marketingReward({usagePaisa,listenerPaisa,expensePaisa,refundPaisa,basisPoints=2000,capPaisa}) {
  [usagePaisa,listenerPaisa,expensePaisa,refundPaisa,capPaisa].forEach(money);
  if (!Number.isInteger(basisPoints)||basisPoints<0||basisPoints>10000) throw new Error('Invalid reward rate');
  const contribution = BigInt(usagePaisa)-BigInt(listenerPaisa)-BigInt(expensePaisa)-BigInt(refundPaisa);
  return Number(contribution<=0n?0n:[contribution*BigInt(basisPoints)/10000n,BigInt(capPaisa)].reduce((a,b)=>a<b?a:b));
}
export function validateTask(task) {
  if (!taskTypes.includes(task.type)) throw new Error('Unsupported task type');
  if (!task.title?.trim() || !task.instructions?.trim() || !task.verification?.trim()) throw new Error('Task details required');
  money(task.rewardPaisa);
  if (task.type.includes('referral') && !task.qualifyingActivity) throw new Error('Qualifying activity required');
  if (['guest-referral','listener-referral','original-content'].includes(task.type) && task.promotionalDisclosure!==true) throw new Error('Promotional disclosure required');
  if (task.durationOnlyReward || task.pressureGuest || task.fakeEngagement) throw new Error('Unsupported incentive');
  return true;
}
const transitions={available:['started'],started:['submitted'],submitted:['under-review'], 'under-review':['approved','rejected'], rejected:['under-review'],approved:['credited'],credited:[]};
/** Pure UI transition helper. Server must authorize, verify and credit atomically. */
export function nextTaskStatus(current,next) {
  if (!transitions[current]?.includes(next)) throw new Error('Invalid task transition');
  return next;
}
