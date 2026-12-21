import test from 'node:test';
import assert from 'node:assert/strict';
import {acknowledgeCspDecisions} from '../src/lib/csp-acknowledgement.ts';
import {activeCspEvents,cspProgress,preserveApproved} from '../src/lib/csp-validation.ts';
import {cspResolvedEvent} from '../src/lib/csp.ts';
import type {CspEvent} from '../src/lib/csp.ts';

const base:CspEvent={id:'event',name:'EXEMPLE ALICE',agentId:'A12345',kind:'avancement',effective:'2026-01-01',page:2,selected:true,nrSteps:1};
const document=(id:string,type:'cr'|'rd',event:CspEvent,status='validated')=>({id,name:type.toUpperCase()+' mars',date:'2026-03-24',status,detail:{documentType:type,perEventValidation:true,events:[event],reports:[{page:2,note:'Conservé'}]}});
const approved=(event:CspEvent):CspEvent=>({...event,approved:true,approvedAt:'2026-10-26T10:00:00Z'});

test('all actual decision types are acknowledged in either direction, including a draft counterpart',()=>{
 const events:CspEvent[]=[
  base,{...base,kind:'mesure'}, {...base,kind:'posthume',nrSteps:2},
  {...base,kind:'titularisation',nrSteps:undefined},
  {...base,kind:'reclassement',nrSteps:undefined,gfDelta:1,gfBefore:9,gfAfter:10,nrBefore:150,nrAfter:160},
  {...base,kind:'mutation',nrSteps:undefined,gfDelta:0,agency:'AMT EST',job:'Technicien',gfBefore:9,gfAfter:9,nrBefore:150,nrAfter:150},
  {...base,kind:'admission',nrSteps:undefined,gfAfter:8,nrAfter:100,agency:'AMT EST',job:'Technicien',newAgent:true},
  {...base,kind:'nomination',nrSteps:undefined,gfDelta:1,gfBefore:9,gfAfter:10,nrBefore:150,nrAfter:160,agency:'AMT EST',job:'Responsable',reference:'26-001'},
 ];
 for(const event of events)for(const from of ['cr','rd'] as const)for(const status of ['review','validated']){
  const source=document('source',from,approved(event));const target=document('target',from==='cr'?'rd':'cr',{...event,id:'other'},status);
  const original=structuredClone([source,target]);const result=acknowledgeCspDecisions([source,target]);const e=result[1].detail.events[0];
  assert.equal(e.approved,true,event.kind+' '+from+' '+status);assert.equal(e.acknowledgedByDocument?.documentType,from);assert.equal(e.acknowledgedByDocument?.id,'source');
  assert.equal(cspProgress(status,result[1].detail).pending,0);assert.equal(cspProgress(status,result[1].detail).approved,1);
  assert.equal(activeCspEvents(result[1].detail).length,0);assert.equal(activeCspEvents(result[0].detail).length,1);assert.deepEqual([source,target],original);
 }
});

test('a relative RD and detailed ODJ match only when all explicit GF/NR values agree with the validated evidence',()=>{
 const source=document('rd','rd',approved({...base,recordedBefore:{gf:11,nr:185},recordedAfter:{gf:11,nr:190}}));
 const detailed={...base,id:'cr-event',gfBefore:11,nrBefore:185,nrAfter:190};
 assert.equal(acknowledgeCspDecisions([source,document('cr','cr',detailed)])[1].detail.events[0].approved,true);
 for(const patch of [{gfBefore:10},{nrBefore:180},{nrAfter:195},{nrSteps:2},{effective:'2026-02-01'},{agentId:'B12345'},{extractionIssue:'Incertain'}]){
  assert.equal(acknowledgeCspDecisions([source,document('cr','cr',{...detailed,...patch})])[1].detail.events[0].approved,undefined);
 }
 const reverse=acknowledgeCspDecisions([document('cr','cr',approved(detailed)),document('rd','rd',base)]);assert.equal(reverse[1].detail.events[0].approved,true);
 // Synthetic contradictory references: same +1 NR and date do not establish identity.
 const contradicted=document('rd','rd',approved({...base,recordedBefore:{gf:9,nr:150},recordedAfter:{gf:9,nr:155}}));
 assert.equal(acknowledgeCspDecisions([contradicted,document('cr','cr',{...base,gfBefore:10,nrBefore:160,nrAfter:165})])[1].detail.events[0].approved,undefined);
});

