import {constantNominationAdvancement} from './csp-constant-nomination.ts';
import {reclassementAdvancement} from './csp-reclassement-advancement.ts';
import {reclassementEvent} from './csp-reclassement-reference.ts';
import {cumulativeNomination} from './csp-cumulative.ts';
import {resolveNominationOutcomes} from './csp-nomination-outcomes.ts';
import {cspNameKey} from './csp-rup.ts';
import {normalName} from './agents.ts';
import {cspExtractionIssue,cspKey,cspNRSteps,validDate} from './csp.ts';
import type {CspEvent,CspAcknowledgement} from './csp.ts';

type Document={id:string;name:string;date:string;status:string;created?:string;detail:{documentType?:string;perEventValidation?:boolean;events?:CspEvent[];[key:string]:unknown};[key:string]:unknown};
const type=(row:Document)=>row.detail.documentType==='cr'?'cr':'rd';
const eligible=(e:CspEvent)=>e.selected&&!e.candidacy&&!cspExtractionIssue(e)&&!!e.agentId&&validDate(e.effective);
const key=(date:string,e:CspEvent)=>JSON.stringify([date,e.agentId,cspNameKey(e.name),e.kind,e.effective]);
const identity=(date:string,e:CspEvent)=>JSON.stringify([date,e.agentId,cspNameKey(e.name),e.kind]);
const acknowledgement=(e:CspEvent)=>e.acknowledgedByDocument||e.acknowledgedByRD;
const rdNameKey=(date:string,e:CspEvent)=>JSON.stringify([date,cspNameKey(e.name),e.kind]);
// Only established spelling variants, not approximate matching of job titles.
const admissionJob=(v:unknown)=>normalName(v).replace(/\bTRANS LOURD\b/g,'TRANSPORT LOURD').replace(/\bRESPONSABLE D ACTIVITES\b/g,'RESPONSABLE D ACTIVITE');
const sameAdmissionField=(field:string,a:unknown,b:unknown)=>field==='job'?admissionJob(a)===admissionJob(b):normalName(a)===normalName(b);

// Recognition of an ODJ by an already approved RD is display-only.
// The original ODJ row stays untouched, including its notes and audit trail.
function odjConfirmedByRd<T extends Document>(row:T,e:CspEvent,verified:Map<string,{row:T;event:CspEvent}[]>,rows:T[]):CspEvent|undefined{
 if(type(row)!=='cr'||!['review','validated'].includes(row.status)||!e.selected||e.approved||cspExtractionIssue(e)||e.nonRetained||e.nonRetainedByRD)return;
 if(!e.candidacy&&e.kind!=='admission')return;
 const candidates=(verified.get(rdNameKey(row.date,e))||[]).filter(({event:rd})=>!e.candidacy||rd.reference===e.reference);
 // Conflicting or repeated approvals cannot silently establish a correspondence.
 if(candidates.length!==1)return;
 const {row:source,event:rd}=candidates[0];
 if(e.agentId&&e.agentId!==rd.agentId)return;
 const same=(field:'agency'|'job'|'team')=>!e[field]||!!rd[field]&&normalName(e[field]!)===normalName(rd[field]!);
 if(!same('agency')||!same('job')||!same('team'))return;
 if(e.candidacy){
  if(e.kind!=='nomination'||!e.reference||!validDate(rd.effective)||e.effective!==''&&e.effective!==rd.effective||e.gfBefore===undefined||e.nrBefore===undefined)return;
  const gfBefore=rd.gfBefore??rd.recordedBefore?.gf??(rd.gfDelta===0?rd.recordedAfter?.gf:undefined);
  const nrBefore=rd.nrBefore??rd.recordedBefore?.nr??(rd.gfDelta===0&&!cspNRSteps(rd)?rd.recordedAfter?.nr:undefined);
  if(gfBefore!==e.gfBefore)return;
  if(nrBefore!==e.nrBefore){
   // A confirmed RD at constant GF/NR can retain a salary award from another meeting.
   // Preserve the original candidature and never replay the nomination or award.
   if(!rd.approved||rd.newAgent||!e.agentId||!rd.recordedBefore||!rd.recordedAfter||nrBefore!==rd.recordedBefore.nr||gfBefore!==rd.recordedBefore.gf||
    !constantNominationAdvancement(e,{...rd,state:'ready',problem:'',before:rd.recordedBefore,after:rd.recordedAfter},row.date,
     rows.filter(d=>d.date!==row.date).map(d=>({id:d.id,name:d.name,date:d.date,status:d.status,documentType:type(d),events:d.detail.events||[]}))))return;
  }
 }else{
  if(rd.kind!=='admission'||rd.newAgent!==true||!validDate(e.effective)||e.effective!==rd.effective||e.gfAfter===undefined||e.gfAfter!==(rd.gfAfter??rd.recordedAfter?.gf))return;
  if(e.nrAfter!==undefined&&e.nrAfter!==(rd.nrAfter??rd.recordedAfter?.nr))return;
  if(e.gfBefore!==undefined&&e.gfBefore!==(rd.gfBefore??rd.recordedBefore?.gf))return;
  if(e.nrBefore!==undefined&&e.nrBefore!==(rd.nrBefore??rd.recordedBefore?.nr))return;
 }
 const proof:CspAcknowledgement={id:source.id,eventId:rd.id,name:source.name,page:rd.page,documentType:'rd'};
 return {...e,approved:true,approvedAt:rd.approvedAt,recordedBefore:rd.recordedBefore,recordedAfter:rd.recordedAfter,acknowledgedByDocument:proof};
}

