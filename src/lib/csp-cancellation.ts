import {cspNonRetained,cspNRSteps,latestAnnual,projectCsp,CSP_SOURCE,validDate} from './csp.ts';
import {snapshot,normalName} from './agents.ts';
import {calculateNRReport} from './csp-nr-report.ts';
import type {AgentData} from './agents.ts';
import type {CspEvent,CspImport} from './csp.ts';

export type CancellationStamp={id:string;reason:string;created:string;actor:string};
type Ref={documentId:string;eventId:string};
type Signature={agentId:string;kind:CspEvent['kind'];effective:string;meetingDate:string;gfBefore:number;gfAfter:number;nrBefore:number;nrAfter:number;destination:string};
type Rebase={refs:Ref[];original:Signature;replacement:Signature};
export type CspCancellation=CancellationStamp&{
 mode:'manual'|'csp';agentId:string;refs:Ref[];signature?:Signature;rebases?:Rebase[]
};
type Document=CspImport&{manual?:boolean};
function fail(message:string,status=409):never{throw Object.assign(Error(message),{status});}
const key=(documentId:string,eventId:string)=>JSON.stringify([documentId,eventId]);
const identityValid=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z0-9]{6}$/.test(v);
const salaryOnly=(kind:CspEvent['kind'])=>['avancement','reclassement','mesure','posthume'].includes(kind);
function signature(doc:Document,e:CspEvent):Signature|undefined{
 if(!identityValid(e.agentId)||!validDate(e.effective)||e.candidacy)return;
 const gfBefore=e.gfBefore??e.recordedBefore?.gf,nrBefore=e.nrBefore??e.recordedBefore?.nr;
 const gfAfter=e.gfAfter??e.recordedAfter?.gf??(gfBefore!==undefined&&(e.gfDelta!==undefined||salaryOnly(e.kind)&&e.kind!=='reclassement')?gfBefore+(e.gfDelta||0):undefined);
 const steps=cspNRSteps(e),nrAfter=e.nrAfter??e.recordedAfter?.nr??(nrBefore!==undefined&&steps!==undefined?nrBefore+steps*5:undefined);
 if(![gfBefore,gfAfter,nrBefore,nrAfter].every(Number.isInteger))return;
 // A salary decision can be recognized in a later RD with the identical
 // transition; non-salary movements additionally require the same meeting
 // and destination so a distinct posting is never suppressed.
 const destination=salaryOnly(e.kind)?'':JSON.stringify([e.reference,e.agency||e.recordedAfter?.agency,e.job||e.recordedAfter?.job,e.team||e.recordedAfter?.team].map(v=>normalName(v||'')));
 return {agentId:e.agentId,kind:e.kind,effective:e.effective,meetingDate:salaryOnly(e.kind)?'':doc.date,
  gfBefore:gfBefore!,gfAfter:gfAfter!,nrBefore:nrBefore!,nrAfter:nrAfter!,destination};
}
const sameSignature=(a:Signature|undefined,b:Signature|undefined)=>!!a&&!!b&&JSON.stringify(a)===JSON.stringify(b);
export function decodeCspCancellation(row:any):CspCancellation|null{
 try{
  if(row.kind!=='csp_cancellation')return null;
  const c=JSON.parse(row.note||'{}');
  if(c.id!==row.id||c.agentId!==row.agent||!identityValid(c.agentId)||
   !['csp','manual'].includes(c.mode)||typeof c.reason!=='string'||!c.reason.trim()||typeof c.actor!=='string'||typeof c.created!=='string'||
   !Array.isArray(c.refs)||!c.refs.length||!c.refs.every((r:any)=>typeof r.documentId==='string'&&typeof r.eventId==='string'))return null;
  if(c.rebases!==undefined&&(!Array.isArray(c.rebases)||c.rebases.length>100||!c.rebases.every((v:any)=>{
   const a=v.original,b=v.replacement;
   return Array.isArray(v.refs)&&v.refs.length>0&&v.refs.every((r:any)=>typeof r.documentId==='string'&&typeof r.eventId==='string')&&
    a&&b&&a.agentId===c.agentId&&b.agentId===c.agentId&&a.kind===b.kind&&a.effective===b.effective&&
    a.gfBefore===b.gfBefore&&a.gfAfter===b.gfAfter&&[a.nrBefore,a.nrAfter,b.nrBefore,b.nrAfter].every((n:any)=>Number.isInteger(n)&&n>=0&&n<1000)&&
    a.nrBefore>b.nrBefore&&a.nrBefore-b.nrBefore===a.nrAfter-b.nrAfter;
  })))return null;
  return c;
 }catch{return null;}
}
export function cancellationsFromRows(rows:any[]):CspCancellation[]{
 return rows.filter(r=>r.kind==='csp_cancellation').map(r=>{
  const c=decodeCspCancellation(r);if(!c)fail('Une annulation enregistrée est illisible. Aucun calcul ne peut être confirmé.',500);return c;
 });
}
function match(doc:Document,e:CspEvent,c:CspCancellation):boolean{
 if(c.refs.some(r=>r.documentId===doc.id&&r.eventId===e.id))return true;
 if(c.mode==='manual'||e.agentId!==c.agentId)return false;
 return sameSignature(c.signature,signature(doc,e));
}
const stamp=(c:CspCancellation):CancellationStamp=>({id:c.id,reason:c.reason,created:c.created,actor:c.actor});
export function cancellationOf(doc:Document,e:CspEvent,cancellations:CspCancellation[]):CancellationStamp|undefined{
 const found=cancellations.find(c=>match(doc,e,c));return found?stamp(found):undefined;
}
function applyRebase(doc:Document,e:CspEvent,c:CspCancellation):CspEvent{
 if(e.cancellation||e.agentId!==c.agentId)return e;
 for(const rebase of c.rebases||[]){
  const current=signature(doc,e);
  const old=sameSignature(rebase.original,current),already=sameSignature(rebase.replacement,current);
  // A complete exact salary interval is also safe for a later reimport. A
  // changed independent decision must never be overwritten by an old ledger.
  if(!old&&!already)continue;
  const r=rebase.replacement,o=rebase.original;
  const cancellationRebase={...stamp(c),nrBefore:o.nrBefore,nrAfter:o.nrAfter,adjustedBefore:r.nrBefore,adjustedAfter:r.nrAfter};
  if(already)return e.cancellationRebase?e:{...e,cancellationRebase};
  return {...e,nrBefore:r.nrBefore,nrAfter:r.nrAfter,
   ...(e.recordedBefore?{recordedBefore:{...e.recordedBefore,nr:r.nrBefore}}:{}),
   ...(e.recordedAfter?{recordedAfter:{...e.recordedAfter,nr:r.nrAfter}}:{}),
   cancellationRebase};
 }
 return e;
}
export function applyCspCancellations<T extends Document>(doc:T,cancellations:CspCancellation[]):T{
 if(!cancellations.length)return doc;
 const mask=(original:CspEvent)=>{
  let e=original;
  // Entries are read in ledger order. Subsequent cancellations may target a
  // salary interval already recalculated by an earlier annulment.
  for(const c of cancellations){
   if(match(doc,e,c)){
    const {acknowledgedByDocument,acknowledgedByRD,...facts}=e;
    return {...facts,selected:false,approved:false,cancellation:stamp(c)};
   }
   e=applyRebase(doc,e,c);
  }
  return e;
 };
 return {...doc,events:doc.events.map(mask),...(doc.evidenceEvents?{evidenceEvents:doc.evidenceEvents.map(mask)}:{})};
}
export function maskCspRows<T extends {id:string;name:string;date:string;status:string;detail:{events?:CspEvent[];[key:string]:unknown}}>(rows:T[],cancellations:CspCancellation[]):T[]{
 if(!cancellations.length)return rows;
 return rows.map(row=>{
  const masked=applyCspCancellations({id:row.id,name:row.name,date:row.date,status:row.status,events:row.detail.events||[]},cancellations);
  return {...row,detail:{...row.detail,events:masked.events}};
 });
}
function approved(doc:Document,e:CspEvent){return doc.status==='validated'&&e.selected&&e.approved===true&&!e.candidacy&&!cspNonRetained(e)&&!e.cancellation;}
function observedState(data:AgentData,docs:Document[],date:string,agentId:string){
 const projection=projectCsp(data,docs,date);
 const source=projection.data.sources.find(s=>s.id===CSP_SOURCE&&s.date===date)||projection.base||latestAnnual(projection.data,date);
 const row=source?snapshot(projection.data,source.id).find(r=>r.agentId===agentId):undefined;
 return {projection,source:source?.date,classification:row?{gf:row.gf??null,nr:row.nr??null,agency:row.agency||'',job:row.job||''}:null};
}
// Only explicit relative salary gains may be carried forward. The original
// documentary values remain in the audit entry, and the same number of GF/NR
// is preserved. No nomination/arrival or salary-reference proof is rewritten.
function relativeSalary(d:Document,e:CspEvent):Signature|undefined{
 if(!approved(d,e)||!['avancement','reclassement','mesure'].includes(e.kind)||e.reclassementReference||e.nominationReference||e.salaryReference||
  e.provisionalArrival||e.newAgent||e.projectionFrom||!d.manual&&(!e.recordedBefore||!e.recordedAfter))return;
 const s=signature(d,e);
 if(!s||s.nrAfter<=s.nrBefore||(s.nrAfter-s.nrBefore)%5!==0)return;
 const beforeGF=e.recordedBefore?.gf??(d.manual?e.gfBefore:undefined),afterGF=e.recordedAfter?.gf??(d.manual?e.gfAfter:undefined);
 const beforeNR=e.recordedBefore?.nr??(d.manual?e.nrBefore:undefined),afterNR=e.recordedAfter?.nr??(d.manual?e.nrAfter:undefined);
 if(s.nrBefore!==beforeNR||s.nrAfter!==afterNR||s.gfBefore!==beforeGF||s.gfAfter!==afterGF)return;
 const gain=(s.nrAfter-s.nrBefore)/5;
 if(e.kind==='reclassement'){
  if(e.gfDelta!==1||s.gfAfter!==s.gfBefore+1||gain!==2||e.nrSteps!==undefined&&e.nrSteps!==gain)return;
 }else if(s.gfAfter!==s.gfBefore||cspNRSteps(e)!==gain)return;
 return s;
}
/** The target is a real approved event, not an arbitrary negative NR.
 * Cancel exact acknowledged/identical sources as one business decision.
 * Manual cancellation targets the award only; a separately declared arrival
 * remains documented and does not disappear with the NR. */
