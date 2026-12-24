import test from 'node:test';
import assert from 'node:assert/strict';
import {planCspCancellation,applyCspCancellations,cancellationsFromRows,maskCspRows} from '../src/lib/csp-cancellation.ts';
import {manualNRImport,manualNRInitialAllocation} from '../src/lib/csp-manual-nr.ts';
import {calculateNRReport} from '../src/lib/csp-nr-report.ts';
import {applyNRScopes} from '../src/lib/nr-allocation.ts';
import {activeCspEvents,restorableCspEvents,preserveApproved} from '../src/lib/csp-validation.ts';
import type {CspEvent,CspImport} from '../src/lib/csp.ts';
import type {AgentData} from '../src/lib/agents.ts';
const person={agentId:'A12345',name:'AGENT FICTIF ANNULATION'};
const other={agentId:'B12345',name:'AGENT FICTIF AUTRE'};
const base:AgentData={sources:[{id:'annual',name:'Source fictive',date:'2025-12-31',primary:true,status:'validated'} as any],records:[
 {id:'a',source:'annual',row:1,...person,nni:person.agentId,gf:8,nr:120,agency:'AGENCE FICTIVE'},
 {id:'b',source:'annual',row:2,...other,nni:other.agentId,gf:8,nr:120,agency:'AGENCE FICTIVE'}
],events:[],issues:[],updated:''};
const record={...person,id:'manuel-fictif-nr',effective:'2026-03-01',gf:8,nrBefore:120,reason:'avancement_choix' as const,comment:'Attribution fictive et vérifiée.',created:'2026-03-10T12:00:00Z',actor:'administrateur fictif',accountingAgency:'AGENCE FICTIVE',pot:'ordinary' as const};
const manual={...manualNRImport(record),manual:true};
const award:CspEvent={id:'a1',...person,kind:'avancement',effective:'2026-03-01',selected:true,approved:true,page:1,gfDelta:0,gfBefore:8,gfAfter:8,nrBefore:120,nrAfter:125,nrSteps:1,agency:'AGENCE FICTIVE',recordedBefore:{gf:8,nr:120},recordedAfter:{gf:8,nr:125}};
const doc=(id:string,events:CspEvent[],date='2026-03-10',status='validated',documentType:'rd'|'cr'='rd'):CspImport=>({id,name:'Document fictif '+id,date,status,documentType,events,created:date+'T12:00:00Z'});
const reason='Annulation fictive confirmée.';
const plan=(docs:any[],target:{mode:'csp'|'manual';documentId:string;eventId:string},data=base,reportDocs=docs)=>planCspCancellation(data,docs,reportDocs,target,reason,'Admin fictif','2026-10-10T12:00:00Z','annulation-fictive','2026-10-10');

test('manual one NR cancellation removes its AI allocation and leaves the original record audited',()=>{
 const p=plan([manual],{mode:'manual',documentId:manual.id,eventId:record.id});
 assert.equal(p.impact.removedNR,1);
 assert.equal(p.impact.before?.nr,125);assert.equal(p.impact.after?.nr,120);
 const masked=applyCspCancellations(manual,[p.entry]);
 assert.equal(masked.events[0].selected,false);assert.equal(masked.events[0].cancellation?.reason,reason);
 assert.equal(manual.events[0].selected,true);
 const initial=manualNRInitialAllocation(record)!;
 assert.equal(applyNRScopes(calculateNRReport([manual],2026),[],[initial]).totalAI,1);
 assert.equal(applyNRScopes(calculateNRReport([masked],2026),[],[initial]).totalAI,0);
 assert.equal(cancellationsFromRows([{id:p.entry.id,agent:person.agentId,kind:'csp_cancellation',note:JSON.stringify(p.entry)}]).length,1);
 assert.throws(()=>plan([masked],{mode:'manual',documentId:manual.id,eventId:record.id}),/déjà annulée/);
});

test('manual reclassement cancellation removes both NR and the GF, without changing another identity',()=>{
 const reclass={...record,id:'fict-reclassement',movement:'reclassement' as const,reason:'reclassement_regularisation' as const,pot:'training' as const};
 const m={...manualNRImport(reclass),manual:true};
 const second=doc('fict-other',[{...award,...other,id:'b1'}]);
 const p=plan([m,second],{mode:'manual',documentId:m.id,eventId:reclass.id});
 assert.equal(p.impact.removedNR,2);assert.equal(p.impact.before?.gf,9);assert.equal(p.impact.after?.gf,8);
 assert.equal(p.impact.before?.nr,130);assert.equal(p.impact.after?.nr,120);
 const initial=manualNRInitialAllocation(reclass)!;
 assert.equal(applyNRScopes(calculateNRReport([m,second],2026),[],[initial]).potTotals.training,2);
 const masked=[m,second].map(d=>applyCspCancellations(d,[p.entry]));
 assert.equal(applyNRScopes(calculateNRReport(masked,2026),[],[initial]).potTotals.training,0);
 assert.equal(masked[1].events[0].selected,true);
});