// A recovered RD admission may not yet carry an NNI. An independently
// approved ODJ admission can identify the exact same dated arrival; this
// acknowledgement never creates a second movement or an acknowledgement chain.
function rdAdmissionConfirmedByOdj<T extends Document>(row:T,e:CspEvent,admissions:Map<string,{row:T;event:CspEvent}[]>):CspEvent|undefined{
 if(type(row)!=='rd'||!['review','validated'].includes(row.status)||e.kind!=='admission'||!e.selected||e.approved||
  cspExtractionIssue(e)||e.newAgent===false||!validDate(e.effective)||e.gfAfter===undefined||!e.agency||!e.job)return;
 const matches=admissions.get(JSON.stringify([row.date,cspNameKey(e.name),e.effective]))||[];
 if(matches.length!==1)return;
 const {row:source,event:a}=matches[0];
 if(e.agentId&&e.agentId!==a.agentId||a.newAgent!==true||e.gfAfter!==(a.gfAfter??a.recordedAfter?.gf))return;
 for(const [field,part,key] of [['gfBefore','recordedBefore','gf'],['nrBefore','recordedBefore','nr'],['nrAfter','recordedAfter','nr']] as const)
  if(e[field]!==undefined&&e[field]!==(a[field]??a[part]?.[key]))return;
 for(const field of ['agency','job','team','m3e'] as const)
  if(e[field]&&!sameAdmissionField(field,e[field],a[field]??a.recordedAfter?.[field]))return;
 const proof:CspAcknowledgement={id:source.id,eventId:a.id,name:source.name,page:a.page,documentType:'cr'};
 return {...e,agentId:a.agentId,newAgent:true,...(!e.agentId?{identityPending:a.identityPending,identityMethod:a.identityMethod,identitySource:a.identitySource,identityDate:a.identityDate}:{}),
  approved:true,approvedAt:a.approvedAt,recordedBefore:a.recordedBefore,recordedAfter:a.recordedAfter,acknowledgedByDocument:proof};
}

