/** A restitution of borrowed NR consumes the ULM AI envelope, but is not a
 * salary movement. Never convert these entries into CSP events. */
import {isNRWithoutAgency} from './csp-nr-report.ts';
import {emptyNRPots,type AccountedNRRow,type NRAccountingSummary} from './nr-allocation.ts';
export type NRAccountingInput={
 year:number;agentId:string;name:string;loanDate:string;restitutionDate:string;
 nr:number;agency:string;sourceUnit:string;reason:string;
};
export type NRAccountingEntry=NRAccountingInput&{id:string;updatedAt:string;updatedBy:string};
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const bounded=(v:unknown,min:number,max:number):v is string=>typeof v==='string'&&v.trim().length>=min&&v.length<=max;
export function validateNRAccountingInput(v:unknown):v is NRAccountingInput{
 const e=v as NRAccountingInput;
 return !!e&&Number.isInteger(e.year)&&e.year>=2020&&e.year<=2100&&
  typeof e.agentId==='string'&&/^[A-Z0-9]{6}$/.test(e.agentId)&&bounded(e.name,3,179)&&
  date(e.loanDate)&&e.loanDate<=e.year+'-12-31'&&
  (e.restitutionDate===''||date(e.restitutionDate)&&e.restitutionDate.startsWith(e.year+'-')&&e.restitutionDate>=e.loanDate)&&
  Number.isSafeInteger(e.nr)&&e.nr>0&&e.nr<=1000&&bounded(e.agency,1,180)&&!isNRWithoutAgency({agency:e.agency,nr:1})&&
  bounded(e.sourceUnit,0,180)&&bounded(e.reason,12,500);
}
export function cleanNRAccountingInput(e:NRAccountingInput):NRAccountingInput{
 return {year:e.year,agentId:e.agentId,name:e.name.trim(),loanDate:e.loanDate,restitutionDate:e.restitutionDate,
  nr:e.nr,agency:e.agency.trim(),sourceUnit:e.sourceUnit.trim(),reason:e.reason.trim()};
}
// At most one annual restitution for a given identified loan; edit the existing
// line to correct the amount. The year can differ from the original mutation.
export const nrAccountingId=(e:Pick<NRAccountingInput,'year'|'agentId'|'loanDate'>)=>'nr-accounting:'+e.year+':'+e.agentId+':'+e.loanDate;
export function decodeNRAccountingEntry(row:{id:string;agent:string;note:string}):NRAccountingEntry|null{
 try{
  const e=JSON.parse(row.note),updatedAt=e?.updatedAt,updatedBy=e?.updatedBy;
  if(!validateNRAccountingInput(e)||e.agentId!==row.agent||nrAccountingId(e)!==row.id||!bounded(updatedAt,1,40)||!bounded(updatedBy,1,200))return null;
  return {...cleanNRAccountingInput(e),id:row.id,updatedAt,updatedBy};
 }catch{return null;}
}
export function appendNRAccounting<T extends NRAccountingSummary&{year:number;total:number;agents:number}>(report:T,entries:NRAccountingEntry[]){
 const seen=new Set<string>();
 const adjustments:AccountedNRRow[]=entries.filter(e=>validateNRAccountingInput(e)&&e.year===report.year&&e.id===nrAccountingId(e)&&!seen.has(e.id)&&!!seen.add(e.id)).map(e=>{
  const counts={...emptyNRPots(),ordinary:e.nr};
  return {id:e.id,agentId:e.agentId,name:e.name,effective:e.restitutionDate||String(e.year),agency:e.agency,
   kind:'nr-accounting',motif:'Restitution à l’unité cédante',source:'accounting',
   nr:e.nr,beforeGF:null,afterGF:null,beforeNR:null,afterNR:null,
   pot:'ordinary',potEvidence:'Mutation / prêt initial : '+e.loanDate+(e.sourceUnit?' · Unité cédante : '+e.sourceUnit:''),
   documentId:'nr-accounting-'+e.year,document:'Restitutions comptables (hors CSP)',meetingDate:'',justification:'mouvement comptable',
   allocationScope:'ulm',accountingAgency:e.agency,relatedAgency:e.agency,
   allocationReason:e.reason,allocationConfirmed:true,potCounts:counts,automaticPotCounts:{...counts},accountingEntry:e};
 });
 const totalAccounting=adjustments.reduce((n,r)=>n+(r.nr??0),0);
 return {...report,rows:[...report.rows,...adjustments],totalAccounting,
  total:report.total+totalAccounting,totalRecorded:report.totalRecorded+totalAccounting,
  totalAI:report.totalAI+totalAccounting,totalUlm:report.totalUlm+totalAccounting,
  potTotals:{...report.potTotals,ordinary:report.potTotals.ordinary+totalAccounting}};
}