test('different destinations, meetings, draft sources, and unselected events never clear pending',()=>{
 const move={...base,kind:'mutation' as const,nrSteps:undefined,gfDelta:0,agency:'AMT EST',job:'Technicien'};
 const target=document('cr','cr',move);
 const sources=[document('rd','rd',approved({...move,agency:'AMT OUEST'})),document('rd','rd',approved({...move,job:'Responsable'})),document('rd','rd',move,'review'),document('rd','rd',approved({...move,selected:false})),document('rd','cr',approved(move)),{...document('rd','rd',approved(move)),date:'2026-04-24'}];
 for(const source of sources)assert.equal(acknowledgeCspDecisions([source,target])[1].detail.events[0].approved,undefined);
 // A candidature is evidence about a candidate, not the nomination decision.
 const candidate={...base,kind:'nomination' as const,candidacy:true,reference:'26-001'};
 assert.equal(acknowledgeCspDecisions([document('rd','rd',approved({...candidate,candidacy:false})),document('cr','cr',candidate)])[1].detail.events[0].approved,undefined);
});

test('acknowledgements cannot form chains or survive source disabling; client-provided proofs are discarded',()=>{
 const source=document('cr','cr',approved(base)),target=document('rd','rd',{...base,id:'target'});
 const result=acknowledgeCspDecisions([source,target]);const e=result[1].detail.events[0];
 assert.deepEqual(acknowledgeCspDecisions(result),result);
 const disabled=acknowledgeCspDecisions([{...source,status:'disabled:validated'},result[1]]);assert.equal(disabled[1].detail.events[0].approved,undefined);
 const fake={...base,approved:true,acknowledgedByDocument:{id:'rd',eventId:'two',name:'RD',page:2,documentType:'rd' as const}};
 const cycle=acknowledgeCspDecisions([document('cr','cr',fake),document('rd','rd',{...fake,acknowledgedByDocument:{...fake.acknowledgedByDocument,id:'cr',documentType:'cr'}})]);
 assert.ok(cycle.every(d=>!d.detail.events[0].approved));assert.equal(preserveApproved([fake],[],false)[0].acknowledgedByDocument,undefined);
 const client=cspResolvedEvent(target.detail.events[0],{...e,state:'duplicate',problem:''});assert.equal(client.approved,true);assert.equal(client.acknowledgedByDocument?.documentType,'cr');
});


test('an incomplete RD reclassement recognizes a fully documented approved ODJ without replaying the movement',()=>{
 const event:CspEvent={...base,kind:'reclassement',nrSteps:undefined,gfDelta:1,gfBefore:8,gfAfter:9,nrBefore:150,nrAfter:160,recordedBefore:{gf:8,nr:150},recordedAfter:{gf:9,nr:160,agency:'AGENCE FICTIVE'}};
 const original=document('odj','cr',approved(event));
 const missing:CspEvent={...base,id:'missing',kind:'reclassement',nrSteps:undefined,agency:'AGENCE FICTIVE 1',note:'Nombre de GF/NR non reconnu : à renseigner.'};
 for(const status of ['review','validated']){
  const target=document('rd','rd',missing,status);
  const result=acknowledgeCspDecisions([original,target]);const matched=result[1].detail.events[0];
  assert.equal(matched.approved,true);assert.equal(matched.acknowledgedByDocument?.id,'odj');assert.equal(matched.recordedAfter?.nr,160);
  assert.equal(cspProgress(status,result[1].detail).pending,0);assert.deepEqual(activeCspEvents(result[1].detail),[]);
  assert.deepEqual(acknowledgeCspDecisions(result),result);
  assert.equal(acknowledgeCspDecisions([{...original,status:'disabled:validated'},result[1]])[1].detail.events[0].approved,undefined);
 }
 for(const patch of [{gfDelta:2},{gfDelta:0},{nrAfter:165},{nrBefore:155},{gfAfter:10},{nrSteps:1},{effective:'2026-02-01'},{agentId:'B12345'},{extractionIssue:'Lecture incertaine'}])assert.equal(acknowledgeCspDecisions([original,document('rd','rd',{...missing,...patch})])[1].detail.events[0].approved,undefined);
 for(const source of [{...original,status:'review'},{...original,detail:{...original.detail,events:[{...event,approved:false}]}},{...original,detail:{...original.detail,events:[approved({...event,nrAfter:165})]}},{...original,detail:{...original.detail,events:[approved({...event,recordedAfter:{gf:10,nr:160}})]}}])assert.equal(acknowledgeCspDecisions([source,document('rd','rd',missing)])[1].detail.events[0].approved,undefined);
});


