import {test} from 'node:test';
import {calculateNRReport,type NRReportEvent} from '../src/lib/csp-nr-report.ts';
import {applyNRScopes} from '../src/lib/nr-allocation.ts';
const event=(id:string,agency:string,nr:number):NRReportEvent=>({id,agentId:'FICTIF-'+id,name:'AGENT FICTIF '+id,kind:'avancement',effective:'2026-01-01',selected:true,approved:true,recordedBefore:{gf:8,nr:120,agency},recordedAfter:{gf:8,nr,agency}});
import assert from 'node:assert/strict';
import {updateNRBudgetYearState,nrBudgetYearDirty,emptyNRBudgetYearState,type NRBudgetYearStates,aggregateNRHeadcounts,budgetTrackingRows,budgetTrackingTotals,summarizeNRDistribution,validateNRDistribution,cleanNRBudget,emptyNRBudget,nrBudgetReferenceDate,nrBudgetReferenceWindow,rankNRReferenceDocuments,isNRYearEndHeadcounts,nrAgencyKey,remainingNR,theoreticalNR,trackingTotals,validateNRBudget,NR_UNKNOWN_AGENCY} from '../src/lib/nr-budget.ts';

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

test('theoretical budgets always target December 31 of the selected year',()=>{
 assert.equal(nrBudgetReferenceDate(2025),'2025-12-31');
 assert.equal(nrBudgetReferenceDate(2026),'2026-12-31');
 assert.equal(nrBudgetReferenceDate(2027),'2027-12-31');
 assert.equal(nrAgencyKey('  Agénce   A '),nrAgencyKey('AGENCE A'));
});
test('historical headcounts only exclude executive status documented at that date',()=>{
 const rows=[{agentId:'fict-a',nni:'fict-a',agency:'Agence A'},{agentId:'fict-b',nni:'fict-b',agency:'Agence A'},{agentId:'fict-c',nni:'fict-c',agency:'Agence A'}];
 const decisions=[{agent:'fict-a',kind:'executive',note:JSON.stringify({startDate:'2026-01-01'}),created:'2026-04-01T10:00:00Z'},{agent:'fict-b',kind:'executive_update',note:JSON.stringify({startDate:'2024-01-01'}),created:'2026-04-01T10:00:00Z'},{agent:'fict-c',kind:'executive',created:'2026-04-02T10:00:00Z'}];
 assert.deepEqual(aggregateNRHeadcounts(rows,decisions,'2025-12-31'),{agencies:[{agency:'Agence A',effectif:2}],pending:0,executives:1});
});