test('CSP cancellation suppresses all exact ODJ/RD copies, including future exact reimports, but preserves a different award',()=>{
 const rd=doc('csp-fict-rd',[award,{...award,...other,id:'other'}]);
 const odj=doc('csp-fict-odj',[{...award,id:'odj-a',acknowledgedByDocument:{id:rd.id,eventId:award.id,name:rd.name,page:1,documentType:'rd'}}],rd.date,'validated','cr');
 // The acknowledged ODJ is documentary evidence, not an additional projection.
 const p=plan([rd],{mode:'csp',documentId:odj.id,eventId:'odj-a'},base,[rd,odj]);
 assert.equal(p.impact.removedNR,1);assert.equal(p.entry.refs.length,2);
 assert.equal(p.impact.before?.nr,125);assert.equal(p.impact.after?.nr,120);
 const future=doc('csp-fict-reimport',[{...award,id:'new-copy'}, {...award,id:'distinct',nrBefore:125,nrAfter:130,recordedBefore:{gf:8,nr:125},recordedAfter:{gf:8,nr:130}}],'2026-04-10','review');
 const masked=applyCspCancellations(future,[p.entry]);
 assert.equal(masked.events[0].selected,false);assert.equal(masked.events[1].selected,true);
 assert.equal(applyCspCancellations(rd,[p.entry]).events[1].selected,true);
 const r=maskCspRows([{...rd,detail:{events:rd.events,perEventValidation:true}}],[p.entry])[0];
 assert.equal(activeCspEvents(r.detail).length,1);assert.equal(restorableCspEvents(r.detail.events).length,0);
 assert.equal(preserveApproved(r.detail.events.map(e=>({...e,selected:true})),r.detail.events,true)[0].selected,false);
});

test('a later dependent salary transition blocks cancellation instead of creating a broken chain',()=>{
 const later=doc('csp-fict-later',[{...award,id:'later',effective:'2026-06-01',nrBefore:125,nrAfter:130,recordedBefore:{gf:8,nr:125},recordedAfter:{gf:8,nr:130}}],'2026-06-10');
 assert.throws(()=>plan([manual,later],{mode:'manual',documentId:manual.id,eventId:record.id}),/incohérent|cohérente/);
});

test('an annual snapshot already including the NR cannot be silently reduced',()=>{
 const recent={...base,sources:[...base.sources,{...base.sources[0],id:'recent',date:'2026-09-01'}],records:[...base.records,{...base.records[0],id:'new',source:'recent',nr:125}]};
 assert.throws(()=>plan([manual],{mode:'manual',documentId:manual.id,eventId:record.id},recent),/photographie individuelle|cohérente/);
});

