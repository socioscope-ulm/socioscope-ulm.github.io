import test from 'node:test';
import assert from 'node:assert/strict';
import {extractCspPages} from '../src/lib/csp-extract.ts';
import {recoverCspPages,confirmCspPage} from '../src/lib/csp-recovery.ts';
import {cspUnreadPages,cspPageWarning} from '../src/lib/csp-coverage.ts';
import {cspAutomaticCompletion} from '../src/lib/csp-document-completion.ts';
import type {CspPage,CspTextItem} from '../src/lib/csp-extract.ts';
import type {CspEvent} from '../src/lib/csp.ts';
const item=(str:string,x:number,y:number,width=30):CspTextItem=>({str,x,y,width,height:8});
const page=(headers:CspTextItem[]):CspPage=>({page:6,width:842,height:595,items:[item('CSP du 24/03/2026',570,530,160),item('AVANCEMENT AU CHOIX',40,480,200),...headers,item('EXEMPLE CAMILLE',60,380,100),item('8',480,380),item('150',530,380),item('155',630,380),item('01/02/2026',750,380,60)]});
const otherHeaders=[item('GF',480,420),item('ANCIEN NR',530,420),item('NOUVEAU NR',630,420),item('DATE D’EFFET',750,420)];
const old:CspEvent={id:'existing',name:'EXEMPLE ALICE',kind:'avancement',effective:'2026-01-01',page:1,selected:true,nrSteps:1,approved:true,note:'Annotation conservée'};
const unread={page:6,section:'avancement',status:'unsupported',count:0,note:'En-tête du tableau non reconnu.'};

test('ODJ handles name headers with ET, accents, horizontal fragments and wrapped labels',()=>{
 for(const names of [[item('NOM ET PRÉNOM',60,420,100)],[item('NOM',60,420),item('PRENOM',93,420,50)],[item('NOM',60,420),item('PRENOM',60,402,60)]]){
  const r=extractCspPages([page([...names,...otherHeaders])],'cr');assert.equal(r.events.length,1);assert.equal(r.events[0].name,'EXEMPLE CAMILLE');assert.equal(r.events[0].nrSteps,1);assert.equal(r.events[0].nrBefore,150);assert.equal(r.events[0].nrAfter,155);assert.equal(r.events[0].extractionIssue,undefined);
 }
});
test('a recognized avancement with an unreadable header keeps recoverable people without inventing GF/NR',()=>{
 for(const type of ['cr','rd'] as const){
  const r=extractCspPages([page([])],type);assert.equal(r.events.length,1);assert.equal(r.events[0].kind,'avancement');assert.equal(r.events[0].name,'EXEMPLE CAMILLE');assert.equal(r.events[0].effective,'2026-02-01');assert.equal(r.events[0].nrSteps,undefined);assert.match(r.events[0].extractionIssue!,/compléter/);assert.equal(cspUnreadPages(r.reports).length,1);assert.match(cspPageWarning(r.reports[0]),/Avancement au choix/);
 }
 const blank=page([]);blank.items=blank.items.filter(i=>i.str!=='EXEMPLE CAMILLE');assert.equal(extractCspPages([blank],'cr').events.length,0);
 const ambiguous=page([]);ambiguous.items.push(item('01/03/2026',650,380,60));assert.equal(extractCspPages([ambiguous],'cr').events.length,0);
});
test('recovery only adds rows from unread pages, keeps approvals and annotations, and is idempotent',()=>{
 const detail={events:[old],reports:[{...unread,page:1,status:'read'},unread],perEventValidation:true};const unchanged=structuredClone(detail);
 const fresh={...old,id:old.id,name:'EXEMPLE CAMILLE',page:6,effective:'2026-02-01',approved:true};
 const next=recoverCspPages(detail,'validated',[fresh,{...fresh,id:'forged',page:7}], [{...unread,status:'read',count:1}]);
 assert.deepEqual(detail,unchanged);assert.deepEqual(next.events[0],old);assert.equal(next.events.length,2);assert.equal(next.events[1].approved,undefined);assert.notEqual(next.events[1].id,old.id);assert.equal(cspUnreadPages(next.reports).length,0);assert.equal(next.perEventValidation,true);
 assert.equal(recoverCspPages(next,'validated',[fresh],[{...unread,status:'read',count:1}]).events.length,2);
 const legacy=recoverCspPages({...detail,perEventValidation:false,events:[{...old,approved:undefined}]},'validated',[fresh],[{...unread,status:'read',count:1}]);assert.equal(legacy.events[0].approved,true);assert.equal(legacy.events[1].approved,undefined);
});
test('recognized but unread pages prevent automatic document completion even when known decisions match',()=>{
 const proof={id:'rd',name:'RD',eventId:'one',page:1,documentType:'rd' as const};
 const row={id:'odj',status:'review',detail:{documentType:'cr',reports:[unread],events:[{...old,acknowledgedByDocument:proof}]}};
 assert.equal(cspAutomaticCompletion(row,[row,{id:'rd',status:'validated',detail:{documentType:'rd'}}]),false);
 assert.match(cspPageWarning(unread),/Aucune décision/);
});