test('from 2026 distribution follows the annual accounting report, not budget entries',()=>{
 const report=applyNRScopes(calculateNRReport([{id:'csp-fictif',name:'CSP fictive',date:'2026-03-01',status:'validated',events:[
  event('1','Agence A',125),event('2','Agence A',130),event('3','Agence B',125),
  event('4','Agence B',125),event('5','',125),event('6','Agence A',127),
  {...event('7','Agence A',125),effective:'2025-12-01'}
 ]},{id:'manual-fictif',name:'Saisie fictive',date:'2026-04-01',status:'validated',manual:true,events:[event('8','Agence nouvelle',125)]}],2026),[]);
 const rowOutside=report.rows.find(r=>r.agentId==='FICTIF-3')!;
 const rowReassigned=report.rows.find(r=>r.agentId==='FICTIF-4')!;
 const scoped=applyNRScopes(report,[{rowId:rowOutside.id,agentId:rowOutside.agentId,scope:'outside_ulm',reason:'Attribution externe fictive'},{rowId:rowReassigned.id,agentId:rowReassigned.agentId,scope:'ulm',agency:'AGÉNCE A',reason:'Attribution rectifiée fictive'}]);
 const distribution=summarizeNRDistribution(scoped);
 assert.ok(validateNRDistribution(distribution));
 assert.equal(distribution.totalUlm,5);
 assert.equal(distribution.totalOutside,1);
 assert.equal(distribution.totalToClarify,1);
 assert.equal(distribution.toVerify,1);
 assert.deepEqual(distribution.agencies,[{agency:'Agence A',distributed:4},{agency:'Agence nouvelle',distributed:1}]);
 const budget={...emptyNRBudget(2026),unitAllocated:20,unitDistributed:99,headcounts:{asOf:'2026-03-01',sourceDate:'2026-03-01',sourceLabel:'Photographie fictive',agencies:[{agency:'Agence A',effectif:30},{agency:'Agence B',effectif:20}],pending:0,executives:0},tracking:[{agency:'AGENCE A',allocated:10,distributed:42},{agency:'Agence B',allocated:5,distributed:9}]};
 const before=JSON.stringify(budget);
 const tracking=budgetTrackingRows(budget,distribution);
 assert.deepEqual(tracking,[{agency:'AGENCE A',allocated:10,distributed:4},{agency:'Agence B',allocated:5,distributed:0},{agency:'Agence nouvelle',allocated:null,distributed:1}]);
 assert.equal(budgetTrackingTotals(tracking,budget,distribution).remaining,15);
 assert.equal(budgetTrackingTotals(tracking,budget,distribution).distributed,5);
 const missing=budgetTrackingRows(budget,null);
 assert.ok(missing.every(r=>r.distributed===null));
 assert.equal(budgetTrackingTotals(missing,budget,null).remaining,null);
 assert.equal(budgetTrackingTotals(missing,budget,null).distributed,null);
 const history={...budget,year:2025};
 assert.equal(budgetTrackingRows(history,distribution)[0].distributed,42);
 assert.equal(budgetTrackingTotals(budgetTrackingRows(history,distribution),history,distribution).distributed,99);
 assert.equal(JSON.stringify(budget),before);
 assert.equal(validateNRDistribution({...distribution,totalUlm:6}),false);
});

test('year-end reference ranks actual documents inside an inclusive one-month window',()=>{
 const d=(id:string,date:string,basis:'individual'|'rup')=>({id,date,basis,label:id});
 assert.deepEqual(nrBudgetReferenceWindow(2026),{from:'2026-11-30',to:'2027-01-31'});
 const candidates=[d('too-old','2026-11-29','individual'),d('too-new','2027-02-01','rup'),
  d('november','2026-11-30','rup'),d('january','2027-01-31','individual'),d('near-rup','2027-01-02','rup'),
  d('near-individual','2026-12-29','individual'),d('closest','2026-12-30','rup')];
 assert.deepEqual(rankNRReferenceDocuments(candidates,2026,'2027-02-02').map(x=>x.id),['closest','near-individual','near-rup','january','november']);
 assert.deepEqual(rankNRReferenceDocuments(candidates,2026,'2026-12-16').map(x=>x.id),['november']);
});
test('new snapshots retain provenance; legacy or inconsistent references cannot calculate theoretical NR',()=>{
 const photo={asOf:'2025-12-31',sourceDate:'2025-12-31',sourceLabel:'Photographie fictive',basis:'individual',referenceDate:'2025-12-31',agencies:[{agency:'Agence A',effectif:50}],pending:0,executives:0} as const;
 assert.equal(isNRYearEndHeadcounts(photo,2025),true);
 assert.equal(isNRYearEndHeadcounts(photo,2026),false);
 assert.equal(isNRYearEndHeadcounts({...photo,asOf:'2025-11-30',sourceDate:'2025-11-30',basis:'rup'},2025),true);
 assert.equal(isNRYearEndHeadcounts({...photo,asOf:'2026-01-31',sourceDate:'2026-01-31',basis:'rup'},2025),true);
 assert.equal(isNRYearEndHeadcounts({...photo,asOf:'2025-11-29',sourceDate:'2025-11-29'},2025),false);
 assert.equal(isNRYearEndHeadcounts({...photo,sourceDate:'2025-10-31',basis:'rolling'},2025),true);
 assert.equal(isNRYearEndHeadcounts({...photo,sourceDate:'2025-11-30'},2025),false);
 assert.equal(isNRYearEndHeadcounts({...photo,agencies:[]},2025),false);
 assert.equal(isNRYearEndHeadcounts(null,2025),false);
 const {basis,referenceDate,...old}=photo;
 assert.equal(isNRYearEndHeadcounts(old,2025),false);
 const legacy={...emptyNRBudget(2026),rate:1.8,headcounts:old,tracking:[{agency:'Agence A',allocated:20,distributed:10}]};
 assert.ok(validateNRBudget(legacy));
 assert.deepEqual(cleanNRBudget(legacy as any),legacy);
 assert.deepEqual(budgetTrackingRows(legacy as any,null),[{agency:'Agence A',allocated:20,distributed:null}]);
 const newBudget={...emptyNRBudget(2025),headcounts:photo};
 assert.ok(validateNRBudget(newBudget));
 assert.deepEqual(cleanNRBudget(newBudget as any),newBudget);
});