test('a validated RD provisionally identifies a retained ODJ candidature without NNI, but never publishes a second movement',()=>{
 const appointment:CspEvent={id:'rd-hueber',name:'HUEBER ANGELINA',kind:'nomination',agentId:'pending-csp-ANGELINA_HUEBER-c1302d99-2026-10-01',newAgent:true,identityPending:true,gfDelta:0,reference:'26-15259.01',effective:'2026-10-01',agency:'AMT CENTRE',job:'ATTACHE(E) RESSOURCES',page:7,selected:true,approved:true,recordedAfter:{gf:14,nr:230,agency:'AMT CENTRE',job:'ATTACHE(E) RESSOURCES'}};
 const candidate:CspEvent={id:'odj-hueber',name:'HUEBER ANGELINA',kind:'nomination',candidacy:true,reference:'26-15259.01',effective:'',agency:'AMT CENTRE',job:'ATTACHE(E) RESSOURCES',gfBefore:14,nrBefore:230,page:8,selected:true};
 const source=document('rd','rd',appointment),target=document('odj','cr',candidate,'review');
 const result=acknowledgeCspDecisions([source,target]);
 assert.equal(result[1].detail.events[0].approved,true);
 assert.equal(result[1].detail.events[0].acknowledgedByDocument?.id,'rd');
 assert.equal(activeCspEvents(result[1].detail).length,0);
 assert.equal(cspProgress('review',result[1].detail).pending,0);
 assert.equal(acknowledgeCspDecisions([{...source,status:'disabled:validated'},target])[1].detail.events[0].approved,undefined);
 assert.equal(acknowledgeCspDecisions([source,document('odj','cr',{...candidate,nrBefore:225},'review')])[1].detail.events[0].approved,undefined);
});
test('a validated RD admission without NNI automatically acknowledges the matching ODJ admission',()=>{
 const admission:CspEvent={id:'rd-morariu',name:'MORARIU EDUARD',kind:'admission',agentId:'pending-csp-morariu',newAgent:true,identityPending:true,effective:'2026-09-23',agency:'ALN',job:'INGENIEUR SECURITE',gfAfter:13,nrAfter:230,page:1,selected:true,approved:true};
 const odj={...admission,id:'odj-morariu',agentId:undefined,newAgent:undefined,identityPending:undefined,approved:undefined};
 const source=document('rd','rd',admission),target=document('odj','cr',odj,'validated');
 const output=acknowledgeCspDecisions([source,target]);
 assert.equal(output[1].detail.events[0].approved,true);
 assert.equal(output[1].detail.events[0].acknowledgedByDocument?.id,'rd');
 assert.equal(activeCspEvents(output[1].detail).length,0);
 assert.equal(acknowledgeCspDecisions([document('rd','rd',{...admission,approved:false}),target])[1].detail.events[0].approved,undefined);
});

test('reissued RD: the same earlier approved admission is recognized without NNI, even if the ODJ has a different date',()=>{
 const old:CspEvent={id:'old-arrival',name:'FICTIF ALEX',kind:'admission',agentId:'pending-csp-example',identityPending:true,newAgent:true,agency:'AGENCE FICTIVE',job:'EMPLOI EXEMPLE',team:'EQUIPE FICTIVE',gfAfter:6,nrAfter:110,effective:'2026-03-08',page:1,selected:true,approved:true};
 const next={...old,id:'new-arrival',agentId:undefined,identityPending:undefined,newAgent:undefined,nrAfter:undefined,approved:undefined};
 const proposed=document('new','rd',next,'review');
 const previous=document('old','rd',old);
 const planned=document('odj','cr',{...old,effective:'2026-03-20'});
 const rows=acknowledgeCspDecisions([planned,previous,proposed]);
 const result=rows[2].detail.events[0];
 assert.equal(result.approved,true);
 assert.equal(result.agentId,old.agentId);
 assert.equal(result.acknowledgedByDocument?.id,'old');
 assert.equal(cspProgress('review',rows[2].detail).pending,0);
 assert.equal(activeCspEvents(rows[2].detail).length,0);
 assert.deepEqual(acknowledgeCspDecisions(rows),rows);
 assert.equal(acknowledgeCspDecisions([planned,{...previous,status:'disabled:validated'},rows[2]])[2].detail.events[0].approved,undefined);
 for(const patch of [{effective:'2026-03-09'},{gfAfter:7},{agency:'AUTRE AGENCE'},{job:'AUTRE EMPLOI'},{nrAfter:115},{agentId:'Z98765'},{team:'AUTRE EQUIPE'}]){
  assert.equal(acknowledgeCspDecisions([previous,document('new','rd',{...next,...patch},'review')])[1].detail.events[0].approved,undefined);
 }
 const conflict=document('other','rd',{...old,agentId:'Z98765',gfAfter:7});
 assert.equal(acknowledgeCspDecisions([previous,conflict,proposed])[2].detail.events[0].approved,undefined);
});

