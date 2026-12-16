import test from 'node:test';
import assert from 'node:assert/strict';
import {CSP_SOURCE,deduplicateCsp,prepareCsp,projectCsp,latestAnnual,validDate,validateCspEvent,cspManualExtractionIssue} from '../src/lib/csp.ts';
import {snapshot,defaultMovementPhotographs} from '../src/lib/agents.ts';
import {agentProgression} from '../src/lib/agent-progression.ts';
import {agentPayroll} from '../src/lib/agent-payroll.ts';
import type {AgentData} from '../src/lib/agents.ts';
import type {CspEvent,CspImport} from '../src/lib/csp.ts';
const source={id:'annual',date:'2025-12-31',seniorityDate:'2025-12-31',name:'Annual',label:'Annual',sheet:'Rows',hash:'',primary:true,rows:2,agents:2,confidence:''};
const base:AgentData={sources:[source],records:[{id:'a',source:'annual',row:1,agentId:'A12345',nni:'A12345',name:'DUPONT ALICE',gf:9,nr:200,gfDate:'2021-01-01',nrDate:'2023-01-01',agency:'AMTC',job:'Technicien',college:'maitrise',sex:'F',entryIEG:'2000-01-01'},{id:'b',source:'annual',row:2,agentId:'B12345',nni:'B12345',name:'MARTIN BOB',gf:8,nr:180,agency:'AMTE',college:'maitrise'}],events:[],issues:[],updated:''};
const event=(overrides:Partial<CspEvent>={}):CspEvent=>({id:'one',name:'DUPONT ALICE',agentId:'A12345',kind:'reclassement',effective:'2026-01-01',gfDelta:1,page:1,selected:true,...overrides});
const imported=(events:CspEvent[],overrides:Partial<CspImport>={}):CspImport=>({id:'csp-one',name:'RD',date:'2026-03-24',status:'validated',created:'2026-03-25',events,...overrides});
const current=(data:AgentData,id='A12345')=>snapshot(data,CSP_SOURCE).find(r=>r.agentId===id)!;

