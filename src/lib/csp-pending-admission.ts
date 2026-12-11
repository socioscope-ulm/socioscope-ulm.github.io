import {normalName,normalizeNNI} from './agents.ts';
import {cspNameKey} from './csp-rup.ts';
import type {AgentData} from './agents.ts';
import type {CspEvent,CspImport} from './csp.ts';

// This key is an internal reference, never a NNI. The same documented arrival
// in two documents shares a key; different entry dates remain distinct.
export function pendingAdmissionId(e:Pick<CspEvent,'name'|'effective'|'agency'|'job'>){
 const name=cspNameKey(e.name),identity=[name,normalName(e.agency),normalName(e.job)].join('|');let hash=2166136261;for(const c of identity)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
 return 'pending-csp-'+name.replaceAll(' ','_').slice(0,50)+'-'+hash.toString(16)+'-'+e.effective;
}
export function isPendingAdmission(e:CspEvent){return (e.kind==='admission'||e.kind==='nomination')&&e.newAgent===true&&e.identityPending===true&&!normalizeNNI(e.agentId);}

 // A titularisation can reuse an admission's temporary identity but may never
 // create a second arrival. Keep this separate from isPendingAdmission().
export function isPendingLinkedTitularisation(e:CspEvent){
 const key=cspNameKey(e.name).replaceAll(' ','_').slice(0,50);
 return e.kind==='titularisation'&&e.identityPending===true&&e.newAgent!==true&&
  typeof e.agentId==='string'&&e.agentId.startsWith('pending-csp-'+key+'-')&&
  /^pending-csp-[A-Z0-9_]+-[0-9a-f]{1,8}-\d{4}-\d{2}-\d{2}$/.test(e.agentId)&&
  e.gfBefore!==undefined&&e.nrBefore!==undefined&&
  e.gfAfter===e.gfBefore&&e.nrAfter===e.nrBefore;
}

// A dated titularisation may follow a UNIQUE, already approved provisional
// admission, with exactly the same documented GF and NR. Same-day decisions
// are allowed but never used to invent an entry date or a permanent NNI.
export function findApprovedPendingAdmission(e:CspEvent,imports:CspImport[],current:CspEvent[]):CspEvent|undefined{
 if(e.kind!=='titularisation'||!e.selected||e.approved||e.candidacy||e.agentId&&!isPendingLinkedTitularisation(e)||
  e.gfBefore===undefined||e.nrBefore===undefined||
  e.gfAfter!==e.gfBefore||e.nrAfter!==e.nrBefore)return undefined;
 const eligible=[...imports.filter(i=>i.status==='validated').flatMap(i=>i.events),...current].filter(a=>
  a.kind==='admission'&&a.approved===true&&a.selected&&!a.candidacy&&!a.extractionIssue&&
  isPendingAdmission(a)&&a.agentId===pendingAdmissionId(a)&&
  cspNameKey(a.name)===cspNameKey(e.name)&&
  (!e.agentId||a.agentId===e.agentId)&&
  a.effective<=e.effective&&a.gfAfter===e.gfBefore&&a.nrAfter===e.nrBefore);
 const distinct=new Set(eligible.map(a=>[a.agentId,a.effective,a.gfAfter,a.nrAfter].join('|')));
 return distinct.size===1?eligible[0]:undefined;
}