test('same admission with an explicitly supported singular/plural job spelling can refer directly to the original ODJ, never a proof chain',()=>{
 const old:CspEvent={id:'old-arrival',name:'FICTIF ANNE',kind:'admission',agentId:'pending-csp-fiction',identityPending:true,newAgent:true,agency:'AGENCE FICTIVE',job:"RESPONSABLE D'ACTIVITES",gfAfter:7,nrAfter:140,effective:'2026-03-12',page:1,selected:true,approved:true};
 const source=document('odj','cr',old);
 const first=document('rd','rd',{...old,id:'first',acknowledgedByDocument:{id:'odj',eventId:old.id,name:source.name,page:old.page,documentType:'cr'}});
 const latest=document('latest','rd',{...old,id:'latest',agentId:undefined,identityPending:undefined,newAgent:undefined,approved:undefined,job:"RESPONSABLE D'ACTIVITE",nrAfter:undefined},'review');
 const rows=acknowledgeCspDecisions([source,first,latest]);
 assert.equal(rows[2].detail.events[0].approved,true);
 assert.equal(rows[2].detail.events[0].acknowledgedByDocument?.id,'odj');
 assert.equal(activeCspEvents(rows[2].detail).length,0);
});

test('confirmed repeated RD list never repeats an award; a genuine separate interval remains independent',()=>{
 const gain=approved({...base,name:'FICTIF ELISE',agentId:'Z54321',nrSteps:undefined,gfBefore:12,gfAfter:12,nrAfter:245,recordedBefore:{gf:12,nr:240},recordedAfter:{gf:12,nr:245}});
 const retained=approved({...base,id:'nomination',name:'FICTIF BOB',agentId:'Z54322',kind:'nomination' as const,nrSteps:undefined,reference:'FICTION-123',gfDelta:1,recordedBefore:{gf:10,nr:180},recordedAfter:{gf:11,nr:190}});
 const old=document('old','rd',gain);
 old.detail.events.push(retained);
 const replay=approved({...gain,id:'gain-copy',gfBefore:undefined,gfAfter:undefined,nrAfter:undefined,nrSteps:1,recordedBefore:{gf:12,nr:245},recordedAfter:{gf:12,nr:250}});
 const revised=document('new','rd',replay);
 revised.detail.events.push({...retained,id:'nom-copy',recordedBefore:retained.recordedAfter,recordedAfter:undefined});
 const rows=acknowledgeCspDecisions([old,revised]);
 assert.equal(rows[1].detail.events[0].acknowledgedByDocument?.id,'old');
 assert.equal(rows[1].detail.events[1].acknowledgedByDocument?.id,'old');
 assert.deepEqual(activeCspEvents(rows[1].detail),[]);
 assert.deepEqual(acknowledgeCspDecisions(rows),rows);
 // A second document containing an explicit distinct salary interval is not a copy.
 const distinct={...replay,nrBefore:245,nrAfter:250,reference:'SECOND-EXAMPLE'};
 const different=acknowledgeCspDecisions([old,{...revised,detail:{...revised.detail,events:[distinct,revised.detail.events[1]]}}]);
 assert.equal(different[1].detail.events[0].acknowledgedByDocument,undefined);
 // An isolated independently approved same-day award is not automatically undone.
 assert.equal(acknowledgeCspDecisions([document('one','rd',gain),document('two','rd',replay)])[1].detail.events[0].acknowledgedByDocument,undefined);
});