test('reclassement is +1 GF and +10 NR; avancement +1 NR is +5; observations and unmentioned agents remain intact',()=>{
 const copy=structuredClone(base);const events=[event(),event({id:'two',kind:'avancement',gfDelta:undefined,nrSteps:1,effective:'2026-02-01',agency:'OLD OBSERVED AGENCY'})];
 const p=projectCsp(base,[imported(events)],'2026-03-24');assert.equal(current(p.data).gf,10);assert.equal(current(p.data).nr,215);assert.equal(current(p.data).agency,'AMTC');assert.equal(current(p.data,'B12345').nr,180);assert.deepEqual(base,copy);assert.equal(snapshot(p.data,'annual')[0].nr,200);
 const history=agentProgression(p.data,CSP_SOURCE,true)!;assert.equal(history.passages?.nr.length,2);assert.equal(history.passages?.gf.length,1);
});
test('internal nominations infer two NR steps for one or two GF; explicit NR instructions remain unchanged',()=>{
 const e=event({kind:'nomination',gfDelta:1,agency:'AMTE',job:'Responsable'});
 for(const delta of [1,2]){const movement={...e,gfDelta:delta};const ready=prepareCsp(base,[movement])[0];assert.equal(ready.state,'ready');assert.equal(ready.after?.gf,9+delta);assert.equal(ready.after?.nr,210);assert.match(ready.problem,/Nomination interne/);const applied=current(projectCsp(base,[imported([movement])],'2026-06-01').data);assert.equal(applied.nr,210);assert.equal(applied.gf,9+delta);}
 assert.equal(prepareCsp(base,[{...e,gfDelta:3}])[0].state,'blocked');
 assert.equal(prepareCsp({...base,records:base.records.map(r=>({...r,nr:undefined}))},[e])[0].state,'blocked');
 assert.equal(prepareCsp(base,[{...e,agentId:'Z00001',name:'EXEMPLE EXTERNE',newAgent:true,gfBefore:8,nrBefore:120}])[0].state,'blocked');
 let p=projectCsp(base,[imported([{...e,nrAfter:200}])],'2026-06-01');assert.equal(current(p.data).nr,200);assert.equal(current(p.data).gf,10);assert.equal(current(p.data).agency,'AMTE');
 p=projectCsp(base,[imported([{...e,nrAfter:225}])],'2026-06-01');assert.equal(current(p.data).nr,225);
 p=projectCsp(base,[imported([{...e,nrConfirmed:true}])],'2026-06-01');assert.equal(current(p.data).nr,200);
});
test('effective date controls application, future and covered decisions do not inflate annual data',()=>{
 const events=[event({effective:'2025-12-01'}),event({id:'later',effective:'2026-09-01'})];
 assert.equal(current(projectCsp(base,[imported(events)],'2026-03-24').data).nr,200);
 assert.equal(current(projectCsp(base,[imported(events)],'2026-10-01').data).nr,210);
 assert.equal(prepareCsp(base,[events[0]])[0].state,'covered');
 const newer={...base,sources:[source,{...source,id:'new',date:'2026-12-31',seniorityDate:'2026-12-31'}],records:[...base.records,{...base.records[0],source:'new',gf:10,nr:210}]};
 assert.equal(current(projectCsp(newer,[imported(events)],'2027-01-01').data).nr,210);
 assert.equal(current(projectCsp(newer,[imported(events)],'2026-10-01').data).nr,210);
});
test('complete annual photograph wins over a newer partial file; projections never become annual movement references',()=>{
 const data={...base,sources:[...base.sources,{...source,id:'partial',primary:false,status:'validated',date:'2026-04-01'}]};assert.equal(latestAnnual(data)?.id,'annual');
 const p=projectCsp(data,[imported([event()])],'2026-06-01');assert.equal(defaultMovementPhotographs(p.data.sources).latest?.id,'annual');
});
test('same decision on two pages or imports applies once, but distinct salary reasons can accumulate',()=>{
 const e=event({kind:'posthume',gfDelta:undefined,nrSteps:2});const compact=deduplicateCsp([e,{...e,id:'again',page:2}]);assert.equal(compact.length,1);assert.deepEqual(compact[0].pages,[1,2]);
 const p=projectCsp(base,[imported([e]),imported([e],{id:'second',created:'2026-04-01'})],'2026-06-01');assert.equal(current(p.data).nr,210);
 assert.equal(prepareCsp(base,[e],[imported([e])])[0].state,'duplicate');
 const plus=event({id:'different',kind:'mesure',gfDelta:undefined,nrSteps:1});assert.equal(current(projectCsp(base,[imported([e,plus])],'2026-06-01').data).nr,215);
});
test('disabled and draft RD do not affect projections; disabling an earlier prerequisite exposes an explicit inconsistency',()=>{
 assert.equal(projectCsp(base,[imported([event()],{status:'review'})]).data,base);assert.equal(projectCsp(base,[imported([event()],{status:'disabled:validated'})]).data,base);
 const e=event({id:'second',kind:'nomination',effective:'2026-04-01',gfDelta:0,gfBefore:10,nrBefore:210,nrAfter:220});
 const result=projectCsp(base,[imported([e])],'2026-06-01');assert.equal(result.issues.length,1);assert.equal(current(result.data).nr,200);
});
test('ambiguous names require explicit NNI and missing agents cannot become arrivals from salary-only decisions',()=>{
 const ambiguous={...base,records:[...base.records,{...base.records[1],name:'DUPONT ALICE'}]};assert.equal(prepareCsp(ambiguous,[event({agentId:undefined})])[0].state,'blocked');
 assert.equal(prepareCsp(base,[event({agentId:undefined,name:'ALICE DUPONT'})])[0].agentId,'A12345');
 assert.equal(prepareCsp(base,[event({agentId:'C12345',newAgent:true})])[0].state,'blocked');
 const arrival=event({id:'new',kind:'admission',agentId:'C12345',newAgent:true,name:'NOUVELLE CLAIRE',gfDelta:undefined,gfAfter:8,agency:'AMTE',job:'Technicien'});const p=projectCsp(base,[imported([arrival])],'2026-06-01');assert.equal(snapshot(p.data,CSP_SOURCE).length,3);assert.equal(current(p.data,'C12345').nr,undefined);
});
test('updated payroll and exports share GF, NR, college, sex filters and agency residence; annual payroll is unchanged',()=>{
 const e=event({kind:'nomination',gfDelta:3,nrAfter:220,agency:'AMTE',job:'Cadre'});const p=projectCsp(base,[imported([e])],'2026-06-01');
 const config={rates:{'1.24':{'200':Array(12).fill(20000)},'1.245':{'220':Array(12).fill(24000)}},bonusRows:{'9':{rpc:null,rpem:100,pvpa:null},'12':{rpc:200,rpem:null,pvpa:34700}},gridDate:'2026-01-01',bonusReferenceYear:2025};
 const annual=agentPayroll(p.data,'annual','agency',config,{sex:'femmes'})!,actual=agentPayroll(p.data,CSP_SOURCE,'agency',config,{sex:'femmes',college:'cadres'})!;
 assert.equal(annual.rows[0].nr,200);assert.equal(actual.rows.length,1);assert.equal(actual.rows[0].gf,12);assert.equal(actual.rows[0].nr,220);assert.equal(actual.rows[0].residence,'1.245');assert.equal(actual.rows[0].monthlyCents,24000);
});
test('invalid date, values, identifiers and an incomplete relative decision cannot be accepted',()=>{
 assert.equal(validDate('2026-02-30'),false);assert.equal(validateCspEvent(event({agentId:'arbitrary'})),false);assert.equal(validateCspEvent(event({gfDelta:-1})),false);assert.equal(validateCspEvent(event({selected:false,effective:''})),true);
 assert.equal(prepareCsp(base,[event({gfDelta:undefined})])[0].state,'blocked');assert.equal(prepareCsp(base,[event({kind:'avancement',gfDelta:undefined,nrSteps:undefined})])[0].state,'blocked');
});

test('partial validation publishes only approved events and retains legacy fully validated imports',async()=>{
 const {activeCspEvents,cspProgress}=await import('../src/lib/csp-validation.ts');
 const ready=event({kind:'avancement',gfDelta:undefined,nrSteps:1,approved:true});const pending=event({id:'pending',kind:'nomination',effective:'2026-04-01',gfDelta:1});
 const detail={perEventValidation:true,events:[ready,pending]};assert.deepEqual(cspProgress('validated',detail),{approved:1,pending:1,partial:true});
 const p=projectCsp(base,[imported(activeCspEvents(detail))],'2026-06-01');assert.equal(current(p.data).nr,205);assert.equal(current(p.data).gf,9);assert.equal(p.issues.length,0);
 assert.equal(activeCspEvents({events:[ready,pending]}).length,2);assert.equal(activeCspEvents(detail).length,1);
});

