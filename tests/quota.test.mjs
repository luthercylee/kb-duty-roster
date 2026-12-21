import assert from 'node:assert/strict';
import { ceilHalf, floorTenth, parseRecruitStrength, suggestQuotas, mainQuotaTotal } from '../src/quotaSuggest.ts';

assert.equal(ceilHalf(21), 11);
assert.equal(ceilHalf(20), 10);
assert.equal(floorTenth(25), 2);
assert.deepEqual(parseRecruitStrength('1+20'), { officers: 1, members: 20 });
assert.deepEqual(parseRecruitStrength('20'), { officers: 0, members: 20 });

const main = suggestQuotas(20, 'KB1', true);
assert.equal(main.mains.KB1, 10);
assert.equal(main.reserves.KB1, 0);
assert.equal(main.mains.KB2 + main.mains.KB3 + main.mains.KB4, 10);
assert.equal(main.q_kb0_main, 0);
assert.equal(main.mains.KB1 + main.mains.KB2 + main.mains.KB3 + main.mains.KB4, 20);
for (const t of ['KB2', 'KB3', 'KB4']) {
  if (main.mains[t] > 0) assert.ok(main.reserves[t] >= 1);
}

const main21 = suggestQuotas(21, 'KB2', true);
assert.equal(main21.mains.KB2, 11);
assert.equal(main21.reserves.KB2, 0);
assert.equal(Object.values(main21.mains).reduce((a, b) => a + b, 0), 21);

const support = suggestQuotas(20, 'KB3', false);
assert.equal(Object.values(support.mains).reduce((a, b) => a + b, 0), 20);
assert.equal(support.reserveOrder.startsWith('KB3'), true);

const rem = suggestQuotas(21, 'KB1', false);
assert.equal(rem.mains.KB1, 6);
assert.equal(rem.mains.KB2, 5);
assert.equal(rem.mains.KB3, 5);
assert.equal(rem.mains.KB4, 5);

assert.equal(mainQuotaTotal({ q_kb1_main: '5', q_kb2_main: '5', q_kb3_main: '5', q_kb4_main: '5' }, '0'), 20);
assert.equal(mainQuotaTotal({ q_kb1_main: '5', q_kb2_main: '5', q_kb3_main: '5', q_kb4_main: '5' }, '2'), 22);

console.log('quotaSuggest tests OK');
