import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregateNRHeadcounts,cleanNRBudget,emptyNRBudget,nrBudgetReferenceDate,nrAgencyKey,remainingNR,theoreticalNR,trackingTotals,validateNRBudget,NR_UNKNOWN_AGENCY} from '../src/lib/nr-budget.ts';

test('annual rate uses percentage points, deducts 0.15 and divides by 2.3',()=>{
 assert.ok(Math.abs(theoreticalNR(1.8,100)!-71.73913043478261)<1e-10);
 assert.equal(theoreticalNR(0.15,20),0);
 assert.equal(theoreticalNR(null,20),null);
 assert.equal(theoreticalNR(1.8,0),0);
 for(const w of [0,5,10,15] as const)assert.ok(Math.abs(theoreticalNR(1.8,100,w)!-71.73913043478261*(1-w/100))<1e-10);
 assert.equal(theoreticalNR(null,20,10),null);
 assert.equal(theoreticalNR(1.8,100,7 as any),null);
 assert.ok(Math.abs(theoreticalNR(1.8,150)!-theoreticalNR(1.8,50)!-theoreticalNR(1.8,100)!)<1e-10);
});
test('headcounts retain unidentified agency in ULM total, deduplicate NNIs, and exclude executive registry and pending identity',()=>{
 const rows=[
  {agentId:'fict-a',nni:'fict-a',agency:'Agence A'}, {agentId:'fict-a',nni:'fict-a',agency:'Agence A'},
  {agentId:'fict-b',nni:'fict-b',agency:'Agence B'}, {agentId:'fict-b2',nni:'fict-b',agency:'Agence A'},
  {agentId:'fict-c',nni:'fict-c'}, {agentId:'fict-d',nni:'fict-d',agency:'Agence A'},
  {agentId:'fict-e',agency:'Agence A'}, {agentId:'fict-f',nni:'fict-f',agency:'Agence B'},
 ];
 const result=aggregateNRHeadcounts(rows,[{agent:'fict-d',kind:'executive'},{agent:'fict-f',kind:'executive'},{agent:'fict-f',kind:'executive_remove'}]);
 assert.deepEqual(result,{agencies:[{agency:'Agence A',effectif:1},{agency:'Agence B',effectif:1},{agency:NR_UNKNOWN_AGENCY,effectif:2}],pending:1,executives:1});
});
test('manual envelope and distribution totals distinguish incomplete and excess values',()=>{
 const rows=[{agency:'Agence A',allocated:30,distributed:12},{agency:'Agence B',allocated:10,distributed:13}];
 assert.equal(remainingNR(10,13),-3);
 assert.equal(remainingNR(10,null),10);
 assert.equal(remainingNR(null,3),null);
 assert.deepEqual(trackingTotals(rows,null),{allocated:40,sumAllocated:40,sumDistributed:25,distributed:25,remaining:15,unallocated:null,distributionDifference:null});
 assert.deepEqual(trackingTotals(rows,45),{allocated:45,sumAllocated:40,sumDistributed:25,distributed:25,remaining:20,unallocated:5,distributionDifference:null});
 assert.equal(trackingTotals([...rows,{agency:'Agence C',allocated:null,distributed:null}],null).remaining,null);
 assert.equal(trackingTotals([],null).allocated,null);
 assert.deepEqual(trackingTotals(rows,45,30),{allocated:45,sumAllocated:40,sumDistributed:25,distributed:30,remaining:15,unallocated:5,distributionDifference:5});
 assert.equal(trackingTotals([],20,15).remaining,5);
 assert.equal(trackingTotals(rows,45,0).remaining,45);
});
test('annual storage validates numbers, dates and unique agencies, removes unexpected properties',()=>{
 const budget={...emptyNRBudget(2027),rate:1.8,headcounts:{asOf:'2026-12-16',sourceDate:'2026-11-30',sourceLabel:'Photographie fictive',agencies:[{agency:'Agence A',effectif:80}],pending:0,executives:0},tracking:[{agency:'Agence A',allocated:58,distributed:12}]};
 assert.ok(validateNRBudget(budget));
 assert.ok(validateNRBudget(emptyNRBudget(2028)));
 assert.equal(validateNRBudget({...budget,weighting:15,unitDistributed:20}),true);
 assert.equal(validateNRBudget({...budget,weighting:7}),false);
 assert.equal(validateNRBudget({...budget,unitDistributed:1.5}),false);
 const {weighting,unitDistributed,...legacy}=budget;
 assert.ok(validateNRBudget(legacy));
 assert.deepEqual(cleanNRBudget(legacy),budget);
 assert.equal(validateNRBudget({...budget,rate:-1}),false);
 assert.equal(validateNRBudget({...budget,tracking:[...budget.tracking,...budget.tracking]}),false);
 assert.equal(validateNRBudget({...budget,tracking:[{agency:'Agence A',allocated:2.5,distributed:1}]}),false);
 assert.equal(validateNRBudget({...budget,headcounts:{...budget.headcounts,sourceDate:'2026-12-17'}}),false);
 assert.equal(validateNRBudget({...budget,headcounts:{...budget.headcounts,asOf:'2026-02-31'}}),false);
 assert.deepEqual(cleanNRBudget({...budget,unrequested:'discard'} as any),budget);
});

test('closed years use an end-of-year reference, not the current snapshot',()=>{
 assert.equal(nrBudgetReferenceDate('2026-12-16',2025),'2025-12-31');
 assert.equal(nrBudgetReferenceDate('2026-12-16',2026),'2026-12-16');
 assert.equal(nrBudgetReferenceDate('2026-12-16',2027),'2026-12-16');
 assert.equal(nrAgencyKey('  Agénce   A '),nrAgencyKey('AGENCE A'));
});
test('historical headcounts only exclude executive status documented at that date',()=>{
 const rows=[{agentId:'fict-a',nni:'fict-a',agency:'Agence A'},{agentId:'fict-b',nni:'fict-b',agency:'Agence A'},{agentId:'fict-c',nni:'fict-c',agency:'Agence A'}];
 const decisions=[{agent:'fict-a',kind:'executive',note:JSON.stringify({startDate:'2026-01-01'}),created:'2026-04-01T10:00:00Z'},{agent:'fict-b',kind:'executive_update',note:JSON.stringify({startDate:'2024-01-01'}),created:'2026-04-01T10:00:00Z'},{agent:'fict-c',kind:'executive',created:'2026-04-02T10:00:00Z'}];
 assert.deepEqual(aggregateNRHeadcounts(rows,decisions,'2025-12-31'),{agencies:[{agency:'Agence A',effectif:2}],pending:0,executives:1});
});
