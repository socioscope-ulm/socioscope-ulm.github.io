'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Calculator,ChevronRight,RefreshCw,Save,Plus,Trash2} from 'lucide-react';
import {loadAgentCatalog} from '../lib/agent-catalog';
import {NR_WEIGHTINGS,emptyNRBudgetYearState,updateNRBudgetYearState,nrBudgetYearDirty,type NRBudgetYearState,type NRBudgetYearStates,budgetTrackingRows,budgetTrackingTotals,usesAutomaticNRDistribution,validateNRDistribution,type NRDistribution,isNRYearEndHeadcounts,nrAgencyKey,remainingNR,theoreticalNR,trackingTotals,validateNRBudget,validNRRate,type NRBudget,type NRTrackingRow,type NRWeighting} from '../lib/nr-budget';

const fmt=(n:number|null)=>n===null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(n);
const fmtTheory=(n:number|null)=>n===null?'—':new Intl.NumberFormat('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const date=(s:string)=>s.split('-').reverse().join('/');
const basisLabel=(basis:string|undefined)=>basis==='rup'?'RUP':basis==='individual'?'Fichier individuel':'Effectif glissant';
const numeric=(s:string)=>s===''?null:Number(s);
const saldo=(n:number|null)=>n!==null&&n<0?{color:'#b42318',fontWeight:700}:undefined;
async function request(path:string,options?:RequestInit){
 const r=await fetch(path,{cache:'no-store',...options});
 const body=await r.json().catch(()=>null);
 if(!r.ok)throw Error(body?.error||'Service indisponible (HTTP '+r.status+').');
 return body;
}

export default function NRBudgetPanel({revision=0,reportRevision=0}:{revision?:number;reportRevision?:number}={}){
 const currentYear=new Date().getFullYear();
 const [opened,setOpened]=useState(false);
 const [year,setYear]=useState(currentYear);
 const [trackingYear,setTrackingYear]=useState(currentYear);
 const [yearStates,setYearStates]=useState<NRBudgetYearStates>({});
 const inFlight=useRef(new Map<number,AbortController>());
 const calculationState=yearStates[year]||emptyNRBudgetYearState();
 const trackingState=yearStates[trackingYear]||emptyNRBudgetYearState();
 const {budget,loading,working,error,notice}=calculationState;
 const trackingBudget=trackingState.budget;
 const dirty=nrBudgetYearDirty(calculationState);
 const trackingDirty=nrBudgetYearDirty(trackingState);
 const updateYearState=(target:number,change:(state:NRBudgetYearState)=>NRBudgetYearState)=>setYearStates(all=>updateNRBudgetYearState(all,target,change));
 const loadYear=(target:number)=>{
  if(inFlight.current.has(target))return;
  const controller=new AbortController();inFlight.current.set(target,controller);
  updateYearState(target,entry=>({...entry,loading:true,error:'',notice:''}));
  request('/api/csp?nrBudget=1&year='+target,{signal:controller.signal}).then(body=>{
   if(controller.signal.aborted)return;
   if(!validateNRBudget(body?.budget)||body.budget.year!==target)throw Error('Le service de suivi NR n’est pas encore disponible. Réessayer après la mise à jour du serveur.');
   const initial:NRBudget={...body.budget,weighting:body.budget.weighting??0,unitDistributed:body.budget.unitDistributed??null};
   updateYearState(target,entry=>({...entry,budget:initial,saved:initial,loading:false}));
  }).catch(e=>{if(!controller.signal.aborted)updateYearState(target,entry=>({...entry,error:e.message,loading:false}));}).finally(()=>{
   if(inFlight.current.get(target)===controller)inFlight.current.delete(target);
  });
 };
 useEffect(()=>{
  if(!opened)return;
  // No second request or competing draft when both selectors use the same year.
  for(const target of new Set([year,trackingYear])){
   const entry=yearStates[target];
   if(!entry?.budget&&!entry?.error&&!inFlight.current.has(target))loadYear(target);
  }
 },[opened,year,trackingYear,yearStates]);
 useEffect(()=>()=>{for(const controller of inFlight.current.values())controller.abort();inFlight.current.clear();},[]);
 const [agencyDraft,setAgencyDraft]=useState('');
 const [agencyCatalog,setAgencyCatalog]=useState<string[]|null>(null);
 const automatic=usesAutomaticNRDistribution(trackingYear);
 const [distribution,setDistribution]=useState<NRDistribution|null>(null);
 const [distributionLoading,setDistributionLoading]=useState(false);
 const [distributionError,setDistributionError]=useState('');
 const [distributionRevision,setDistributionRevision]=useState(0);
 const currentDistribution=distribution?.year===trackingYear?distribution:null;
 const loadedTrackingYear=trackingBudget?.year;
 useEffect(()=>{
  if(!opened||!automatic||loadedTrackingYear!==trackingYear){setDistribution(null);setDistributionLoading(false);setDistributionError('');return;}
  const controller=new AbortController();
  setDistribution(null);setDistributionLoading(true);setDistributionError('');
  request('/api/csp?nrBudget=distributed&year='+trackingYear,{signal:controller.signal}).then(body=>{
   if(controller.signal.aborted)return;
   if(!validateNRDistribution(body?.distribution)||body.distribution.year!==trackingYear)throw Error('Le bilan des NR distribués n’est pas disponible pour cette année.');
   setDistribution(body.distribution);
  }).catch(e=>{if(!controller.signal.aborted)setDistributionError(e.message);}).finally(()=>{if(!controller.signal.aborted)setDistributionLoading(false);});
  return ()=>controller.abort();
 },[opened,automatic,trackingYear,loadedTrackingYear,revision,reportRevision,distributionRevision]);
 const update=(target:number,values:Partial<NRBudget>)=>updateYearState(target,entry=>entry.budget?{...entry,budget:{...entry.budget,...values},notice:''}:entry);
 const editTracking=(agency:string,field:'allocated'|'distributed',value:number|null)=>{
  updateYearState(trackingYear,entry=>{
   const b=entry.budget;
   if(!b)return entry;
   const before=b.tracking.find(r=>r.agency===agency)||{agency,allocated:null,distributed:null};
   return {...entry,budget:{...b,tracking:[...b.tracking.filter(r=>r.agency!==agency),{...before,[field]:value}]},notice:''};
  });
 };
 const calculate=async()=>{
  if(!budget||working||loading)return;
  const target=year;
  if(budget.headcounts&&!window.confirm('Recalculer les effectifs de référence au plus près du 31/12/'+target+' ? Les enveloppes et NR distribués saisis seront conservés.'))return;
  updateYearState(target,entry=>({...entry,working:'calculate',error:'',notice:''}));
  try{
   const body=await request('/api/csp?nrBudget=headcounts&year='+target);
   if(!isNRYearEndHeadcounts(body?.headcounts,target))throw Error('Aucune référence d’effectifs conforme à la règle annuelle de '+target+' n’a été reçue. Le suivi des enveloppes reste possible.');
   updateYearState(target,entry=>entry.budget?{...entry,budget:{...entry.budget,headcounts:body.headcounts},notice:'Référence retenue : '+basisLabel(body.headcounts.basis)+' du '+date(body.headcounts.asOf)+'. Enregistrer pour conserver cette référence annuelle.'}:entry);
  }catch(e){updateYearState(target,entry=>({...entry,error:(e as Error).message}));}finally{updateYearState(target,entry=>({...entry,working:null}));}
 };
 const save=async(target:number)=>{
  const entry=yearStates[target],draft=entry?.budget;
  if(!draft||!validateNRBudget(draft)||entry?.working||entry?.loading)return;
  updateYearState(target,state=>({...state,working:'save',error:'',notice:''}));
  try{
   const body=await request('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save-nr-budget',budget:draft})});
   if(body?.ok!==true||!validateNRBudget(body.budget)||body.budget.year!==target)throw Error('Enregistrement non confirmé.');
   if((body.budget.weighting??0)!==(draft.weighting??0)||(body.budget.unitDistributed??null)!==(draft.unitDistributed??null)||body.budget.headcounts?.basis!==draft.headcounts?.basis||body.budget.headcounts?.referenceDate!==draft.headcounts?.referenceDate)throw Error('Le serveur n’a pas confirmé toutes les nouvelles saisies. Réessayer après sa mise à jour.');
   const stored:NRBudget={...body.budget,weighting:body.budget.weighting??0,unitDistributed:body.budget.unitDistributed??null};
   updateYearState(target,state=>({...state,saved:stored,budget:stored,notice:'Données '+target+' enregistrées.'}));
  }catch(e){updateYearState(target,state=>({...state,error:(e as Error).message}));}finally{updateYearState(target,state=>({...state,working:null}));}
 };
 const tracking=useMemo(()=>trackingBudget?budgetTrackingRows(trackingBudget,currentDistribution):[],[trackingBudget,currentDistribution]);
 const storedHeadcounts=budget?.headcounts;
 const headcounts=isNRYearEndHeadcounts(storedHeadcounts,year)?storedHeadcounts:null;
 const photoAgencyKeys=new Set((trackingBudget?.headcounts?.agencies||[]).map(r=>nrAgencyKey(r.agency)));
 const reportAgencyKeys=new Set((currentDistribution?.agencies||[]).map(r=>nrAgencyKey(r.agency)));
 const listedBySource=(agency:string)=>photoAgencyKeys.has(nrAgencyKey(agency))||reportAgencyKeys.has(nrAgencyKey(agency));
 const trackingAgencyKeys=new Set(tracking.map(r=>nrAgencyKey(r.agency)));
 const newAgency=agencyDraft.trim();
 const canAddAgency=!!newAgency&&newAgency.length<=180&&!trackingAgencyKeys.has(nrAgencyKey(newAgency))&&tracking.length<500;
 const loadAgencies=()=>{
  if(agencyCatalog!==null)return;
  setAgencyCatalog([]);
  loadAgentCatalog().then(data=>{if(Array.isArray(data.agencies))setAgencyCatalog(data.agencies.filter((a:unknown):a is string=>typeof a==='string'&&!!a.trim()));}).catch(()=>setAgencyCatalog([]));
 };
 const addAgency=()=>{
  if(!trackingBudget||trackingBusy||!canAddAgency)return;
  const agency=agencyCatalog?.find(a=>nrAgencyKey(a)===nrAgencyKey(newAgency))?.trim()||newAgency;
  update(trackingYear,{tracking:[...trackingBudget.tracking,{agency,allocated:null,distributed:null}]});
  setAgencyDraft('');
 };
 const removeAgency=(row:NRTrackingRow)=>{
  if(!trackingBudget||trackingBusy||listedBySource(row.agency)||automatic&&!currentDistribution)return;
  if((row.allocated!==null||row.distributed!==null)&&!window.confirm('Supprimer le suivi de '+row.agency+' pour '+trackingYear+' ? Les valeurs saisies seront retirées.'))return;
  update(trackingYear,{tracking:trackingBudget.tracking.filter(r=>r.agency!==row.agency)});
 };
 const totalHeadcount=headcounts?.agencies.reduce((s,r)=>s+r.effectif,0)??0;
 const totals=trackingBudget?budgetTrackingTotals(tracking,trackingBudget,currentDistribution):trackingTotals([],null);
 const invalid=!!budget&&!validateNRBudget(budget);
 const trackingInvalid=!!trackingBudget&&!validateNRBudget(trackingBudget);
 const busy=loading||!!working;
 const trackingBusy=trackingState.loading||!!trackingState.working;
 const unsavedYears=Object.entries(yearStates).filter(([,state])=>!!state&&nrBudgetYearDirty(state)).map(([y])=>y).sort();
 const selectTrackingYear=(next:number)=>{
  if(next!==trackingYear){setDistribution(null);setDistributionError('');setAgencyDraft('');setTrackingYear(next);}
 };
 const years=Array.from({length:currentYear+2-2020},(_,i)=>currentYear+1-i);
 const inputStyle={width:'100%',minWidth:94,maxWidth:145};
 const nrInput=(label:string,value:number|null,onChange:(v:number|null)=>void,placeholder='')=><input aria-label={label} type="number" min={0} max={1000000} step={1} placeholder={placeholder} value={value??''} disabled={trackingBusy} style={inputStyle} onChange={e=>onChange(numeric(e.target.value))}/>;
 return <details className="document-folder" aria-label="Calcul et suivi des NR" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open){setOpened(true);setDistributionRevision(v=>v+1);}}}>
  <summary><ChevronRight size={16} className="folder-chevron"/><Calculator size={20}/><strong>Calcul et suivi des NR</strong><span className="badge">Enveloppes par agence</span></summary>
  <div className="document-folder-content">
   <p className="filter-note">Choisir indépendamment l’année de chaque tableau. Pour une même année, les saisies sont communes.</p>
   {unsavedYears.length>0&&<p className="filter-note">Modifications non enregistrées : {unsavedYears.join(", ")}.</p>}
   <h3>1. Calcul théorique des NR par agence</h3>
   <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,marginBottom:14}}>
    <label>Année du calcul théorique<select disabled={busy} value={year} onChange={e=>setYear(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
    {budget&&<><label>Taux annuel (%)<input type="number" min={0.15} max={100} step="any" placeholder="Ex. 1,8" value={budget.rate??''} disabled={busy} onChange={e=>update(year,{rate:numeric(e.target.value)})}/></label>
    <label>Pondération (minoration)<select value={budget.weighting??0} disabled={busy} onChange={e=>update(year,{weighting:Number(e.target.value) as NRWeighting})}>{NR_WEIGHTINGS.map(w=><option key={w} value={w}>{w} %</option>)}</select></label>
    <button className="btn" type="button" disabled={busy} onClick={()=>void calculate()}><RefreshCw size={15}/>{working==='calculate'?'Calcul des effectifs…':headcounts?'Actualiser les effectifs de référence':'Calculer les effectifs de référence '+year}</button>
    <button className="btn primary" type="button" disabled={busy||invalid||!dirty} onClick={()=>void save(year)}><Save size={15}/>{working==='save'?'Enregistrement…':'Enregistrer le calcul '+year}</button></>}
   </div>
   {loading&&<p role="status">Chargement du calcul {year}…</p>}
   {error&&<p className="notice" role="alert">{error}{!budget&&!loading&&<> <button className="btn" onClick={()=>loadYear(year)}>Réessayer</button></>}</p>}
   {notice&&<p className="notice" role="status">{notice}</p>}
   {budget&&<>
    {invalid&&<p role="alert" className="notice">Vérifier les saisies : taux compris entre 0,15 et 100 %, et nombres de NR entiers positifs ou nuls.</p>}
    <p className="filter-note">Formule : ((taux annuel − 0,15) / 2,3) × effectif de référence × (1 − pondération / 100). La pondération minore le résultat, pas le taux annuel. Saisir le taux en points de pourcentage (par exemple 1,8 pour 1,8 %).</p>
    <p className="filter-note">Référence visée : 31/12/{year}. Le fichier individuel complet ou le RUP validé le plus proche à un mois près est retenu. À défaut, l’effectif glissant est utilisé.</p>
    {!headcounts?<>{storedHeadcounts&&<p className="notice">L’ancienne référence enregistrée ({date(storedHeadcounts.asOf)} · source du {date(storedHeadcounts.sourceDate)}) doit être recalculée selon la nouvelle règle. Les enveloppes restent conservées.</p>}<p>Calculer puis enregistrer les effectifs de référence pour conserver la source retenue pour cette année.</p></>:<>
     <p className="filter-note"><strong>Source retenue : {basisLabel(headcounts.basis)}</strong> · {headcounts.sourceLabel} · Date de l’effectif : {date(headcounts.asOf)}{headcounts.basis==='rolling'?' · Fichier de base du '+date(headcounts.sourceDate):''}.{headcounts.pending>0?' '+fmt(headcounts.pending)+' situation(s) sans NNI exclue(s).':''}{headcounts.executives>0?' '+fmt(headcounts.executives)+' cadre(s) dirigeant(s) exclu(s).':''}</p>
     {headcounts.basis==='rolling'?<p className="notice">Aucun document exploitable à un mois près du 31 décembre. L’effectif glissant est utilisé en remplacement, à partir de la situation disponible et des CSP intégrées le cas échéant. Actualiser si un document de clôture est ajouté.</p>:headcounts.sourceDate!==year+'-12-31'&&<p className="filter-note">Effectif observé dans ce document, sans extrapolation au 31 décembre. Actualiser si un document plus proche devient disponible.</p>}
     {headcounts.agencies.some(a=>a.agency==='Agence non renseignée')&&<p className="notice">Les agents sans agence fiable sont inclus dans le total ULM et présentés sur une ligne distincte.</p>}
     <div className="table-scroll"><table><thead><tr><th>Agence</th><th>Effectif du {date(headcounts.asOf)}</th><th>NR théoriques avant pondération</th><th>NR après minoration ({budget.weighting??0} %)</th></tr></thead><tbody>
      {headcounts.agencies.map(r=><tr key={r.agency}><td>{r.agency}</td><td>{fmt(r.effectif)}</td><td>{fmtTheory(theoreticalNR(budget.rate,r.effectif))}</td><td><strong>{fmtTheory(theoreticalNR(budget.rate,r.effectif,budget.weighting??0))}</strong></td></tr>)}
      <tr><th>Ensemble ULM</th><th>{fmt(totalHeadcount)}</th><th>{fmtTheory(theoreticalNR(budget.rate,totalHeadcount))}</th><th>{fmtTheory(theoreticalNR(budget.rate,totalHeadcount,budget.weighting??0))}</th></tr>
     </tbody></table></div>
     {!validNRRate(budget.rate)&&<p className="filter-note">Renseigner le taux annuel pour afficher les NR théoriques.</p>}
     <p className="filter-note">Le résultat est affiché à deux décimales, sans arrondi en NR entiers. Le total est calculé directement à partir de l’effectif ULM.</p>
    </>}
   </>}
   <h3 style={{marginTop:22}}>2. Suivi des enveloppes et des NR distribués</h3>
   <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,marginBottom:12}}>
    <label>Année du suivi des enveloppes<select disabled={trackingBusy} value={trackingYear} onChange={e=>selectTrackingYear(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
    {trackingBudget&&<><label>Ajouter une agence<input list="nr-budget-agency-options" value={agencyDraft} disabled={trackingBusy} maxLength={180} placeholder="Choisir ou saisir une agence" onFocus={loadAgencies} onChange={e=>setAgencyDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addAgency();}}}/><datalist id="nr-budget-agency-options">{(agencyCatalog||[]).filter(a=>!trackingAgencyKeys.has(nrAgencyKey(a))).map(a=><option key={a} value={a}/>)}</datalist></label>
    <button className="btn" type="button" disabled={trackingBusy||!canAddAgency} onClick={addAgency}><Plus size={15}/>Ajouter</button></>}
   </div>
   {trackingState.loading&&<p role="status">Chargement du suivi {trackingYear}…</p>}
   {trackingState.error&&<p className="notice" role="alert">{trackingState.error}{!trackingBudget&&!trackingState.loading&&<> <button className="btn" onClick={()=>loadYear(trackingYear)}>Réessayer</button></>}</p>}
   {trackingState.notice&&<p className="notice" role="status">{trackingState.notice}</p>}
   {trackingBudget&&<>
    {trackingInvalid&&<p role="alert" className="notice">Vérifier les saisies de {trackingYear} avant enregistrement.</p>}
    <p className="filter-note">Chaque année possède ses propres saisies, y compris les années précédentes. Les agences peuvent être ajoutées manuellement sans calcul préalable des effectifs.</p>
    <p className="filter-note">{automatic?'Saisir les enveloppes effectivement allouées. À partir de 2026, les NR AI distribués sont récupérés automatiquement dans « NR attribués » pour l’année sélectionnée, selon l’agence attributaire. Les mesures spécifiques et les unités cédantes ne consomment pas cette enveloppe AI. Les anciennes saisies manuelles de distribution ne sont pas additionnées.':'Saisir pour chaque agence le nombre de NR effectivement alloués (enveloppe), puis le cumul des NR déjà distribués. Le solde est calculé automatiquement. Une distribution non renseignée vaut 0 dans le décompte ; une enveloppe non renseignée laisse le solde vide.'}</p>
    {automatic&&<div style={{marginBottom:12}}>
     <button className="btn" type="button" disabled={trackingBusy||distributionLoading} onClick={()=>setDistributionRevision(v=>v+1)}><RefreshCw size={15}/>{distributionLoading?'Actualisation du bilan…':'Actualiser les NR distribués'}</button>
     {distributionLoading&&<p role="status">Récupération du bilan {trackingYear}…</p>}
     {distributionError&&<p role="alert" className="notice">{distributionError} Les NR distribués et les soldes restent non renseignés jusqu’à récupération du bilan.</p>}
     {currentDistribution&&(currentDistribution.totalOutside>0||currentDistribution.totalToClarify>0||currentDistribution.toVerify>0||(currentDistribution.totalSpecific??0)>0)&&<p className="filter-note">{fmt(currentDistribution.totalSpecific??0)} NR de mesures spécifiques, {fmt(currentDistribution.totalOutside)} NR d’unités cédantes, {fmt(currentDistribution.totalToClarify)} NR à affectation à clarifier et {fmt(currentDistribution.toVerify)} situation(s) dont le gain est à vérifier ne sont pas ajoutés au décompte AI.</p>}
    </div>}
    <div className="table-scroll"><table className="nr-tracking-table"><thead><tr><th>Agence</th><th>NR alloués (saisie)</th><th>{automatic?'NR AI distribués (bilan)':'NR distribués (saisie)'}</th><th>NR restants</th><th>Action</th></tr></thead><tbody>
     {tracking.map(r=>{const left=automatic&&r.distributed===null?null:remainingNR(r.allocated,r.distributed);return <tr key={r.agency}><td>{r.agency}{!listedBySource(r.agency)&&<small>Agence saisie manuellement</small>}</td><td>{nrInput('NR alloués – '+r.agency,r.allocated,v=>editTracking(r.agency,'allocated',v))}</td><td>{automatic?<strong>{fmt(r.distributed)}</strong>:nrInput('NR distribués – '+r.agency,r.distributed,v=>editTracking(r.agency,'distributed',v))}</td><td style={saldo(left)}>{fmt(left)}{left!==null&&left<0&&<small>Dépassement</small>}</td><td>{!listedBySource(r.agency)&&<button type="button" className="btn" aria-label={'Retirer '+r.agency} disabled={trackingBusy||automatic&&!currentDistribution} onClick={()=>removeAgency(r)}><Trash2 size={15}/></button>}</td></tr>;})}
     </tbody><tfoot><tr><th scope="row">Ensemble ULM</th><th>{nrInput('Enveloppe totale ULM (facultative)',trackingBudget.unitAllocated,v=>update(trackingYear,{unitAllocated:v}),totals.allocated===null?'Facultatif':String(totals.allocated))}<small>{trackingBudget.unitAllocated===null?(totals.allocated===null?'Total incomplet':'Total des agences : '+fmt(totals.allocated)):'Enveloppe ULM saisie'}</small></th><th>{automatic?<><strong className="nr-tracking-total-value">{fmt(totals.distributed)}</strong><small>Total AI du bilan</small></>:<>{nrInput('Total NR distribués ULM (facultatif)',trackingBudget.unitDistributed??null,v=>update(trackingYear,{unitDistributed:v}),String(totals.sumDistributed))}<small>{trackingBudget.unitDistributed==null?'Somme des agences : '+fmt(totals.sumDistributed):'Total ULM saisi'}</small></>}</th><th style={saldo(totals.remaining)}><strong className="nr-tracking-total-value">{fmt(totals.remaining)}</strong>{totals.remaining!==null&&totals.remaining<0&&<small>Dépassement</small>}</th><td></td></tr>
    </tfoot></table></div>
    <p className="filter-note">Somme des enveloppes d’agence saisies : {fmt(totals.sumAllocated)} NR.{totals.unallocated!==null?' Écart avec l’enveloppe ULM : '+fmt(totals.unallocated)+' NR.':' Sans enveloppe ULM spécifique, le total alloué est la somme des enveloppes des agences une fois toutes renseignées.'} {!automatic&&(totals.distributionDifference!==null?' Écart entre le total ULM distribué et la somme des agences : '+fmt(totals.distributionDifference)+' NR.':' Les NR distribués ULM sont la somme des agences sauf saisie d’un total ULM.')}</p>
    <div style={{marginTop:12}}><button type="button" className="btn primary" disabled={trackingBusy||trackingInvalid||!trackingDirty} onClick={()=>void save(trackingYear)}><Save size={15}/>{trackingState.working==='save'?'Enregistrement…':'Enregistrer le suivi '+trackingYear}</button></div>
    <p className="filter-note">Ce suivi ne modifie ni le bilan des décisions CSP, ni les avancements enregistrés, ni les fiches individuelles.</p>
   </>}
  </div>
 </details>;
}