import {calculateNRReport} from '../src/lib/csp-nr-report.ts';
import {applyNRScopes} from '../src/lib/nr-allocation.ts';
test('NR accounting and manual pot allocations unchanged when a reissued RD repeats awards and adds an admission',()=>{
 const movement=approved({...base,name:'FICTIF IRIS',agentId:'Z76543',nrSteps:undefined,gfBefore:10,gfAfter:10,nrAfter:175,recordedBefore:{gf:10,nr:170},recordedAfter:{gf:10,nr:175}});
 const other=approved({...base,id:'other',name:'FICTIF LOU',agentId:'Z76544',nrSteps:2,recordedBefore:{gf:9,nr:130},recordedAfter:{gf:9,nr:140}});
 const old=document('original','rd',movement);old.detail.events.push(other);
 const copy=approved({...movement,id:'copy',gfBefore:undefined,gfAfter:undefined,nrAfter:undefined,nrSteps:1,recordedBefore:{gf:10,nr:175},recordedAfter:{gf:10,nr:180}});
 const revision=document('revision','rd',copy);
 revision.detail.events.push({...other,id:'other-copy',recordedBefore:other.recordedAfter,recordedAfter:undefined},
  approved({id:'arrival',name:'FICTIF PIERRE',kind:'admission',newAgent:true,identityPending:true,agentId:'pending-csp-example',gfAfter:5,nrAfter:95,agency:'AGENCE FICTIVE',job:'EMPLOI FICTIF',effective:'2026-03-11',page:3,selected:true}));
 const report=(docs:ReturnType<typeof document>[])=>calculateNRReport(docs.map(d=>({...d,documentType:d.detail.documentType as 'rd',events:d.detail.events})),2026);
 const before=report([old]);const result=report(acknowledgeCspDecisions([old,revision]));
 assert.equal(before.total,3);
 assert.ok(report([old,revision]).total>3,'replaying the approved copy would inflate the report');
 assert.deepEqual({...result,rows:result.rows.map(({reconciledRowIds,...r})=>r)},{...before,rows:before.rows.map(({reconciledRowIds,...r})=>r)});
 const overrides=[{rowId:'original:'+movement.id,agentId:movement.agentId!,scope:'ulm' as const,agency:'AGENCE FICTIVE',relatedAgency:'',reason:'Attribution vérifiée'}];
 assert.deepEqual(applyNRScopes(result,overrides).potTotals,applyNRScopes(before,overrides).potTotals);
 const assignedCopy={...overrides[0],rowId:'revision:'+copy.id,scope:'outside_ulm' as const};
 const assignedOriginal={...assignedCopy,rowId:'original:'+movement.id};
 assert.deepEqual(applyNRScopes(result,[assignedCopy]).potTotals,applyNRScopes(before,[assignedOriginal]).potTotals);
 assert.equal(applyNRScopes(result,[assignedCopy]).rows.find(r=>r.id===assignedOriginal.rowId)?.allocationConfirmed,true);
});

import {prepareCspDocuments} from '../src/lib/csp-candidates.ts';
import type {AgentData} from '../src/lib/agents.ts';
test('import preview uses the previous RD for an unchanged admission rather than blocking on the original ODJ date',()=>{
 const accepted:CspEvent={id:'a',name:'FICTIF MARIN',kind:'admission',agentId:'pending-csp-fiction',identityPending:true,newAgent:true,agency:'AGENCE FICTIVE',job:'EMPLOI EXEMPLE',gfAfter:6,nrAfter:105,effective:'2026-03-19',page:1,selected:true,approved:true};
 const newEvent={...accepted,id:'b',agentId:undefined,identityPending:undefined,newAgent:undefined,nrAfter:undefined,approved:undefined};
 const meeting='2026-03-24';
 const docs=[{id:'odj',name:'ODJ fictif',date:meeting,status:'validated',documentType:'cr' as const,events:[{...accepted,effective:'2026-03-26'}]},
  {id:'rd',name:'RD fictif',date:meeting,status:'validated',documentType:'rd' as const,events:[accepted]}];
 const data={sources:[{id:'annual',primary:true,date:'2025-12-31',label:'Fictif'}],records:[],events:[],issues:[],updated:''} as unknown as AgentData;
 const p=prepareCspDocuments(data,[newEvent],docs,meeting,docs,{id:'revision',name:'RD rectificatif fictif',documentType:'rd'})[0];
 assert.equal(p.approved,true);
 assert.equal(p.acknowledgedByDocument?.id,'rd');
 assert.equal(p.extractionIssue,undefined);
});