const clear=(e:CspEvent):CspEvent=>{
 if(!acknowledgement(e))return e;
 const {acknowledgedByDocument,acknowledgedByRD,approved,approvedAt,recordedBefore,recordedAfter,...pending}=e;return pending;
};
function facts(e:CspEvent){
 const gfBefore=e.gfBefore??e.recordedBefore?.gf,nrBefore=e.nrBefore??e.recordedBefore?.nr;
 const gfAfter=e.gfAfter??e.recordedAfter?.gf??(gfBefore!==undefined?gfBefore+(e.gfDelta||0):undefined);
 const steps=cspNRSteps(e);
 const nrAfter=e.nrAfter??e.recordedAfter?.nr??(nrBefore!==undefined?nrBefore+(e.kind==='reclassement'?(e.gfDelta||0)*10:(steps||0)*5):undefined);
 return {gfBefore,nrBefore,gfAfter,nrAfter};
}
function identical(target:CspEvent,source:CspEvent){
 target=reclassementEvent(target);source=reclassementEvent(source);
 const known=facts(source);
 // A short RD may omit the GF count. An already approved, fully documented
 // counterpart can establish this same decision, never another movement.
 const incompleteReclassement=target.kind==='reclassement'&&source.kind==='reclassement'&&target.gfDelta===undefined&&
  (source.gfDelta??0)>0&&known.gfBefore!==undefined&&known.gfAfter!==undefined&&known.nrBefore!==undefined&&known.nrAfter!==undefined&&
  known.gfAfter===known.gfBefore+source.gfDelta!&&known.nrAfter>=known.nrBefore&&(known.nrAfter-known.nrBefore)%5===0&&
  (source.reclassementNRConfirmed||known.nrAfter===known.nrBefore+source.gfDelta!*10)&&
  (source.nrSteps===undefined||source.nrSteps===(known.nrAfter-known.nrBefore)/5)&&
  (target.nrSteps===undefined||target.nrSteps===(known.nrAfter-known.nrBefore)/5);
 if(!incompleteReclassement&&(cspKey(target)!==cspKey(source)||(target.gfDelta??0)!==(source.gfDelta??0)))return false;
 if(['titularisation','mutation','admission'].includes(target.kind)&&cspNRSteps(target)!==cspNRSteps(source))return false;
 for(const field of ['gfBefore','nrBefore','gfAfter','nrAfter'] as const)if(target[field]!==undefined&&target[field]!==known[field])return false;
 for(const [field,part,key] of [['gfBefore','recordedBefore','gf'],['nrBefore','recordedBefore','nr'],['gfAfter','recordedAfter','gf'],['nrAfter','recordedAfter','nr']] as const){
  if(source[field]!==undefined&&source[part]?.[key]!==undefined&&source[field]!==source[part]![key])return false;
 }
 for(const field of ['agency','job','team','m3e','reference'] as const){
  // Salary-only decisions quote an observed assignment, not a destination.
  if(['reclassement','avancement','mesure','posthume'].includes(target.kind)&&field!=='reference')continue;
  const proposed=target[field];if(!proposed)continue;
  const documented=source[field]??(field==='reference'?undefined:source.recordedAfter?.[field]);
  if(!documented||normalName(proposed)!==normalName(documented))return false;
 }
 if(target.kind!=='reclassement'&&target.location&&normalName(target.location)!==normalName(source.location))return false;
 if(target.nrConfirmed&&!source.nrConfirmed&&source.nrAfter===undefined)return false;
 return true;
}