test('cancelling an earlier manually granted NR preserves the separately documented provisional arrival',()=>{
 const arriving={...record,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-03-01',arrivalAgency:'AGENCE FICTIVE'};
 const m={...manualNRImport(arriving),manual:true};
 const missing={...base,records:base.records.filter(r=>r.agentId!==person.agentId)};
 const p=plan([m],{mode:'manual',documentId:m.id,eventId:record.id},missing);
 assert.equal(p.impact.before?.nr,125);assert.equal(p.impact.after?.nr,120);
 const masked=applyCspCancellations(m,[p.entry]);
 assert.equal(masked.events[0].selected,false);assert.equal(masked.events[1].selected,true);assert.equal(masked.events[1].kind,'mutation');
});

test('annule et remplace: same-effect later reclassement keeps its two-NR gain after the previous award is cancelled',()=>{
 const first=doc('csp-fake-first',[award]);
 const firstCopy=doc('csp-fake-first-rd',[{...award,id:'first-copy',acknowledgedByDocument:{id:first.id,eventId:award.id,name:first.name,page:1,documentType:'cr'}}],first.date,'validated','rd');
 const reclass:CspEvent={...award,id:'reclass-fictif',kind:'reclassement',gfDelta:1,gfBefore:8,gfAfter:9,nrBefore:125,nrAfter:135,nrSteps:undefined,recordedBefore:{gf:8,nr:125},recordedAfter:{gf:9,nr:135}};
 const later=doc('csp-fake-later',[reclass],'2026-06-10','validated','cr');
 const laterCopy=doc('csp-fake-later-rd',[{...reclass,id:'later-copy',acknowledgedByDocument:{id:later.id,eventId:reclass.id,name:later.name,page:1,documentType:'cr'}}],later.date,'validated','rd');
 const proj=[first,later],report=[first,firstCopy,later,laterCopy];
 const target={mode:'csp' as const,documentId:first.id,eventId:award.id};
 assert.throws(()=>plan(proj,target,base,report),/incohérent/);
 const p=planCspCancellation(base,proj,report,target,reason,'Admin fictif','2026-10-10T12:00:00Z','annulation-fictive-rebase','2026-10-10',true);
 assert.equal(p.impact.removedNR,1);assert.equal(p.impact.before?.nr,135);assert.equal(p.impact.after?.nr,130);
 assert.equal(p.impact.before?.gf,9);assert.equal(p.impact.after?.gf,9);
 assert.equal(p.entry.rebases?.length,1);assert.equal(p.entry.rebases?.[0].refs.length,2);
 assert.equal(p.impact.rebases[0].nrBefore,125);assert.equal(p.impact.rebases[0].adjustedBefore,120);
 const masked=report.map(d=>applyCspCancellations(d,[p.entry]));
 assert.equal(calculateNRReport(masked,2026).total,2);
 assert.equal(masked[2].events[0].nrBefore,120);assert.equal(masked[2].events[0].nrAfter,130);
 assert.equal(masked[2].events[0].gfAfter,9);
 assert.equal(later.events[0].nrBefore,125);assert.equal(later.events[0].nrAfter,135);
 assert.equal(applyCspCancellations(masked[2],[p.entry]).events[0].nrAfter,130,'no second shift on reload');
 const reimport=doc('csp-fake-future',[{...reclass,id:'reimport-copy'}],'2026-07-10');
 assert.equal(applyCspCancellations(reimport,[p.entry]).events[0].nrAfter,130);
});

test('recalculation is refused when the later gain is not a standard relative reclassement',()=>{
 const first=doc('csp-fake-first',[award]);
 const reclass:CspEvent={...award,id:'unexpected-gain',kind:'reclassement',gfDelta:1,gfBefore:8,gfAfter:9,nrBefore:125,nrAfter:140,nrSteps:3,reclassementNRConfirmed:true,recordedBefore:{gf:8,nr:125},recordedAfter:{gf:9,nr:140}};
 const later=doc('csp-fake-later',[reclass],'2026-06-10');
 const target={mode:'csp' as const,documentId:first.id,eventId:award.id};
 assert.throws(()=>planCspCancellation(base,[first,later],[first,later],target,reason,'Admin fictif','2026-10-10T12:00:00Z','annulation-fictive-rebase','2026-10-10',true),/incohérent|cohérente/);
});

test('recalculation carries several later relative awards, without changing their individual declared gains',()=>{
 const first=doc('csp-chain-first',[award]);
 const second=doc('csp-chain-second',[{...award,id:'second',kind:'reclassement',gfDelta:1,gfBefore:8,gfAfter:9,nrSteps:undefined,
  nrBefore:125,nrAfter:135,recordedBefore:{gf:8,nr:125},recordedAfter:{gf:9,nr:135}}],'2026-06-10');
 const third=doc('csp-chain-third',[{...award,id:'third',effective:'2026-07-01',gfBefore:9,gfAfter:9,nrBefore:135,nrAfter:140,recordedBefore:{gf:9,nr:135},recordedAfter:{gf:9,nr:140}}],'2026-07-10');
 const docs=[first,second,third];
 const p=planCspCancellation(base,docs,docs,{mode:'csp',documentId:first.id,eventId:award.id},reason,'Admin fictif','2026-10-10T12:00:00Z','annulation-fictive-chain','2026-10-10',true);
 assert.equal(p.impact.rebases.length,2);assert.equal(p.impact.before?.nr,140);assert.equal(p.impact.after?.nr,135);assert.equal(p.impact.removedNR,1);
 const corrected=docs.map(d=>applyCspCancellations(d,[p.entry]));
 assert.equal(calculateNRReport(corrected,2026).total,3);
 assert.deepEqual(corrected.slice(1).map(d=>[d.events[0].nrBefore,d.events[0].nrAfter]),[[120,130],[130,135]]);
});

test('a later explicit manual award can also be recalculated without changing the saved gain or pot',()=>{
 const first=doc('csp-chain-first',[award]);
 const laterRecord={...record,id:'fict-later-manual',effective:'2026-06-01',nrBefore:125,pot:'ega_pro' as const};
 const later={...manualNRImport(laterRecord),manual:true};
 const p=planCspCancellation(base,[first,later],[first,later],{mode:'csp',documentId:first.id,eventId:award.id},reason,'Admin fictif','2026-10-10T12:00:00Z','annulation-fictive-manual-chain','2026-10-10',true);
 assert.equal(p.impact.rebases.length,1);assert.equal(p.impact.before?.nr,130);assert.equal(p.impact.after?.nr,125);
 const masked=[first,later].map(d=>applyCspCancellations(d,[p.entry]));
 assert.equal(applyNRScopes(calculateNRReport(masked,2026),[],[manualNRInitialAllocation(laterRecord)!]).potTotals.ega_pro,1);
});
