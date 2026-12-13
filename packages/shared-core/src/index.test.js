import test from 'node:test';
import assert from 'node:assert/strict';
import {marketingReward,nextTaskStatus,validateTask,defaultFeatures} from './index.js';
test('reward uses positive contribution and cap, floors fractional paisa',()=>{
 const base={usagePaisa:50000,listenerPaisa:25000,expensePaisa:5000,refundPaisa:0,capPaisa:10000};
 assert.equal(marketingReward(base),4000);
 assert.equal(marketingReward({...base,capPaisa:1000}),1000);
 assert.equal(marketingReward({...base,refundPaisa:30000}),0);
 assert.throws(()=>marketingReward({...base,usagePaisa:0.5}));
});
test('credits cannot be repeated or skipped',()=>{
 assert.equal(nextTaskStatus('approved','credited'),'credited');
 assert.throws(()=>nextTaskStatus('credited','credited'));
 assert.throws(()=>nextTaskStatus('submitted','credited'));
});
test('marketing disclosure and qualifying activity required',()=>{
 const task={type:'guest-referral',title:'Invite',instructions:'Share disclosed link',verification:'Verified paid usage',rewardPaisa:100,qualifyingActivity:'settled-session',promotionalDisclosure:true};
 assert.equal(validateTask(task),true);
 assert.throws(()=>validateTask({...task,promotionalDisclosure:false}));
 assert.throws(()=>validateTask({...task,durationOnlyReward:true}));
 assert.equal(defaultFeatures.paidRewards,false);
});
