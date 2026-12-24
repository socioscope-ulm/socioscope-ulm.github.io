import type {CspImport,CspEvent} from './csp.ts';
import {validDate} from './csp.ts';
import {NR_POT_LABELS,type NRPot} from './csp-nr-report.ts';
import {emptyNRPots,scopeForPots,type NRScopeOverride} from './nr-allocation.ts';

export const manualNRReasons={
 'avancement_choix':'Avancement au choix',
 'avancement_echelon':'Avancement lié à une évolution de situation',
 'regularisation':'Régularisation d’un avancement antérieur',
 'document_indisponible':'Avancement confirmé administrativement, bordereau indisponible',
 'autre_avancement':'Autre motif d’avancement (préciser)',
 'reclassement_document_indisponible':'Reclassement confirmé administrativement, bordereau indisponible',
 'reclassement_regularisation':'Régularisation d’un reclassement antérieur',
 'reclassement_autre':'Autre motif de reclassement (préciser)'
} as const;
export type ManualNRReason=keyof typeof manualNRReasons;
export type ManualNRKind='avancement'|'reclassement';
// Older records have no movement field and remain +1 NR at constant GF.
export type ManualNRPayload={name:string;agentId:string;effective:string;gf:number;nrBefore:number;reason:ManualNRReason;comment:string;movement?:ManualNRKind;arrivalConfirmed?:boolean;arrivalAgency?:string;arrivalEffective?:string;accountingAgency?:string;pot?:NRPot;attributingAgency?:string};
export type ManualNRRecord=ManualNRPayload&{id:string;created:string;actor:string};
export const manualNRKind=(entry:Pick<ManualNRPayload,'movement'>):ManualNRKind=>entry.movement==='reclassement'?'reclassement':'avancement';
export const manualNRLabel=(entry:Pick<ManualNRPayload,'movement'>)=>manualNRKind(entry)==='reclassement'?'Reclassement':'Avancement';
export const manualNRReasonsForKind=(kind:ManualNRKind)=>(Object.keys(manualNRReasons) as ManualNRReason[]).filter(key=>key.startsWith('reclassement_')===(kind==='reclassement'));
export function manualNRTransition(entry:Pick<ManualNRPayload,'movement'|'gf'|'nrBefore'>){
 const kind=manualNRKind(entry),gfDelta=kind==='reclassement'?1:0,nrSteps=kind==='reclassement'?2:1;
 return {kind,gfDelta,nrSteps,gfBefore:entry.gf,gfAfter:entry.gf+gfDelta,nrBefore:entry.nrBefore,nrAfter:entry.nrBefore+nrSteps*5};
}
export function validateManualNR(value:any):value is ManualNRPayload{
 if(!value||value.movement!==undefined&&!['avancement','reclassement'].includes(value.movement))return false;
 const kind=manualNRKind(value),transition=manualNRTransition(value);
 return typeof value.name==='string'&&value.name.trim().length>=3&&value.name.length<=179&&
 typeof value.agentId==='string'&&/^[A-Z0-9]{6}$/.test(value.agentId)&&validDate(value.effective)&&
 Number.isInteger(value.gf)&&value.gf>=1&&transition.gfAfter<=30&&Number.isInteger(value.nrBefore)&&
 value.nrBefore>=5&&value.nrBefore<=990&&value.nrBefore%5===0&&transition.nrAfter<1000&&
 manualNRReasonsForKind(kind).includes(value.reason)&&typeof value.comment==='string'&&
 value.comment.trim().length>=20&&value.comment.length<=500&&
 (value.pot===undefined||typeof value.pot==='string'&&Object.hasOwn(NR_POT_LABELS,value.pot))&&
 (value.attributingAgency===undefined||typeof value.attributingAgency==='string'&&value.attributingAgency.length<=180)&&
 (value.accountingAgency===undefined||typeof value.accountingAgency==='string'&&value.accountingAgency.length<=180)&&
 (value.arrivalConfirmed===undefined||typeof value.arrivalConfirmed==='boolean')&&
 (value.arrivalAgency===undefined||typeof value.arrivalAgency==='string'&&value.arrivalAgency.length<=180)&&
 (value.arrivalEffective===undefined||validDate(value.arrivalEffective))&&
 // The pre-arrival award bridge was designed for a constant-GF advancement.
 // A reclassement instead requires a confirmed presence at its effective date.
 (!value.arrivalConfirmed||kind==='avancement'&&!!value.arrivalAgency?.trim()&&validDate(value.arrivalEffective)&&(value.arrivalEffective>=value.effective));
}
/** An explicit choice at entry is only the initial allocation: accounting
 * edits made in the report always take precedence, including reconciled IDs.
 * Historical records without a choice retain their original inference. */