test('one salary measure defaults to one NR and ignores unrelated snapshot conflicts',()=>{
 const measure=event({kind:'mesure',gfDelta:undefined,nrSteps:undefined});
 assert.equal(prepareCsp(base,[measure])[0].state,'ready');assert.equal(prepareCsp(base,[measure])[0].after?.nr,205);
 const conflicting={...base,records:[...base.records,{...base.records[0],id:'different-date',gfDate:'2022-01-01',m3e:'F'}]};
 const result=prepareCsp(conflicting,[measure])[0];assert.equal(result.state,'ready');assert.equal(result.after?.nr,205);
 assert.equal(prepareCsp(base,[{...measure,nrSteps:2}])[0].after?.nr,210);
 const badNR={...base,records:[...base.records,{...base.records[0],id:'different-nr',nr:205}]};assert.equal(prepareCsp(badNR,[measure])[0].state,'blocked');assert.match(prepareCsp(badNR,[measure])[0].problem,/NR/);
});
test('admission can be integrated without inventing an entry NR; identity and confirmed arrival remain necessary',()=>{
 const admission=event({name:'NOUVELLE CLAIRE',agentId:'C12345',kind:'admission',newAgent:true,gfDelta:undefined,gfAfter:8,agency:'AMTE',job:'Technicien'});
 assert.equal(prepareCsp(base,[admission])[0].state,'ready');assert.equal(prepareCsp(base,[admission])[0].after?.nr,undefined);
 assert.equal(prepareCsp(base,[{...admission,nrAfter:160}])[0].after?.nr,160);
 assert.equal(prepareCsp(base,[{...admission,newAgent:false}])[0].state,'blocked');assert.equal(prepareCsp(base,[{...admission,agentId:undefined}])[0].state,'blocked');
});


test('transfer quoting a pre-award salary keeps the independently validated award',()=>{
 const advance=event({id:'award',kind:'avancement',gfDelta:undefined,nrSteps:1,gfBefore:9,nrBefore:200,nrAfter:205,approved:true});
 const transfer=event({id:'transfer',kind:'mutation',gfDelta:0,nrSteps:0,gfBefore:9,gfAfter:9,nrBefore:200,nrAfter:200,agency:'AMTE',job:'Nouvel emploi'});
 for(const effective of ['2026-01-01','2026-02-01']){
  const move={...transfer,effective};
  const preview=prepareCsp(base,[advance,move]);assert.equal(preview[1].state,'ready');assert.equal(preview[1].before?.nr,205);assert.equal(preview[1].after?.nr,205);
  const prior=imported([advance]);assert.equal(prepareCsp(base,[move],[prior])[0].state,'ready');
  const result=projectCsp(base,[imported([advance,move])],'2026-06-01');assert.deepEqual(result.issues,[]);assert.equal(current(result.data).nr,205);assert.equal(current(result.data).agency,'AMTE');assert.equal(current(result.data).nrDate,advance.effective);
  const reversed=projectCsp(base,[imported([move,advance])],'2026-06-01');assert.deepEqual(reversed.issues,[]);assert.equal(current(reversed.data).nr,205);assert.equal(current(reversed.data).agency,'AMTE');
 }
 assert.equal(prepareCsp(base,[transfer])[0].after?.nr,200);
 for(const patch of [{nrBefore:195,nrAfter:195},{nrAfter:210},{nrSteps:1},{gfBefore:8,gfAfter:8}])assert.equal(prepareCsp(base,[advance,{...transfer,...patch}])[1].state,'blocked');
 assert.equal(prepareCsp(base,[advance,{...transfer,nrAfter:205}])[1].after?.nr,205);
 const other=event({id:'nomination',kind:'nomination',gfDelta:0,nrAfter:210});assert.equal(prepareCsp(base,[other,transfer])[1].state,'blocked');
});


test('manual reclassement exception preserves the documented NR without changing the automatic rule',()=>{
 const standard=event({gfBefore:9,gfAfter:10,nrBefore:200,nrAfter:200});
 assert.equal(prepareCsp(base,[standard])[0].state,'blocked');
 const confirmed={...standard,reclassementNRConfirmed:true};
 assert.equal(validateCspEvent(confirmed),true);
 const preview=prepareCsp(base,[confirmed])[0];
 assert.equal(preview.state,'ready');assert.equal(preview.after?.gf,10);assert.equal(preview.after?.nr,200);
 const projected=projectCsp(base,[imported([confirmed])],'2026-06-01');
 assert.deepEqual(projected.issues,[]);assert.equal(current(projected.data).gf,10);assert.equal(current(projected.data).nr,200);
 assert.equal(current(projected.data).nrDate,'2023-01-01');
 const automatic=prepareCsp(base,[event()])[0];assert.equal(automatic.after?.nr,210);
 assert.equal(prepareCsp(base,[{...confirmed,gfAfter:11}])[0].state,'blocked');
 assert.equal(prepareCsp(base,[{...confirmed,nrBefore:195}])[0].state,'blocked');
 assert.equal(prepareCsp(base,[{...confirmed,extractionIssue:'Pages à vérifier'}])[0].state,'blocked');
 assert.equal(prepareCsp(base,[{...confirmed,nrSteps:2}])[0].state,'blocked');
 for(const invalid of [{nrBefore:undefined},{nrAfter:undefined},{nrAfter:199},{nrAfter:202},{kind:'nomination'},{reclassementNRConfirmed:'yes'}])assert.equal(validateCspEvent({...confirmed,...invalid}),false);
 assert.equal(prepareCsp(base,[{...confirmed,nrAfter:205}])[0].after?.nr,205);
});


