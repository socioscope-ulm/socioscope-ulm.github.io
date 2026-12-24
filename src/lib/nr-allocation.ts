import {isNRWithoutAgency,isNRSalaryRebalanceText,NR_POT_LABELS,NR_SPECIAL_POTS,type NRPot,type NRReportRow} from './csp-nr-report.ts';

import type {NRAccountingEntry} from './nr-accounting.ts';

export type NRAllocationScope='ulm'|'outside_ulm'|'to_clarify';
export const NR_POTS=Object.keys(NR_POT_LABELS) as NRPot[];
export type NRPotCounts=Record<NRPot,number>;
export const emptyNRPots=():NRPotCounts=>Object.fromEntries(NR_POTS.map(p=>[p,0])) as NRPotCounts;
export const specificNRCount=(counts:NRPotCounts)=>NR_SPECIAL_POTS.reduce((v,p)=>v+counts[p],0);
export const ulmNRCount=(counts:NRPotCounts)=>counts.ordinary+specificNRCount(counts);
export function validNRPotCounts(value:unknown,expected:number):value is NRPotCounts{
 if(!value||typeof value!=='object'||Array.isArray(value)||!Number.isSafeInteger(expected)||expected<=0)return false;
 const counts=value as NRPotCounts;
 return Object.keys(counts).length===NR_POTS.length&&NR_POTS.every(p=>Number.isSafeInteger(counts[p])&&counts[p]>=0&&counts[p]<=expected)&&NR_POTS.reduce((v,p)=>v+counts[p],0)===expected;
}
// Stored splits predating the training pot have exactly the previous keys.
// Read them unchanged with zero training NR; reject any other invalid split.
function savedNRPotCounts(value:unknown,expected:number):NRPotCounts|null{
 if(validNRPotCounts(value,expected))return {...value};
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.hasOwn(value,'training'))return null;
 const upgraded={...value,training:0};
 return validNRPotCounts(upgraded,expected)?upgraded:null;
}
export type NRScopeOverride={
 rowId:string;agentId:string;scope:NRAllocationScope;
 agency?:string;relatedAgency?:string;reason:string;updatedAt?:string;updatedBy?:string;
 potCounts?:NRPotCounts|Omit<NRPotCounts,'training'>;
};
export type AccountedNRRow=NRReportRow&{
 allocationScope:NRAllocationScope;accountingAgency:string;relatedAgency:string;
 allocationReason:string;allocationConfirmed:boolean;potCounts:NRPotCounts;automaticPotCounts:NRPotCounts;allocationNeedsReview?:boolean;accountingEntry?:NRAccountingEntry;
};
export type NRAccountingSummary={
 rows:AccountedNRRow[];totalUlm:number;totalOutside:number;totalToClarify:number;
 totalRecorded:number;cspUlm:number;manualUlm:number;potTotals:NRPotCounts;totalAI:number;totalSpecific:number;
};
const noAgency=(value:string)=>isNRWithoutAgency({agency:value,nr:1});
export const scopeForPots=(counts:NRPotCounts):NRAllocationScope=>ulmNRCount(counts)>0?'ulm':counts.to_clarify>0?'to_clarify':counts.cedantes>0?'outside_ulm':'to_clarify';
function singlePot(pot:NRPot,nr:number):NRPotCounts{return {...emptyNRPots(),[pot]:nr};}
/** Comptabilité indépendante de l'historique : aucune mutation des mouvements CSP. */
export function applyNRScopes<T extends {rows:NRReportRow[];total:number}>(report:T,overrides:NRScopeOverride[],initialOverrides:NRScopeOverride[]=[]):T&NRAccountingSummary{
 const byId=new Map(overrides.map(o=>[o.rowId,o]));
 const initialById=new Map(initialOverrides.map(o=>[o.rowId,o]));
 const rows:AccountedNRRow[]=report.rows.map(r=>{
  const ids=[r.id,...(r.reconciledRowIds||[])];
  const override=r.nr!==null&&r.nr>0?(ids.map(id=>byId.get(id)).find(o=>o?.agentId===r.agentId)||
   ids.map(id=>initialById.get(id)).find(o=>o?.agentId===r.agentId)):undefined;
  const n=r.nr??0;
  const valid=override?.agentId===r.agentId;
  const automaticPot=r.pot==='ordinary'||!r.pot?(noAgency(r.agency)?'to_clarify':'ordinary'):r.pot;
  let automaticPotCounts=singlePot(automaticPot,n);
  let potCounts=automaticPotCounts,allocationNeedsReview=false;
  let potEvidence=r.potEvidence;
  // Legacy external scope used to exclude SMIC adjustments from AI. Preserve
  // genuine ceding-unit assignments, but transfer explicit manual SMIC rebases.
  const legacyRebalance=valid&&!override!.potCounts&&override!.scope==='outside_ulm'&&r.source==='manual'&&
   isNRSalaryRebalanceText(override!.reason)&&!/(ancienne unite|unite cedante|hors ulm|enedis)/i.test(override!.reason.normalize('NFD').replace(/[\u0300-\u036f]/g,''));
  if(valid){
   if(override!.potCounts!==undefined){
    // Never silently reapply a split if the underlying number of NR changes.
    const saved=savedNRPotCounts(override!.potCounts,n);
    if(saved)potCounts=saved;
    else{potCounts=singlePot('to_clarify',n);allocationNeedsReview=true;}
   }else if(legacyRebalance){automaticPotCounts=singlePot('salary_rebalance',n);potCounts=automaticPotCounts;potEvidence=override!.reason;}
   else if(override!.scope==='outside_ulm')potCounts=singlePot('cedantes',n);
   else if(override!.scope==='to_clarify')potCounts=singlePot('to_clarify',n);
   else if(automaticPot==='to_clarify'&&(!r.pot||r.pot==='ordinary'))potCounts=singlePot('ordinary',n);
  }
  const agency=ulmNRCount(potCounts)>0?(valid&&(override!.agency?.trim()||legacyRebalance&&override!.relatedAgency?.trim())||r.agency):'';
  const accountingAgency=noAgency(agency)?'':agency;
  // A positive AI assignment must always have a reliable attributing agency.
  if(potCounts.ordinary>0&&!accountingAgency){potCounts={...potCounts,to_clarify:potCounts.to_clarify+potCounts.ordinary,ordinary:0};allocationNeedsReview=true;}
  const scope=r.nr===null?(noAgency(r.agency)?'to_clarify':'ulm'):scopeForPots(potCounts);
  return {...r,potEvidence,potCounts,automaticPotCounts,allocationScope:scope,accountingAgency:r.nr===null&&!noAgency(r.agency)?r.agency:accountingAgency,
   relatedAgency:valid?String(override?.relatedAgency||'').trim():'',allocationReason:valid?String(override?.reason||''):'',allocationConfirmed:!!valid,allocationNeedsReview};
 });
 const potTotals=emptyNRPots();for(const r of rows)for(const p of NR_POTS)potTotals[p]+=r.potCounts[p];
 const sum=(source:NRReportRow['source'])=>rows.filter(r=>r.source===source).reduce((v,r)=>v+ulmNRCount(r.potCounts),0);
 return {...report,rows,potTotals,totalAI:potTotals.ordinary,totalSpecific:specificNRCount(potTotals),totalUlm:ulmNRCount(potTotals),totalOutside:potTotals.cedantes,totalToClarify:potTotals.to_clarify,
   totalRecorded:report.total,cspUlm:sum('csp'),manualUlm:sum('manual')};
}