// A revised RD can repeat an admission even when it does not print an NNI.
// Require all explicit identity, assignment, dates and salary facts to agree.
function sameRdAdmission(e:CspEvent,a:CspEvent){
 if(e.kind!=='admission'||a.kind!=='admission'||a.newAgent!==true||e.newAgent===false||
  !e.agency||!e.job||!a.agency||!a.job||!Number.isInteger(e.gfAfter)||
  e.gfAfter!==(a.gfAfter??a.recordedAfter?.gf)||e.gfDelta||a.gfDelta||e.nrSteps||a.nrSteps)return false;
 if(e.agentId&&e.agentId!==a.agentId&&!(e.agentId.startsWith('pending-csp-')&&a.agentId?.startsWith('pending-csp-')))return false;
 for(const field of ['agency','job','team','m3e','location','reference'] as const){
  const original=a[field]??(field==='agency'||field==='job'||field==='team'||field==='m3e'?a.recordedAfter?.[field]:undefined);
  if(e[field]&&!sameAdmissionField(field,e[field],original)||original&&['agency','job','team'].includes(field)&&!e[field])return false;
 }
 for(const field of ['gfBefore','nrBefore','nrAfter'] as const){
  const known=field==='gfBefore'?a.gfBefore??a.recordedBefore?.gf??a.gfAfter:field==='nrBefore'?a.nrBefore??a.recordedBefore?.nr:a.nrAfter??a.recordedAfter?.nr;
  if(e[field]!==undefined&&e[field]!==known)return false;
 }
 return true;
}
function sameRdDecision(e:CspEvent,a:CspEvent){
 if(e.kind==='admission')return sameRdAdmission(e,a);
 if(!e.agentId||e.agentId!==a.agentId||e.reference&&a.reference&&e.reference!==a.reference||e.scopeOrigin&&a.scopeOrigin&&normalName(e.scopeOrigin)!==normalName(a.scopeOrigin))return false;
 if(identical(e,a))return true;
 // A relative award repeated after a documented absolute award is the same
 // award only when the original validated interval proves the stated count.
 // The later calculated before/after state is NOT a second documentary award.
 if(!['avancement','mesure','posthume'].includes(e.kind)||!Number.isInteger(e.nrSteps)||e.nrSteps!<=0||
  (e.gfDelta??0)!==(a.gfDelta??0)||e.reference!==a.reference)return false;
 const known=facts(a);
 if(known.gfBefore===undefined||known.gfAfter!==known.gfBefore||known.nrBefore===undefined||known.nrAfter===undefined||
  known.nrAfter-known.nrBefore!==e.nrSteps!*5||(a.nrSteps!==undefined&&a.nrSteps!==e.nrSteps))return false;
 for(const field of ['gfBefore','nrBefore','gfAfter','nrAfter'] as const)
  if(e[field]!==undefined&&e[field]!==known[field])return false;
 for(const [field,part,key] of [['gfBefore','recordedBefore','gf'],['nrBefore','recordedBefore','nr'],['gfAfter','recordedAfter','gf'],['nrAfter','recordedAfter','nr']] as const)
  if(a[field]!==undefined&&a[part]?.[key]!==undefined&&a[field]!==a[part]![key])return false;
 return true;
}
const repeatKey=(date:string,e:CspEvent)=>JSON.stringify([date,cspNameKey(e.name),e.kind,e.effective]);
const repeatEligible=(e:CspEvent)=>e.selected&&!e.candidacy&&!e.nonRetained&&!e.nonRetainedByRD&&!cspExtractionIssue(e)&&validDate(e.effective);
// Independently approved historical lines are only reconciled when the
// documents demonstrably repeat the same meeting's list, not two isolated
// decisions on the same day. No stored approval or PDF is rewritten.
function repeatedList(a:Document,b:Document){
 const keys=(d:Document)=>new Set((d.detail.events||[]).filter(repeatEligible).map(e=>repeatKey(d.date,e)));
 const left=keys(a),right=keys(b),size=Math.min(left.size,right.size);
 return size>=2&&[...left].filter(k=>right.has(k)).length>=Math.ceil(size*0.8);
}
export function acknowledgeRepeatedRdDecisions<T extends Document>(rows:T[]):T[]{
 const roots=new Map<string,{row:T;event:CspEvent}[]>();
 const output=new Map<string,T>();
 const listMatches=new Map<string,boolean>();
 const sameList=(a:T,b:T)=>{const k=JSON.stringify([a.id,b.id]);let match=listMatches.get(k);if(match===undefined){match=repeatedList(a,b);listMatches.set(k,match);}return match;};
 // Callers supply documents in recorded order. An unsaved preview comes last.
 for(const row of [...rows].sort((a,b)=>a.date.localeCompare(b.date)||(a.created&&b.created?a.created.localeCompare(b.created):0))){
  if(type(row)!=='rd'||!['review','validated'].includes(row.status)){output.set(row.id,row);continue;}
  const events=row.detail.events||[];
  const occurrences=new Map<string,number>();
  for(const e of events)if(repeatEligible(e)){const k=repeatKey(row.date,e);occurrences.set(k,(occurrences.get(k)||0)+1);}
  const resolved=events.map(original=>{
   const sameRdProof=original.acknowledgedByDocument?.documentType==='rd';
   const e=sameRdProof?clear(original):original;
   if(acknowledgement(e)||!repeatEligible(e))return e;
   const k=repeatKey(row.date,e),sources=roots.get(k)||[];
   if(occurrences.get(k)!==1||sources.length!==1)return e;
   const {row:source,event:a}=sources[0];
   if(e.approved&&!sameList(source,row)||!sameRdDecision(e,a))return e;
   const proof:CspAcknowledgement={id:source.id,eventId:a.id,name:source.name,page:a.page,documentType:'rd'};
   return {...e,...(e.kind==='admission'?{agentId:a.agentId,newAgent:true,identityPending:a.identityPending,identityMethod:a.identityMethod,identitySource:a.identitySource,identityDate:a.identityDate}:{}),
    approved:true,approvedAt:a.approvedAt,recordedBefore:a.recordedBefore,recordedAfter:a.recordedAfter,acknowledgedByDocument:proof};
  });
  const result={...row,detail:{...row.detail,events:resolved}};
  output.set(row.id,result);
  if(row.status==='validated')for(const e of resolved){
   if(!eligible(e)||!repeatEligible(e)||acknowledgement(e)||row.detail.perEventValidation&&!e.approved)continue;
   const k=repeatKey(row.date,e),list=roots.get(k)||[];list.push({row:result,event:e});roots.set(k,list);
  }
 }
 return rows.map(row=>output.get(row.id)!);
}