test('confirming a reclassement exception resolves its parser warning, while other issues remain blocking',()=>{
 const warning='progression NR différente de la règle de reclassement. Vérifier le document et corriger la ligne.';
 const parsed=event({gfBefore:9,gfAfter:10,nrBefore:200,nrAfter:200,extractionIssue:warning});
 assert.equal(prepareCsp(base,[parsed])[0].state,'blocked');
 const confirmed={...parsed,reclassementNRConfirmed:true};
 assert.equal(prepareCsp(base,[confirmed])[0].state,'ready');
 assert.equal(prepareCsp(base,[{...confirmed,effective:'2025-01-01'}])[0].state,'covered');
 const projection=projectCsp(base,[imported([confirmed])],'2026-06-01');
 assert.deepEqual(projection.issues,[]);assert.equal(current(projection.data).nr,200);assert.equal(current(projection.data).gf,10);
 for(const issue of ['GF avant absent ou illisible ; '+warning,'progression NR différente de la règle de reclassement ; GF après absent ou illisible. Vérifier le document et corriger la ligne.'])assert.equal(prepareCsp(base,[{...confirmed,extractionIssue:issue}])[0].state,'blocked');
 assert.equal(prepareCsp(base,[{...confirmed,reclassementNRConfirmed:false}])[0].state,'blocked');
});

test('mutation salary values from an explicitly checked ODJ retain salary history safeguards',()=>{
 const mutation=event({id:'odj-mutation',kind:'mutation',gfDelta:0,nrSteps:0,effective:'2026-10-23',
  gfBefore:9,nrBefore:200,gfAfter:10,nrAfter:215,agency:'AMTE',job:'Nouvel emploi',
  extractionIssue:'mutation d’office avec changement de GF ou de NR. Vérifier le document et corriger la ligne.'});
 assert.equal(prepareCsp(base,[mutation])[0].state,'blocked');
 const checked={...mutation,mutationSalaryConfirmed:true};
 assert.equal(validateCspEvent(checked),true);
 const preview=prepareCsp(base,[checked])[0];
 assert.equal(preview.state,'ready');assert.equal(preview.after?.gf,10);assert.equal(preview.after?.nr,215);
 const projected=projectCsp(base,[imported([checked])],'2026-11-02');
 assert.deepEqual(projected.issues,[]);
 assert.equal(current(projected.data).gf,10);assert.equal(current(projected.data).nr,215);
 assert.equal(prepareCsp(base,[{...checked,mutationSalaryConfirmed:false}])[0].state,'blocked');
 assert.equal(validateCspEvent({...checked,nrAfter:undefined}),false);
 assert.equal(prepareCsp(base,[{...checked,extractionIssue:'destination de la mutation absente. Vérifier le document et corriger la ligne.'}])[0].state,'blocked');
 assert.equal(prepareCsp(base,[{...checked,nrSteps:1}])[0].state,'blocked');
 const differentReference={...checked,gfBefore:8,nrBefore:180,gfAfter:9,nrAfter:185};
 assert.equal(prepareCsp(base,[differentReference])[0].state,'ready');
 assert.equal(prepareCsp(base,[{...differentReference,mutationSalaryConfirmed:false}])[0].state,'blocked');
});

test('mutation discrepancy uses only one persistent salary confirmation, unrelated errors remain visible',()=>{
 const row=event({kind:'mutation',gfDelta:0,gfBefore:9,gfAfter:10,nrBefore:200,nrAfter:215,
  extractionIssue:'mutation d’office avec changement de GF ou de NR. Vérifier le document et corriger la ligne.'});
 assert.equal(cspManualExtractionIssue(row),undefined);
 assert.equal(prepareCsp(base,[row])[0].state,'blocked');
 const confirmed={...row,mutationSalaryConfirmed:true};
 assert.equal(cspManualExtractionIssue(confirmed),undefined);
 assert.equal(prepareCsp(base,[confirmed])[0].state,'ready');
 const mixed={...confirmed,extractionIssue:row.extractionIssue+' ; destination de la mutation absente. Vérifier le document et corriger la ligne.'};
 assert.match(cspManualExtractionIssue(mixed)||'',/destination de la mutation absente/);
 assert.equal(prepareCsp(base,[mixed])[0].state,'blocked');
 const constant=event({kind:'mutation',gfDelta:0,gfBefore:9,gfAfter:9,nrBefore:200,nrAfter:200});
 assert.equal(prepareCsp(base,[constant])[0].state,'ready');
});

