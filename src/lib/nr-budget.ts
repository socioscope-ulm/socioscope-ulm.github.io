/** Enveloppes annuelles prévisionnelles : indépendantes de la comptabilité CSP. */
import {isNRWithoutAgency} from './csp-nr-report.ts';
import type {NRAccountingSummary} from './nr-allocation.ts';

export const NR_UNKNOWN_AGENCY='Agence non renseignée';
export const NR_WEIGHTINGS=[0,5,10,15] as const;
export type NRWeighting=typeof NR_WEIGHTINGS[number];
export const validNRWeighting=(value:unknown):value is NRWeighting=>typeof value==='number'&&NR_WEIGHTINGS.some(w=>w===value);
export type NRHeadcountRow={agency:string;effectif:number};
export type NRHeadcountBasis='individual'|'rup'|'rolling';
export type NRReferenceDocument={id:string;date:string;label:string;basis:'individual'|'rup';priority?:number};
export type NRHeadcounts={
 asOf:string;sourceDate:string;sourceLabel:string;agencies:NRHeadcountRow[];
 basis?:NRHeadcountBasis;referenceDate?:string;
 pending:number;executives:number;
};
export type NRTrackingRow={agency:string;allocated:number|null;distributed:number|null};
export type NRBudget={
 year:number;rate:number|null;weighting?:NRWeighting;headcounts:NRHeadcounts|null;
 unitAllocated:number|null;unitDistributed?:number|null;tracking:NRTrackingRow[];
};
/** Client drafts keyed by calendar year: both independently selected panels
 * share a single draft only when they select the same year. */
export type NRBudgetYearState={
 budget:NRBudget|null;saved:NRBudget|null;loading:boolean;working:'calculate'|'save'|null;error:string;notice:string;
};
export type NRBudgetYearStates=Record<number,NRBudgetYearState|undefined>;
export const emptyNRBudgetYearState=():NRBudgetYearState=>({budget:null,saved:null,loading:false,working:null,error:'',notice:''});
export function updateNRBudgetYearState(states:NRBudgetYearStates,year:number,update:(state:NRBudgetYearState)=>NRBudgetYearState):NRBudgetYearStates{
 const next=update(states[year]||emptyNRBudgetYearState());
 if(next.budget&&next.budget.year!==year||next.saved&&next.saved.year!==year)throw Error('Année du suivi NR incohérente.');
 return {...states,[year]:next};
}
export function nrBudgetYearDirty(state:NRBudgetYearState):boolean{
 return !!state.budget&&JSON.stringify(state.budget)!==JSON.stringify(state.saved);
}
export const emptyNRBudget=(year:number):NRBudget=>({year,rate:null,weighting:0,headcounts:null,unitAllocated:null,unitDistributed:null,tracking:[]});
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
  (h.basis===undefined&&h.referenceDate===undefined||['individual','rup','rolling'].includes(h.basis||'')&&validDate(h.referenceDate))&&validNRCount(h.pending)&&validNRCount(h.executives)&&Array.isArray(h.agencies)&&h.agencies.length<=500&&h.agencies.every(r=>!!r&&validAgency(r.agency)&&validNRCount(r.effectif))&&uniqueAgencies(h.agencies);
}
export function validateNRBudget(value:unknown):value is NRBudget{
 const b=value as NRBudget;
 return !!b&&typeof b==='object'&&validNRYear(b.year)&&(b.rate===null||validNRRate(b.rate))&&(b.weighting===undefined||validNRWeighting(b.weighting))&&(b.headcounts===null||validateNRHeadcounts(b.headcounts))&&nullableCount(b.unitAllocated)&&(b.unitDistributed===undefined||nullableCount(b.unitDistributed))&&
  Array.isArray(b.tracking)&&b.tracking.length<=500&&b.tracking.every(r=>!!r&&validAgency(r.agency)&&nullableCount(r.allocated)&&nullableCount(r.distributed))&&uniqueAgencies(b.tracking);
}
/** Keep only the aggregate fields expected by the feature. */
export function cleanNRBudget(b:NRBudget):NRBudget{
 return {year:b.year,rate:b.rate,weighting:b.weighting??0,unitAllocated:b.unitAllocated,unitDistributed:b.unitDistributed??null,
  headcounts:b.headcounts?{asOf:b.headcounts.asOf,sourceDate:b.headcounts.sourceDate,sourceLabel:b.headcounts.sourceLabel,...(b.headcounts.basis?{basis:b.headcounts.basis,referenceDate:b.headcounts.referenceDate}:{}),pending:b.headcounts.pending,executives:b.headcounts.executives,agencies:b.headcounts.agencies.map(({agency,effectif})=>({agency,effectif}))}:null,
  tracking:b.tracking.map(({agency,allocated,distributed})=>({agency,allocated,distributed}))};
}
/** A rate such as 1.8 means 1.8 percentage points, not 0.018. */
export function theoreticalNR(rate:number|null,effectif:number,weighting:NRWeighting=0):number|null{
 return validNRRate(rate)&&validNRWeighting(weighting)?((rate-0.15)/2.3)*effectif*(1-weighting/100):null;
}
/** Year N's target and inclusive calendar-month window around December 31.
 * A next-January file can be closer for a closed year; never use future data. */