// A retroactive salary award can explain the constant NR of a recovered ODJ.
// Require the same confirmed mutation and an independently approved salary chain.
function retroMutationMatches<T extends Document>(target: CspEvent, source: CspEvent, meetingDate: string, rows: T[], identical: (a:CspEvent,b:CspEvent)=>boolean, eligible: (e:CspEvent)=>boolean, acknowledgement: (e:CspEvent)=>unknown, nameKey: (name:string)=>string, steps: (e:CspEvent)=>number|undefined){
 if(target.kind!=='mutation'||source.kind!=='mutation'||target.newAgent||source.newAgent||target.gfDelta!==0||source.gfDelta!==0||steps(target)||steps(source))return false;
 const gf=target.gfBefore,start=target.nrBefore,end=source.recordedBefore?.nr;
 if(!Number.isInteger(gf)||!Number.isInteger(start)||!Number.isInteger(end)||target.gfAfter!==gf||target.nrAfter!==start||source.recordedBefore?.gf!==gf||source.recordedAfter?.gf!==gf||source.recordedAfter?.nr!==end||end!<=start!||(end!-start!)%5!==0)return false;
 if(!identical({...target,nrBefore:end!,nrAfter:end!},source))return false;
 const edges=new Map<number,Set<number>>();
 for(const row of rows){
  if(row.status!=='validated'||row.date<=meetingDate)continue;
  for(const event of row.detail.events||[]){
   if(!event.approved||!eligible(event)||acknowledgement(event)||!['avancement','mesure'].includes(event.kind)||event.agentId!==target.agentId||nameKey(event.name)!==nameKey(target.name)||event.effective!==target.effective||event.gfDelta)continue;
   const before=event.recordedBefore,after=event.recordedAfter;
   if(before?.gf!==gf||after?.gf!==gf||!Number.isInteger(before?.nr)||!Number.isInteger(after?.nr)||after.nr!<=before.nr||(after.nr-before.nr)%5!==0||before.nrProvisional===true&&event.nrBefore!==undefined&&event.nrBefore!==before.nr)continue;
   if((event.gfBefore!==undefined&&event.gfBefore!==gf)||(event.gfAfter!==undefined&&event.gfAfter!==gf)||(event.nrBefore!==undefined&&event.nrBefore!==before.nr)||(event.nrAfter!==undefined&&event.nrAfter!==after.nr)||(steps(event)!==undefined&&steps(event)*5!==after.nr-before.nr))continue;
   const next=edges.get(before.nr)||new Set();next.add(after.nr);edges.set(before.nr,next);
  }
 }
 let cursor=start!;
 while(cursor<end!){const next=edges.get(cursor);if(!next||next.size!==1)return false;const value=Array.from(next)[0];if(value<=cursor||value>end!)return false;cursor=value;}
 return cursor===end;
}