export function planCspCancellation(data:AgentData,projectionDocs:Document[],reportDocs:Document[],target:{mode:'csp'|'manual';documentId:string;eventId:string},
 reason:string,actor:string,created:string,id:string,today:string,allowRebase=false){
 const selectedDocument=reportDocs.find(d=>d.id===target.documentId);
 const selected=selectedDocument?.events.find(e=>e.id===target.eventId);
 if(!selectedDocument||!selected||!!selectedDocument.manual!==(target.mode==='manual')||selected.cancellation)
  fail('Décision introuvable ou déjà annulée.');
 let doc=selectedDocument,e=selected;
 // A displayed ODJ/RD acknowledgement is traced back to the real source.
 const proof=e.acknowledgedByDocument||e.acknowledgedByRD;
 if(proof&&target.mode==='csp'){
  if('cumulative' in proof&&proof.cumulative)fail('Cette ligne est un cumul de décisions. Annuler la décision d’origine concernée, pas le cumul.');
  const source=reportDocs.find(d=>d.id===proof.id),original=source?.events.find(v=>v.id===proof.eventId);
  if(!source||!original)fail('La décision d’origine n’est plus disponible.');
  doc=source;e=original;
 }
 const agentId=e.agentId;
 if(!approved(doc,e)||!identityValid(agentId)||!validDate(e.effective))fail('Choisir une décision réellement validée et un NNI confirmé.');
 const sig=target.mode==='csp'?signature(doc,e):undefined;
 const refs=new Map<string,Ref>();
 const add=(d:Document,v:CspEvent)=>refs.set(key(d.id,v.id),{documentId:d.id,eventId:v.id});
 add(doc,e);
 if(target.mode==='csp'){
  // Full identical transitions, plus explicit non-cumulative acknowledgement
  // links to the same decision. Do not equate all same-day awards.
  for(const d of reportDocs)for(const v of d.events){
   if(!v.cancellation&&sameSignature(sig,signature(d,v)))add(d,v);
  }
  let changed=true;
  while(changed){
   changed=false;
   for(const d of reportDocs)for(const v of d.events){
    if(v.cancellation||refs.has(key(d.id,v.id))||v.kind!==e.kind||v.agentId&&v.agentId!==agentId)continue;
    const link=v.acknowledgedByDocument||v.acknowledgedByRD;
    if(link&&(!('cumulative' in link)||!link.cumulative)&&refs.has(key(link.id,link.eventId))){add(d,v);changed=true;}
   }
  }
  // An unlinked partial duplicate must be inspected rather than guessed.
  for(const d of reportDocs.filter(d=>d.status==='validated'&&d.date===doc.date))for(const v of d.events){
   if(!approved(d,v)||v.agentId!==agentId||v.kind!==e.kind||v.effective!==e.effective||refs.has(key(d.id,v.id)))continue;
   if(!signature(d,v)||!sig)fail('Une autre décision validée du même jour est incomplète. Vérifier son rapprochement dans '+d.name+' avant l’annulation.');
  }
 }
 const entry:CspCancellation={id,mode:target.mode,agentId,refs:[...refs.values()].sort((a,b)=>a.documentId.localeCompare(b.documentId)||a.eventId.localeCompare(b.eventId)),signature:sig,reason,actor,created};
 const date=[today,e.effective,e.projectionFrom||''].sort().at(-1)!;
 const before=observedState(data,projectionDocs,date,agentId);
 let after=observedState(data,projectionDocs.map(d=>applyCspCancellations(d,[entry])),date,agentId);
 const issueKey=(v:{event:CspEvent;problem:string})=>JSON.stringify([v.event.agentId,v.event.id,v.problem]);
 const known=new Set(before.projection.issues.map(issueKey));
 const original=signature(doc,e),shift=original&&original.gfBefore===original.gfAfter&&salaryOnly(e.kind)?original.nrAfter-original.nrBefore:0;
 const rebases:Rebase[]=[];
 // Recalculate only the next *failed* known award, after the cancelled
 // relative gain. Replay the entire chain after every adjustment. This
 // includes same-effective-day decisions from later CSP meetings.
 while(true){
  const issue=after.projection.issues.find(v=>!known.has(issueKey(v)));
  if(!issue)break;
  const blocked=()=>fail('Annulation bloquée : un mouvement lié deviendrait incohérent ('+issue.event.name+' · '+issue.problem+'). '+(!allowRebase&&shift>0?'Vous pouvez demander le recalcul des gains des mouvements suivants.':'Corriger les mouvements liés avant l’annulation.'));
  if(!allowRebase||shift<=0||shift%5!==0||issue.event.agentId!==agentId||rebases.length>=100||!original)blocked();
  const issueId=(issue.event as CspEvent&{importId?:string}).importId;
  const candidates=reportDocs.flatMap(d=>d.events.filter(v=>v.id===issue.event.id&&v.agentId===agentId&&(!issueId||d.id===issueId)&&approved(d,v)).map(v=>({d,v})));
  // Projection chooses a single active document. Do not equate unrelated
  // rows whose printed event ID is reused in another imported document.
  if(candidates.length!==1)blocked();
  const {d,v}=candidates[0],s=relativeSalary(d,v);
  if(!s||s.nrBefore<shift||s.nrBefore<original!.nrAfter||s.effective<original!.effective||
    s.effective===original!.effective&&d.date<doc.date||rebases.some(r=>sameSignature(r.original,s)))blocked();
  const exact=reportDocs.flatMap(other=>other.events.filter(x=>!x.cancellation&&sameSignature(s,signature(other,x))).map(x=>({documentId:other.id,eventId:x.id})));
  const replacement={...s!,nrBefore:s!.nrBefore-shift,nrAfter:s!.nrAfter-shift};
  // This is a relative gain, not an arbitrary subtraction. On replay all
  // GF/NR changes must still apply and no new issue may remain.
  rebases.push({original:s!,replacement,refs:exact.sort((a,b)=>a.documentId.localeCompare(b.documentId)||a.eventId.localeCompare(b.eventId))});
  entry.rebases=rebases;
  after=observedState(data,projectionDocs.map(d=>applyCspCancellations(d,[entry])),date,agentId);
 }
 const year=Number(e.effective.slice(0,4)),beforeReport=calculateNRReport(reportDocs,year),afterReport=calculateNRReport(reportDocs.map(d=>applyCspCancellations(d,[entry])),year);
 const count=(r:ReturnType<typeof calculateNRReport>)=>r.rows.filter(v=>v.agentId===agentId).reduce((n,v)=>n+(v.nr||0),0);
 const removedNR=count(beforeReport)-count(afterReport);
 for(const otherYear of new Set(rebases.map(r=>Number(r.original.effective.slice(0,4))).filter(y=>y!==year))){
  const old=calculateNRReport(reportDocs,otherYear),next=calculateNRReport(reportDocs.map(d=>applyCspCancellations(d,[entry])),otherYear);
  if(count(old)!==count(next))fail('Le recalcul modifierait le nombre de NR d’une autre année. Vérifier les décisions liées.');
 }
 const beforeNR=before.classification?.nr,afterNR=after.classification?.nr;
 if(rebases.length&&before.classification?.gf!==after.classification?.gf)fail('Le recalcul modifierait un GF qui doit être conservé.');

 const fullNR=e.nrAfter!==undefined&&e.nrBefore!==undefined?(e.nrAfter-e.nrBefore)/5:cspNRSteps(e);
 if(removedNR<0)fail('L’annulation ferait réapparaître un autre gain dans le bilan. Vérifier les justificatifs liés.');
 if(removedNR>0&&before.classification&&after.classification&&
    (beforeNR===null||afterNR===null||beforeNR===undefined||afterNR===undefined||beforeNR-afterNR!==removedNR*5))
  fail('Le NR ne peut pas être retiré de façon cohérente de la situation actuelle. Une photographie individuelle ou un autre mouvement reprend déjà cette classification. Vérifier les sources avant l’annulation.');
 if(removedNR>0&&(!before.classification||!after.classification)&&salaryOnly(e.kind))fail('La chaîne salariale ne permet pas de confirmer la suppression du NR.');
 if(target.mode==='manual'&&removedNR===0&&before.classification&&after.classification&&
    (beforeNR!==afterNR||before.classification.gf!==after.classification.gf))
  fail('Le mouvement manuel est repris par une autre pièce, mais la situation ne concorde pas. Vérifier les décisions liées.');
 if(target.mode==='csp'&&salaryOnly(e.kind)&&fullNR!==undefined&&fullNR>0&&removedNR!==fullNR)
  fail('Ce gain est également repris par une autre décision ou ne peut pas être isolé dans le bilan. Vérifier les bordereaux liés avant l’annulation.');
 return {entry,impact:{agentId,name:e.name,effective:e.effective,kind:e.kind,before:before.classification,after:after.classification,removedNR,year,
  rebases:rebases.map(r=>({kind:r.original.kind,effective:r.original.effective,gfBefore:r.original.gfBefore,gfAfter:r.original.gfAfter,
   nrBefore:r.original.nrBefore,nrAfter:r.original.nrAfter,adjustedBefore:r.replacement.nrBefore,adjustedAfter:r.replacement.nrAfter,
   documents:[...new Set(r.refs.map(v=>reportDocs.find(d=>d.id===v.documentId)?.name||''))]})),
  linked:entry.refs.map(r=>({document:reportDocs.find(d=>d.id===r.documentId)?.name||'',...r}))}};
}