test('manual completion of a partially read page requires its known decisions to be treated',()=>{
 const detail={events:[{...old,page:6,approved:false}],reports:[unread]};assert.throws(()=>confirmCspPage(detail,6));
 const ready={...detail,events:[{...old,page:6}]};const confirmed=confirmCspPage(ready,6);assert.equal(cspUnreadPages(confirmed.reports).length,0);assert.equal(cspUnreadPages(ready.reports).length,1);assert.deepEqual(confirmed.events,ready.events);
});

test('manual avancement entry on an unread page creates a pending row and preserves its rubrique and coverage warning',()=>{
 const detail={events:[old],reports:[unread],perEventValidation:true};
 const row:CspEvent={id:'manual',name:'EXEMPLE CAMILLE',kind:'avancement',page:6,effective:'2026-02-01',nrSteps:2,selected:true};
 const result=recoverCspPages(detail,'validated',[row],[]);
 assert.equal(result.events.length,2);assert.deepEqual(result.events[0],old);assert.equal(result.events[1].kind,'avancement');assert.equal(result.events[1].nrSteps,2);assert.equal(result.events[1].approved,undefined);assert.equal(result.reports[0].section,'avancement');assert.equal(result.reports[0].count,1);assert.equal(cspUnreadPages(result.reports).length,1);
 assert.equal(recoverCspPages(detail,'validated',[{...row,kind:'mutation'}],[]).events.length,1);
});

test('excluded dated ODJ movements can be restored without approving them or changing already approved decisions',async()=>{
 const {restoreExcludedCsp,restorableCspEvents}=await import('../src/lib/csp-validation.ts');
 const base={id:'excluded-1',name:'EXEMPLE ALICE',kind:'mesure' as const,effective:'2026-09-01',page:3,selected:false};
 const approved={...base,id:'approved',selected:true,approved:true};
 const retained={...base,id:'candidacy',kind:'nomination' as const,candidacy:true,nonRetained:true};
 const entries=[base,approved,retained,{...base,id:'missing-date',effective:''}];
 assert.deepEqual(restorableCspEvents(entries).map(e=>e.id),['excluded-1']);
 const restored=restoreExcludedCsp(entries,['excluded-1']);
 assert.equal(restored[0].selected,true);assert.equal(restored[0].approved,undefined);
 assert.deepEqual(restored.slice(1),entries.slice(1));
 assert.throws(()=>restoreExcludedCsp(entries,['approved']));
 assert.throws(()=>restoreExcludedCsp(entries,['missing-date']));
});