export function nrBudgetReferenceDate(year:number):string{return year+'-12-31';}
export function nrBudgetReferenceWindow(year:number){return {from:year+'-11-30',to:(year+1)+'-01-31'};}
export function rankNRReferenceDocuments<T extends NRReferenceDocument>(documents:T[],year:number,today:string):T[]{
 const target=nrBudgetReferenceDate(year),{from,to}=nrBudgetReferenceWindow(year);
 const dist=(date:string)=>Math.abs(Date.parse(date)-Date.parse(target));
 return documents.filter(d=>validDate(d.date)&&d.date>=from&&d.date<=to&&d.date<=today)
  .sort((a,b)=>dist(a.date)-dist(b.date)||Number(b.basis==='individual')-Number(a.basis==='individual')||
   a.date.localeCompare(b.date)||(b.priority??0)-(a.priority??0)||a.id.localeCompare(b.id));
}
/** Preserve old snapshots in storage but require an explicit source under the
 * new rule before showing the theoretical calculation. */
export function isNRYearEndHeadcounts(value:unknown,year:number):value is NRHeadcounts{
 if(!validateNRHeadcounts(value)||!value.basis||value.referenceDate!==nrBudgetReferenceDate(year)||!value.agencies.length)return false;
 if(value.basis==='rolling')return value.asOf<=value.referenceDate;
 const {from,to}=nrBudgetReferenceWindow(year);
 return value.asOf===value.sourceDate&&value.sourceDate>=from&&value.sourceDate<=to;
}
export function nrAgencyKey(value:string):string{
 return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
}
/** Historical figures before 2026 remain manual; the validated annual NR
 * accounting report is authoritative from 2026 onward. */
export const NR_AUTOMATIC_START_YEAR=2026;
export const usesAutomaticNRDistribution=(year:number)=>year>=NR_AUTOMATIC_START_YEAR;
export type NRDistribution={year:number;agencies:{agency:string;distributed:number}[];totalUlm:number;totalOutside:number;totalToClarify:number;toVerify:number;totalSpecific?:number};
/** The agency envelopes concern AI only, not the specific contingents.
 * The legacy totalUlm field is retained for compatibility and contains AI here. */
export function summarizeNRDistribution(report:NRAccountingSummary&{year:number;toVerify:number}):NRDistribution{
 const agencies=new Map<string,{agency:string;distributed:number}>();
 for(const row of report.rows){
  if(!row.potCounts.ordinary)continue;
  const agency=isNRWithoutAgency({agency:row.accountingAgency,nr:1})?NR_UNKNOWN_AGENCY:row.accountingAgency.trim();
  const key=nrAgencyKey(agency),entry=agencies.get(key)||{agency,distributed:0};
  entry.distributed+=row.potCounts.ordinary;
  agencies.set(key,entry);
 }
 return {year:report.year,agencies:[...agencies.values()].sort((a,b)=>a.agency.localeCompare(b.agency,'fr')),totalUlm:report.totalAI,totalOutside:report.totalOutside,totalToClarify:report.totalToClarify,toVerify:report.toVerify,totalSpecific:report.totalSpecific};
}
export function validateNRDistribution(value:unknown):value is NRDistribution{
 const d=value as NRDistribution;
 return !!d&&typeof d==='object'&&validNRYear(d.year)&&usesAutomaticNRDistribution(d.year)&&
  [d.totalUlm,d.totalOutside,d.totalToClarify,d.toVerify].every(validNRCount)&&(d.totalSpecific===undefined||validNRCount(d.totalSpecific))&&
  Array.isArray(d.agencies)&&d.agencies.every(r=>!!r&&validAgency(r.agency)&&validNRCount(r.distributed))&&
  new Set(d.agencies.map(r=>nrAgencyKey(r.agency))).size===d.agencies.length&&
  d.agencies.reduce((sum,r)=>sum+r.distributed,0)===d.totalUlm;
}
/** Merge the saved envelopes, the demographic photograph and reporting agencies.
 * Preserve old manual numbers in storage, but never mix them with the live
 * report. A missing/unavailable report yields a null consumption, not zero. */
