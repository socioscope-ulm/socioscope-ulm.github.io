import {cspNonRetained,cspNRSteps,latestAnnual,projectCsp,CSP_SOURCE,validDate} from './csp.ts';
import {snapshot,normalName} from './agents.ts';
import {calculateNRReport} from './csp-nr-report.ts';
import type {AgentData} from './agents.ts';
import type {CspEvent,CspImport} from './csp.ts';

export type CancellationStamp={id:string;reason:string;created:string;actor:string};
type Ref={documentId:string;eventId:string};
type Signature={agentId:string;kind:CspEvent['kind'];effective:string;meetingDate:string;gfBefore:number;gfAfter:number;nrBefore:number;nrAfter:number;destination:string};
export type CspCancellation=CancellationStamp&{
 mode:'manual'|'csp';agentId:string;refs:Ref[];signature?:Signature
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
export function applyCspCancellations<T extends Document>(doc:T,cancellations:CspCancellation[]):T{
 if(!cancellations.length)return doc;
 const mask=(e:CspEvent)=>{
  const cancellation=cancellationOf(doc,e,cancellations);
  if(!cancellation)return e;
  // Do not remove documentary facts or audit history. Only revoke their
  // active selection and approval, including any previous acknowledgement.
  const {acknowledgedByDocument,acknowledgedByRD,...original}=e;
  return {...original,selected:false,approved:false,cancellation};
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
/** The target is a real approved event, not an arbitrary negative NR.
 * Cancel exact acknowledged/identical sources as one business decision.
 * Manual cancellation targets the award only; a separately declared arrival
 * remains documented and does not disappear with the NR. */
export function planCspCancellation(data:AgentData,projectionDocs:Document[],reportDocs:Document[],target:{mode:'csp'|'manual';documentId:string;eventId:string},
 reason:string,actor:string,created:string,id:string,today:string){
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
 const afterDocs=projectionDocs.map(d=>applyCspCancellations(d,[entry]));
 const after=observedState(data,afterDocs,date,agentId);
 const issueKey=(v:{event:CspEvent;problem:string})=>JSON.stringify([v.event.agentId,v.event.id,v.problem]);
 const known=new Set(before.projection.issues.map(issueKey));
 const newIssue=after.projection.issues.find(v=>!known.has(issueKey(v)));
 if(newIssue)fail('Annulation bloquée : un mouvement lié deviendrait incohérent ('+newIssue.event.name+' · '+newIssue.problem+'). Corriger ces mouvements avant l’annulation.');
 const year=Number(e.effective.slice(0,4)),beforeReport=calculateNRReport(reportDocs,year),afterReport=calculateNRReport(reportDocs.map(d=>applyCspCancellations(d,[entry])),year);
 const count=(r:ReturnType<typeof calculateNRReport>)=>r.rows.filter(v=>v.agentId===agentId).reduce((n,v)=>n+(v.nr||0),0);
 const removedNR=count(beforeReport)-count(afterReport);
 const beforeNR=before.classification?.nr,afterNR=after.classification?.nr;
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
  linked:entry.refs.map(r=>({document:reportDocs.find(d=>d.id===r.documentId)?.name||'',...r}))}};
}