test('verified RD + same-day overlapping ODJ + later distinct NR award replay once regardless of import order',()=>{
 const annual={...base,records:base.records.map(r=>r.agentId==='A12345'?{...r,gf:9,nr:200}:r)};
 const rdReclass=event({id:'rd-reclass',gfDelta:1,approved:true,recordedBefore:{gf:9,nr:200},recordedAfter:{gf:10,nr:210}});
 const rdAward=event({id:'rd-award',kind:'avancement',gfDelta:undefined,nrSteps:1,approved:true,recordedBefore:{gf:10,nr:210},recordedAfter:{gf:10,nr:215}});
 const oldReclass=event({id:'cr-reclass',gfBefore:9,gfAfter:10,nrBefore:215,gfDelta:1,approved:true,recordedBefore:{gf:10,nr:215}});
 const oldAward=event({id:'cr-award',kind:'avancement',gfDelta:undefined,nrSteps:1,gfBefore:9,nrBefore:210,nrAfter:215,approved:true,recordedBefore:{gf:10,nr:215}});
 const overlap=event({id:'cr-overlap',kind:'avancement',gfDelta:undefined,nrSteps:2,gfBefore:9,nrBefore:200,nrAfter:210,approved:true,recordedBefore:{gf:9,nr:200},recordedAfter:{gf:9,nr:210}});
 const rows=[
  imported([oldReclass,oldAward],{id:'old-cr',documentType:'cr',created:'2026-02-01'}),
  imported([rdReclass,rdAward],{id:'confirmed-rd',documentType:'rd',created:'2026-02-02'}),
  imported([overlap],{id:'late-cr',documentType:'cr',created:'2026-02-03'})
 ];
 for(const docs of [rows,[rows[2],rows[0],rows[1]]]){
  const result=projectCsp(annual,docs,'2026-11-02');
  assert.deepEqual(result.issues,[]);
  assert.equal(current(result.data).gf,10);
  assert.equal(current(result.data).nr,215);
 }
});

import {cspDisabledStatus,cspCanPurge} from '../src/lib/csp-validation.ts';
test('un brouillon CSP peut être désactivé avant suppression sans devenir validé',()=>{
 assert.equal(cspDisabledStatus('review'),'disabled:review');
 assert.equal(cspDisabledStatus('validated'),'disabled:validated');
 assert.equal(cspDisabledStatus('disabled:review'),null);
 assert.equal(cspCanPurge('review'),false);
 assert.equal(cspCanPurge('validated'),false);
 assert.equal(cspCanPurge('disabled:review'),true);
 assert.equal(cspCanPurge('disabled:validated'),true);
});

 test('historical titularisations are ready without replaying salary or career, including legacy imports',()=>{
 const original=structuredClone(base);
 for(const gfDelta of [undefined,0]){
  const e=event({kind:'titularisation',effective:'2025-09-01',gfDelta,gfBefore:9,gfAfter:9,nrBefore:200,nrAfter:200});
  const preview=prepareCsp(base,[e])[0];assert.equal(preview.state,'ready');assert.match(preview.problem,/sans réapplication/);
  assert.equal(prepareCsp(base,[e],[imported([e])])[0].state,'duplicate');
  const p=projectCsp(base,[imported([e])],'2026-03-24');const r=current(p.data);
  assert.equal(r.gf,9);assert.equal(r.nr,200);assert.equal(r.entryIEG,'2000-01-01');
  assert.equal(prepareCsp(base,[{...e,nrAfter:205}])[0].state,'blocked');
  assert.equal(prepareCsp(base,[{...e,extractionIssue:'Lecture incertaine'}])[0].state,'blocked');
 }
 assert.deepEqual(base,original);
 });


import {initialSA,flattenSA,type SARow,type SADoc} from '../src/lib/services-actifs.ts';
const saRow=(overrides:Partial<SARow>={}):SARow=>({year:2025,page:1,line:1,name:'AGENT TEST',agency:'AMTC',service:'MS',college:'Maîtrise',job:'RA',family:'36',grid:'24',as:'',sd:'',rate:40,nature:'SA critères 2012',start:'01-01',end:'31-12',note:'',...overrides});
const saDoc=(id:string,meeting:string,rows:SARow[]):SADoc=>({id,name:id,meeting,rows,pages:[1],warnings:[],saved:meeting});
test('services civils: explicit later correction replaces only exact period',()=>{
 const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow(),saRow({name:'AUTRE AGENT'})]),saDoc('csp-new','2026-09-29',[saRow({rate:60,correction:true})])];
 const result=flattenSA(s,new Set(['csp-old','csp-new']));
 assert.equal(result.filter(r=>r.superseded).length,1);
 assert.equal(result.filter(r=>!r.superseded).length,2);
 assert.equal(result.find(r=>r.rate===60)?.status,'Conforme');
 assert.equal(flattenSA(s,new Set(['csp-old'])).filter(r=>r.superseded).length,0);
});
test('services civils: overlapping periods are ambiguous, later complete identical period wins without marker',()=>{
 const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow()]),saDoc('csp-new','2026-09-29',[saRow({rate:60,correction:true,start:'01-07'})])];
 let result=flattenSA(s,new Set(['csp-old','csp-new']));
 assert.equal(result.filter(r=>r.superseded).length,0);
 assert.equal(result.filter(r=>r.status==='À vérifier').length,2);
 s.docs[1].rows=[saRow({rate:60})];
 result=flattenSA(s,new Set(['csp-old','csp-new']));
 assert.equal(result.filter(r=>r.superseded).length,1);
 assert.equal(result.find(r=>!r.superseded)?.rate,60);
});
test('services civils: meeting date priority is independent of import order and preserves prior periods',()=>{
 const s=initialSA();
 s.docs=[saDoc('csp-new','2026-12-01',[saRow({start:'01-07',rate:60})]),saDoc('csp-old','2026-06-23',[saRow({end:'30-06'}),saRow({start:'01-07'})]),saDoc('csp-mid','2026-09-29',[saRow({start:'01-07',rate:50})])];
 const result=flattenSA(s,new Set(s.docs.map(d=>d.id)));
 assert.equal(result.filter(r=>r.superseded).length,2);
 assert.deepEqual(result.filter(r=>!r.superseded).map(r=>r.rate).sort(),[40,60]);
});
test('services civils: same-occupation same-date conflicts, missing dates and incomplete rates require review',()=>{
 for(const [date,patch] of [
  ['2026-06-23',{rate:60}],['',{rate:60}],['2026-09-29',{rate:null}]
 ] as [string,Partial<SARow>][]){
  const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow()]),saDoc('csp-new',date,[saRow(patch)])];
  const result=flattenSA(s,new Set(['csp-old','csp-new']));
  assert.equal(result.filter(r=>r.superseded).length,0);
  assert.equal(result.filter(r=>r.status==='À vérifier').length,2);
 }
});