// Recomputed from original approvals on every read. An acknowledgement can
// never approve another document or publish a second career movement.
export function acknowledgeCspDecisions<T extends Document>(rows:T[]):T[]{
 rows=acknowledgeRepeatedRdDecisions(rows);
 const admissions=new Map<string,{row:T;event:CspEvent}[]>();
 const confirmed=new Map<string,{row:T;event:CspEvent}[]>(),dates=new Map<string,Set<string>>(),verified=new Map<string,{row:T;event:CspEvent}[]>();
 for(const row of rows)if(row.status==='validated')for(const event of row.detail.events||[]){
  if(!eligible(event)||acknowledgement(event)||row.detail.perEventValidation&&!event.approved)continue;
  if(type(row)==='cr'&&event.kind==='admission'){
   const k=JSON.stringify([row.date,cspNameKey(event.name),event.effective]),values=admissions.get(k)||[];values.push({row,event});admissions.set(k,values);
  }
  if(type(row)==='rd'){
   const k=rdNameKey(row.date,event),values=verified.get(k)||[];values.push({row,event});verified.set(k,values);
  }
  const k=key(row.date,event),matches=confirmed.get(k)||[];matches.push({row,event});confirmed.set(k,matches);
  const id=identity(row.date,event),values=dates.get(id)||new Set<string>();values.add(event.effective);dates.set(id,values);
 }
 return resolveNominationOutcomes(rows.map(row=>({...row,detail:{...row.detail,events:(row.detail.events||[]).map(original=>{
  if(type(row)==='rd'&&original.acknowledgedByDocument?.documentType==='rd')return original;
  const e=clear(original);
  const linked=odjConfirmedByRd(row,e,verified,rows)||rdAdmissionConfirmedByOdj(row,e,admissions);
  if(linked)return linked;
  if(!['review','validated'].includes(row.status)||row.status==='validated'&&!row.detail.perEventValidation||e.approved||!eligible(e))return e;
  const candidates=(confirmed.get(key(row.date,e))||[]).filter(m=>m.row.id!==row.id&&type(m.row)!==type(row));
  const matches=candidates.map(m=>identical(e,m.event)||(type(row)==='cr'&&type(m.row)==='rd'&&retroMutationMatches(e,m.event,row.date,rows,identical,eligible,acknowledgement,cspNameKey,cspNRSteps)));
  const cumulative=candidates.map((m,i)=>matches[i]?undefined:cumulativeNomination(e,row.detail.events||[],{status:m.row.status,documentType:type(m.row),events:m.row.detail.events||[]})||reclassementAdvancement(e,m.event,row.date,rows));
  if(!candidates.length||e.kind==='titularisation'&&dates.get(identity(row.date,e))?.size!==1||candidates.some((m,i)=>!matches[i]&&!(cumulative[i]?.advance.id===m.event.id)))return e;
  const signatures=new Set(candidates.map(m=>JSON.stringify(facts(m.event))));if(signatures.size!==1)return e;
  const match=candidates[0];
  const proof:CspAcknowledgement={id:match.row.id,eventId:match.event.id,name:match.row.name,page:match.event.page,documentType:type(match.row),...(cumulative[0]?{cumulative:true,...('kind' in cumulative[0]?{cumulativeKind:cumulative[0].kind}:{})}:{})};
  return {...e,approved:true,approvedAt:match.event.approvedAt,recordedBefore:cumulative[0]?.advanceState.before||match.event.recordedBefore,recordedAfter:cumulative[0]?.advanceState.after||match.event.recordedAfter,acknowledgedByDocument:proof};
 })}})));
}
