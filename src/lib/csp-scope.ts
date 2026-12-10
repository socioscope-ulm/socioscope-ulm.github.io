import {normalName} from './agents.ts';
import {cspNameKey} from './csp-rup.ts';
import type {AgentData,AgentRecord} from './agents.ts';
import type {CspEvent,CspImport} from './csp.ts';

type Index={byName:Map<string,Set<string>>;byId:Map<string,AgentRecord[]>};
// Validation previews and their isolated publication check share one immutable
// record array. Index it once, retaining every homonym and every historical row.
const indexes=new WeakMap<AgentRecord[],Index>();
function index(records:AgentRecord[]):Index{
 const cached=indexes.get(records);if(cached)return cached;
 const byName=new Map<string,Set<string>>(),byId=new Map<string,AgentRecord[]>(),keys=new Map<string,string>();
 for(const row of records){
  const rows=byId.get(row.agentId)||[];rows.push(row);byId.set(row.agentId,rows);
  if(!row.nni)continue;
  let key=keys.get(row.name);if(key===undefined){key=cspNameKey(row.name);keys.set(row.name,key);}
  const ids=byName.get(key)||new Set<string>();ids.add(row.agentId);byName.set(key,ids);
 }
 const result={byName,byId};indexes.set(records,result);return result;
}

export function scopeCspPreparation(data:AgentData,events:CspEvent[],prior:CspImport[]){
 const names=new Set(events.map(e=>cspNameKey(e.name))),ids=new Set(events.map(e=>e.agentId).filter((id):id is string=>!!id));
 const refs=index(data.records);
 for(const name of names)for(const id of refs.byName.get(name)||[])ids.add(id);
 const identities=(data.cspIdentities||[]).filter(i=>names.has(cspNameKey(i.name))||ids.has(i.nni));
 for(const i of identities)ids.add(i.nni);
 const records=[...ids].flatMap(id=>refs.byId.get(id)||[]);
 // Keep sources unchanged: an absent person must not change which annual
 // photograph is the reference or turn a partial file into a complete one.
 return {data:{...data,records,cspIdentities:identities},prior:prior.map(d=>({...d,events:d.events.filter(e=>ids.has(e.agentId||'')||names.has(cspNameKey(e.name)))}))};
}

 
// The CSP can cover multiple EDF entities. A known ULM identity (including
// past RUP photographs) or an explicit ULM origin/destination is sufficient.
// Do not treat generic labels such as DIRECTION as proof of ULM membership.
const ulmLabel=(value:unknown)=>/\b(?:ULM|UNITE LOGISTIQUE MAINTENANCE|ALN|AGENCE LOGISTIQUE NUCLEAIRE|AMT(?:NO|SO|VDR|C|E|O)|AMT (?:NORD (?:1 )?OUEST|SUD (?:1 )?OUEST|OUEST|CENTRE|EST|VDR|VALLEE DU RHONE))\b/.test(normalName(value));
const foreignLabel=(value:unknown)=>/\b(?:CNPE|CLE NUCLEAIRE|CENTRALE NUCLEAIRE|UNITE INGENIERIE EXPLOITATION|UNITE DE PROFESSIO PERF INDUS|DIR TECHNIQUE|DIRECTION TECHNIQUE|DIR PROJET DECONST DECHETS|CENTRE INGENIERIE HYDRAULIQUE|HYDRO MAINTENANCE|EDF HYDRO|DIR ACHATS CONTRATS INDUS|DIR ACHATS ET CONTRATS INDUS|DIRECTION PROJET EPR 2|CTRE NAT EQUIP PRODUCT ELECTR|UP THERMIQUE INTERREGIONALE)\b/.test(normalName(value));
const unitIsForeign=(value:unknown)=>!!normalName(value)&&!ulmLabel(value)&&(/\b(?:UNITE|DIRECTION|CENTRE|CNPE|CLE|DIVISION|HYDRO|EPR)\b/.test(normalName(value))&&!/^(?:DIRECTION|CENTRE|UNITE)$/.test(normalName(value)));
export function filterCspUlm(data:AgentData,events:CspEvent[],prior:CspImport[]=[],force=false){
 const knownIds=new Set<string>(),knownNames=new Set<string>();
 const add=(name:string,id:string)=>{if(id){knownIds.add(id);if(name)knownNames.add(cspNameKey(name));}};
 for(const r of data.records)if(r.nni)add(r.name,r.nni);
 for(const r of data.cspIdentities||[])add(r.name,r.nni);
 for(const d of prior)if(d.status==='validated')for(const e of d.events)if(e.selected&&e.agentId&&(e.approved||ulmLabel(e.agency)||ulmLabel(e.location)))add(e.name,e.agentId);
 const fields=(e:CspEvent)=>[e.scopeUnit,e.agency,e.location];
 const ulm=(e:CspEvent)=>fields(e).some(ulmLabel)||!!e.agentId&&knownIds.has(e.agentId)||knownNames.has(cspNameKey(e.name))||e.approved===true;
 const foreign=(e:CspEvent)=>unitIsForeign(e.scopeUnit)||fields(e).some(foreignLabel);
 const restricted=force||events.some(foreign);
 const retained:CspEvent[]=[],outside:CspEvent[]=[],unresolved:CspEvent[]=[];
 for(const e of events){if(ulm(e)||!restricted)retained.push(e);else if(foreign(e))outside.push(e);else unresolved.push(e);}
 return {events:retained,outside,unresolved,restricted};
}
export function cspUlmScopeSummary(scope:ReturnType<typeof filterCspUlm>){
 return {restricted:scope.restricted,excluded:scope.outside.length,unresolved:scope.unresolved.length,pages:[...new Set([...scope.outside,...scope.unresolved].map(e=>e.page))].sort((a,b)=>a-b)};
}
export function cspUlmReports(reports:any[],scope:ReturnType<typeof filterCspUlm>){
 if(!scope.restricted)return reports;
 return reports.map(r=>{const outside=scope.outside.filter(e=>e.page===r.page).length,unresolved=scope.unresolved.filter(e=>e.page===r.page).length;if(!outside&&!unresolved)return r;
  const count=scope.events.filter(e=>e.page===r.page).length;
  return {...r,count,status:!count&&r.status==='read'?'empty':r.status,note:[r.note,'Périmètre ULM : '+outside+' hors ULM, '+unresolved+' sans rattachement ULM confirmé. PDF original conservé.'].filter(Boolean).join(' ').slice(0,500)};
 });
}
