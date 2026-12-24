'use client';
import {useEffect,useState} from 'react';
import {loadAgentCatalog} from '../lib/agent-catalog';
import {validateNRAccountingInput,type NRAccountingEntry,type NRAccountingInput} from '../lib/nr-accounting';
type Candidate={nni:string;name:string;agency:string};
const blank=(year:number):NRAccountingInput=>({year,agentId:'',name:'',loanDate:'',restitutionDate:'',nr:0,agency:'',sourceUnit:'',reason:''});
const dateLabel=(v:string)=>v?v.split('-').reverse().join('/'):'—';
export default function NRAccountingPanel({year,entries,reportAgencies,onChanged}:{year:number;entries:NRAccountingEntry[];reportAgencies:string[];onChanged:()=>void}){
 const [open,setOpen]=useState(false),[entry,setEntry]=useState<NRAccountingInput>(()=>blank(year));
 const [editing,setEditing]=useState<NRAccountingEntry|null>(null),[confirmed,setConfirmed]=useState(false);
 const [query,setQuery]=useState(''),[candidates,setCandidates]=useState<Candidate[]>([]),[searching,setSearching]=useState(false),[searchError,setSearchError]=useState('');
 const [catalog,setCatalog]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const agencies=[...new Set([...reportAgencies,...catalog,entry.agency].map(v=>v.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
 const change=(patch:Partial<NRAccountingInput>)=>{setEntry(v=>({...v,...patch}));setConfirmed(false);setError('');};
 const reset=()=>{setEntry(blank(year));setEditing(null);setQuery('');setCandidates([]);setSearchError('');setConfirmed(false);setOpen(false);};
 const start=()=>{reset();setOpen(true);setError('');setNotice('');};
 const edit=(r:NRAccountingEntry)=>{setEntry({...r});setEditing(r);setQuery('');setCandidates([]);setConfirmed(false);setOpen(true);setError('');setNotice('');};
 useEffect(()=>{if(!open)return;let active=true;loadAgentCatalog().then(data=>{if(active&&Array.isArray(data.agencies))setCatalog(data.agencies.filter((v:unknown)=>typeof v==='string'));}).catch(()=>{});return()=>{active=false;};},[open]);
 useEffect(()=>{
  if(!open||editing||query.trim().length<2){setSearching(false);setCandidates([]);return;}
  const controller=new AbortController();setSearching(true);setSearchError('');setCandidates([]);
  const timer=window.setTimeout(async()=>{
   try{
    const p=new URLSearchParams({view:'list',archive:'1',q:query.trim()});
    const r=await fetch('/api/agents?'+p,{cache:'no-store',signal:controller.signal});
    const data=await r.json();if(!r.ok||!Array.isArray(data.records))throw Error('Recherche d’agent indisponible.');
    const unique=new Map<string,Candidate>();
    for(const row of data.records){const nni=String(row.nni||'').trim().toUpperCase(),name=String(row.name||'').trim();
     if(!/^[A-Z0-9]{6}$/.test(nni)||!name||unique.has(nni))continue;
     unique.set(nni,{nni,name,agency:String(row.agency||'')});
    }
    if(!controller.signal.aborted)setCandidates([...unique.values()].slice(0,12));
   }catch{if(!controller.signal.aborted)setSearchError('Recherche indisponible. Réessayer.');}
   finally{if(!controller.signal.aborted)setSearching(false);}
  },350);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[open,editing,query]);
 const save=async()=>{
  if(busy||!confirmed||!validateNRAccountingInput(entry))return;
  setBusy(true);setError('');setNotice('');
  try{
   const r=await fetch('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save-nr-accounting',entry,confirmed:true,...(editing?{expectedUpdatedAt:editing.updatedAt}:{})})});
   const b=await r.json().catch(()=>null);if(!r.ok||b?.ok!==true)throw Error(b?.error||'Restitution non enregistrée.');
   setNotice('Restitution comptabilisée dans le pot AI '+year+', sans modification du classement individuel.');reset();onChanged();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const remove=async(r:NRAccountingEntry)=>{
  if(busy||!window.confirm('Supprimer ce mouvement comptable de '+r.nr+' NR ? Le bilan AI et le suivi des enveloppes seront recalculés. Aucun effet sur la fiche agent.'))return;
  setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete-nr-accounting',year,id:r.id,expectedUpdatedAt:r.updatedAt,confirmed:true})});
   const b=await response.json().catch(()=>null);if(!response.ok||b?.ok!==true)throw Error(b?.error||'Restitution non supprimée.');
   reset();setNotice('Mouvement comptable supprimé.');onChanged();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <section style={{margin:'16px 0'}}>
  <button className="btn primary" type="button" disabled={busy||open} onClick={start}>Enregistrer un mouvement comptable de NR</button>
  <p className="filter-note">Restitutions à une unité cédante : imputées à l’enveloppe AI de l’année choisie, sans avancement ni modification individuelle.</p>
  {notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}
  {open&&<form className="notice nr-allocation-editor" onSubmit={e=>{e.preventDefault();void save();}}>
   <h4>{editing?'Modifier la restitution':'Nouvelle restitution à une unité cédante'} · {year}</h4>
   <div className="nr-allocation-fields">
    {!editing&&<label>Rechercher l’agent (nom ou NNI)<input value={query} disabled={busy} autoComplete="off" placeholder="Rechercher dès 2 caractères" onChange={e=>{setQuery(e.target.value);change({agentId:'',name:'',agency:''});}}/></label>}
    {!editing&&query.trim().length>=2&&!entry.agentId&&<div style={{gridColumn:'1 / -1'}}>
     {searching?<p role="status">Recherche en cours…</p>:searchError?<p role="alert">{searchError}</p>:candidates.length?<div style={{display:'grid',gap:6,maxHeight:240,overflowY:'auto'}}>{candidates.map(r=><button type="button" className="btn" key={r.nni} disabled={busy} style={{textAlign:'left'}} onClick={()=>{setQuery('');change({agentId:r.nni,name:r.name,agency:r.agency});}}>{r.name} · {r.nni}{r.agency?' · '+r.agency:''}</button>)}</div>:<p>Aucun agent identifié trouvé.</p>}
    </div>}
    {entry.agentId&&<p style={{gridColumn:'1 / -1'}}><strong>{entry.name}</strong> · {entry.agentId}</p>}
    <label>Date de mutation / prêt initial<input type="date" required value={entry.loanDate} disabled={busy||!!editing} max={year+'-12-31'} onChange={e=>change({loanDate:e.target.value})}/></label>
    <label>Date exacte de restitution (facultative)<input type="date" value={entry.restitutionDate} disabled={busy} min={year+'-01-01'} max={year+'-12-31'} onChange={e=>change({restitutionDate:e.target.value})}/></label>
    <label>Nombre de NR restitués<input type="number" required min={1} max={1000} step={1} value={entry.nr||''} disabled={busy} onChange={e=>change({nr:Number(e.target.value)})}/></label>
    <label>Agence ULM imputée (AI)<input list="nr-accounting-agencies" required value={entry.agency} maxLength={180} disabled={busy} placeholder="Choisir une agence" onChange={e=>change({agency:e.target.value})}/><datalist id="nr-accounting-agencies">{agencies.map(a=><option key={a} value={a}/>)}</datalist></label>
    <label>Unité cédante (si connue)<input value={entry.sourceUnit} maxLength={180} disabled={busy} onChange={e=>change({sourceUnit:e.target.value})}/></label>
   </div>
   <label>Justification / référence de la restitution<textarea required rows={3} minLength={12} maxLength={500} disabled={busy} value={entry.reason} onChange={e=>change({reason:e.target.value})} placeholder="Expliquer le prêt initial et sa restitution."/></label>
   <p><strong>Imputation : {entry.nr||0} NR au pot AI {year}</strong> · Aucun gain individuel, aucun changement de GF ou de NR.</p>
   <label className="check-label"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Je confirme qu’il s’agit d’une restitution comptable et non d’un avancement de l’agent.</label>
   <div className="nr-allocation-actions"><button type="submit" className="btn primary" disabled={busy||!confirmed||!validateNRAccountingInput(entry)}>{busy?'Enregistrement…':'Enregistrer la restitution'}</button><button type="button" className="btn" disabled={busy} onClick={reset}>Annuler</button></div>
  </form>}
  {entries.length>0&&<details><summary>Restitutions comptables enregistrées ({entries.length})</summary><div className="table-scroll"><table><thead><tr><th>Agent</th><th>Mutation / prêt initial</th><th>Restitution</th><th>Agence imputée</th><th>Unité cédante</th><th>NR AI</th><th>Justification</th><th>Actions</th></tr></thead><tbody>
   {entries.map(r=><tr key={r.id}><td>{r.name}<br/><small>{r.agentId}</small></td><td>{dateLabel(r.loanDate)}</td><td>{r.restitutionDate?dateLabel(r.restitutionDate):r.year}</td><td>{r.agency}</td><td>{r.sourceUnit||'—'}</td><td><strong>{r.nr}</strong></td><td>{r.reason}</td><td><button type="button" className="btn" disabled={busy} onClick={()=>edit(r)}>Modifier</button> <button type="button" className="btn" disabled={busy} onClick={()=>void remove(r)}>Supprimer</button></td></tr>)}
  </tbody></table></div></details>}
 </section>;
}
