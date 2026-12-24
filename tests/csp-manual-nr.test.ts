import test from 'node:test';
import assert from 'node:assert/strict';
import {manualNRImport,validateManualNR} from '../src/lib/csp-manual-nr.ts';
import {projectCsp,CSP_SOURCE} from '../src/lib/csp.ts';
import type {AgentData} from '../src/lib/agents.ts';
import type {CspImport,CspEvent} from '../src/lib/csp.ts';
const entry={name:'EXEMPLE LOUISE',agentId:'Z12345',effective:'2026-09-01',gf:18,nrBefore:350,reason:'avancement_choix' as const,comment:'Avancement administratif confirmé sans bordereau disponible.'};
const manual=manualNRImport({...entry,id:'manual-fictive',created:'2026-11-03T12:00:00Z',actor:'admin-fictif'});
const base:AgentData={
 sources:[{id:'annual',name:'Situation fictive 2025',date:'2025-12-31',primary:true,status:'validated'} as any],
 records:[{id:'annual-person',source:'annual',row:1,name:entry.name,agentId:entry.agentId,nni:entry.agentId,gf:18,nr:350,agency:'AGENCE EXEMPLE'}],
 events:[],issues:[],updated:''
};
const later:CspEvent={id:'salary-later',name:entry.name,agentId:entry.agentId,kind:'mesure',effective:'2026-09-01',page:3,selected:true,approved:true,nrSteps:1,gfBefore:18,nrBefore:355,nrAfter:360};
const laterDocument:CspImport={id:'csp-later',name:'ODJ fictif',date:'2026-10-09',documentType:'cr',status:'validated',events:[later]};
test('manual NR +1 is separate, traceable, and applied chronologically before later documented award',()=>{
 assert.equal(validateManualNR(entry),true);
 assert.equal(manual.events[0].kind,'avancement');
 assert.match(manual.events[0].note||'',/Saisie administrative manuelle/);
 const output=projectCsp(base,[laterDocument,manual],'2026-11-03');
 assert.deepEqual(output.issues,[]);
 const latest=output.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId);
 assert.equal(latest?.gf,18);
 assert.equal(latest?.nr,360);
});
test('manual award alone adds exactly 5 NR without changing GF',()=>{
 const output=projectCsp(base,[manual],'2026-11-03');
 assert.deepEqual(output.issues,[]);
 const current=output.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId);
 assert.equal(current?.nr,355);
 assert.equal(current?.gf,18);
});
test('manual award cannot create a missing agent or invent an arrival',()=>{
 const output=projectCsp({...base,records:[]},[manual],'2026-11-03');
 assert.equal(output.issues.length,1);
 assert.match(output.issues[0].problem,/absent de la photographie/i);
});
test('reject incomplete or abusive manual advancements',()=>{
 assert.equal(validateManualNR({...entry,comment:'court'}),false);
 assert.equal(validateManualNR({...entry,nrBefore:351}),false);
 assert.equal(validateManualNR({...entry,reason:'unknown'}),false);
 assert.equal(validateManualNR({...entry,agentId:'wrong'}),false);
});

test('a confirmed same-day arrival precedes its manual advancement even when the annual snapshot lacks the agent',()=>{
 const arrival:CspEvent={id:'arrival',agentId:entry.agentId,name:entry.name,kind:'mutation',
  effective:entry.effective,page:1,selected:true,approved:true,newAgent:true,
  gfDelta:0,gfBefore:18,gfAfter:18,nrBefore:350,nrAfter:350,agency:'AGENCE EXEMPLE'};
 const arrivals:CspImport={id:'arrival-doc',name:'ODJ fictif d’arrivée',date:'2026-07-10',documentType:'cr',
  status:'validated',events:[arrival]};
 const output=projectCsp({...base,records:[]},[manual,arrivals],'2026-11-03');
 assert.deepEqual(output.issues,[]);
 const current=output.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId);
 assert.equal(current?.nr,355);
 assert.equal(current?.entryUnit,entry.effective);
});