test('services civils: distinct employment contexts of namesakes are checked independently without replacement',()=>{
 for(const patch of [
  {agency:'AMTO'},{college:'Cadres'},{service:'Autre service'},{job:'Autre emploi'},{job:'RP',family:'34',grid:'47',rate:40}
 ] as Partial<SARow>[]){
  for(const date of ['2026-06-23','2026-09-29']){
   const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow({rate:60})]),saDoc('csp-new',date,[saRow({rate:60,...patch})])];
   const result=flattenSA(s,new Set(['csp-old','csp-new']));
   assert.equal(result.length,2);
   assert.ok(result.every(r=>!r.superseded&&r.status==='Conforme'&&r.identityNote.includes('rattachement professionnel différent')));
  }
 }
});
test('services civils: homonyms preserve real rate deviations and unknown reference checks',()=>{
 const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow({rate:60})]),saDoc('csp-new','2026-09-29',[saRow({job:'RP',family:'34',grid:'47',rate:30}),saRow({job:'Autre',family:'999',grid:'999',rate:50})])];
 const result=flattenSA(s,new Set(['csp-old','csp-new']));
 assert.deepEqual(result.map(r=>r.status),['Conforme','Taux inférieur','À vérifier']);
 assert.ok(result.every(r=>!r.superseded));
});
test('services civils: equal rates for indistinguishable namesakes do not block rate control',()=>{
 const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow({rate:60,note:'A'}),saRow({rate:60,note:'B'})])];
 const result=flattenSA(s,new Set(['csp-old']));
 assert.equal(result.length,2);assert.ok(result.every(r=>r.status==='Conforme'&&!r.superseded&&r.identityNote.includes('identité ou doublon')));
});
test('services civils: replacement stays within one employment context even with a namesake',()=>{
 const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow(),saRow({agency:'AMTO',rate:60})]),saDoc('csp-new','2026-09-29',[saRow({rate:60})])];
 const result=flattenSA(s,new Set(['csp-old','csp-new']));
 assert.equal(result.filter(r=>r.superseded).length,1);
 assert.ok(result.filter(r=>!r.superseded).every(r=>r.status==='Conforme'));
 assert.equal(result.find(r=>r.superseded)?.agency,'AMTC');
});

test('services civils: a later full-year declaration at unchanged rate supersedes its contained period',()=>{
 const s=initialSA();s.docs=[saDoc('csp-new','2026-09-29',[saRow({rate:65,sd:'X'})]),saDoc('csp-old','2026-06-23',[saRow({rate:65,sd:'X',end:'07-09'}),saRow({name:'AUTRE AGENT',rate:60})])];
 const active=new Set(s.docs.map(d=>d.id));
 const result=flattenSA(s,active);
 assert.equal(result.filter(r=>r.superseded).length,1);
 assert.equal(result.find(r=>r.superseded)?.end,'07-09');
 const retained=result.find(r=>r.name==='AGENT TEST'&&!r.superseded);
 assert.equal(retained?.end,'31-12');assert.equal(retained?.expected,60);assert.equal(retained?.delta,5);assert.equal(retained?.status,'Taux supérieur');
 assert.equal(result.find(r=>r.name==='AUTRE AGENT')?.status,'Conforme');
 const restored=flattenSA(s,new Set(['csp-old']));
 assert.equal(restored.find(r=>r.name==='AGENT TEST')?.status,'Taux supérieur');
 assert.equal(restored.find(r=>r.name==='AGENT TEST')?.end,'07-09');
});
test('services civils: an extended period cannot replace an older period with different rate conditions or ambiguous predecessors',()=>{
 for(const patch of [{rate:60},{sd:''},{as:'X'},{nature:'Autre nature'},{start:'01-03'}] as Partial<SARow>[]){
  const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow({rate:65,sd:'X',end:'07-09'})]),saDoc('csp-new','2026-09-29',[saRow({rate:65,sd:'X',...patch})])];
  const result=flattenSA(s,new Set(s.docs.map(d=>d.id)));
  assert.equal(result.filter(r=>r.superseded).length,0);
  assert.equal(result.filter(r=>r.status==='À vérifier').length,2);
 }
 const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[saRow({rate:65,sd:'X',end:'07-09'}),saRow({rate:65,sd:'X',start:'08-09'})]),saDoc('csp-new','2026-09-29',[saRow({rate:65,sd:'X'})])];
 assert.equal(flattenSA(s,new Set(s.docs.map(d=>d.id))).filter(r=>r.superseded).length,0);
});

