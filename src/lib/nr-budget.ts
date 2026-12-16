/** Enveloppes annuelles prévisionnelles : indépendantes de la comptabilité CSP. */
import {isNRWithoutAgency} from './csp-nr-report.ts';

export const NR_UNKNOWN_AGENCY='Agence non renseignée';
export type NRHeadcountRow={agency:string;effectif:number};
export type NRHeadcounts={
 asOf:string;sourceDate:string;sourceLabel:string;agencies:NRHeadcountRow[];
 pending:number;executives:number;
};
export type NRTrackingRow={agency:string;allocated:number|null;distributed:number|null};
export type NRBudget={
 year:number;rate:number|null;headcounts:NRHeadcounts|null;
 unitAllocated:number|null;tracking:NRTrackingRow[];
};
export const emptyNRBudget=(year:number):NRBudget=>({year,rate:null,headcounts:null,unitAllocated:null,tracking:[]});
export const validNRYear=(year:unknown):year is number=>typeof year==='number'&&Number.isInteger(year)&&year>=2020&&year<=2100;
export const validNRRate=(rate:unknown):rate is number=>typeof rate==='number'&&Number.isFinite(rate)&&rate>=0.15&&rate<=100;
export const validNRCount=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=1000000;
const nullableCount=(value:unknown)=>value===null||validNRCount(value);
const validAgency=(value:unknown)=>typeof value==='string'&&value.length<=180&&value.trim()===value&&value.length>0;
const validDate=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const uniqueAgencies=(rows:{agency:string}[])=>new Set(rows.map(r=>r.agency)).size===rows.length;
export function validateNRHeadcounts(value:unknown):value is NRHeadcounts{
 const h=value as NRHeadcounts;
 return !!h&&typeof h==='object'&&validDate(h.asOf)&&validDate(h.sourceDate)&&h.sourceDate<=h.asOf&&typeof h.sourceLabel==='string'&&h.sourceLabel.length>0&&h.sourceLabel.length<=500&&
  validNRCount(h.pending)&&validNRCount(h.executives)&&Array.isArray(h.agencies)&&h.agencies.length<=500&&h.agencies.every(r=>!!r&&validAgency(r.agency)&&validNRCount(r.effectif))&&uniqueAgencies(h.agencies);
}
export function validateNRBudget(value:unknown):value is NRBudget{
 const b=value as NRBudget;
 return !!b&&typeof b==='object'&&validNRYear(b.year)&&(b.rate===null||validNRRate(b.rate))&&(b.headcounts===null||validateNRHeadcounts(b.headcounts))&&nullableCount(b.unitAllocated)&&
  Array.isArray(b.tracking)&&b.tracking.length<=500&&b.tracking.every(r=>!!r&&validAgency(r.agency)&&nullableCount(r.allocated)&&nullableCount(r.distributed))&&uniqueAgencies(b.tracking);
}
/** Keep only the aggregate fields expected by the feature. */
export function cleanNRBudget(b:NRBudget):NRBudget{
 return {year:b.year,rate:b.rate,unitAllocated:b.unitAllocated,
  headcounts:b.headcounts?{asOf:b.headcounts.asOf,sourceDate:b.headcounts.sourceDate,sourceLabel:b.headcounts.sourceLabel,pending:b.headcounts.pending,executives:b.headcounts.executives,agencies:b.headcounts.agencies.map(({agency,effectif})=>({agency,effectif}))}:null,
  tracking:b.tracking.map(({agency,allocated,distributed})=>({agency,allocated,distributed}))};
}
/** A rate such as 1.8 means 1.8 percentage points, not 0.018. */
export function theoreticalNR(rate:number|null,effectif:number):number|null{
 return validNRRate(rate)?((rate-0.15)/2.3)*effectif:null;
}
export function remainingNR(allocated:number|null,distributed:number|null):number|null{
 return allocated===null?null:allocated-(distributed??0);
}
export function trackingTotals(rows:NRTrackingRow[],unitAllocated:number|null){
 const sumAllocated=rows.reduce((sum,r)=>sum+(r.allocated??0),0);
 const sumDistributed=rows.reduce((sum,r)=>sum+(r.distributed??0),0);
 const allocated=unitAllocated??(rows.length&&rows.every(r=>r.allocated!==null)?sumAllocated:null);
 return {allocated,sumAllocated,sumDistributed,remaining:remainingNR(allocated,sumDistributed),unallocated:unitAllocated===null?null:unitAllocated-sumAllocated};
}
type PopulationRow={agentId:string;nni?:string;agency?:string};
type ExecutiveDecision={agent:string;kind:string};
/** Count one identified person from the current snapshot; keep absent/conflicting
 * agency assignments visible in the ULM total. GF19 alone is not executive status. */
export function aggregateNRHeadcounts(rows:PopulationRow[],decisions:ExecutiveDecision[]){
 const executives=new Set<string>();
 for(const d of decisions){
  if(['executive','executive_manual','executive_update'].includes(d.kind))executives.add(d.agent);
  if(d.kind==='executive_remove')executives.delete(d.agent);
 }
 const members=new Map<string,Set<string>>();
 const excluded=new Set<string>(),pending=new Set<string>();
 for(const r of rows){
  if(executives.has(r.agentId)||r.nni&&executives.has(r.nni)){excluded.add(r.nni||r.agentId);continue;}
  if(!r.nni){pending.add(r.agentId);continue;}
  const agency=(r.agency||'').trim();
  const key=isNRWithoutAgency({nr:1,agency})?NR_UNKNOWN_AGENCY:agency;
  const set=members.get(r.nni)||new Set<string>();
  set.add(key);members.set(r.nni,set);
 }
 const counts=new Map<string,number>();
 for(const agencies of members.values()){
  const agency=agencies.size===1?[...agencies][0]:NR_UNKNOWN_AGENCY;
  counts.set(agency,(counts.get(agency)||0)+1);
 }
 return {agencies:[...counts].map(([agency,effectif])=>({agency,effectif})).sort((a,b)=>a.agency.localeCompare(b.agency,'fr')),pending:pending.size,executives:excluded.size};
}