test('validated manual NR movement makes exact previous-gap warning actionable without inventing an ODJ',async()=>{
 const {prepareCspDocuments}=await import('../src/lib/csp-candidates.ts');
 const documented:CspEvent={...later,
  approved:false,
  extractionIssue:'Décision antérieure manquante : justificatif du passage NR 350 à 355 non intégré. Ajouter et valider cette décision avant de confirmer la mesure NR 355 à 360.',
  salaryReference:{nni:entry.agentId,gf:18,nr:355,nrAfter:360,steps:1,effective:entry.effective,
   rup:{source:'rup-fictif',date:'2026-09-30'},
   cr:{id:'csp-later',name:'ODJ fictif',eventId:'salary-later',page:3}}
 };
 const evidence={...laterDocument,events:[documented]};
 const without=prepareCspDocuments(base,[documented],[],laterDocument.date,[evidence],{id:evidence.id,name:evidence.name,documentType:'cr'});
 assert.equal(without[0].state,'blocked');
 assert.match(without[0].problem,/Décision antérieure manquante/);
 const withManual=prepareCspDocuments(base,[documented],[manual],laterDocument.date,[evidence],{id:evidence.id,name:evidence.name,documentType:'cr'});
 assert.equal(withManual[0].state,'ready',withManual[0].problem);
 assert.equal(withManual[0].after?.nr,360);
 assert.equal(withManual[0].extractionIssue,undefined);
 assert.match(withManual[0].note||'',/avancement administratif manuel/);
});

test('January choice advancement is preserved while ULM arrival begins in September',()=>{
 const january={...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-09-01',arrivalAgency:'AGENCE EXEMPLE'};
 assert.equal(validateManualNR(january),true);
 const manualJanuary=manualNRImport({...january,id:'january-award',actor:'admin',created:'2026-11-04T07:00:00Z'});
 assert.equal(manualJanuary.events.find(e=>e.kind==='avancement')?.effective,'2026-01-01');
 assert.equal(manualJanuary.events.find(e=>e.kind==='mutation')?.effective,'2026-09-01');
 const absent={...base,records:[]};
 const before=projectCsp(absent,[manualJanuary],'2026-08-31');
 assert.deepEqual(before.issues,[]);
 assert.equal(before.data.records.some(r=>r.agentId===entry.agentId),false);
 const after=projectCsp(absent,[manualJanuary],'2026-09-01');
 assert.deepEqual(after.issues,[]);
 const current=after.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId);
 assert.equal(current?.gf,18);
 assert.equal(current?.nr,355);
 assert.equal(current?.entryUnit,'2026-09-01');
 assert.equal(current?.nrDate,'2026-01-01');
});

test('later official constant mutation remains independently represented after provisional arrival',()=>{
 const january={...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-09-01',arrivalAgency:'AGENCE EXEMPLE'};
 const manualJanuary=manualNRImport({...january,id:'january-award-2',actor:'admin',created:'2026-11-04T07:00:00Z'});
 const official:CspEvent={id:'official-mutation',name:entry.name,agentId:entry.agentId,kind:'mutation',effective:'2026-09-01',page:1,selected:true,approved:true,agency:'AGENCE EXEMPLE',gfDelta:0,gfBefore:18,gfAfter:18,nrBefore:350,nrAfter:350};
 const doc:CspImport={id:'official-doc',name:'Official reference',date:'2026-07-10',status:'validated',documentType:'cr',events:[official]};
 const projected=projectCsp({...base,records:[]},[manualJanuary,doc],'2026-09-01');
 assert.deepEqual(projected.issues,[]);
 assert.equal(projected.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId)?.nr,355);
});

