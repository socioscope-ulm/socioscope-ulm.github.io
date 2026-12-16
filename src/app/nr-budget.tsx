'use client';
import {useEffect,useMemo,useState} from 'react';
import {Calculator,ChevronRight,RefreshCw,Save} from 'lucide-react';
import {remainingNR,theoreticalNR,trackingTotals,validateNRBudget,validateNRHeadcounts,validNRRate,type NRBudget,type NRTrackingRow} from '../lib/nr-budget';

const fmt=(n:number|null)=>n===null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(n);
const fmtTheory=(n:number|null)=>n===null?'—':new Intl.NumberFormat('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const date=(s:string)=>s.split('-').reverse().join('/');
const numeric=(s:string)=>s===''?null:Number(s);
const saldo=(n:number|null)=>n!==null&&n<0?{color:'#b42318',fontWeight:700}:undefined;
async function request(path:string,options?:RequestInit){
 const r=await fetch(path,{cache:'no-store',...options});
 const body=await r.json().catch(()=>null);
 if(!r.ok)throw Error(body?.error||'Service indisponible (HTTP '+r.status+').');
 return body;
}

export default function NRBudgetPanel(){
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
 const dirty=!!budget&&JSON.stringify(budget)!==JSON.stringify(saved);
 useEffect(()=>{
  if(!opened)return;
  const controller=new AbortController();
  setBudget(null);setSaved(null);setLoading(true);setError('');setNotice('');
  request('/api/csp?nrBudget=1&year='+year,{signal:controller.signal}).then(body=>{
   if(controller.signal.aborted)return;
   if(!validateNRBudget(body?.budget)||body.budget.year!==year)throw Error('Le service de suivi NR n’est pas encore disponible. Réessayer après la mise à jour du serveur.');
   setBudget(body.budget);setSaved(body.budget);
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[opened,year,retry]);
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
  if(budget.headcounts&&!window.confirm('Remplacer les effectifs de référence par ceux disponibles aujourd’hui ? Les enveloppes et NR distribués saisis seront conservés.'))return;
  setWorking('calculate');setError('');setNotice('');
  try{
   const body=await request('/api/csp?nrBudget=headcounts');
   if(!validateNRHeadcounts(body?.headcounts))throw Error('Les effectifs n’ont pas pu être calculés. Réessayer après la mise à jour du serveur.');
   update({headcounts:body.headcounts});
   setNotice('Effectifs calculés. Enregistrer pour conserver cette photographie annuelle.');
  }catch(e){setError((e as Error).message);}finally{setWorking(null);}
 };
 const save=async()=>{
  if(!budget||!validateNRBudget(budget)||working)return;
  setWorking('save');setError('');setNotice('');
  try{
   const body=await request('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save-nr-budget',budget})});
   if(body?.ok!==true||!validateNRBudget(body.budget)||body.budget.year!==year)throw Error('Enregistrement non confirmé.');
   setSaved(body.budget);setBudget(body.budget);setNotice('Suivi '+year+' enregistré.');
  }catch(e){setError((e as Error).message);}finally{setWorking(null);}
 };
 const tracking=useMemo(()=>{
  const byAgency=new Map<string,NRTrackingRow>((budget?.tracking||[]).map(r=>[r.agency,r]));
  for(const {agency} of budget?.headcounts?.agencies||[])if(!byAgency.has(agency))byAgency.set(agency,{agency,allocated:null,distributed:null});
  return [...byAgency.values()].sort((a,b)=>a.agency.localeCompare(b.agency,'fr'));
 },[budget]);
 const headcounts=budget?.headcounts;
 const totalHeadcount=headcounts?.agencies.reduce((s,r)=>s+r.effectif,0)??0;
 const totals=trackingTotals(tracking,budget?.unitAllocated??null);
 const invalid=!!budget&&!validateNRBudget(budget);
 const busy=loading||!!working;
 const selectYear=(next:number)=>{
  if(dirty&&!window.confirm('Changer d’année sans enregistrer les modifications en cours ?'))return;
  if(next!==year){setBudget(null);setSaved(null);setYear(next);}
 };
 const years=Array.from({length:currentYear+2-2020},(_,i)=>currentYear+1-i);
 const inputStyle={width:'100%',minWidth:94,maxWidth:145};
 const nrInput=(label:string,value:number|null,onChange:(v:number|null)=>void,placeholder='')=><input aria-label={label} type="number" min={0} max={1000000} step={1} placeholder={placeholder} value={value??''} disabled={busy} style={inputStyle} onChange={e=>onChange(numeric(e.target.value))}/>;
 return <details className="document-folder" aria-label="Calcul et suivi des NR" onToggle={e=>{if(e.currentTarget.open)setOpened(true);}}>
  <summary><ChevronRight size={16} className="folder-chevron"/><Calculator size={20}/><strong>Calcul et suivi des NR</strong><span className="badge">Enveloppes par agence</span></summary>
  <div className="document-folder-content">
   <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,marginBottom:14}}>
    <label>Année du suivi<select disabled={busy} value={year} onChange={e=>selectYear(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
    {budget&&<><label>Taux annuel (%)<input type="number" min={0.15} max={100} step="any" placeholder="Ex. 1,8" value={budget.rate??''} disabled={busy} onChange={e=>update({rate:numeric(e.target.value)})}/></label>
    <button className="btn" type="button" disabled={busy} onClick={()=>void calculate()}><RefreshCw size={15}/>{working==='calculate'?'Calcul des effectifs…':headcounts?'Actualiser les effectifs':'Calculer les effectifs actuels'}</button>
    <button className="btn primary" type="button" disabled={busy||invalid||!dirty} onClick={()=>void save()}><Save size={15}/>{working==='save'?'Enregistrement…':'Enregistrer le suivi'}</button></>}
   </div>
   {loading&&<p role="status">Chargement du suivi {year}…</p>}
   {error&&<p className="notice" role="alert">{error}{!budget&&!loading&&<> <button className="btn" onClick={()=>setRetry(v=>v+1)}>Réessayer</button></>}</p>}
   {notice&&<p className="notice" role="status">{notice}</p>}
   {dirty&&<p className="filter-note">Modifications non enregistrées.</p>}
   {budget&&<>
    {invalid&&<p role="alert" className="notice">Vérifier les saisies : taux compris entre 0,15 et 100 %, et nombres de NR entiers positifs ou nuls.</p>}
    <h3>1. Calcul théorique des NR par agence</h3>
    <p className="filter-note">Formule : ((taux annuel − 0,15) / 2,3) × effectif. Saisir le taux en points de pourcentage (par exemple 1,8 pour 1,8 %).</p>
    {!headcounts?<p>Calculez les effectifs actuels pour obtenir la répartition des NR. La photographie est conservée après enregistrement et n’est remplacée que sur demande.</p>:<>
     <p className="filter-note">Calcul au {date(headcounts.asOf)} · Photographie de base du {date(headcounts.sourceDate)} · {headcounts.sourceLabel}. Effectifs identifiés de la situation actuelle, y compris les CSP intégrées le cas échéant.{headcounts.pending>0?' '+fmt(headcounts.pending)+' situation(s) sans NNI exclue(s).':''}{headcounts.executives>0?' '+fmt(headcounts.executives)+' cadre(s) dirigeant(s) exclu(s).':''}</p>
     {headcounts.agencies.some(a=>a.agency==='Agence non renseignée')&&<p className="notice">Les agents sans agence fiable sont inclus dans le total ULM et présentés sur une ligne distincte.</p>}
     <div className="table-scroll"><table><thead><tr><th>Agence</th><th>Effectif</th><th>NR théoriques</th></tr></thead><tbody>
      {headcounts.agencies.map(r=><tr key={r.agency}><td>{r.agency}</td><td>{fmt(r.effectif)}</td><td>{fmtTheory(theoreticalNR(budget.rate,r.effectif))}</td></tr>)}
      <tr><th>Ensemble ULM</th><th>{fmt(totalHeadcount)}</th><th>{fmtTheory(theoreticalNR(budget.rate,totalHeadcount))}</th></tr>
     </tbody></table></div>
     {!validNRRate(budget.rate)&&<p className="filter-note">Renseigner le taux annuel pour afficher les NR théoriques.</p>}
     <p className="filter-note">Le résultat est affiché à deux décimales, sans arrondi en NR entiers. Le total est calculé directement à partir de l’effectif ULM.</p>
    </>}
    <h3 style={{marginTop:22}}>2. Suivi des enveloppes et des NR distribués</h3>
    <p className="filter-note">Saisir pour chaque agence le nombre de NR effectivement alloués (enveloppe), puis le cumul des NR déjà distribués. Le solde est calculé automatiquement. Une distribution non renseignée vaut 0 dans le décompte ; une enveloppe non renseignée laisse le solde vide.</p>
    {tracking.length===0?<p>Calculez les effectifs pour disposer de la liste des agences.</p>:<div className="table-scroll"><table><thead><tr><th>Agence</th><th>NR alloués (saisie)</th><th>NR distribués (saisie)</th><th>NR restants</th></tr></thead><tbody>
     {tracking.map(r=>{const left=remainingNR(r.allocated,r.distributed);return <tr key={r.agency}><td>{r.agency}{headcounts&&!headcounts.agencies.some(a=>a.agency===r.agency)&&<small>Hors photographie actuelle · suivi conservé</small>}</td><td>{nrInput('NR alloués – '+r.agency,r.allocated,v=>editTracking(r.agency,'allocated',v))}</td><td>{nrInput('NR distribués – '+r.agency,r.distributed,v=>editTracking(r.agency,'distributed',v))}</td><td style={saldo(left)}>{fmt(left)}{left!==null&&left<0&&<small>Dépassement</small>}</td></tr>;})}
     <tr><th>Ensemble ULM</th><th>{nrInput('Enveloppe totale ULM (facultative)',budget.unitAllocated,v=>update({unitAllocated:v}),totals.allocated===null?'Facultatif':String(totals.allocated))}<small>{budget.unitAllocated===null?(totals.allocated===null?'Total incomplet':'Total des agences : '+fmt(totals.allocated)):'Enveloppe ULM saisie'}</small></th><th>{fmt(totals.sumDistributed)}</th><th style={saldo(totals.remaining)}>{fmt(totals.remaining)}{totals.remaining!==null&&totals.remaining<0&&<small>Dépassement</small>}</th></tr>
    </tbody></table></div>}
    {tracking.length>0&&<p className="filter-note">Somme des enveloppes d’agence saisies : {fmt(totals.sumAllocated)} NR.{totals.unallocated!==null?' Écart avec l’enveloppe ULM : '+fmt(totals.unallocated)+' NR.':' Sans enveloppe ULM spécifique, le total alloué est la somme des enveloppes des agences une fois toutes renseignées.'}</p>}
    <p className="filter-note">Ce suivi manuel ne modifie ni le bilan des décisions CSP, ni les avancements enregistrés, ni les fiches individuelles.</p>
   </>}
  </div>
 </details>;
}