// Reconciliation is derived from active evidence. Stored approvals and their
// original audit trail stay intact; disabling a RUP removes its identity proof.
export function resolvePendingAdmissions(data:AgentData,imports:CspImport[]):CspImport[]{
 // Pair only fully matching approved admissions in complementary ODJ/RD
 // documents. The documentary spelling of the job is preserved in storage.
 // A known abbreviation must not create a second provisional person.
 const jobKey=(job:string|undefined)=>normalName(job).replace(/\bTRANS LOURD\b/g,'TRANSPORT LOURD');
 const groups=new Map<string,{doc:CspImport;event:CspEvent}[]>();
 for(const doc of imports)if(doc.status==='validated'&&['cr','rd'].includes(doc.documentType||''))for(const event of doc.events){
  if(event.kind!=='admission'||!event.approved||!event.selected||event.candidacy||!isPendingAdmission(event)||!event.agency||!event.job||
   !Number.isInteger(event.gfAfter)||!Number.isInteger(event.nrAfter))continue;
  const key=JSON.stringify([cspNameKey(event.name),event.effective,normalName(event.agency),jobKey(event.job),normalName(event.team),event.gfAfter,event.nrAfter,event.gfBefore??null,event.nrBefore??null,event.gfDelta??null,event.nrSteps??null,event.reference||'',event.m3e||'']);
  const rows=groups.get(key)||[];rows.push({doc,event});groups.set(key,rows);
 }
 const duplicates=new Map<string,{id:string;job:string}>();
 for(const rows of groups.values()){
  const cr=rows.filter(x=>x.doc.documentType==='cr'),rd=rows.filter(x=>x.doc.documentType==='rd');
  const ids=(items:typeof rows)=>new Set(items.map(x=>x.event.agentId||pendingAdmissionId(x.event)));
  if(ids(cr).size!==1||ids(rd).size!==1||ids(rows).size!==2)continue;
  const canonical=cr[0].event,id=canonical.agentId||pendingAdmissionId(canonical);
  for(const {event} of rows)duplicates.set(event.agentId||pendingAdmissionId(event),{id,job:jobKey(canonical.job)});
 }
 if(duplicates.size)imports=imports.map(doc=>({...doc,events:doc.events.map(event=>{
  const duplicate=event.agentId?duplicates.get(event.agentId):undefined;
  if(!duplicate)return event;
  if(isPendingAdmission(event))return {...event,agentId:duplicate.id,job:duplicate.job};
  if(isPendingLinkedTitularisation(event))return {...event,agentId:duplicate.id};
  return event;
 })}));
 const pending=imports.filter(i=>i.status==='validated').flatMap(i=>i.events.filter(isPendingAdmission));
 if(!pending.length)return imports;
 const keys=new Map<string,string>();const nameKey=(name:string)=>{let key=keys.get(name);if(key===undefined){key=cspNameKey(name);keys.set(name,key);}return key;};
 const names=new Map<string,Set<string>>();
 for(const e of pending){const key=nameKey(e.name),ids=names.get(key)||new Set<string>();ids.add(e.agentId||pendingAdmissionId(e));names.set(key,ids);}
 // Resolve all pending arrivals in one pass, rather than normalizing the
 // entire annual history again for each provisional admission.
 const identities=new Map<string,{nni:string;agency?:string}[]>();
 const add=(name:string,nni:string,agency?:string)=>{const key=nameKey(name);if(!names.has(key))return;const rows=identities.get(key)||[];rows.push({nni,agency});identities.set(key,rows);};
 for(const row of data.records)if(row.nni)add(row.name,row.nni,row.agency);
 for(const row of data.cspIdentities||[])add(row.name,row.nni,row.agency);
 const aliases=new Map<string,string>();
 for(const e of pending){
  const key=nameKey(e.name),matches=identities.get(key)||[],ids=new Set(matches.map(i=>i.nni));
  if(names.get(key)?.size!==1||ids.size!==1)continue;
  // A different documented agency can indicate a homonym; keep the provisional
  // record for review instead of merging on a name alone.
  if(e.agency&&matches.every(i=>i.agency&&normalName(i.agency)!==normalName(e.agency)))continue;
  aliases.set(e.agentId||pendingAdmissionId(e),[...ids][0]);
 }
 return imports.map(i=>({...i,events:i.events.map(e=>{const nni=aliases.get(e.agentId||pendingAdmissionId(e));return (isPendingAdmission(e)||isPendingLinkedTitularisation(e))&&nni?{...e,agentId:nni,identityPending:false}:e;})}));
}