test('services civils: same-slip contained sedentary period is replaced by the full year',()=>{
 const s=initialSA();const full=saRow({job:'CONTROLEUR GESTION',family:'01V15',grid:'',rate:0,nature:'SSéd critères 2012'});
 s.docs=[saDoc('csp-one','2026-06-05',[{...full,end:'17-08'},full])];
 const result=flattenSA(s,new Set(['csp-one']));
 assert.equal(result.filter(r=>r.superseded).length,1);
 assert.equal(result.find(r=>!r.superseded)?.status,'Conforme');
 assert.equal(result.find(r=>!r.superseded)?.end,'31-12');
});
test('services civils: identical contained lines repeated across slips preserve disjoint periods',()=>{
 const s=initialSA();const rows=[saRow({rate:60,end:'21-01'}),saRow({rate:60,start:'22-01',end:'28-11'}),saRow({rate:60,start:'22-01'})];
 s.docs=[saDoc('csp-old','2026-06-23',rows),saDoc('csp-new','2026-09-29',rows)];
 const result=flattenSA(s,new Set(s.docs.map(d=>d.id)));
 assert.equal(result.length,3);assert.equal(result.filter(r=>r.superseded).length,1);
 assert.equal(result.find(r=>r.superseded)?.end,'28-11');
 assert.ok(result.filter(r=>!r.superseded).every(r=>r.status==='Conforme'));
});
test('services civils: later contiguous split with same SdM reference replaces whole-year declaration',()=>{
 const s=initialSA();const full=saRow({job:'TECH DE MAINT',family:'17',grid:'1',rate:100});
 s.docs=[saDoc('csp-old','2026-06-23',[full]),saDoc('csp-new','2026-09-29',[{...full,end:'30-09'},{...full,start:'01-10',job:'TECH MAIN CONFIRME'}])];
 const active=new Set(s.docs.map(d=>d.id));const result=flattenSA(s,active);
 assert.equal(result.filter(r=>r.superseded).length,1);
 assert.equal(result.find(r=>r.superseded)?.replacementKeys.length,2);
 assert.ok(result.filter(r=>!r.superseded).every(r=>r.status==='Conforme'));
 assert.equal(flattenSA(s,new Set(['csp-old'])).find(r=>!r.superseded)?.end,'31-12');
});
test('services civils: incomplete, overlapping or contradictory splits do not supersede original',()=>{
 const full=saRow({job:'TECH DE MAINT',family:'17',grid:'1',rate:100});
 for(const patch of [{start:'02-10'},{start:'29-09'},{rate:95},{family:'36',grid:'24'},{sd:'X'},{agency:'AMTO'}] as Partial<SARow>[]){
  const s=initialSA();s.docs=[saDoc('csp-old','2026-06-23',[full]),saDoc('csp-new','2026-09-29',[{...full,end:'30-09'},{...full,start:'01-10',job:'TECH MAIN CONFIRME',...patch}])];
  assert.equal(flattenSA(s,new Set(s.docs.map(d=>d.id))).filter(r=>r.superseded).length,0);
 }
});
test('services civils: contradictory same-slip contained declarations remain active',()=>{
 const s=initialSA();s.docs=[saDoc('csp-one','2026-06-05',[saRow({rate:60,end:'17-08'}),saRow({rate:65})])];
 const result=flattenSA(s,new Set(['csp-one']));
 assert.equal(result.filter(r=>r.superseded).length,0);assert.ok(result.every(r=>r.status==='À vérifier'));
});

test('services civils: inconsistent nature labels remain observations when the rate matches the reference',()=>{
 const s=initialSA();const rp=saRow({job:'RESP DE PRESTATION',family:'34',grid:'47',rate:40});
 s.docs=[saDoc('csp-one','2026-06-23',[{...rp,end:'30-09'},{...rp,start:'01-10',end:'30-11',nature:'SSéd critères 2012'},{...rp,start:'01-12',job:"CHEF D'ATL",family:'10V15',grid:'',rate:0,nature:'SSéd critères 2012'}])];
 const result=flattenSA(s,new Set(['csp-one']));
 assert.ok(result.every(r=>r.status==='Conforme'));
 assert.equal(result.find(r=>r.start==='01-10')?.delta,0);
 assert.match(result.find(r=>r.start==='01-10')?.reason||'',/Nature des services incohérente/);
});
test('services civils: nature label never masks genuine rate deviations or missing references',()=>{
 const s=initialSA();const rp=saRow({job:'RESP DE PRESTATION',family:'34',grid:'47',nature:'SSéd critères 2012'});
 s.docs=[saDoc('csp-one','2026-06-23',[{...rp,name:'TEST A',rate:30},{...rp,name:'TEST B',rate:50},{...rp,name:'TEST C',family:'999',rate:40},{...rp,name:'TEST D',family:'10V15',grid:'',rate:0,nature:'SA critères 2012'}])];
 const result=flattenSA(s,new Set(['csp-one']));
 assert.deepEqual(result.map(r=>r.status),['Taux inférieur','Taux supérieur','À vérifier','Conforme']);
 assert.match(result[3].reason,/Nature des services incohérente/);
});

