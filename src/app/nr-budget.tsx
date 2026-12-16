'use client';
import {useEffect,useMemo,useState} from 'react';
import {Calculator,ChevronRight,RefreshCw,Save,Plus,Trash2} from 'lucide-react';
import {loadAgentCatalog} from '../lib/agent-catalog';
import {NR_WEIGHTINGS,budgetTrackingRows,budgetTrackingTotals,usesAutomaticNRDistribution,validateNRDistribution,type NRDistribution,isNRYearEndHeadcounts,nrAgencyKey,remainingNR,theoreticalNR,trackingTotals,validateNRBudget,validNRRate,type NRBudget,type NRTrackingRow,type NRWeighting} from '../lib/nr-budget';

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
 const [budget,setBudget]=useState<NRBudget|null>(null);
 const [saved,setSaved]=useState<NRBudget|null>(null);
 const [loading,setLoading]=useState(false);
 const [working,setWorking]=useState<'calculate'|'save'|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [retry,setRetry]=useState(0);
 const [agencyDraft,setAgencyDraft]=useState('');
 const [agencyCatalog,setAgencyCatalog]=useState<string[]|null>(null);
 const automatic=usesAutomaticNRDistribution(year);
 const [distribution,setDistribution]=useState<NRDistribution|null>(null);
 const [distributionLoading,setDistributionLoading]=useState(false);
 const [distributionError,setDistributionError]=useState('');
 const [distributionRevision,setDistributionRevision]=useState(0);
 const currentDistribution=distribution?.year===year?distribution:null;
 const loadedYear=budget?.year;
 const dirty=!!budget&&JSON.stringify(budget)!==JSON.stringify(saved);
 useEffect(()=>{
  if(!opened)return;
  const controller=new AbortController();
  setBudget(null);setSaved(null);setLoading(true);setError('');setNotice('');
  request('/api/csp?nrBudget=1&year='+year,{signal:controller.signal}).then(body=>{
   if(controller.signal.aborted)return;
   if(!validateNRBudget(body?.budget)||body.budget.year!==year)throw Error('Le service de suivi NR n’est pas encore disponible. Réessayer après la mise à jour du serveur.');
   const initial:NRBudget={...body.budget,weighting:body.budget.weighting??0,unitDistributed:body.budget.unitDistributed??null};
   setBudget(initial);setSaved(initial);
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[opened,year,retry]);
 useEffect(()=>{
  if(!opened||!automatic||loadedYear!==year){setDistribution(null);setDistributionLoading(false);setDistributionError('');return;}
  const controller=new AbortController();
  setDistribution(null);setDistributionLoading(true);setDistributionError('');
  request('/api/csp?nrBudget=distributed&year='+year,{signal:controller.signal}).then(body=>{
   if(controller.signal.aborted)return;
   if(!validateNRDistribution(body?.distribution)||body.distribution.year!==year)throw Error('Le bilan des NR distribués n’est pas disponible pour cette année.');
   setDistribution(body.distribution);
  }).catch(e=>{if(!controller.signal.aborted)setDistributionError(e.message);}).finally(()=>{if(!controller.signal.aborted)setDistributionLoading(false);});
  return ()=>controller.abort();
 },[opened,automatic,year,loadedYear,revision,reportRevision,distributionRevision]);
 const update=(values:Partial<NRBudget>)=>{setBudget(b=>b?{...b,...values}:b);setNotice('');};
 const editTracking=(agency:string,field:'allocated'|'distributed',value:number|null)=>{
  setBudget(b=>{
   if(!b)return b;
   const before=b.tracking.find(r=>r.agency===agency)||{agency,allocated:null,distributed:null};
   return {...b,tracking:[...b.tracking.filter(r=>r.agency!==agency),{...before,[field]:value}]};
  });setNotice('');
 };
 const calculate=async()=>{
  if(!budget||working)return;
  if(budget.headcounts&&!window.confirm('Recalculer les effectifs de référence au plus près du 31/12/'+year+' ? Les enveloppes et NR distribués saisis seront conservés.'))return;
  setWorking('calculate');setError('');setNotice('');
  try{
   const body=await request('/api/csp?nrBudget=headcounts&year='+year);
   if(!isNRYearEndHeadcounts(body?.headcounts,year))throw Error('Aucune référence d’effectifs conforme à la règle annuelle de '+year+' n’a été reçue. Le suivi des enveloppes reste possible.');
   update({headcounts:body.headcounts});
   setNotice('Référence retenue : '+basisLabel(body.headcounts.basis)+' du '+date(body.headcounts.asOf)+'. Enregistrer pour conserver cette référence annuelle.');
  }catch(e){setError((e as Error).message);}finally{setWorking(null);}
 };
 const save=async()=>{
  if(!budget||!validateNRBudget(budget)||working)return;
  setWorking('save');setError('');setNotice('');
  try{
   const body=await request('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save-nr-budget',budget})});
   if(body?.ok!==true||!validateNRBudget(body.budget)||body.budget.year!==year)throw Error('Enregistrement non confirmé.');
   if((body.budget.weighting??0)!==(budget.weighting??0)||(body.budget.unitDistributed??null)!==(budget.unitDistributed??null)||body.budget.headcounts?.basis!==budget.headcounts?.basis||body.budget.headcounts?.referenceDate!==budget.headcounts?.referenceDate)throw Error('Le serveur n’a pas confirmé toutes les nouvelles saisies. Réessayer après sa mise à jour.');
   const stored:NRBudget={...body.budget,weighting:body.budget.weighting??0,unitDistributed:body.budget.unitDistributed??null};
   setSaved(stored);setBudget(stored);setNotice('Suivi '+year+' enregistré.');
  }catch(e){setError((e as Error).message);}finally{setWorking(null);}
 };
 const tracking=useMemo(()=>budget?budgetTrackingRows(budget,currentDistribution):[],[budget,currentDistribution]);
 const storedHeadcounts=budget?.headcounts;
 const headcounts=isNRYearEndHeadcounts(storedHeadcounts,year)?storedHeadcounts:null;
 const photoAgencyKeys=new Set((storedHeadcounts?.agencies||[]).map(r=>nrAgencyKey(r.agency)));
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
  if(!budget||busy||!canAddAgency)return;
  const agency=agencyCatalog?.find(a=>nrAgencyKey(a)===nrAgencyKey(newAgency))?.trim()||newAgency;
  update({tracking:[...budget.tracking,{agency,allocated:null,distributed:null}]});
  setAgencyDraft('');
 };
 const removeAgency=(row:NRTrackingRow)=>{
  if(!budget||busy||listedBySource(row.agency)||automatic&&!currentDistribution)return;
  if((row.allocated!==null||row.distributed!==null)&&!window.confirm('Supprimer le suivi de '+row.agency+' pour '+year+' ? Les valeurs saisies seront retirées.'))return;
  update({tracking:budget.tracking.filter(r=>r.agency!==row.agency)});
 };
 const totalHeadcount=headcounts?.agencies.reduce((s,r)=>s+r.effectif,0)??0;
 const totals=budget?budgetTrackingTotals(tracking,budget,currentDistribution):trackingTotals([],null);
 const invalid=!!budget&&!validateNRBudget(budget);
 const busy=loading||!!working;
 const selectYear=(next:number)=>{
  if(next===year)return;
  if(dirty&&!window.confirm('Changer d’année sans enregistrer les modifications en cours ?'))return;
  if(next!==year){setBudget(null);setSaved(null);setDistribution(null);setDistributionError('');setAgencyDraft('');setYear(next);}
 };
 const years=Array.from({length:currentYear+2-2020},(_,i)=>currentYear+1-i);
 const inputStyle={width:'100%',minWidth:94,maxWidth:145};
 const nrInput=(label:string,value:number|null,onChange:(v:number|null)=>void,placeholder='')=><input aria-label={label} type="number" min={0} max={1000000} step={1} placeholder={placeholder} value={value??''} disabled={busy} style={inputStyle} onChange={e=>onChange(numeric(e.target.value))}/>;
 return <details className="document-folder" aria-label="Calcul et suivi des NR" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open){setOpened(true);setDistributionRevision(v=>v+1);}}}>
  <summary><ChevronRight size={16} className="folder-chevron"/><Calculator size={20}/><strong>Calcul et suivi des NR</strong><span className="badge">Enveloppes par agence</span></summary>
  <div className="document-folder-content">
   <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,marginBottom:14}}>
    <label>Année (calcul et suivi)<select disabled={busy} value={year} onChange={e=>selectYear(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
    {budget&&<><label>Taux annuel (%)<input type="number" min={0.15} max={100} step="any" placeholder="Ex. 1,8" value={budget.rate??''} disabled={busy} onChange={e=>update({rate:numeric(e.target.value)})}/></label>
    <label>Pondération (minoration)<select value={budget.weighting??0} disabled={busy} onChange={e=>update({weighting:Number(e.target.value) as NRWeighting})}>{NR_WEIGHTINGS.map(w=><option key={w} value={w}>{w} %</option>)}</select></label>
    <button className="btn" type="button" disabled={busy} onClick={()=>void calculate()}><RefreshCw size={15}/>{working==='calculate'?'Calcul des effectifs…':headcounts?'Actualiser les effectifs de référence':'Calculer les effectifs de référence '+year}</button>
    <button className="btn primary" type="button" disabled={busy||invalid||!dirty} onClick={()=>void save()}><Save size={15}/>{working==='save'?'Enregistrement…':'Enregistrer le suivi'}</button></>}
   </div>
   {loading&&<p role="status">Chargement du suivi {year}…</p>}
   {error&&<p className="notice" role="alert">{error}{!budget&&!loading&&<> <button className="btn" onClick={()=>setRetry(v=>v+1)}>Réessayer</button></>}</p>}
   {notice&&<p className="notice" role="status">{notice}</p>}
   {dirty&&<p className="filter-note">Modifications non enregistrées.</p>}
   {budget&&<>
    {invalid&&<p role="alert" className="notice">Vérifier les saisies : taux compris entre 0,15 et 100 %, et nombres de NR entiers positifs ou nuls.</p>}
    <h3>1. Calcul théorique des NR par agence</h3>
    <p className="filter-note">Formule : ((taux annuel − 0,15) / 2,3) × effectif de référence × (1 − pondération / 100). La pondération minore le résultat, pas le taux annuel. Saisir le taux en points de pourcentage (par exemple 1,8 pour 1,8 %).</p>
    <p className="filter-note">Référence visée : 31/12/{year}. Le fichier individuel complet ou le RUP validé le plus proche à un mois près est retenu. À défaut, l’effectif glissant est utilisé.</p>
    {!headcounts?<>{storedHeadcounts&&<p className="notice">L’ancienne référence enregistrée ({date(storedHeadcounts.asOf)} · source du {date(storedHeadcounts.sourceDate)}) doit être recalculée selon la nouvelle règle. Les enveloppes restent conservées.</p>}<p>Calculer puis enregistrer les effectifs de référence pour conserver la source retenue pour cette année.</p></>:<>
     <p className="filter-note"><strong>Source retenue : {basisLabel(headcounts.basis)}</strong> · {headcounts.sourceLabel} · Date de l’effectif : {date(headcounts.asOf)}{headcounts.basis==='rolling'?' · Fichier de base du '+date(headcounts.sourceDate):''}.{headcounts.pending>0?' '+fmt(headcounts.pending)+' situation(s) sans NNI exclue(s).':''}{headcounts.executives>0?' '+fmt(headcounts.executives)+' cadre(s) dirigeant(s) exclu(s).':''}</p>
     {headcounts.basis==='rolling'?<p className="notice">Aucun document exploitable à un mois près du 31 décembre. L’effectif glissant est utilisé en remplacement, à partir de la situation disponible et des CSP intégrées le cas échéant. Actualiser si un document de clôture est ajouté.</p>:headcounts.sourceDate!==year+'-12-31'&&<p className="filter-note">Effectif observé dans ce document, sans extrapolation au 31 décembre. Actualiser si un document plus proche devient disponible.</p>}
     {headcounts.agencies.some(a=>a.agency==='Agence non renseignée')&&<p className="notice">Les agents sans agence fiable sont inclus dans le total ULM et présentés sur une ligne distincte.</p>}
     <div className="table-scroll"><table><thead><tr><th>Agence</th><th>Effectif du {date(headcounts.sourceDate)}</th><th>NR théoriques avant pondération</th><th>NR après minoration ({budget.weighting??0} %)</th></tr></thead><tbody>
      {headcounts.agencies.map(r=><tr key={r.agency}><td>{r.agency}</td><td>{fmt(r.effectif)}</td><td>{fmtTheory(theoreticalNR(budget.rate,r.effectif))}</td><td><strong>{fmtTheory(theoreticalNR(budget.rate,r.effectif,budget.weighting??0))}</strong></td></tr>)}
      <tr><th>Ensemble ULM</th><th>{fmt(totalHeadcount)}</th><th>{fmtTheory(theoreticalNR(budget.rate,totalHeadcount))}</th><th>{fmtTheory(theoreticalNR(budget.rate,totalHeadcount,budget.weighting??0))}</th></tr>
     </tbody></table></div>
     {!validNRRate(budget.rate)&&<p className="filter-note">Renseigner le taux annuel pour afficher les NR théoriques.</p>}
     <p className="filter-note">Le résultat est affiché à deux décimales, sans arrondi en NR entiers. Le total est calculé directement à partir de l’effectif ULM.</p>
    </>}
    <h3 style={{marginTop:22}}>2. Suivi des enveloppes et des NR distribués</h3>
    <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,marginBottom:12}}>
     <label>Année du suivi des enveloppes<select disabled={busy} value={year} onChange={e=>selectYear(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
     <label>Ajouter une agence<input list="nr-budget-agency-options" value={agencyDraft} disabled={busy} maxLength={180} placeholder="Choisir ou saisir une agence" onFocus={loadAgencies} onChange={e=>setAgencyDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addAgency();}}}/><datalist id="nr-budget-agency-options">{(agencyCatalog||[]).filter(a=>!trackingAgencyKeys.has(nrAgencyKey(a))).map(a=><option key={a} value={a}/>)}</datalist></label>
     <button className="btn" type="button" disabled={busy||!canAddAgency} onClick={addAgency}><Plus size={15}/>Ajouter</button>
    </div>
    <p className="filter-note">Chaque année possède ses propres saisies, y compris les années précédentes. Les agences peuvent être ajoutées manuellement sans calcul préalable des effectifs.</p>
    <p className="filter-note">{automatic?'Saisir les enveloppes effectivement allouées. À partir de 2026, les NR distribués sont récupérés automatiquement dans « NR attribués » pour l’année sélectionnée, selon l’agence attributaire et les règles de comptabilisation du bilan ULM. Les anciennes saisies manuelles de distribution ne sont pas additionnées.':'Saisir pour chaque agence le nombre de NR effectivement alloués (enveloppe), puis le cumul des NR déjà distribués. Le solde est calculé automatiquement. Une distribution non renseignée vaut 0 dans le décompte ; une enveloppe non renseignée laisse le solde vide.'}</p>
    {automatic&&<div style={{marginBottom:12}}>
     <button className="btn" type="button" disabled={busy||distributionLoading} onClick={()=>setDistributionRevision(v=>v+1)}><RefreshCw size={15}/>{distributionLoading?'Actualisation du bilan…':'Actualiser les NR distribués'}</button>
     {distributionLoading&&<p role="status">Récupération du bilan {year}…</p>}
     {distributionError&&<p role="alert" className="notice">{distributionError} Les NR distribués et les soldes restent non renseignés jusqu’à récupération du bilan.</p>}
     {currentDistribution&&(currentDistribution.totalOutside>0||currentDistribution.totalToClarify>0||currentDistribution.toVerify>0)&&<p className="filter-note">{fmt(currentDistribution.totalOutside)} NR hors ULM, {fmt(currentDistribution.totalToClarify)} NR à affectation à clarifier et {fmt(currentDistribution.toVerify)} situation(s) dont le gain est à vérifier ne sont pas ajoutés au décompte ULM.</p>}
    </div>}
    <div className="table-scroll"><table><thead><tr><th>Agence</th><th>NR alloués (saisie)</th><th>{automatic?'NR distribués (bilan)':'NR distribués (saisie)'}</th><th>NR restants</th><th>Action</th></tr></thead><tbody>
     {tracking.map(r=>{const left=automatic&&r.distributed===null?null:remainingNR(r.allocated,r.distributed);return <tr key={r.agency}><td>{r.agency}{!listedBySource(r.agency)&&<small>Agence saisie manuellement</small>}</td><td>{nrInput('NR alloués – '+r.agency,r.allocated,v=>editTracking(r.agency,'allocated',v))}</td><td>{automatic?<strong>{fmt(r.distributed)}</strong>:nrInput('NR distribués – '+r.agency,r.distributed,v=>editTracking(r.agency,'distributed',v))}</td><td style={saldo(left)}>{fmt(left)}{left!==null&&left<0&&<small>Dépassement</small>}</td><td>{!listedBySource(r.agency)&&<button type="button" className="btn" aria-label={'Retirer '+r.agency} disabled={busy||automatic&&!currentDistribution} onClick={()=>removeAgency(r)}><Trash2 size={15}/></button>}</td></tr>;})}
     <tr><th>Ensemble ULM</th><th>{nrInput('Enveloppe totale ULM (facultative)',budget.unitAllocated,v=>update({unitAllocated:v}),totals.allocated===null?'Facultatif':String(totals.allocated))}<small>{budget.unitAllocated===null?(totals.allocated===null?'Total incomplet':'Total des agences : '+fmt(totals.allocated)):'Enveloppe ULM saisie'}</small></th><th>{automatic?<>{fmt(totals.distributed)}<small>Total ULM du bilan</small></>:<>{nrInput('Total NR distribués ULM (facultatif)',budget.unitDistributed??null,v=>update({unitDistributed:v}),String(totals.sumDistributed))}<small>{budget.unitDistributed==null?'Somme des agences : '+fmt(totals.sumDistributed):'Total ULM saisi'}</small></>}</th><th style={saldo(totals.remaining)}>{fmt(totals.remaining)}{totals.remaining!==null&&totals.remaining<0&&<small>Dépassement</small>}</th><td></td></tr>
    </tbody></table></div>
    <p className="filter-note">Somme des enveloppes d’agence saisies : {fmt(totals.sumAllocated)} NR.{totals.unallocated!==null?' Écart avec l’enveloppe ULM : '+fmt(totals.unallocated)+' NR.':' Sans enveloppe ULM spécifique, le total alloué est la somme des enveloppes des agences une fois toutes renseignées.'} {!automatic&&(totals.distributionDifference!==null?' Écart entre le total ULM distribué et la somme des agences : '+fmt(totals.distributionDifference)+' NR.':' Les NR distribués ULM sont la somme des agences sauf saisie d’un total ULM.')}</p>
    <div style={{marginTop:12}}><button type="button" className="btn primary" disabled={busy||invalid||!dirty} onClick={()=>void save()}><Save size={15}/>{working==='save'?'Enregistrement…':'Enregistrer le suivi '+year}</button>{notice&&<p className="filter-note" role="status">{notice}</p>}{error&&<p className="filter-note" role="alert">{error}</p>}</div>
    <p className="filter-note">Ce suivi ne modifie ni le bilan des décisions CSP, ni les avancements enregistrés, ni les fiches individuelles.</p>
   </>}
  </div>
 </details>;
}
