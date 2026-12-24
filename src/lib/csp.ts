import {calculateNRReport} from './csp-nr-report.ts';
import {pendingAdmissionId,isPendingAdmission,isPendingLinkedTitularisation,findApprovedPendingAdmission,resolvePendingAdmissions} from './csp-pending-admission.ts';
import {reclassementEvent,reclassementReferenceSupported} from './csp-reclassement-reference.ts';
import {nominationReferenceSupported} from './csp-nomination-reference.ts';
import {cspNameKey} from './csp-rup.ts';
import {normalName,normalizeNNI,snapshot,formattedSnapshot} from './agents.ts';
import type {AgentData,AgentRecord,AgentSource} from './agents.ts';

export const CSP_SOURCE='csp-current';
export const cspKinds={admission:'Admission au stage',titularisation:'Titularisation',mutation:'Mutation d’office',reclassement:'Reclassement',avancement:'Avancement au choix',posthume:'Avancement à titre posthume',mesure:'Mesure salariale',nomination:'Nomination'};
export type CspKind=keyof typeof cspKinds;
export type CspSalaryReference={nni:string;gf:number;nr:number;nrAfter:number;steps:number;effective:string;agency?:string;rup:{source:string;date:string};cr:{id:string;name:string;eventId:string;page:number};rd?:{id:string;name:string;eventId:string;page:number}};
export type CspNominationReference={nni:string;gf:number;nr:number;effective:string;meetingDate:string;reference:string;gfDelta:number;arrivalConfirmed:boolean;automaticNR?:boolean;rup?:{source:string;date:string};cr:{id:string;name:string;eventId:string;page:number};rd:{id:string;name:string;eventId:string;page:number}};
export type CspReclassementReference={nni:string;effective:string;meetingDate:string;gfBefore:number;gfAfter:number;nrBefore:number;nrAfter:number;gfDelta:number;cr:{id:string;name:string;eventId:string;page:number};rd:{id:string;name:string;eventId:string;page:number}};
export type CspSalaryChecks={references:Map<string,CspSalaryReference>;problems:Map<string,string>;nominationReferences?:Map<string,CspNominationReference>;reclassementReferences?:Map<string,CspReclassementReference>};
export type CspAcknowledgement={id:string;eventId:string;name:string;page:number;documentType:'cr'|'rd';cumulative?:boolean;cumulativeKind?:'reclassement'};
export type CspNonRetentionProof=Omit<CspAcknowledgement,'eventId'|'page'>&{eventId?:string;page?:number;reason?:'unfilled-post'|'withdrawal'};
export type CspEvent={cancellationRebase?:{id:string;reason:string;created:string;actor:string;nrBefore:number;nrAfter:number;adjustedBefore:number;adjustedAfter:number};cancellation?:{id:string;reason:string;created:string;actor:string};reclassementReference?:CspReclassementReference;nominationReference?:CspNominationReference;acknowledgedByDocument?:CspAcknowledgement;acknowledgedByRD?:{id:string;eventId:string;name:string;page:number};salaryReference?:CspSalaryReference;id:string;name:string;agentId?:string;kind:CspKind;effective:string;page:number;pages?:number[];agency?:string;job?:string;team?:string;m3e?:string;location?:string;scopeOrigin?:string;scopeUnit?:string;reference?:string;gfDelta?:number;nrSteps?:number;gfBefore?:number;gfAfter?:number;nrBefore?:number;nrAfter?:number;identityMethod?:'rup'|'annual'|'manual';identitySource?:string;identityDate?:string;selected:boolean;candidacy?:boolean;nonRetained?:boolean;withdrawal?:boolean;nonRetainedByRD?:CspNonRetentionProof;approved?:boolean;approvedAt?:string;note?:string;movementReason?:string;observations?:string;bordereauTitle?:string;nrConfirmed?:boolean;reclassementNRConfirmed?:boolean;mutationSalaryConfirmed?:boolean;extractionIssue?:string;newAgent?:boolean;provisionalArrival?:boolean;projectionFrom?:string;identityPending?:boolean;recordedBefore?:Partial<AgentRecord>;recordedAfter?:Partial<AgentRecord>};
// A confirmed NR exception resolves only this business-rule warning, not extraction errors.
export function cspExtractionIssue(e:CspEvent){
 if(e.kind==='titularisation'&&((e.gfDelta??0)!==0||(e.nrSteps??0)!==0||(e.gfBefore!==undefined&&e.gfAfter!==undefined&&e.gfBefore!==e.gfAfter)||(e.nrBefore!==undefined&&e.nrAfter!==undefined&&e.nrBefore!==e.nrAfter)))return 'Titularisation : GF et NR constants ; vérifier les valeurs contradictoires.';
 if(!e.extractionIssue)return undefined;
 // Ignore only the specific business-rule exception acknowledged by the user.
 // Unreadable cells and unrelated extraction errors must still block.
 const remaining=e.extractionIssue.split(' ; ').filter(part=>{
  const p=part.trim();
  if(e.kind==='reclassement'&&e.reclassementNRConfirmed&&/^progression NR différente de la règle de reclassement(?:\. Vérifier le document et corriger la ligne\.)?$/i.test(p))return false;
  if(e.kind==='mutation'&&e.mutationSalaryConfirmed&&/^mutation d[’']office avec changement de GF ou de NR(?:\. Vérifier le document et corriger la ligne\.)?$/i.test(p))return false;
  return true;
 });
 return remaining.join(' ; ')||undefined;
}
// Mutation salary warnings are resolved by the persistent salary confirmation.
// Do not show a second generic checkbox that merely deletes the warning.
export function cspManualExtractionIssue(e:CspEvent){
 if(e.kind!=='mutation'||!e.extractionIssue)return cspExtractionIssue(e);
 const remaining=e.extractionIssue.split(' ; ').filter(part=>!/^mutation d[’']office avec changement de GF ou de NR(?:\. Vérifier le document et corriger la ligne\.)?$/i.test(part.trim()));
 return remaining.join(' ; ')||undefined;
}
export type CspImport={id:string;name:string;date:string;status:string;created?:string;events:CspEvent[];documentType?:'rd'|'cr';evidenceEvents?:CspEvent[]};
export type CspPreview=CspEvent&{state:string;problem:string;matchedDocument?:CspAcknowledgement;matchedRD?:{id:string;eventId:string;name:string;page:number;approved:boolean};before?:Partial<AgentRecord>;after?:Partial<AgentRecord>;candidates?:{id:string;name:string;agency?:string}[]};
export function cspWithdrawalAptitude(value:string){const s=normalName(value);return !/\b(?:NON|PAS|SANS|ABSENCE DE|AUCUN|CANDIDATURE RETENUE)\b/.test(s)&&/\b(?:DESISTEMENT|DESISTE(?:E|S|ES)?|SE DESISTE|RETRAIT DE CANDIDATURE)\b/.test(s);}
export const cspNonRetained=(e:CspEvent)=>!!(e.nonRetained||e.nonRetainedByRD);
export function validDate(v:unknown):v is string {if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T12:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v&&v>='2000-01-01'&&v<='2100-12-31';}
export const parisToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const nameKey=cspNameKey;
// A salary measure is one NR step unless an explicit count or absolute NR is supplied.
export const cspNRSteps=(e:CspEvent)=>e.nrSteps??(e.kind==='posthume'&&e.nrBefore!==undefined&&e.nrAfter!==undefined&&e.nrAfter>e.nrBefore&&(e.nrAfter-e.nrBefore)%5===0?(e.nrAfter-e.nrBefore)/5:e.kind==='mesure'&&e.nrAfter===undefined?1:undefined);
export function cspKey(e:CspEvent){
 if(e.candidacy)return JSON.stringify(['candidacy',nameKey(e.name),e.reference||'',e.agency||'']);
 const identity=[e.agentId||nameKey(e.name),e.kind,e.effective],nrSteps=cspNRSteps(e);
 if(e.kind==='reclassement')return JSON.stringify([...identity,e.gfDelta??null]);
 if(['avancement','mesure','posthume'].includes(e.kind))return JSON.stringify([...identity,nrSteps??(e.nrBefore!==undefined&&e.nrAfter!==undefined?(e.nrAfter-e.nrBefore)/5:null),nrSteps===undefined&&e.nrBefore===undefined?e.nrAfter??null:null,...(e.kind==='avancement'&&e.note?.startsWith('Saisie administrative manuelle · ')?['manuel',e.id]:[])]);
 if(e.kind==='titularisation')return JSON.stringify(identity);
 if(e.kind==='nomination'&&e.reference)return JSON.stringify([...identity,e.reference]);
 return JSON.stringify([...identity,e.gfDelta??(e.kind==='mutation'?0:null),e.nrSteps??null,...(e.provisionalArrival?['provisional',e.id]:[]),(['admission','mutation'].includes(e.kind)?null:e.gfAfter??null),(['admission','mutation'].includes(e.kind)?null:e.nrAfter??null),normalName(e.agency),normalName(e.job),normalName(e.team),e.m3e||'',e.reference||'']);
}
// On the same effective date, a documented salary result can be the exact
// starting point of another decision (e.g. +1 NR, then GF-only repositioning).
// Prefer that explicit chain to PDF page order or import creation time.
// Legacy imported GF-only repositioning may still carry the old automatic
// +2 NR warning. Clear only that single warning when a separate documented
// advancement on the same date exactly bridges its NR starting position.
export function cspBridgeGFOnly(e:CspEvent,decisions:CspEvent[]):CspEvent {
 if(e.kind!=='reclassement'||e.reclassementNRConfirmed||!e.selected||!e.agentId||
  e.gfBefore===undefined||e.gfAfter===undefined||e.nrBefore===undefined||e.nrAfter!==e.nrBefore||
  e.gfAfter<=e.gfBefore||e.gfDelta!==e.gfAfter-e.gfBefore)return e;
 const parts=(e.extractionIssue||'').split(' ; ').filter(Boolean);
 if(parts.length!==1||!/^progression NR différente de la règle de reclassement/.test(parts[0]))return e;
 const bridge=decisions.some(a=>a!==e&&a.selected&&a.agentId===e.agentId&&a.effective===e.effective&&
  ['avancement','mesure'].includes(a.kind)&&a.gfBefore===e.gfBefore&&
  a.nrBefore!==undefined&&a.nrAfter===e.nrBefore&&a.nrAfter>a.nrBefore&&
  cspNRSteps(a)===(a.nrAfter-a.nrBefore)/5&&!cspExtractionIssue(a));
 return bridge?{...e,reclassementNRConfirmed:true}:e;
}
export function cspSameDayOrder(a:CspEvent,b:CspEvent):number {
 if(a.effective!==b.effective||!a.agentId||a.agentId!==b.agentId)return 0;
 // An approved relative NR award may have no printed absolute cells. Its
 // verified before/after record can still establish its place after a
 // same-day reclassement, independently of document import order.
 const recordedAward=(e:CspEvent):CspEvent=>{
  const before=e.recordedBefore,after=e.recordedAfter,steps=cspNRSteps(e);
  if(!e.approved||!['avancement','mesure','posthume'].includes(e.kind)||e.gfDelta||cspExtractionIssue(e)||!steps||
   !Number.isInteger(before?.gf)||!Number.isInteger(before?.nr)||!Number.isInteger(after?.gf)||!Number.isInteger(after?.nr)||
   after!.gf!==before!.gf||after!.nr!==before!.nr!+steps*5||
   ['gfBefore','gfAfter','nrBefore','nrAfter'].some(k=>(e as any)[k]!==undefined&&(e as any)[k]!== (k==='gfBefore'?before!.gf:k==='gfAfter'?after!.gf:k==='nrBefore'?before!.nr:after!.nr)))return e;
  return {...e,gfBefore:e.gfBefore??before!.gf,gfAfter:e.gfAfter??after!.gf,nrBefore:e.nrBefore??before!.nr,nrAfter:e.nrAfter??after!.nr};
 };
 a=recordedAward(a);b=recordedAward(b);

 const endGF=(e:CspEvent)=>e.gfAfter??(['avancement','mesure','posthume'].includes(e.kind)&&!e.gfDelta?e.gfBefore:undefined);
 const complete=(e:CspEvent)=>[e.gfBefore,endGF(e),e.nrBefore,e.nrAfter].every(v=>v!==undefined);
 if(!complete(a)||!complete(b))return 0;
 // An administrative transfer may quote the salary before a same-day award.
 // Apply the award first so the transfer preserves the updated salary.
 const transferBeforeAward=(t:CspEvent,s:CspEvent)=>t.kind==='mutation'&&!t.newAgent&&!t.gfDelta&&!cspNRSteps(t)&&
  ['avancement','mesure','posthume'].includes(s.kind)&&t.gfBefore===t.gfAfter&&t.nrBefore===t.nrAfter&&
  t.gfBefore===s.gfBefore&&t.nrBefore===s.nrBefore&&endGF(s)===s.gfBefore&&s.nrAfter!>s.nrBefore!;
 if(transferBeforeAward(a,b))return 1;
 if(transferBeforeAward(b,a))return -1;
 const aThenB=endGF(a)===b.gfBefore&&a.nrAfter===b.nrBefore;
 const bThenA=endGF(b)===a.gfBefore&&b.nrAfter===a.nrBefore;
 if(aThenB&&!bThenA)return -1;
 if(bThenA&&!aThenB)return 1;
 return 0;
}
export function deduplicateCsp(events:CspEvent[]){const unique=new Map<string,CspEvent>();for(const e of events){const k=cspKey(e),prior=unique.get(k);if(prior){prior.pages=[...new Set([...(prior.pages||[prior.page]),...(e.pages||[e.page])])].sort((a,b)=>a-b);if(['gfBefore','gfAfter','nrBefore','nrAfter'].some(k=>(prior as any)[k]!==undefined&&(e as any)[k]!==undefined&&(prior as any)[k]!== (e as any)[k]))prior.extractionIssue='Le document présente plusieurs situations avant/après différentes pour cette décision (pages '+prior.pages.join(', ')+'). Vérifier les versions avant validation.';}else unique.set(k,{...e,pages:e.pages||[e.page]});}return [...unique.values()];}
export function validateCspEvent(e:any):e is CspEvent {
 return !!e&&typeof e.id==='string'&&e.id.length<=100&&typeof e.name==='string'&&e.name.trim().length>2&&e.name.length<180&&Object.hasOwn(cspKinds,e.kind)&&(validDate(e.effective)||(e.candidacy===true||!e.selected)&&e.effective==='')&&Number.isInteger(e.page)&&e.page>=1&&e.page<=250&&typeof e.selected==='boolean'&&(!e.candidacy||e.kind==='nomination')&&(!e.nonRetained||e.candidacy===true)&&(e.nonRetained===undefined||typeof e.nonRetained==='boolean')&&(e.withdrawal===undefined||typeof e.withdrawal==='boolean'&&(!e.withdrawal||e.kind==='nomination'&&e.candidacy===true&&e.nonRetained===true))&&(!e.agentId||normalizeNNI(e.agentId)===e.agentId||isPendingAdmission(e)&&e.agentId===pendingAdmissionId(e)||isPendingLinkedTitularisation(e))&&(e.identityPending!==true||['admission','nomination'].includes(e.kind)&&e.newAgent===true||isPendingLinkedTitularisation(e))&&['agency','job','team','m3e','location','scopeOrigin','scopeUnit','reference','note','movementReason','observations','bordereauTitle','extractionIssue'].every(k=>e[k]===undefined||typeof e[k]==='string'&&e[k].length<=500)&&['gfDelta','nrSteps','gfBefore','gfAfter','nrBefore','nrAfter'].every(k=>e[k]===undefined||Number.isInteger(e[k])&&e[k]>=0&&e[k]<1000)&&['gfBefore','gfAfter'].every(k=>e[k]===undefined||e[k]>=1&&e[k]<=30)&&(e.gfDelta===undefined||e.gfDelta<=10)&&(e.nrSteps===undefined||e.nrSteps<=20)&&(!e.pages||Array.isArray(e.pages)&&e.pages.length<=250&&e.pages.every((p:any)=>Number.isInteger(p)&&p>=1&&p<=250))&&(!e.reclassementNRConfirmed||e.kind==='reclassement'&&e.nrBefore!==undefined&&e.nrAfter!==undefined&&e.nrAfter>=e.nrBefore&&(e.nrAfter-e.nrBefore)%5===0)&&['identityPending','newAgent','nrConfirmed','reclassementNRConfirmed','mutationSalaryConfirmed','candidacy'].every(k=>e[k]===undefined||typeof e[k]==='boolean')&&(!e.mutationSalaryConfirmed||(e.kind==='mutation'&&['gfBefore','gfAfter','nrBefore','nrAfter'].every(k=>Number.isInteger(e[k]))))&&(e.provisionalArrival===undefined||typeof e.provisionalArrival==='boolean'&&e.kind==='mutation'&&e.newAgent===true)&&(e.projectionFrom===undefined||e.kind==='avancement'&&validDate(e.projectionFrom)&&e.projectionFrom>=e.effective);
}
export function latestAnnual(data:AgentData,asOf='2100-12-31'){const candidates=data.sources.filter(s=>!s.kind?.startsWith('csp')&&s.status!=='review'&&!s.status?.startsWith('disabled')&&s.date<=asOf);const complete=candidates.filter(s=>s.primary);return (complete.length?complete:candidates.filter(s=>s.status==='validated')).sort((a,b)=>b.date.localeCompare(a.date)||Number(formattedSnapshot(b))-Number(formattedSnapshot(a))||a.id.localeCompare(b.id))[0];}
// Fixed award for an internal nomination: one or two GF both give two NR
// steps (+10), only when the document has no explicit NR instruction.
function nominationNRSteps(e:CspEvent,row:Partial<AgentRecord>|undefined){return e.kind==='nomination'&&!e.candidacy&&[1,2].includes(e.gfDelta??0)&&((!!row&&row.gf!==undefined&&row.nr!==undefined)||(!row&&e.nominationReference?.arrivalConfirmed&&e.nominationReference.automaticNR===true&&e.gfBefore!==undefined&&e.nrBefore!==undefined))&&e.nrAfter===undefined&&e.nrSteps===undefined&&!e.nrConfirmed?2:undefined;}
// An administrative transfer may quote the salary before a separate award.
// Accept that reference only when the preceding applied salary chain proves it;
// the transfer always retains the current salary, never the quoted old NR.
function applyEvent(row:AgentRecord|undefined,e:CspEvent,salaryHistory:AgentRecord[]=[]):{row?:AgentRecord;problem:string}{
 e=reclassementEvent(e);
 if(e.candidacy)return {problem:'Candidature de l’ODJ : en attente de confirmation par un RD.'};
 const extractionIssue=cspExtractionIssue(e);if(extractionIssue)return {problem:extractionIssue};
 if((e.nominationReference||e.reclassementReference)&&((row as any)?.conflicts||[]).some((field:string)=>['gf','nr'].includes(field)))return {problem:(e.kind==='reclassement'?'Reclassement':'Nomination')+' : GF/NR de départ contradictoires dans les fichiers individuels. Vérifier la référence avant de reprendre les valeurs de l’ODJ.'};
 if(e.kind==='nomination'&&e.nominationReference&&!row){const ref=e.nominationReference;e={...e,gfBefore:e.gfBefore??ref.gf,nrBefore:e.nrBefore??ref.nr,newAgent:e.newAgent||ref.arrivalConfirmed};}
 if(e.kind==='mutation'&&e.job&&/^[-–—\s]+$/.test(e.job))e={...e,job:undefined};
 // A validated incoming GF-constant nomination may have no annual/RUP row yet.
 // The confirmed final GF/NR is then also the starting GF/NR; do not invent
 // this information for unconfirmed nominations or salary-changing movements.
 if(!row&&e.kind==='nomination'&&e.newAgent&&e.approved===true&&e.gfDelta===0&&
  e.gfBefore===undefined&&e.nrBefore===undefined&&e.gfAfter===undefined&&e.nrAfter===undefined&&
  e.recordedAfter?.gf!==undefined&&e.recordedAfter?.nr!==undefined&&!cspNRSteps(e))
  e={...e,gfBefore:e.recordedAfter.gf,nrBefore:e.recordedAfter.nr,gfAfter:e.recordedAfter.gf,nrAfter:e.recordedAfter.nr};
 const nrSteps=cspNRSteps(e)??nominationNRSteps(e,row);
 const documentedMutation=e.kind==='mutation'&&e.mutationSalaryConfirmed===true&&!(e.gfDelta??0)&&!nrSteps&&
  [e.gfBefore,e.gfAfter,e.nrBefore,e.nrAfter].every(v=>Number.isInteger(v));
 if(e.kind==='mutation'&&e.mutationSalaryConfirmed&&!documentedMutation)return {problem:'Mutation d’office : vérifier les quatre GF/NR avant et après et supprimer tout gain de GF/NR avant confirmation.'};
 if(row&&e.kind==='mutation'&&!e.gfDelta&&!nrSteps&&
  (e.gfBefore===undefined||e.gfAfter===undefined||e.gfBefore===e.gfAfter)&&
  salaryHistory.some(old=>old.agentId===row.agentId&&['gfBefore','gfAfter','nrBefore','nrAfter'].every(field=>(e as any)[field]===undefined||(e as any)[field]===(old as any)[field.startsWith('gf')?'gf':'nr']||field==='nrAfter'&&e.nrAfter===row.nr)))
  e={...e,gfBefore:e.gfBefore===undefined?undefined:row.gf,gfAfter:e.gfAfter===undefined?undefined:row.gf,nrBefore:e.nrBefore===undefined?undefined:row.nr,nrAfter:e.nrAfter===undefined?undefined:row.nr};
 const required=new Set<string>();if(nrSteps||e.kind==='reclassement')required.add('nr');if(e.gfDelta||e.kind==='reclassement')required.add('gf');if(e.gfBefore!==undefined)required.add('gf');if(e.nrBefore!==undefined)required.add('nr');
 const conflicts=((row as any)?.conflicts||[]).filter((field:string)=>required.has(field));
 if(conflicts.length)return {problem:'Valeur de départ contradictoire : '+conflicts.map((s:string)=>s.toUpperCase()).join(', ')+'. Renseigner une situation de référence fiable avant ce mouvement.'};
 if(!row&&!e.newAgent)return {problem:'Agent absent de la photographie : confirmer une arrivée dans l’ULM et renseigner son NNI.'};
 if(!row&&!['admission','nomination','mutation'].includes(e.kind))return {problem:'Ce mouvement ne permet pas de créer une arrivée.'};
 if(!row&&(!e.agentId||!e.agency||e.kind!=='mutation'&&!e.job))return {problem:e.kind==='mutation'?'Une arrivée par mutation exige un NNI et une agence de destination.':'Une arrivée exige un NNI, une agence et un emploi de destination.'};
 const after:AgentRecord={...(row||{id:'csp:'+e.id,agentId:e.agentId!,nni:normalizeNNI(e.agentId)||undefined,...(isPendingAdmission(e)?{matchStatus:e.kind==='admission'?'Admission confirmée · NNI à compléter':'Nomination confirmée · NNI à compléter'}:{}),name:e.name,source:CSP_SOURCE,row:e.page}),name:row?.name||e.name};
 for(const [field,before] of [['gf',e.gfBefore],['nr',e.nrBefore]] as const)if(row&&before!==undefined&&row[field]!==before&&!documentedMutation)return {problem:`${field.toUpperCase()} avant (${before}) différent de la situation connue (${row?.[field]??'inconnue'}). Vérifier l’ordre et les décisions déjà incluses.`};
 if(['avancement','mesure','posthume'].includes(e.kind)&&!nrSteps&&e.nrAfter===undefined)return {problem:'Nombre de NR non renseigné.'};
 if(e.kind==='mutation'&&!documentedMutation&&(e.gfDelta||nrSteps||(row?(e.gfAfter!==undefined&&e.gfAfter!==row.gf)||(e.nrAfter!==undefined&&e.nrAfter!==row.nr):(e.gfBefore!==undefined&&e.gfAfter!==undefined&&e.gfBefore!==e.gfAfter)||(e.nrBefore!==undefined&&e.nrAfter!==undefined&&e.nrBefore!==e.nrAfter))))return {problem:'Mutation d’office : le GF et le NR sont conservés. Vérifier les valeurs contradictoires renseignées.'};
 let gf=row?.gf??(e.newAgent?(e.gfBefore??(e.kind==='mutation'?e.gfAfter:undefined)):undefined),nr=row?.nr??(e.newAgent?(e.nrBefore??(e.kind==='mutation'?e.nrAfter:undefined)):undefined);
 if(e.kind==='reclassement'){
  const delta=e.gfDelta??0;if(delta<1||gf===undefined||nr===undefined)return {problem:'GF et NR de départ nécessaires pour le reclassement.'};
  gf+=delta;
  if(e.reclassementNRConfirmed){
   if(e.nrBefore===undefined||e.nrAfter===undefined||e.nrAfter<e.nrBefore||(e.nrAfter-e.nrBefore)%5!==0||e.nrSteps!==undefined&&e.nrSteps!==(e.nrAfter-e.nrBefore)/5)return {problem:'Exception de reclassement : renseigner des NR avant/après cohérents et confirmer leur vérification.'};
   nr=e.nrAfter;
  }else nr+=delta*10;
 }else{
  if(e.gfDelta){if(gf===undefined)return {problem:'GF de départ inconnu.'};gf+=e.gfDelta;}
  if(nrSteps){if(nr===undefined)return {problem:'NR de départ inconnu.'};nr+=nrSteps*5;}
 }
 if(e.gfAfter!==undefined){if((e.gfDelta||e.kind==='reclassement')&&gf!==e.gfAfter)return {problem:'Le GF après contredit la progression indiquée.'};gf=e.gfAfter;}
 if(e.nrAfter!==undefined){if((nrSteps||e.kind==='reclassement')&&nr!==e.nrAfter)return {problem:'Le NR après contredit la progression indiquée.'};nr=e.nrAfter;}
 if(e.kind==='nomination'&&e.gfDelta===0&&gf===undefined)return {problem:'GF de départ inconnu : impossible de confirmer un GF constant.'};
 if(e.nrConfirmed&&nr===undefined)return {problem:'Impossible de confirmer un NR inchangé sans NR de départ connu.'};
 if(e.kind==='nomination'&&e.gfDelta!==0&&e.nrAfter===undefined&&!e.nrConfirmed&&nrSteps===undefined)return {problem:'Nomination : renseigner le NR après ou confirmer explicitement un NR inchangé.'};
 if(!row&&gf===undefined)return {problem:'Renseigner le GF avant ou après de la personne arrivant dans l’ULM.'};
 if(e.kind==='admission'&&gf===undefined)return {problem:'GF d’admission à renseigner.'};
 if(gf!==undefined&&(gf<1||gf>30)||nr!==undefined&&(nr<1||nr>999))return {problem:'GF ou NR calculé hors limites.'};
 if(gf!==undefined){after.gf=gf;after.college=gf>=12?'cadres':gf>=7?'maitrise':'execution';if(row?.gf!==gf){after.gfDate=e.effective;after.gfYears=0;}}
 if(nr!==undefined){after.nr=nr;if(row?.nr!==nr){after.nrDate=e.effective;after.nrYears=0;}}
 if(['admission','mutation','nomination'].includes(e.kind)){if(e.agency)after.agency=e.agency;if(e.job){if(row?.job&&normalName(row.job)!==normalName(e.job)&&!e.m3e)delete after.m3e;after.job=e.job;}if(e.team)after.team=e.team;if(e.m3e)after.m3e=e.m3e;}
 if(e.kind==='nomination'&&e.gfDelta===0&&e.nrAfter===undefined&&e.nrSteps===undefined&&!e.nrConfirmed&&nr!==undefined)after.nrProvisional=true;
 if(e.nrAfter!==undefined||e.nrSteps!==undefined||e.nrConfirmed||nrSteps&&e.kind==='nomination')delete after.nrProvisional;
 if(e.kind==='titularisation')after.presence='Titulaire';
 if(!row||e.kind==='mutation'&&e.newAgent){after.entryUnit=e.effective;if(e.kind==='admission')after.presence='Stagiaire';}
 return {row:after,problem:''};
}
function rememberSalary(history:Map<string,AgentRecord[]>,before:AgentRecord|undefined,after:AgentRecord|undefined,e:CspEvent){
 if(!before||!after||before.gf===after.gf&&before.nr===after.nr)return;
 if(!['avancement','mesure','posthume'].includes(e.kind)||before.gf!==after.gf){history.delete(e.agentId!);return;}
 const rows=history.get(e.agentId!)||[];rows.push(before);history.set(e.agentId!,rows);
}
// A CSP held after the annual photograph may approve a retroactive decision.
// Its explicit before/after values can bridge a stale photograph to the exact
// starting salary of a subsequent award. Neither the annual file nor the old
// movement is replayed; a disabled, pending or contradictory proof cannot bridge.
type RetrospectiveProof={event:CspEvent;document:CspImport};
function retrospectiveProofs(documents:CspImport[],baseDate:string){
 const byAgent=new Map<string,RetrospectiveProof[]>();
 for(const document of documents){
  if(document.status!=='validated'||document.date<=baseDate)continue;
  for(const event of document.events){
   if(!event.selected||event.approved!==true||event.candidacy||event.acknowledgedByDocument||event.acknowledgedByRD||!event.agentId||event.effective>baseDate||!['reclassement','nomination'].includes(event.kind)||cspExtractionIssue(event))continue;
   if([event.gfBefore,event.nrBefore,event.gfAfter,event.nrAfter].some(v=>v===undefined))continue;
   const rows=byAgent.get(event.agentId)||[];rows.push({event,document});byAgent.set(event.agentId,rows);
  }
 }
 return byAgent;
}
function retrospectiveReference(current:AgentRecord|undefined,e:CspEvent,proofs:Map<string,RetrospectiveProof[]>,baseDate:string):{before:AgentRecord|undefined;proof?:RetrospectiveProof}{
 if(!current||e.effective<=baseDate||!['avancement','mesure'].includes(e.kind)||e.gfBefore===undefined||e.nrBefore===undefined||current.gf===e.gfBefore&&current.nr===e.nrBefore||((current as any).conflicts||[]).some((f:string)=>['gf','nr'].includes(f)))return {before:current};
 const matching=(proofs.get(e.agentId!)||[]).filter(({event:p})=>p.effective<e.effective&&p.gfBefore===current.gf&&p.nrBefore===current.nr&&validateCspEvent(p)&&!applyEvent(current,p).problem);
 if(!matching.length||new Set(matching.map(({event:p})=>JSON.stringify([p.gfAfter,p.nrAfter,p.effective]))).size!==1)return {before:current};
 const proof=matching[0],p=proof.event;
 if(p.gfAfter!==e.gfBefore||p.nrAfter!==e.nrBefore)return {before:current};
 const salary=applyEvent(current,p).row!;
 const before={...current};
 for(const field of ['gf','nr','college','gfDate','nrDate','gfYears','nrYears'] as const)if(salary[field]!==undefined)(before as any)[field]=salary[field];
 return {before,proof};
}
// Retroactive awards may cite the post-salary values of a later validated
// reclassement. Translate the award back to its effective date and carry its
// NR gain forward through that exact reclassement, without rewriting either PDF.
function cspRetroEvidence(events:CspEvent[]):Map<string,CspEvent[]>{
 const byAgent=new Map<string,CspEvent[]>();
 for(const e of events){
  if(!e.approved||!e.selected||e.candidacy||!e.agentId||cspExtractionIssue(e))continue;
  const rows=byAgent.get(e.agentId)||[];
  if(!rows.some(p=>cspKey(p)===cspKey(e)&&
    JSON.stringify([p.gfBefore,p.nrBefore,p.gfAfter,p.nrAfter])===JSON.stringify([e.gfBefore,e.nrBefore,e.gfAfter,e.nrAfter])))rows.push(e);
  byAgent.set(e.agentId,rows);
 }
 return byAgent;
}
function cspRetroAdjusted(current:AgentRecord|undefined,e:CspEvent,evidence:CspEvent[],bridges:Map<string,number>):{
 event:CspEvent;bridge?:string;offset?:number;proofDate?:string;rebased?:boolean
}{
 const unchanged={event:e};
 if(!current||!e.agentId||e.candidacy||!e.selected||
   (['gf','nr'] as const).some(k=>!Number.isInteger(current[k])||((current as any).conflicts||[]).includes(k)))return unchanged;
 if(e.kind==='reclassement'){
  const offset=bridges.get(cspKey(e)),delta=e.gfDelta;
  if(!offset||!Number.isInteger(delta)||delta!<1||e.gfBefore!==current.gf||
    e.nrBefore===undefined||e.nrBefore+offset!==current.nr||
    e.gfAfter!==e.gfBefore+delta!||e.nrAfter!==e.nrBefore+delta!*10)return unchanged;
  return {event:{...e,gfBefore:current.gf,nrBefore:current.nr,
    gfAfter:current.gf!+delta!,nrAfter:current.nr!+delta!*10},rebased:true};
 }
 if(!['avancement','mesure'].includes(e.kind)||e.projectionFrom||e.gfDelta||cspExtractionIssue(e)||
   !Number.isInteger(e.gfBefore)||!Number.isInteger(e.nrBefore))return unchanged;
 const count=cspNRSteps(e);
 if(!Number.isInteger(count)||count!<1||e.nrAfter!==e.nrBefore!+count!*5||
   (e.gfAfter!==undefined&&e.gfAfter!==e.gfBefore)||
   current.gf===e.gfBefore&&current.nr===e.nrBefore)return unchanged;
 const matching=evidence.filter(p=>p.kind==='reclassement'&&p.effective>e.effective&&
   p.gfBefore===current.gf&&p.nrBefore===current.nr&&p.gfAfter===e.gfBefore&&p.nrAfter===e.nrBefore&&
   Number.isInteger(p.gfDelta)&&p.gfDelta!>0&&p.gfAfter===p.gfBefore!+p.gfDelta!&&
   p.nrAfter===p.nrBefore!+p.gfDelta!*10);
 if(matching.length!==1)return unchanged;
 const proof=matching[0],bridge=cspKey(proof);
 if(bridges.has(bridge)||evidence.some(p=>p!==proof&&p.effective>e.effective&&
   p.effective<=proof.effective&&p.kind!=='titularisation'))return unchanged;
 return {event:{...e,gfBefore:current.gf,nrBefore:current.nr,
   gfAfter:e.gfAfter===undefined?undefined:current.gf,nrAfter:current.nr!+count!*5},
   bridge,offset:count!*5,proofDate:proof.effective};
}

export function prepareCsp(data:AgentData,events:CspEvent[],prior:CspImport[]=[],meetingDate=parisToday(),salaryChecks?:CspSalaryChecks):CspPreview[]{
 prior=resolvePendingAdmissions(data,prior);
 const base=latestAnnual(data);if(!base)return events.map(e=>({...e,state:'blocked',problem:'Aucune photographie annuelle de référence.'}));
 const histories=new Map<string,AgentRecord>();const dateById=new Map(data.sources.map(s=>[s.id,s.date]));
 for(const r of [...data.records].sort((a,b)=>(dateById.get(a.source)||'').localeCompare(dateById.get(b.source)||'')))if(r.nni)histories.set(r.agentId,r);
 const names=new Map<string,Set<string>>();for(const r of data.records)if(r.nni){const k=nameKey(r.name),ids=names.get(k)||new Set();ids.add(r.agentId);names.set(k,ids);}
 const evidence=new Map<string,NonNullable<AgentData['cspIdentities']>[number]>();
 for(const identity of data.cspIdentities||[]){const k=nameKey(identity.name),ids=names.get(k)||new Set<string>();ids.add(identity.nni);names.set(k,ids);evidence.set(k+'|'+identity.nni,identity);}
 const resolved=events.map(e=>{
  const candidates=[...(names.get(nameKey(e.name))||[])].map(id=>({id,name:histories.get(id)?.name||e.name,agency:histories.get(id)?.agency||evidence.get(nameKey(e.name)+'|'+id)?.agency}));
  const admissionLink=!e.approved&&candidates.length===0?findApprovedPendingAdmission(e,prior,events):undefined;
  const automatic=e.identityMethod==='rup'||e.identityMethod==='annual';const agentId=e.approved?e.agentId:!automatic&&e.agentId&&!(isPendingAdmission(e)||isPendingLinkedTitularisation(e))?e.agentId:candidates.length===1?candidates[0].id:admissionLink?.agentId??(isPendingAdmission(e)&&!candidates.length?pendingAdmissionId(e):undefined);
  const proof=agentId?evidence.get(nameKey(e.name)+'|'+agentId):undefined;const certain=candidates.length===1&&candidates[0].id===agentId;
  return reclassementEvent({...e,reclassementReference:e.approved?e.reclassementReference:salaryChecks?.reclassementReferences?.get(e.id),nominationReference:e.approved?e.nominationReference:salaryChecks?.nominationReferences?.get(e.id),salaryReference:e.approved?e.salaryReference:salaryChecks?.references.get(e.id),...(!e.approved&&e.kind==='mutation'?{gfDelta:e.gfDelta??0,...(e.note==='Évolution GF non reconnue : vérifier la ligne.'?{note:undefined}:{})}:{}),agentId,candidates,...(admissionLink?{identityPending:true,newAgent:undefined}:{}) ,...(!e.approved&&certain?{identityMethod:(e.identityMethod==='manual'&&e.agentId?'manual':proof?'rup':'annual') as CspEvent['identityMethod'],identitySource:proof?.source,identityDate:proof?.date,...(e.kind==='admission'?{newAgent:true}:{})}:{})});
 });
 const existing=[...prior].sort((a,b)=>(a.created||'').localeCompare(b.created||'')).filter(i=>i.status==='validated').flatMap(i=>i.events.filter(e=>e.selected&&!e.candidacy).map(reclassementEvent));const known=new Map(existing.map(e=>[cspKey(e),e]));
 const state=new Map(snapshot(data,base.id).map(r=>[r.agentId,r as AgentRecord]));
 const retroShifts=new Map<string,number>();
  const retroEvidence=cspRetroEvidence([...existing,...resolved.filter(e=>e.approved)]);
  const linked=[...existing,...resolved];for(let i=0;i<resolved.length;i++)resolved[i]=cspBridgeGFOnly(resolved[i],linked);
 const retrospective=retrospectiveProofs([...prior,{id:'current-approved',name:'Décisions déjà validées de ce document',date:meetingDate,status:'validated',events:resolved.filter(e=>e.approved)}],base.date);
 const combined=[...existing.map(e=>({event:e,prior:true})),...resolved.map(e=>({event:e,prior:false}))].sort((a,b)=>
  (a.event.projectionFrom||a.event.effective).localeCompare(b.event.projectionFrom||b.event.effective)||
  (a.event.provisionalArrival?-1:b.event.provisionalArrival?1:0)||
  (a.event.agentId===b.event.agentId&&a.event.projectionFrom&&b.event.kind==='mutation'?1:a.event.agentId===b.event.agentId&&b.event.projectionFrom&&a.event.kind==='mutation'?-1:0)||
  (a.event.agentId===b.event.agentId&&a.event.projectionFrom&&b.event.kind==='mesure'?-1:a.event.agentId===b.event.agentId&&b.event.projectionFrom&&a.event.kind==='mesure'?1:0)||
  cspSameDayOrder(a.event,b.event)||Number(b.prior)-Number(a.prior));
 const results=new Map<string,CspPreview>();const seen=new Set<string>();const salaryHistory=new Map<string,AgentRecord[]>();
 for(const {event:e,prior:isPrior} of combined){
  const key=cspKey(e);if(isPrior){if(e.effective>base.date&&!seen.has(key)){seen.add(key);const reference=retrospectiveReference(state.get(e.agentId!),e,retrospective,base.date);const current=reference.before;const historical=e.kind==='posthume'?cspHistoricalRecord(data,e.agentId!,e.effective):undefined;const posthume=posthumousReference(current,e,historical);const before=salaryReferenceRow(posthume.before,e);const adjusted=cspRetroAdjusted(before,e,retroEvidence.get(e.agentId!)||[],retroShifts);
     const a=applyEvent(before,adjusted.event,salaryHistory.get(e.agentId!));
     if(a.row&&!a.problem&&adjusted.bridge)retroShifts.set(adjusted.bridge,adjusted.offset!);
     if(!posthume.historicalOnly)rememberSalary(salaryHistory,before,a.row,e);if(a.row&&!posthume.historicalOnly)state.set(e.agentId!,a.row);}continue;}
  const reference=retrospectiveReference(state.get(e.agentId!),e,retrospective,base.date);const current=reference.before;const historical=e.kind==='posthume'?cspHistoricalRecord(data,e.agentId!,e.effective):undefined;const posthume=posthumousReference(current,e,historical);const historicalPosthume=posthume.historicalOnly;const before=salaryReferenceRow(posthume.before,e);const out:CspPreview={...e,before:before?summary(before):e.nominationReference?{gf:e.nominationReference.gf,nr:e.nominationReference.nr}:undefined,state:'ready',problem:''};
  if(e.candidacy&&cspNonRetained(e)){out.state='not-retained';out.problem=e.withdrawal||e.nonRetainedByRD?.reason==='withdrawal'?'Candidature non retenue : désistement explicite. Aucun effet sur le GF, le NR ni l’affectation.':e.nonRetainedByRD?.reason==='unfilled-post'?'Traité automatiquement : le RD entièrement validé « '+e.nonRetainedByRD.name+' » ne comporte aucune nomination pour ce poste. Candidature non retenue, poste non pourvu ; aucun effet sur la situation RH.':e.nonRetainedByRD?'Traité automatiquement : le RD « '+e.nonRetainedByRD.name+' » désigne un ou plusieurs autres candidats pour ce poste. Aucun effet sur la situation RH.':'Candidature clôturée sans nomination : aucun effet sur la situation de l’agent. Conservée dans le bordereau.';}
  else if(!e.selected){out.state='excluded';out.problem='Écarté de cet import.';}
  else if(e.candidacy){out.state='blocked';out.problem='En attente du RD : aucune prise de poste confirmée.';}
  else if(cspExtractionIssue(e)){out.state='blocked';out.problem=cspExtractionIssue(e)!;}
  else if(!e.agentId){out.state='blocked';out.problem=(e as CspPreview).candidates?.length?'Plusieurs agents possibles : choisir le NNI.':'Agent non rapproché : choisir le NNI ou confirmer une arrivée.';}
  else if(salaryChecks?.problems.has(e.id)){out.state='blocked';out.problem=salaryChecks.problems.get(e.id)!;}
  else if(known.has(key)||seen.has(key)){const old=known.get(key);const conflict=old&&['gfAfter','nrAfter'].some(k=>{const prior=(old as any)[k]??(old.recordedAfter as any)?.[k==='gfAfter'?'gf':'nr'];return (e as any)[k]!==undefined&&prior!==undefined&&(e as any)[k]!==prior;});out.state=conflict?'blocked':'duplicate';out.problem=conflict?'Une autre version de cette décision indique une situation après différente. Corriger le relevé existant.':'Décision identique déjà présente : aucun cumul.';}
  else if(e.effective<=base.date){out.state=['admission','titularisation','posthume','mutation'].includes(e.kind)||e.gfDelta===0?'ready':'covered';out.problem='Antérieure ou égale à la photographie : conservée dans l’historique, sans réapplication.';}
  else {const adjusted=cspRetroAdjusted(before,e,retroEvidence.get(e.agentId!)||[],retroShifts);
    const applied=applyEvent(before,adjusted.event,salaryHistory.get(e.agentId!));
    if(applied.row&&!applied.problem&&adjusted.bridge)retroShifts.set(adjusted.bridge,adjusted.offset!);
    rememberSalary(salaryHistory,before,applied.row,e);if(applied.problem){out.state='blocked';out.problem=applied.problem;}else{out.after=summary(applied.row!);if(!historicalPosthume&&(e.kind!=='posthume'||state.has(e.agentId!)))state.set(e.agentId!,applied.row!);seen.add(key);if(e.effective>parisToday()){out.state='scheduled';out.problem='S’appliquera à sa date d’effet.';}else if(isPendingAdmission(e))out.problem=(e.kind==='admission'?'Admission':'Nomination')+' confirmée sans NNI : identité provisoire en attente du RUP.'+(applied.row?.nr===undefined?' NR inconnu : rémunération non calculable.':'');else if(e.kind==='posthume')out.problem='Avancement à titre posthume : '+(cspNRSteps(e)??((applied.row!.nr!-before!.nr!)/5))+' NR (soit +'+(applied.row!.nr!-before!.nr!)+'), sur la référence NR '+before?.nr+'.'+(historicalPosthume?' Enregistré dans l’historique sans ajout au NR actuel.':'');else if(e.reclassementReference)out.problem='Reclassement préparé automatiquement depuis les valeurs avant/après de l’ODJ « '+e.reclassementReference.cr.name+' », page '+e.reclassementReference.cr.page+'. +1 GF = +2 NR ; validation encore nécessaire.';else if(e.nominationReference)out.problem='GF/NR de départ repris de la candidature ODJ « '+e.nominationReference.cr.name+' », page '+e.nominationReference.cr.page+'. Nomination confirmée par le RD.'+(e.nominationReference.arrivalConfirmed?' Présence confirmée par le RUP au '+e.nominationReference.rup!.date+'.':'')+(nominationNRSteps(e,before)?' Nomination interne : +2 NR (soit +10).':'');else if(adjusted.bridge)out.problem='Avancement rétroactif : les valeurs GF/NR imprimées correspondent au reclassement validé du '+adjusted.proofDate+'. Les +'+cspNRSteps(e)+' NR sont appliqués au '+e.effective+' sur la situation réelle (GF '+before?.gf+' / NR '+before?.nr+'), puis reportés sur le reclassement, sans modifier les bordereaux.';else if(reference.proof)out.problem='Situation de départ confirmée par la décision rétroactive déjà validée dans « '+reference.proof.document.name+' », page '+reference.proof.event.page+'. L’avancement est appliqué à sa date d’effet, sans rejouer le reclassement ni modifier le fichier annuel.';else if(nominationNRSteps(e,before))out.problem='Nomination interne : +'+e.gfDelta+' GF et +2 NR (soit +10), calculés à partir de la situation connue.';else if(e.kind==='mutation')out.problem=e.mutationSalaryConfirmed?'Mutation d’office : les quatre valeurs GF/NR du bordereau ont été confirmées manuellement. La situation « après » est vérifiée à la date d’effet, sous réserve de mouvements salariaux déjà validés ; vérifier le résultat avant validation.':e.newAgent?'Mutation interunités : arrivée dans l’ULM confirmée au '+e.effective+'. Aucun gain de GF ni de NR.'+(applied.row?.nr===undefined?' NR d’entrée inconnu : rémunération non calculable.':''):'Mutation d’office interne : GF et NR conservés.';else if(e.salaryReference)out.problem='Référence GF/NR établie par l’ODJ (page '+e.salaryReference.cr.page+')'+(e.salaryReference.rd?', mesure confirmée par le RD (page '+e.salaryReference.rd.page+')':'')+', identité confirmée par le RUP. Une seule application.';else if(applied.row?.nrProvisional)out.problem='GF constant : NR non précisé dans le RD, dernière valeur connue conservée.';}}
  results.set(e.id,out);
 }
 // The projected set is intentionally not returned: preview contains changed fields only.
 void meetingDate;
 return resolved.map(e=>results.get(e.id)!);
}
export function summary(r:Partial<AgentRecord>){return {gf:r.gf,nr:r.nr,agency:r.agency,job:r.job,team:r.team,...(r.nrProvisional?{nrProvisional:true}:{})};}
// Career replay and the individual history must distinguish real consecutive
// awards from copies of the same decision. Do not change cspKey (used by the
// import/validation workflow) or the approved documentary records.
export type CareerEvidence={id:string;name:string;eventId:string;page:number;superseded?:boolean};
type CareerEvent=CspEvent&{careerEvidence?:CareerEvidence[]};
export function reconcileCareerImports(imports:CspImport[]):{imports:CspImport[];keys:Map<string,string>}{
 type Ref={doc:CspImport;event:CspEvent};
 const refKey=(r:Ref)=>r.doc.id+':'+r.event.id;
 const proof=(r:Ref):CareerEvidence=>({id:r.doc.id,name:r.doc.name,eventId:r.event.id,page:r.event.page});
 const approved=(e:CspEvent)=>e.approved===true&&e.selected&&!e.candidacy&&!cspNonRetained(e)&&!!e.agentId&&!cspExtractionIssue(e);
 const docs=imports.filter(d=>d.status==='validated');
 const groups=new Map<string,Ref[]>(),evidence=new Map<string,Ref[]>();
 const groupKey=(e:CspEvent)=>e.kind==='posthume'?JSON.stringify([e.agentId,e.kind,e.effective]):cspKey(e);
 const eligible=(e:CspEvent)=>approved(e)&&['avancement','posthume'].includes(e.kind)&&!e.projectionFrom&&!e.note?.startsWith('Saisie administrative manuelle · ');
 for(const doc of docs)for(const event of doc.events)if(eligible(event)&&!event.acknowledgedByDocument&&!event.acknowledgedByRD){
  const k=groupKey(event),rs=groups.get(k)||[];rs.push({doc,event});groups.set(k,rs);
 }
 for(const doc of docs)for(const event of doc.evidenceEvents||doc.events)if(eligible(event)){
  const k=groupKey(event);if(!groups.has(k))continue;
  const rs=evidence.get(k)||[];rs.push({doc,event});evidence.set(k,rs);
 }
 const replacements=new Map<string,CareerEvent>(),removed=new Set<string>(),added=new Map<string,CareerEvent[]>(),keys=new Map<string,string>();
 const remove=(r:Ref)=>removed.add(refKey(r));
 const materialize=(r:Ref,event:CareerEvent,activeRefs:Ref[])=>{
  // Use the actual ODJ as the source of the printed interval, even when it
  // was considered acknowledged by a relative RD. No write to either source.
  const {acknowledgedByDocument,acknowledgedByRD,...copy}=event;
  if(activeRefs.some(a=>refKey(a)===refKey(r))){replacements.set(refKey(r),copy);removed.delete(refKey(r));}
  else {const list=added.get(r.doc.id)||[];list.push(copy);added.set(r.doc.id,list);}
 };
 const sameKnown=(x:unknown,y:unknown)=>x===undefined||x===null||x===y;
 for(const [key,activeRefs] of groups){
  if(activeRefs.length<2)continue;
  const all=evidence.get(key)||[];
  if(activeRefs[0].event.kind==='posthume'){
   // Reuse the accounting rule for the *explicitly linked* old posthumous
   // ODJ/RD superseded by a later approval. Never choose the largest award.
   const byDoc=new Map<string,CspImport>();
   for(const r of all){const d=byDoc.get(r.doc.id)||{...r.doc,events:[]};d.events.push(r.event);byDoc.set(d.id,d);}
   const report=calculateNRReport([...byDoc.values()],Number(activeRefs[0].event.effective.slice(0,4)));
   for(const row of report.rows){
    if(row.kind!=='posthume'||!row.reconciledRowIds?.length)continue;
    const primary=activeRefs.find(r=>refKey(r)===row.id);
    if(!primary||primary.doc.documentType!=='cr')continue;
    const obsolete=activeRefs.filter(r=>r.doc.documentType==='rd'&&row.reconciledRowIds!.includes(refKey(r))&&cspNRSteps(r.event)!==cspNRSteps(primary.event));
    if(obsolete.length!==1)continue;
    const old=obsolete[0];remove(old);
    replacements.set(refKey(primary),{...primary.event,careerEvidence:[{...proof(old),superseded:true}]});
   }
   continue;
  }
  // Require a coherent documentary chain of different, consecutive NR
  // intervals. Every active representation must belong to a proven meeting.
  // Incomplete or ambiguous same-meeting evidence is left to the old checks.
  const meetings=new Map<string,Ref[]>();for(const r of all){const rs=meetings.get(r.doc.date)||[];rs.push(r);meetings.set(r.doc.date,rs);}
  type Interval={odj:Ref;refs:Ref[];gf:number;before:number;after:number};
  const intervals:Interval[]=[];let ambiguous=false;
  for(const [date,refs] of meetings){
   const activeHere=activeRefs.filter(r=>r.doc.date===date);if(!activeHere.length)continue;
   const odjs=refs.filter(r=>r.doc.documentType==='cr'),rds=refs.filter(r=>r.doc.documentType==='rd');
   if(odjs.length!==1||rds.length>1){ambiguous=true;break;}
   const odj=odjs[0],e=odj.event,gf=e.gfBefore,before=e.nrBefore,after=e.nrAfter,steps=cspNRSteps(e);
   if(!Number.isInteger(gf)||!Number.isInteger(before)||!Number.isInteger(after)||!Number.isInteger(steps)||steps!<1||after!==before!+steps!*5||
      !sameKnown(e.gfDelta,0)||!sameKnown(e.gfAfter,gf)||!sameKnown(e.recordedBefore?.gf,gf)||!sameKnown(e.recordedBefore?.nr,before)||
      !sameKnown(e.recordedAfter?.gf,gf)||!sameKnown(e.recordedAfter?.nr,after)){ambiguous=true;break;}
   const complete=e.recordedBefore?.gf===gf&&e.recordedBefore?.nr===before&&e.recordedAfter?.gf===gf&&e.recordedAfter?.nr===after;
   const rd=rds[0],v=rd?.event;
   if(v){
    const matches=(a:CspEvent,b:Ref)=>!a.acknowledgedByDocument&&!a.acknowledgedByRD||
     (a.acknowledgedByDocument||a.acknowledgedByRD)?.id===b.doc.id&&(a.acknowledgedByDocument||a.acknowledgedByRD)?.eventId===b.event.id;
    if(cspNameKey(v.name)!==cspNameKey(e.name)||!matches(e,rd)||!matches(v,odj)||!sameKnown(v.gfDelta,0)||
       !sameKnown(v.gfBefore,gf)||!sameKnown(v.gfAfter,gf)||!sameKnown(v.nrBefore,before)||!sameKnown(v.nrAfter,after)||
       !sameKnown(v.recordedBefore?.gf,gf)||!sameKnown(v.recordedAfter?.gf,gf)||!sameKnown(v.recordedAfter?.nr,after)||
       !(v.recordedBefore?.nr===before||complete&&v.recordedBefore?.nr===after&&v.recordedAfter?.nr===undefined)||
       e.reference&&v.reference&&e.reference!==v.reference){ambiguous=true;break;}
   }else if(!complete||e.acknowledgedByDocument||e.acknowledgedByRD){ambiguous=true;break;}
   if(activeHere.some(r=>!refs.some(v=>refKey(v)===refKey(r)))){ambiguous=true;break;}
   intervals.push({odj,refs:activeHere,gf:gf!,before:before!,after:after!});
  }
  if(ambiguous||intervals.reduce((n,r)=>n+r.refs.length,0)!==activeRefs.length)continue;
  const unique=new Map<string,Interval[]>();for(const row of intervals){const k=JSON.stringify([row.gf,row.before,row.after]),rs=unique.get(k)||[];rs.push(row);unique.set(k,rs);}
  const chain=[...unique.values()].sort((a,b)=>a[0].before-b[0].before);
  if(chain.length<2||chain.some((rs,i)=>i>0&&(rs[0].gf!==chain[i-1][0].gf||rs[0].before!==chain[i-1][0].after)))continue;
  for(const rs of chain){
   const {odj,gf,before,after}=rs[0];const activeHere=rs.flatMap(r=>r.refs);
   const sources=rs.flatMap(r=>meetings.get(r.odj.doc.date)||[]).filter(r=>refKey(r)!==refKey(odj));
   for(const r of activeHere)remove(r);
   materialize(odj,{...odj.event,gfBefore:gf,gfAfter:gf,nrBefore:before,nrAfter:after,
    recordedBefore:{...odj.event.recordedBefore,gf,nr:before},recordedAfter:{...odj.event.recordedAfter,gf,nr:after},
    careerEvidence:sources.map(proof)},activeHere);
   keys.set(refKey(odj),key+':'+JSON.stringify([gf,before,after]));
  }
 }
 if(!removed.size&&!replacements.size&&!added.size)return {imports,keys};
 return {imports:imports.map(doc=>({...doc,events:[...doc.events.filter(e=>!removed.has(doc.id+':'+e.id)).map(e=>replacements.get(doc.id+':'+e.id)||e),...(added.get(doc.id)||[])]})),keys};
}

export function projectCsp(data:AgentData,imports:CspImport[],asOf=parisToday(),attach=true):{data:AgentData;issues:{event:CspEvent;problem:string}[];base?:AgentSource}{
 imports=resolvePendingAdmissions(data,imports);
 const career=reconcileCareerImports(imports);
 imports=career.imports;
 const projectionKey=(e:CspEvent&{importId:string})=>career.keys.get(e.importId+':'+e.id)||cspKey(e);
 const base=latestAnnual(data,asOf),active=imports.filter(i=>i.status==='validated');if(!base||!active.length||asOf<base.date)return {data,issues:[],base};
 const state=new Map(snapshot(data,base.id).map(r=>[r.agentId,r as AgentRecord]));const stages=new Map<string,Map<string,AgentRecord>>();const salaryHistory=new Map<string,AgentRecord[]>();const seen=new Set<string>();const issues:{event:CspEvent;problem:string}[]=[];
 // NR gains already included in a confirmed RD reclassement result. A separately
 // validated avancement quoting the SAME gain must not be added a second time.
 const absorbedNR=new Set<string>();
 const retrospective=retrospectiveProofs(active,base.date);
 const candidates=[...active].sort((a,b)=>(a.created||'').localeCompare(b.created||'')).flatMap((i,order)=>i.events.filter(e=>e.selected&&!e.candidacy).map((e,index)=>reclassementEvent({...e,importId:i.id,order,index})));
 const retroShifts=new Map<string,number>();
  const retroEvidence=cspRetroEvidence(candidates.filter(e=>!e.reclassementReference||reclassementReferenceSupported(e,imports)));
  const activeById=new Map(active.map(i=>[i.id,i]));
 // A fully confirmed RD before/after chain takes precedence over an older
 // version of the exact same ODJ decision. Never rewrite source decisions.
 const provenRD=(e:typeof candidates[number])=>{
  const before=e.recordedBefore,after=e.recordedAfter;
  if(e.approved!==true||activeById.get(e.importId)?.documentType!=='rd'||
   !Number.isInteger(before?.gf)||!Number.isInteger(before?.nr)||
   !Number.isInteger(after?.gf)||!Number.isInteger(after?.nr))return false;
  if(e.kind==='reclassement')return e.gfDelta===1&&after!.gf===before!.gf!+1&&after!.nr===before!.nr!+10;
  const steps=cspNRSteps(e);
  return e.kind==='avancement'&&steps!==undefined&&steps>0&&
   after!.gf===before!.gf&&after!.nr===before!.nr!+steps*5;
 };
 const byKey=new Map<string,typeof candidates>();
 for(const e of candidates)if(provenRD(e)){const key=projectionKey(e),rows=byKey.get(key)||[];rows.push(e);byKey.set(key,rows);}
 const preferredRD=new Map<string,typeof candidates[number]>();
 for(const [key,rows] of byKey)if(rows.length===1)preferredRD.set(key,rows[0]);
 // Give a proven RD reclassement priority over a separate approved +2 NR
 // award describing exactly the NR gain already contained in that RD.
 const overlaps=(rd:typeof candidates[number],award:typeof candidates[number])=>
  provenRD(rd)&&rd.kind==='reclassement'&&award.kind==='avancement'&&award.approved===true&&
  rd.agentId!==undefined&&rd.agentId===award.agentId&&rd.effective===award.effective&&
  award.gfBefore===rd.recordedBefore?.gf&&award.nrBefore===rd.recordedBefore?.nr&&
  award.nrAfter===rd.recordedAfter?.nr&&award.nrAfter===award.nrBefore!+10&&
  cspNRSteps(award)===2&&(award.gfAfter===undefined||award.gfAfter===award.gfBefore)&&
  award.recordedBefore?.gf===award.gfBefore&&award.recordedBefore?.nr===award.nrBefore&&
  award.recordedAfter?.gf===award.gfBefore&&award.recordedAfter?.nr===award.nrAfter;
 // A backdated manual award is effective on January 1 but becomes
 // applicable to the ULM snapshot only at the declared arrival date.
 // Give all decisions for that agent on the arrival date a consistent
 // ranking: provisional arrival -> salary-constant transfer -> manual
 // backdated award -> subsequent documented salary measure. The old
 // pairwise comparisons could form a non-transitive cycle and replay the
 // September measure while the agent still had NR 350.
 const projectionDate=(e:typeof candidates[number])=>e.projectionFrom||e.effective;
 const bridgedDates=new Set(candidates.filter(e=>!!e.projectionFrom).map(e=>JSON.stringify([e.agentId,projectionDate(e)])));
 const bridgeRank=(e:typeof candidates[number])=>
  e.provisionalArrival?0:e.kind==='mutation'&&!e.gfDelta&&!cspNRSteps(e)?1:e.projectionFrom?2:e.kind==='mesure'?3:4;
 const events=candidates.filter(e=>!preferredRD.has(projectionKey(e))||preferredRD.get(projectionKey(e))===e)
  // Different agents never depend on each other's salary chain. Grouping
  // equal-date events by identity before applying per-agent rules makes this
  // comparator transitive even in large imports with interleaved agents.
  .sort((a,b)=>projectionDate(a).localeCompare(projectionDate(b))||
   (a.agentId||a.name).localeCompare(b.agentId||b.name)||
   (bridgedDates.has(JSON.stringify([a.agentId,projectionDate(a)]))?
    bridgeRank(a)-bridgeRank(b):0)||
   (overlaps(a,b)?-1:overlaps(b,a)?1:0)||
   (career.keys.has(a.importId+':'+a.id)&&career.keys.has(b.importId+':'+b.id)&&cspKey(a)===cspKey(b)?a.nrBefore!-b.nrBefore!:0)||
   cspSameDayOrder(a,b)||a.order-b.order||a.index-b.index);
 // Index decisions for identical documentary movements once. Searching all
 // CSP events on every replay becomes expensive as the import history grows.
 const eventsByKey=new Map<string,typeof events>();
 for(const event of events){const key=projectionKey(event),group=eventsByKey.get(key);if(group)group.push(event);else eventsByKey.set(key,[event]);}
 const rdIds=new Set(active.filter(doc=>doc.documentType==='rd').map(doc=>doc.id));
 for(const e of events){if((e.projectionFrom||e.effective)<=base.date||(e.projectionFrom||e.effective)>asOf)continue;const key=projectionKey(e);if(seen.has(key))continue;seen.add(key);const present=state.has(e.agentId!);if(e.reclassementReference&&!reclassementReferenceSupported(e,imports)){issues.push({event:e,problem:'Référence ODJ/RD du reclassement désactivée ou modifiée : vérifier la décision.'});continue;}if(e.nominationReference&&!nominationReferenceSupported(e,imports)){issues.push({event:e,problem:'Référence ODJ/RD de la nomination désactivée ou modifiée : vérifier la décision.'});continue;}if(e.salaryReference&&!salaryReferenceSupported(e,imports)){issues.push({event:e,problem:'Référence ODJ/RD de la mesure salariale désactivée ou modifiée : vérifier la décision.'});continue;}const reference=retrospectiveReference(state.get(e.agentId!),e,retrospective,base.date);const current=reference.before;const historical=e.kind==='posthume'?cspHistoricalRecord(data,e.agentId!,e.effective):undefined;const posthume=posthumousReference(current,e,historical);const before=salaryReferenceRow(posthume.before,e);const adjusted=e.approved===true||e.kind==='reclassement'?cspRetroAdjusted(before,e,retroEvidence.get(e.agentId!)||[],retroShifts):{event:e};
  let result=applyEvent(before,adjusted.event,salaryHistory.get(e.agentId!));let appliedEvent=adjusted.event;
 // A validated RD can supply the confirmed salary chain for a conflicting ODJ
 // of the SAME decision. Use it only if the original replay fails and the
 // RD's full before/after reference replays successfully from current state.
 // Neither source document nor its validation status is ever rewritten.
 if(result.problem&&['reclassement','avancement'].includes(e.kind)){
  const rd=(eventsByKey.get(key)||[]).find(candidate=>candidate!==e&&candidate.agentId===e.agentId&&
   candidate.approved===true&&
   candidate.recordedBefore?.gf!==undefined&&candidate.recordedBefore?.nr!==undefined&&
   candidate.recordedAfter?.gf!==undefined&&candidate.recordedAfter?.nr!==undefined&&
   rdIds.has(candidate.importId));
  if(rd){
   const confirmed:CspEvent={...rd,gfBefore:rd.recordedBefore!.gf,nrBefore:rd.recordedBefore!.nr,
    gfAfter:rd.recordedAfter!.gf,nrAfter:rd.recordedAfter!.nr};
   const replay=applyEvent(before,confirmed,salaryHistory.get(e.agentId!));
   if(replay.row&&!replay.problem){result=replay;appliedEvent=confirmed;}
  }
 }
 if(result.row&&!result.problem&&adjusted.event===appliedEvent&&adjusted.bridge)retroShifts.set(adjusted.bridge,adjusted.offset!);
  if(!posthume.historicalOnly)rememberSalary(salaryHistory,before,result.row,appliedEvent);if(result.row){
  // Only a successfully replayed, approved RD with an exact before/after
  // reference can prove the 2-NR gain was already counted. The annual source
  // and the original decisions are never altered.
  if(appliedEvent.kind==='reclassement'&&appliedEvent.approved===true&&
   rdIds.has(appliedEvent.importId)&&
   before?.gf!==undefined&&before.nr!==undefined&&
   appliedEvent.recordedBefore?.gf===before.gf&&appliedEvent.recordedBefore?.nr===before.nr&&
   appliedEvent.recordedAfter?.gf===result.row.gf&&appliedEvent.recordedAfter?.nr===result.row.nr&&
   result.row.gf===before.gf+1&&result.row.nr===before.nr+10)
   absorbedNR.add(JSON.stringify([e.agentId,e.effective,before.gf,before.nr,result.row.nr]));
  if(e.kind==='posthume'&&!present)continue;if(posthume.historicalOnly)continue;state.set(e.agentId!,result.row);const stageDate=e.projectionFrom||e.effective;const rows=stages.get(stageDate)||new Map<string,AgentRecord>();rows.set(e.agentId!,result.row);stages.set(stageDate,rows);
 }else{
  // A later-imported ODJ may describe the same +2 NR already used by a
  // confirmed GF+1 / NR+2 RD. Its own GF is the BEFORE-GF, not today's GF.
  // Do not suppress any mismatch unless both documents independently prove
  // exactly the same NR transition, on the same effective date.
  const alreadyCounted=e.kind==='avancement'&&e.approved===true&&
   e.gfBefore!==undefined&&e.nrBefore!==undefined&&e.nrAfter===e.nrBefore+10&&
   cspNRSteps(e)===2&&(e.gfAfter===undefined||e.gfAfter===e.gfBefore)&&
   e.recordedBefore?.gf===e.gfBefore&&e.recordedBefore?.nr===e.nrBefore&&
   e.recordedAfter?.gf===e.gfBefore&&e.recordedAfter?.nr===e.nrAfter&&
   absorbedNR.has(JSON.stringify([e.agentId,e.effective,e.gfBefore,e.nrBefore,e.nrAfter]));
  if(!alreadyCounted)issues.push({event:e,problem:result.problem});
 }}
 if(!attach)return {data,issues,base};
 const source:AgentSource={...base,id:CSP_SOURCE,kind:'csp',baseSource:base.id,name:'Situation actualisée par les CSP',label:'Situation actualisée au '+asOf+' · CSP',date:asOf,seniorityDate:asOf,hash:'',primary:false,status:'validated',confidence:'Photographie du '+base.date+' + décisions CSP ; sorties non couvertes',rows:state.size,agents:state.size,sheet:'Décisions CSP'};
 // Keep the published seniority as a baseline when no exact effective date exists.
 // The reference is the seniority date of the row, not necessarily the file date.
 const elapsedYears=(from:string|undefined)=>{if(!from)return undefined;const years=(Date.parse(asOf)-Date.parse(from))/(365.2425*86400000);return Number.isFinite(years)?Math.max(0,years):undefined;};
 const levelYears=(effective:string|undefined,published:number|undefined,reference:string|undefined)=>{
  const exact=elapsedYears(effective);
  if(exact!==undefined)return exact;
  if(typeof published!=='number'||!Number.isFinite(published))return undefined;
  return Math.max(0,published+(elapsedYears(reference)||0));
 };
 const records=[...state.values()].map(r=>({...r,id:CSP_SOURCE+':'+r.agentId,source:CSP_SOURCE,originalSource:r.source,gfYears:levelYears(r.gfDate,r.gfYears,r.seniorityDate||base.seniorityDate||base.date),nrYears:levelYears(r.nrDate,r.nrYears,r.seniorityDate||base.seniorityDate||base.date),seniorityDate:r.seniorityDate||base.seniorityDate}));
 const stageSources:AgentSource[]=[],stageRecords:AgentRecord[]=[];
 for(const [date,rows] of stages){const id='csp-date:'+date;stageSources.push({...source,id,kind:'csp-event',date,seniorityDate:date,label:'Décisions CSP · effet au '+date,primary:false,rows:rows.size,agents:rows.size});for(const r of rows.values())stageRecords.push({...r,id:id+':'+r.agentId,source:id,originalSource:r.source,seniorityDate:r.seniorityDate||base.seniorityDate});}
 return {data:{...data,sources:[...data.sources,...stageSources,source],records:[...data.records,...stageRecords,...records]},issues,base};
}

// A posthumous award is recorded against its documented historical NR,
// not added again to a later/current NR already held by the agent.
function posthumousReference(current:AgentRecord|undefined,e:CspEvent,historical?:AgentRecord){
 if(e.kind!=='posthume'||!current||e.nrBefore===undefined||current.nr===e.nrBefore)return {before:current||historical,historicalOnly:false};
 const steps=cspNRSteps(e);
 if(!steps||steps<1||(e.nrAfter!==undefined&&e.nrAfter!==e.nrBefore+steps*5))return {before:current,historicalOnly:false};
 if(e.gfBefore!==undefined&&current.gf!==undefined&&historical?.gf!==e.gfBefore&&current.gf!==e.gfBefore)return {before:current,historicalOnly:false};
 const before=historical?.nr===e.nrBefore?historical:{...current,nr:e.nrBefore};
 return {before,historicalOnly:true};
}
function cspHistoricalRecord(data:AgentData,agentId:string,asOf:string){
 const sources=data.sources.filter(s=>!s.kind?.startsWith('csp')&&s.status!=='review'&&!s.status?.startsWith('disabled')&&s.date<=asOf).sort((a,b)=>b.date.localeCompare(a.date)||Number(b.primary)-Number(a.primary));
 for(const source of sources){const rows=data.records.filter(r=>r.agentId===agentId&&r.source===source.id);if(rows.length)return snapshot({...data,records:rows},source.id)[0];}
}
export function cspResolvedEvent(e:CspEvent,p:CspPreview):CspEvent{if(p.cancellation)return {...e,selected:false,approved:false,cancellation:p.cancellation};if(p.cancellationRebase)return {...e,nrBefore:p.nrBefore,nrAfter:p.nrAfter,recordedBefore:p.recordedBefore,recordedAfter:p.recordedAfter,cancellationRebase:p.cancellationRebase};if(e.approved)return e;return {...e,...(e.kind==='nomination'&&!e.candidacy&&!e.agency?.trim()&&p.agency?{agency:p.agency}:{}),nonRetainedByRD:p.nonRetainedByRD,...(p.acknowledgedByDocument?{acknowledgedByDocument:p.acknowledgedByDocument,approved:true,approvedAt:p.approvedAt,recordedBefore:p.recordedBefore,recordedAfter:p.recordedAfter}:{}),...(!e.approved&&e.kind==='mutation'?{gfDelta:p.gfDelta,note:p.note,...(e.newAgent?{gfBefore:p.gfBefore,gfAfter:p.gfAfter,nrBefore:p.nrBefore,nrAfter:p.nrAfter}: {})}:{}),...(!e.approved&&p.kind==='nomination'&&isPendingAdmission(p)?{gfBefore:p.gfBefore,nrBefore:p.nrBefore,nrSteps:p.nrSteps}:{}),...(!e.approved&&p.kind==='admission'&&p.note?.includes('Admission confirmée par le RD ; données concordantes avec l’ODJ')&&!p.extractionIssue?{gfBefore:p.gfBefore,nrAfter:p.nrAfter,note:p.note}:{}),agentId:p.agentId,newAgent:p.newAgent,identityPending:p.identityPending,identityMethod:p.identityMethod,identitySource:p.identitySource,identityDate:p.identityDate,nominationReference:e.approved?e.nominationReference:p.nominationReference,reclassementReference:e.approved?e.reclassementReference:p.reclassementReference,salaryReference:e.approved?e.salaryReference:p.salaryReference,...(!e.approved&&e.kind==='mesure'&&p.note?.includes('Justificatif antérieur remplacé par un avancement administratif manuel ')?{extractionIssue:p.extractionIssue,note:p.note}:{}),...(!e.approved&&p.reclassementNRConfirmed?{reclassementNRConfirmed:true}:{})};}


// This is a reference for one validated salary decision, never a backdated
// annual photograph, an arrival, or an IEG seniority date.
function salaryReferenceRow(row:AgentRecord|undefined,e:CspEvent):AgentRecord|undefined{
 if(row&&e.kind==='titularisation')return {...row,gf:row.gf??e.gfBefore,nr:row.nr??e.nrBefore};
 const reclassification=e.reclassementReference;if(e.kind==='reclassement'&&reclassification&&reclassification.nni===e.agentId&&reclassification.effective===e.effective)return row?{...row,gf:row.gf??reclassification.gfBefore,nr:row.nr??reclassification.nrBefore}:undefined;
 const nomination=e.nominationReference;if(e.kind==='nomination'&&nomination&&nomination.nni===e.agentId&&nomination.effective===e.effective)return row?{...row,gf:row.gf??nomination.gf,nr:row.nr??nomination.nr}:undefined;
 const ref=e.salaryReference;if(e.kind!=='mesure'||!ref||ref.nni!==e.agentId||ref.effective!==e.effective)return row;
 if(row)return {...row,gf:row.gf??ref.gf,nr:row.nr??ref.nr};
 return {id:'csp-reference:'+e.id,agentId:ref.nni,nni:ref.nni,name:e.name,source:CSP_SOURCE,row:e.page,gf:ref.gf,nr:ref.nr,agency:ref.agency};
}
export function salaryReferenceSupported(e:CspEvent,documents:CspImport[]):boolean{
 const r=e.salaryReference;if(!r)return true;
 if(e.kind!=='mesure'||r.nni!==e.agentId||r.effective!==e.effective||r.nrAfter!==r.nr+r.steps*5)return false;
 const get=(proof:CspSalaryReference['cr'],type:'cr'|'rd')=>{
  const d=documents.find(d=>d.id===proof.id&&!d.status.startsWith('disabled')&&(d.documentType==='cr'?'cr':'rd')===type);
  return d&&(d.evidenceEvents||d.events).find(v=>v.id===proof.eventId&&v.selected&&!v.candidacy&&!v.extractionIssue&&v.kind==='mesure'&&nameKey(v.name)===nameKey(e.name)&&(!v.agentId||v.agentId===e.agentId)&&v.effective===r.effective);
 };
 const cr=get(r.cr,'cr'),rd=r.rd?get(r.rd,'rd'):undefined;
 return !!cr&&(!r.rd||!!rd)&&cr.gfBefore===r.gf&&cr.nrBefore===r.nr&&cr.nrAfter===r.nrAfter&&[cr,...(rd?[rd]:[])].every(v=>cspNRSteps(v)===r.steps&&(v.gfDelta??0)===0&&(v.gfBefore===undefined||v.gfBefore===r.gf)&&(v.gfAfter===undefined||v.gfAfter===r.gf)&&(v.nrBefore===undefined||v.nrBefore===r.nr)&&(v.nrAfter===undefined||v.nrAfter===r.nrAfter));
}