test('services civils: a missing end date does not invalidate another complete disjoint period',()=>{
 const s=initialSA();const manager=saRow({job:'MANAGER 1ERE LIGNE',family:'34',grid:'45',college:'Cadre',rate:30});
 s.docs=[saDoc('csp-one','2026-06-05',[{...manager,end:'16-03'},{...manager,start:'17-03',end:''}])];
 const result=flattenSA(s,new Set(['csp-one']));
 assert.equal(result[0].status,'Conforme');assert.equal(result[0].expected,30);
 assert.equal(result[1].status,'À vérifier');assert.match(result[1].reason,/Date de fin manquante/);
 assert.equal(result[1].end,'');assert.ok(result.every(r=>!r.superseded));
});
test('services civils: possible overlap with incomplete dates does not mask rate deviations or supersede rows',()=>{
 for(const patch of [{start:'01-03',end:''},{start:'',end:'31-12'},{start:'31-02',end:'31-12'},{start:'31-12',end:'01-01'}] as Partial<SARow>[]){
  const s=initialSA();
  s.docs=[saDoc('csp-one','2026-06-05',[saRow({rate:65}),saRow({rate:65,...patch})])];
  const result=flattenSA(s,new Set(['csp-one']));
  assert.equal(result[0].status,'Taux supérieur');assert.equal(result[0].delta,5);
  assert.equal(result[1].status,'À vérifier');assert.ok(result.every(r=>!r.superseded));
 }
});
test('services civils: complete conflicting dates still require review even with an incomplete additional line',()=>{
 const s=initialSA();s.docs=[saDoc('csp-one','2026-06-05',[saRow({rate:60}),saRow({rate:65}),saRow({rate:60,start:'17-03',end:''})])];
 const result=flattenSA(s,new Set(['csp-one']));
 assert.ok(result.every(r=>r.status==='À vérifier'&&!r.superseded));
});


// Same-date awards with an identical count are not duplicates when their
// independently validated documentary intervals form a consecutive chain.
function careerAward(id:string,before:number,after:number,patch:Partial<CspEvent>={}):CspEvent{
 return event({id,kind:'avancement',gfDelta:undefined,gfBefore:9,gfAfter:9,nrBefore:before,nrAfter:after,nrSteps:(after-before)/5,approved:true,recordedBefore:{gf:9,nr:before},recordedAfter:{gf:9,nr:after},...patch});
}
function careerDoc(id:string,date:string,type:'cr'|'rd',events:CspEvent[],evidenceEvents=events):CspImport{
 return imported(events,{id,name:id,date,created:date,status:'validated',documentType:type,evidenceEvents});
}
test('career replay applies two confirmed successive +1 NR awards even if ODJ and RD have the same January effect date',()=>{
 const first=careerAward('first',200,205),second=careerAward('second',205,210,{recordedAfter:undefined,acknowledgedByDocument:{id:'rd2',eventId:'relative',name:'RD 2',page:1,documentType:'rd'}});
 const docs=[careerDoc('rd2','2026-11-13','rd',[careerAward('relative',205,210,{gfBefore:undefined,gfAfter:undefined,nrBefore:undefined,nrAfter:undefined,recordedAfter:undefined})]),
  careerDoc('odj1','2026-03-05','cr',[first]),careerDoc('odj2','2026-11-13','cr',[],[second]),
  careerDoc('rd1','2026-03-05','rd',[careerAward('duplicate',200,205,{gfBefore:undefined,gfAfter:undefined,nrBefore:undefined,nrAfter:undefined})])];
 const immutable=structuredClone(docs);
 for(const source of [docs,docs.toReversed()]){const result=projectCsp(base,source,'2026-12-16');assert.equal(current(result.data).nr,210);assert.deepEqual(result.issues,[]);}
 assert.equal(snapshot(base,'annual')[0].nr,200);assert.deepEqual(docs,immutable);
 const withoutProof=docs.map(d=>d.id==='odj2'?{...d,status:'disabled:validated'}:d);
 assert.equal(current(projectCsp(base,withoutProof,'2026-12-16').data).nr,205);
 const contradictory=docs.map(d=>d.id==='rd2'?{...d,events:d.events.map(e=>({...e,recordedBefore:{gf:9,nr:215}})),evidenceEvents:d.events.map(e=>({...e,recordedBefore:{gf:9,nr:215}}))}:d);
 assert.equal(current(projectCsp(base,contradictory,'2026-12-16').data).nr,205);
});
test('career replay keeps exact ODJ/RD duplicates as a single NR and handles three consecutive distinct awards',()=>{
 const first=careerAward('same',200,205);
 const copies=[careerDoc('a','2026-03-05','cr',[first]),careerDoc('b','2026-06-05','cr',[{...first,id:'copy'}])];
 assert.equal(current(projectCsp(base,copies,'2026-12-16').data).nr,205);
 const chain=[careerDoc('one','2026-03-05','cr',[first]),careerDoc('two','2026-06-05','cr',[careerAward('second',205,210)]),careerDoc('three','2026-09-05','cr',[careerAward('third',210,215)])].map((d,i)=>({...d,created:'2026-12-0'+(3-i)}));
 assert.equal(current(projectCsp(base,chain,'2026-12-16').data).nr,215);
});
test('career replay replaces a linked earlier posthumous award with its explicitly approved correction',()=>{
 const earlier='2026-10-27T10:00:00Z',later='2026-10-29T10:00:00Z';
 const old=careerAward('old',200,210,{kind:'posthume',approvedAt:earlier,acknowledgedByDocument:{id:'rd',eventId:'rd-old',name:'RD',page:1,documentType:'rd'}});
 const replacement=careerAward('new',200,220,{kind:'posthume',approvedAt:later});
 const rd=careerAward('rd-old',200,210,{kind:'posthume',approvedAt:earlier,nrBefore:undefined,nrAfter:undefined,gfBefore:undefined,gfAfter:undefined});
 const docs=[careerDoc('rd','2026-03-20','rd',[rd]),careerDoc('odj','2026-03-20','cr',[replacement],[old,replacement])];
 const result=projectCsp(base,docs,'2026-12-16');assert.equal(current(result.data).nr,220);assert.deepEqual(result.issues,[]);
 assert.deepEqual(docs[1].evidenceEvents,[old,replacement]);
});