export function manualNRInitialAllocation(row:ManualNRRecord):NRScopeOverride|null{
 if(row.pot===undefined||!Object.hasOwn(NR_POT_LABELS,row.pot))return null;
 const potCounts={...emptyNRPots(),[row.pot]:manualNRTransition(row).nrSteps};
 const scope=scopeForPots(potCounts),relatedAgency=row.accountingAgency?.trim()||'';
 return {rowId:'manual-nr-'+row.id+':'+row.id,agentId:row.agentId,scope,potCounts,
  agency:scope==='ulm'?(row.pot==='ordinary'?row.attributingAgency?.trim()||relatedAgency:relatedAgency):'',
  relatedAgency,reason:'Pot choisi lors de la saisie manuelle : '+NR_POT_LABELS[row.pot],
  updatedAt:row.created,updatedBy:row.actor};
}
export function manualNRImport(row:ManualNRRecord):CspImport{
 const movement=manualNRTransition(row),label=manualNRLabel(row);
 const e:CspEvent={id:row.id,agentId:row.agentId,name:row.name,...movement,
  effective:row.effective,page:1,selected:true,approved:true,
  ...(row.arrivalConfirmed?{projectionFrom:row.arrivalEffective}:{}),
  ...(row.accountingAgency?.trim()?{agency:row.accountingAgency.trim()}:{}),
  note:'Saisie administrative manuelle · '+manualNRReasons[row.reason]+' · '+row.comment+
   ' · auteur : '+row.actor,approvedAt:row.created};
 const provisional:CspEvent|undefined=row.arrivalConfirmed?{
   id:row.id+'-arrival',agentId:row.agentId,name:row.name,kind:'mutation',
   effective:row.arrivalEffective!,page:1,selected:true,approved:true,newAgent:true,provisionalArrival:true,
   agency:row.arrivalAgency!.trim(),gfDelta:0,gfBefore:row.gf,gfAfter:row.gf,
   nrBefore:row.nrBefore,nrAfter:row.nrBefore,
   note:'Arrivée ULM provisoire déclarée administrativement · bordereau officiel à confirmer · '+row.comment,
   approvedAt:row.created
 }:undefined;
 const events=provisional?[e,provisional]:[e];
 return {id:'manual-nr-'+row.id,name:label+' manuel (sans bordereau CSP)',
  date:row.effective,created:row.created,status:'validated',documentType:'rd',events,evidenceEvents:events};
}
/** A same-day validated reclassement cannot be silently replayed: the CSP engine
 * groups reclassements by agent, date and GF delta. Require documentary review. */
export function manualNRAlreadyRegistered(entry:ManualNRPayload,imports:CspImport[]):boolean{
 const change=manualNRTransition(entry);
 return imports.some(i=>i.status==='validated'&&i.events.some(e=>e.selected&&e.agentId===entry.agentId&&e.effective===entry.effective&&e.kind===change.kind&&
  (change.kind==='reclassement'||(e.nrBefore??e.recordedBefore?.nr)===change.nrBefore&&(e.nrAfter??e.recordedAfter?.nr)===change.nrAfter)));
}