test('independent selected NR years retain separate drafts and share data only for the same year',()=>{
 const theoryYear=2027,trackingYear=2026;
 let states:NRBudgetYearStates={};
 const beforeTheory=emptyNRBudget(theoryYear),beforeTracking=emptyNRBudget(trackingYear);
 // Responses can arrive in either order; each is attached to its own year.
 states=updateNRBudgetYearState(states,trackingYear,s=>({...s,budget:beforeTracking,saved:beforeTracking}));
 states=updateNRBudgetYearState(states,theoryYear,s=>({...s,budget:beforeTheory,saved:beforeTheory}));
 states=updateNRBudgetYearState(states,theoryYear,s=>({...s,budget:{...s.budget!,rate:1.8,weighting:10}}));
 states=updateNRBudgetYearState(states,trackingYear,s=>({...s,budget:{...s.budget!,unitAllocated:140,tracking:[{agency:'Agence fictive',allocated:25,distributed:null}]}}));
 assert.equal(states[theoryYear]!.budget!.unitAllocated,null);
 assert.equal(states[trackingYear]!.budget!.rate,null);
 assert.equal(states[theoryYear]!.budget!.weighting,10);
 assert.equal(nrBudgetYearDirty(states[theoryYear]!),true);
 assert.equal(nrBudgetYearDirty(states[trackingYear]!),true);
 // Saving the theory year leaves the tracking draft intact.
 states=updateNRBudgetYearState(states,theoryYear,s=>({...s,saved:s.budget}));
 assert.equal(nrBudgetYearDirty(states[theoryYear]!),false);
 assert.equal(nrBudgetYearDirty(states[trackingYear]!),true);
 assert.equal(states[trackingYear]!.budget!.tracking[0].allocated,25);
 // Selecting the tracking year in the calculation reuses the same draft.
 states=updateNRBudgetYearState(states,trackingYear,s=>({...s,budget:{...s.budget!,rate:2}}));
 assert.equal(states[trackingYear]!.budget!.unitAllocated,140);
 assert.equal(states[trackingYear]!.budget!.rate,2);
 assert.equal(states[theoryYear]!.budget!.rate,1.8);
 assert.throws(()=>updateNRBudgetYearState(states,trackingYear,s=>({...s,budget:beforeTheory})),/Année du suivi NR incohérente/);
 assert.equal(nrBudgetYearDirty(emptyNRBudgetYearState()),false);
});

test('le suivi d’enveloppe ne décompte que les AI, y compris une ventilation partielle',()=>{
 const base=calculateNRReport([{id:'csp-fictif',name:'CSP fictive',date:'2026-03-01',status:'validated',events:[event('1','Agence A',125),{...event('2','Agence A',130),kind:'posthume'},{...event('3','Agence B',130),observations:'Éga pro'}]}],2026);
 const r=base.rows.find(r=>r.agentId==='FICTIF-3')!;
 const accounted=applyNRScopes(base,[{rowId:r.id,agentId:r.agentId,scope:'ulm',agency:'Agence B',reason:'Ventilation confirmée',potCounts:{ordinary:1,ega_pro:0,posthume:0,parcours_mandates:0,salary_rebalance:0,training:1,cedantes:0,to_clarify:0}}]);
 const d=summarizeNRDistribution(accounted);assert.equal(d.totalUlm,2);assert.equal(d.totalSpecific,3);assert.deepEqual(d.agencies,[{agency:'Agence A',distributed:1},{agency:'Agence B',distributed:1}]);assert.equal(accounted.totalRecorded,5);assert.ok(validateNRDistribution(d));
});