test('RD reclassement reads shifted named increment columns, including split headings and an unreadable count',()=>{
 const make=(count:string):CspPage=>({page:9,width:842,height:595,items:[
  item('CSP du 24/03/2026',570,530,160),item('RECLASSEMENTS',40,480,200),
  item('NOM PRENOM',60,420,100),item('UM/DUM',340,420,60),
  item('NOMBRE',495,425,50),item('DE GF',505,413,30),item('DATE D’EFFET',680,420,80),
  item('EXEMPLE CAMILLE',60,370,130),item('AGENCE FICTIVE',315,370,120),item(count,515,370,10),item('01/04/2026',690,370,60)
 ]});
 const r=extractCspPages([make('2')],'rd');assert.equal(r.events.length,1);assert.equal(r.events[0].name,'EXEMPLE CAMILLE');assert.equal(r.events[0].gfDelta,2);assert.equal(r.events[0].effective,'2026-04-01');assert.equal(r.events[0].agency,'AGENCE FICTIVE');assert.equal(r.events[0].nrAfter,undefined);assert.equal(r.reports[0].status,'read');
 const missing=extractCspPages([make('—')],'rd');assert.equal(missing.events.length,1);assert.equal(missing.events[0].gfDelta,undefined);assert.ok(missing.events[0].extractionIssue);assert.equal(missing.reports[0].status,'unsupported');
});
test('RD with explicit GF/NR before and after uses absolute values and keeps inconsistent rows blocked',()=>{
 const make=(after:string):CspPage=>({page:10,width:842,height:595,items:[
  item('CSP du 24/03/2026',570,530,160),item('RECLASSEMENTS',40,480,200),
  item('NOM PRENOM',60,420,100),item('GF AVANT',270,420,45),item('NR AVANT',365,420,45),item('GF APRES',460,420,45),item('NR APRES',555,420,45),item('DATE D’EFFET',690,420,80),
  item('EXEMPLE CAMILLE',60,370,130),item('10',285,370,10),item('155',380,370,15),item('11',475,370,10),item(after,570,370,15),item('01/04/2026',700,370,60)
 ]});
 const r=extractCspPages([make('165')],'rd');assert.equal(r.events.length,1);const e=r.events[0];assert.equal(e.gfBefore,10);assert.equal(e.gfAfter,11);assert.equal(e.gfDelta,1);assert.equal(e.nrBefore,155);assert.equal(e.nrAfter,165);assert.equal(e.extractionIssue,undefined);
 const bad=extractCspPages([make('170')],'rd');assert.ok(bad.events[0].extractionIssue);assert.equal(bad.reports[0].status,'unsupported');
});

test('concordant ODJ and RD admission is ready without a permanent NNI and retains the documented entry NR',async()=>{
 const {prepareCspDocuments}=await import('../src/lib/csp-candidates.ts');
 const {cspResolvedEvent,projectCsp,CSP_SOURCE}=await import('../src/lib/csp.ts');
 const {snapshot}=await import('../src/lib/agents.ts');
 const data={sources:[{id:'annual',date:'2025-12-31',primary:true} as any],records:[],events:[],issues:[],updated:''};
 const rd:CspEvent={id:'rd-row',name:'EXEMPLE CAMILLE',kind:'admission',page:1,selected:true,effective:'2026-02-01',gfAfter:13,agency:'AGENCE FICTIVE',job:'MANAGER',team:'SERVICE FICTIF'};
 const odj={...rd,id:'odj-row',nrAfter:225};
 const doc={id:'odj',name:'ODJ fictif',date:'2026-01-20',status:'validated',documentType:'cr' as const,events:[odj]};
 const current={id:'rd',name:'RD fictif',documentType:'rd' as const,status:'review'};
 const preview=prepareCspDocuments(data,[rd],[],doc.date,[doc],current)[0];
 assert.equal(preview.state,'ready',preview.problem);assert.equal(preview.identityPending,true);assert.equal(preview.gfBefore,13);assert.equal(preview.gfAfter,13);assert.equal(preview.nrAfter,225);assert.equal(preview.approved,undefined);
 const stored=cspResolvedEvent(rd,preview);assert.equal(stored.nrAfter,225);assert.equal(stored.gfBefore,13);
 const approved={...stored,approved:true};const projected=projectCsp(data,[{...current,date:doc.date,status:'validated',events:[approved]}],'2026-05-01');
 assert.equal(projected.issues.length,0);const rows=snapshot(projected.data,CSP_SOURCE);assert.equal(rows.length,1);assert.equal(rows[0].nni,undefined);assert.equal(rows[0].gf,13);assert.equal(rows[0].nr,225);
 const run=(docs:any[],entry=rd,base=data as any)=>prepareCspDocuments(base,[entry],[],doc.date,docs,current)[0];
 assert.equal(run([]).state,'blocked');assert.equal(run([{...doc,status:'disabled:validated'}]).state,'blocked');
 for(const patch of [{gfAfter:14},{agency:'AUTRE AGENCE'},{job:'AUTRE EMPLOI'},{effective:'2026-03-01'}])assert.equal(run([{...doc,events:[{...odj,...patch}]}]).state,'blocked');
 assert.equal(run([doc,{...doc,id:'odj-2'}]).state,'blocked');
 assert.equal(run([doc],{...rd,nrAfter:230}).state,'blocked');
 const identities=[{name:rd.name,nni:'Z90123',source:'rup',date:'2026-01-01'},{name:rd.name,nni:'Z90124',source:'rup',date:'2026-01-01'}];
 assert.equal(run([doc],rd,{...data,cspIdentities:identities}).state,'blocked');
 assert.equal(run([{...doc,events:[{...odj,nrAfter:undefined}]}]).nrAfter,undefined);
});