test('reject an arrival declared before its historical award or without agency',()=>{
 assert.equal(validateManualNR({...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2025-12-01',arrivalAgency:'AGENCE EXEMPLE'}),false);
 assert.equal(validateManualNR({...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-09-01'}),false);
});

test('documented September 355 to 360 measure becomes ready after January manual award and September arrival',async()=>{
 const {prepareCspDocuments}=await import('../src/lib/csp-candidates.ts');
 const january={...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-09-01',arrivalAgency:'AGENCE EXEMPLE'};
 const manualJanuary=manualNRImport({...january,id:'january-award-3',actor:'admin',created:'2026-11-04T07:00:00Z'});
 const official:CspEvent={id:'mutation-350',name:entry.name,agentId:entry.agentId,kind:'mutation',
  effective:'2026-09-01',page:1,selected:true,approved:true,agency:'AGENCE EXEMPLE',gfDelta:0,gfBefore:18,gfAfter:18,nrBefore:350,nrAfter:350};
 const mutationDoc:CspImport={id:'mutation-doc',name:'Official mutation',date:'2026-07-10',status:'validated',documentType:'cr',events:[official]};
 const documented:CspEvent={...later,approved:false,
  extractionIssue:'Décision antérieure manquante : justificatif du passage NR 350 à 355 non intégré. Ajouter et valider cette décision avant de confirmer la mesure NR 355 à 360.',
  salaryReference:{nni:entry.agentId,gf:18,nr:355,nrAfter:360,steps:1,effective:'2026-09-01',
   rup:{source:'rup-fictif',date:'2026-09-30'},cr:{id:'csp-later',name:'ODJ fictif',eventId:'salary-later',page:3}}
 };
 const evidence={...laterDocument,events:[documented]};
 const preview=prepareCspDocuments({...base,records:[]},[documented],[manualJanuary,mutationDoc],evidence.date,[evidence,mutationDoc],{id:evidence.id,name:evidence.name,documentType:'cr'});
 assert.equal(preview[0].state,'ready',preview[0].problem);
 assert.equal(preview[0].before?.nr,355);
 assert.equal(preview[0].after?.nr,360);
});

test('approved September salary measure follows confirmed January manual advancement, preserving exactly NR 360',()=>{
 const january={...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-09-01',arrivalAgency:'AGENCE EXEMPLE'};
 const bridge=manualNRImport({...january,id:'real-sequence',created:'2026-11-04T08:25:00Z',actor:'admin'});
 const officialMutation:CspEvent={id:'july-mutation',name:entry.name,agentId:entry.agentId,kind:'mutation',
  effective:'2026-09-01',page:1,selected:true,approved:true,
  agency:'AGENCE EXEMPLE',job:'CHEF DE MISSION',gfDelta:0,gfBefore:18,gfAfter:18,nrBefore:350,nrAfter:350,
  recordedBefore:{gf:18,nr:350},recordedAfter:{gf:18,nr:350}};
 const shortRD:CspEvent={id:'july-rd',name:entry.name,agentId:entry.agentId,kind:'mutation',
  effective:'2026-09-01',page:1,selected:true,approved:true,agency:'AGENCE EXEMPLE',
  recordedBefore:{gf:18,nr:360},recordedAfter:{gf:18,nr:360}};
 const mutationODJ:CspImport={id:'july-odj',name:'July ODJ',date:'2026-07-10',created:'2026-07-10T08:00:00Z',
  status:'validated',documentType:'cr',events:[officialMutation]};
 const mutationRD:CspImport={id:'july-rd-doc',name:'July RD',date:'2026-07-10',created:'2026-07-11T08:00:00Z',
  status:'validated',documentType:'rd',events:[shortRD]};
 const salaryDoc:CspImport={...laterDocument,created:'2026-10-09T08:00:00Z'};
 for(const ordering of [[salaryDoc,mutationRD,bridge,mutationODJ],[bridge,mutationODJ,salaryDoc,mutationRD]]){
  const projected=projectCsp({...base,records:[]},ordering,'2026-11-04');
  assert.deepEqual(projected.issues,[]);
  assert.equal(projected.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId)?.nr,360);
 }
});

test('interleaved same-day agents never displace the provisional arrival from the Brice-like salary chain',()=>{
 const january={...entry,effective:'2026-01-01',arrivalConfirmed:true,arrivalEffective:'2026-09-01',arrivalAgency:'AGENCE EXEMPLE'};
 const bridge=manualNRImport({...january,id:'crowded-bridge',created:'2026-11-04T08:25:00Z',actor:'admin'});
 const officialMutation:CspEvent={id:'crowded-july-mutation',name:entry.name,agentId:entry.agentId,kind:'mutation',
  effective:'2026-09-01',page:1,selected:true,approved:true,
  agency:'AGENCE EXEMPLE',job:'CHEF DE MISSION',gfDelta:0,gfBefore:18,gfAfter:18,nrBefore:350,nrAfter:350,
  recordedBefore:{gf:18,nr:350},recordedAfter:{gf:18,nr:350}};
 const shortRD:CspEvent={id:'crowded-july-rd',name:entry.name,agentId:entry.agentId,kind:'mutation',
  effective:'2026-09-01',page:1,selected:true,approved:true,agency:'AGENCE EXEMPLE',
  recordedBefore:{gf:18,nr:360},recordedAfter:{gf:18,nr:360}};
 const others=Array.from({length:140},(_,i):CspEvent=>({
  id:'other-'+i,agentId:'P'+String(i).padStart(5,'0'),name:'TEST '+i,kind:'mutation',effective:'2026-09-01',
  page:1,selected:true,approved:true,newAgent:true,gfDelta:0,
  gfBefore:12,gfAfter:12,nrBefore:200,nrAfter:200,agency:'AGENCE TEST'
 }));
 const odj:CspImport={id:'crowded-odj',name:'July ODJ',date:'2026-07-10',created:'2026-07-10T08:00:00Z',
  status:'validated',documentType:'cr',events:[...others.filter((_,i)=>i%2===0),officialMutation,...others.filter((_,i)=>i%2!==0)]};
 const rd:CspImport={id:'crowded-rd',name:'July RD',date:'2026-07-10',created:'2026-07-11T08:00:00Z',
  status:'validated',documentType:'rd',events:[shortRD]};
 const salary:CspImport={...laterDocument,created:'2026-10-09T08:00:00Z'};
 const projected=projectCsp({...base,records:[]},[odj,salary,bridge,rd],'2026-11-04');
 assert.deepEqual(projected.issues.filter(i=>i.event.agentId===entry.agentId),[]);
 const current=projected.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId);
 assert.equal(current?.nr,360);
 assert.equal(current?.entryUnit,'2026-09-01');
});

test('manual reclassement applies exactly +1 GF and +2 NR, keeps the agency and is counted once in AI',async()=>{
 const {manualNRTransition,manualNRAlreadyRegistered}=await import('../src/lib/csp-manual-nr.ts');
 const {calculateNRReport}=await import('../src/lib/csp-nr-report.ts');
 const {applyNRScopes}=await import('../src/lib/nr-allocation.ts');
 const reclass={name:'AGENT FICTIF RECLASSEMENT',agentId:'ZX2198',effective:'2026-03-01',gf:8,nrBefore:120,
  movement:'reclassement' as const,reason:'reclassement_document_indisponible' as const,comment:'Reclassement fictif confirmé sans bordereau.',accountingAgency:'AGENCE FICTIVE'};
 assert.equal(validateManualNR(reclass),true);
 assert.deepEqual(manualNRTransition(reclass),{kind:'reclassement',gfDelta:1,nrSteps:2,gfBefore:8,gfAfter:9,nrBefore:120,nrAfter:130});
 const input={...base,records:[{...base.records[0],name:reclass.name,agentId:reclass.agentId,nni:reclass.agentId,gf:8,nr:120,agency:'AGENCE FICTIVE'}]};
 const document=manualNRImport({...reclass,id:'reclass-fictif-1',actor:'administrateur fictif',created:'2026-03-10T12:00:00Z'});
 assert.equal(document.events.length,1);
 assert.equal(document.events[0].kind,'reclassement');
 assert.match(document.name,/Reclassement manuel/);
 const outcome=projectCsp(input,[document],'2026-03-01');
 assert.deepEqual(outcome.issues,[]);
 const current=outcome.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===reclass.agentId);
 assert.equal(current?.gf,9);
 assert.equal(current?.nr,130);
 assert.equal(current?.agency,'AGENCE FICTIVE');
 assert.equal(current?.gfDate,'2026-03-01');
 assert.equal(current?.nrDate,'2026-03-01');
 const counted=applyNRScopes(calculateNRReport([{...document,manual:true}],2026),[]);
 assert.equal(counted.totalAI,2);
 assert.equal(counted.totalManual,2);
 assert.equal(counted.rows[0].kind,'reclassement');
 assert.equal(counted.rows[0].source,'manual');
 assert.equal(manualNRAlreadyRegistered(reclass,[document]),true);
 assert.equal(manualNRAlreadyRegistered({...reclass,effective:'2026-04-01'},[document]),false);
 // Exactly the same approved documentary decision may arrive later.
 const official:CspImport={id:'rd-fictif-reclassement',name:'RD fictif',date:'2026-04-10',status:'validated',documentType:'rd',events:[{...document.events[0],id:'rd-fictif-1',note:undefined}]};
 const laterCounted=calculateNRReport([{...document,manual:true},official],2026);
 assert.equal(laterCounted.total,2);
 assert.equal(laterCounted.rows.length,1);
 assert.ok(laterCounted.rows[0].reconciledRowIds?.includes(document.id+':'+document.events[0].id));
 // With a partial but exact starting pair the RD is equally a duplicate.
 const partial={...official,events:[{...official.events[0],gfAfter:undefined,nrAfter:undefined}]};
 assert.equal(calculateNRReport([partial,{...document,manual:true}],2026).total,2);
 // A different validated date remains a distinct salary event.
 const next={...official,id:'distinct-rd',date:'2026-05-10',events:[{...official.events[0],id:'distinct',effective:'2026-05-01',gfBefore:9,gfAfter:10,nrBefore:130,nrAfter:140}]};
 const laterProjection=projectCsp(input,[document,next],'2026-05-01');
 assert.deepEqual(laterProjection.issues,[]);
 const latest=laterProjection.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===reclass.agentId);
 assert.equal(latest?.gf,10);
 assert.equal(latest?.nr,140);
});

test('manual reclassement rejects invalid starting values and never creates an arrival',()=>{
 const reclass={...entry,movement:'reclassement' as const,reason:'reclassement_regularisation' as const,gf:8,nrBefore:120};
 assert.equal(validateManualNR(reclass),true);
 for(const invalid of [{gf:30},{nrBefore:990},{nrBefore:121},{reason:'avancement_choix'},{movement:'unknown'},
  {arrivalConfirmed:true,arrivalEffective:entry.effective,arrivalAgency:'AGENCE FICTIVE'}]){
  assert.equal(validateManualNR({...reclass,...invalid}),false,JSON.stringify(invalid));
 }
 const input={...base,records:[{...base.records[0],gf:8,nr:125}]};
 const move=manualNRImport({...reclass,id:'reclass-test-wrong-start',actor:'admin-fictif',created:'2026-11-03T12:00:00Z'});
 const blocked=projectCsp(input,[move],'2026-11-03');
 assert.equal(blocked.issues.length,1);
 assert.match(blocked.issues[0].problem,/NR avant/);
 const absent=projectCsp({...input,records:[]},[move],'2026-11-03');
 assert.equal(absent.issues.length,1);
 assert.match(absent.issues[0].problem,/absent de la photographie/i);
});

test('a same-day separate manual advancement and reclassement respect the explicit consecutive GF/NR chain',()=>{
 const input={...base,records:[{...base.records[0],gf:8,nr:120}]};
 const advance=manualNRImport({...entry,gf:8,nrBefore:120,id:'fict-advance-same-day',actor:'administrateur fictif',created:'2026-10-10T12:00:00Z'});
 const reclass=manualNRImport({...entry,gf:8,nrBefore:125,movement:'reclassement',reason:'reclassement_regularisation',id:'fict-reclass-same-day',actor:'administrateur fictif',created:'2026-10-09T12:00:00Z'});
 const result=projectCsp(input,[reclass,advance],'2026-11-03');
 assert.deepEqual(result.issues,[]);
 const current=result.data.records.find(r=>r.source===CSP_SOURCE&&r.agentId===entry.agentId);
 assert.equal(current?.gf,9);
 assert.equal(current?.nr,135);
});


test('the manually selected pot takes precedence over observations, while later accounting edits remain authoritative',async()=>{
 const {manualNRInitialAllocation}=await import('../src/lib/csp-manual-nr.ts');
 const {calculateNRReport}=await import('../src/lib/csp-nr-report.ts');
 const {applyNRScopes,emptyNRPots}=await import('../src/lib/nr-allocation.ts');
 const record={...entry,id:'fict-pot-choice',created:'2026-09-10T12:00:00Z',actor:'administrateur fictif',
  pot:'ordinary' as const,accountingAgency:'AGENCE FICTIVE',attributingAgency:'AUTRE AGENCE FICTIVE',
  comment:'Observation fictive : un autre mouvement relève de l’égalité professionnelle.'};
 assert.equal(validateManualNR(record),true);
 assert.equal(validateManualNR({...record,pot:'invalide'}),false);
 const document={...manualNRImport(record),manual:true};
 const report=calculateNRReport([document],2026);
 assert.equal(report.rows[0].pot,'ega_pro');
 const initial=manualNRInitialAllocation(record)!;
 const selected=applyNRScopes(report,[],[initial]);
 assert.equal(selected.totalAI,1);
 assert.equal(selected.potTotals.ega_pro,0);
 assert.equal(selected.rows[0].accountingAgency,'AUTRE AGENCE FICTIVE');
 assert.equal(selected.rows[0].allocationConfirmed,true);
 const edited=applyNRScopes(report,[{...initial,potCounts:{...emptyNRPots(),ega_pro:1},reason:'Correction comptable fictive'}],[initial]);
 assert.equal(edited.totalAI,0);
 assert.equal(edited.potTotals.ega_pro,1);
 const legacy={...record,pot:undefined};
 assert.equal(manualNRInitialAllocation(legacy),null);
 assert.equal(applyNRScopes(calculateNRReport([{...manualNRImport(legacy),manual:true}],2026),[]).potTotals.ega_pro,1);
 const official={...document,id:'fict-rd-new',name:'RD fictif',date:'2026-10-10',manual:false,events:[{...document.events[0],id:'fict-rd-award',note:undefined}]};
 const reconciled=calculateNRReport([document,official],2026);
 assert.equal(reconciled.total,1);
 assert.ok(reconciled.rows[0].reconciledRowIds?.includes(initial.rowId));
 assert.equal(applyNRScopes(reconciled,[],[initial]).totalAI,1);
 assert.equal(applyNRScopes(reconciled,[{...initial,rowId:reconciled.rows[0].id,potCounts:{...emptyNRPots(),ega_pro:1}}],[initial]).potTotals.ega_pro,1);
});

test('each configured pot accepts a manual reclassement and keeps exactly two NR',async()=>{
 const {manualNRInitialAllocation}=await import('../src/lib/csp-manual-nr.ts');
 const {calculateNRReport}=await import('../src/lib/csp-nr-report.ts');
 const {applyNRScopes,NR_POTS}=await import('../src/lib/nr-allocation.ts');
 for(const pot of NR_POTS){
  const record={...entry,id:'fict-reclassement-pot',created:'2026-09-10T12:00:00Z',actor:'admin-fictif',
   movement:'reclassement' as const,reason:'reclassement_regularisation' as const,pot,accountingAgency:'AGENCE FICTIVE'};
  const doc={...manualNRImport(record),manual:true};
  const initial=manualNRInitialAllocation(record)!;
  const report=applyNRScopes(calculateNRReport([doc],2026),[],[initial]);
  assert.equal(report.total,2);
  assert.equal(report.potTotals[pot],2,pot);
 }
});