export function budgetTrackingRows(budget:NRBudget,distribution:NRDistribution|null):NRTrackingRow[]{
 const byAgency=new Map<string,NRTrackingRow>(budget.tracking.map(r=>[r.agency,{...r}]));
 const keys=new Set([...byAgency.keys()].map(nrAgencyKey));
 const automatic=usesAutomaticNRDistribution(budget.year);
 const current=automatic&&distribution?.year===budget.year?distribution:null;
 for(const {agency} of [...(budget.headcounts?.agencies||[]),...(current?.agencies||[])]){
  if(!keys.has(nrAgencyKey(agency))){byAgency.set(agency,{agency,allocated:null,distributed:null});keys.add(nrAgencyKey(agency));}
 }
 if(automatic){
  const remaining=new Map((current?.agencies||[]).map(r=>[nrAgencyKey(r.agency),r.distributed]));
  for(const row of byAgency.values()){
   const key=nrAgencyKey(row.agency);
   row.distributed=current?(remaining.get(key)??0):null;
   remaining.delete(key); // legacy duplicate spelling: never double-count a distribution
  }
 }
 return [...byAgency.values()].sort((a,b)=>a.agency.localeCompare(b.agency,'fr'));
}
export function budgetTrackingTotals(rows:NRTrackingRow[],budget:NRBudget,distribution:NRDistribution|null){
 if(!usesAutomaticNRDistribution(budget.year))return trackingTotals(rows,budget.unitAllocated,budget.unitDistributed??null);
 const current=distribution?.year===budget.year?distribution:null;
 const totals=trackingTotals(rows,budget.unitAllocated,current?.totalUlm??null);
 return {...totals,distributed:current?.totalUlm??null,remaining:current?remainingNR(totals.allocated,current.totalUlm):null,distributionDifference:null};
}
export function remainingNR(allocated:number|null,distributed:number|null):number|null{
 return allocated===null?null:allocated-(distributed??0);
}
export function trackingTotals(rows:NRTrackingRow[],unitAllocated:number|null,unitDistributed:number|null=null){
 const sumAllocated=rows.reduce((sum,r)=>sum+(r.allocated??0),0);
 const sumDistributed=rows.reduce((sum,r)=>sum+(r.distributed??0),0);
 const allocated=unitAllocated??(rows.length&&rows.every(r=>r.allocated!==null)?sumAllocated:null);
 const distributed=unitDistributed??sumDistributed;
 return {allocated,sumAllocated,sumDistributed,distributed,remaining:remainingNR(allocated,distributed),unallocated:unitAllocated===null?null:unitAllocated-sumAllocated,distributionDifference:unitDistributed===null?null:unitDistributed-sumDistributed};
}
type PopulationRow={agentId:string;nni?:string;agency?:string};
type ExecutiveDecision={agent:string;kind:string;note?:string;created?:string|Date};
/** Count one identified person from the current snapshot; keep absent/conflicting
 * agency assignments visible in the ULM total. GF19 alone is not executive status. */
export function aggregateNRHeadcounts(rows:PopulationRow[],decisions:ExecutiveDecision[],historicalDate?:string){
 const executives=new Set<string>();
 const active=new Map<string,ExecutiveDecision>();
 for(const d of decisions){
  if(['executive','executive_manual','executive_update'].includes(d.kind))active.set(d.agent,d);
  if(d.kind==='executive_remove')active.delete(d.agent);
 }
 for(const d of active.values()){
  if(historicalDate){
   let details:{startDate?:string;exitDate?:string}={};
   try{details=JSON.parse(d.note||'{}')||{};}catch{}
   const created=typeof d.created==='string'?d.created.slice(0,10):d.created instanceof Date&&Number.isFinite(d.created.getTime())?d.created.toISOString().slice(0,10):undefined;
   const start=validDate(details.startDate)?details.startDate:created;
   // A modern registry entry without a dated start is not proof of executive
   // status in a past photograph. Keep the historical person in the headcount.
   if(!validDate(start)||start>historicalDate||validDate(details.exitDate)&&details.exitDate<=historicalDate)continue;
  }
  executives.add(d.agent);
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
