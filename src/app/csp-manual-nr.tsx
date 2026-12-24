'use client';
import {useEffect,useState} from 'react';
import CspCancellationForm from './csp-cancellation';
import type {CancellationStamp} from '../lib/csp-cancellation';
import {ChevronRight,PenLine} from 'lucide-react';
import {loadAgentCatalog} from '../lib/agent-catalog';
import {NR_POT_LABELS,isNRWithoutAgency,type NRPot} from '../lib/csp-nr-report';
import {NR_POTS} from '../lib/nr-allocation';
import {manualNRReasons,manualNRReasonsForKind,manualNRKind,manualNRTransition,manualNRLabel,validateManualNR} from '../lib/csp-manual-nr';
import type {ManualNRPayload,ManualNRReason,ManualNRKind} from '../lib/csp-manual-nr';
const day=(v:string)=>v?new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(v+'T12:00:00Z')):'—';
const initial:ManualNRPayload={movement:'avancement',pot:'ordinary',agentId:'',name:'',effective:'',gf:0,nrBefore:0,reason:'document_indisponible',comment:''};
type Stored=ManualNRPayload&{id:string;created:string;actor:string;cancellation?:CancellationStamp;cancellationRebase?:CancellationStamp&{nrBefore:number;nrAfter:number;adjustedBefore:number;adjustedAfter:number}};
type IdentityField='agentId'|'name';
type IdentityCandidate={nni:string;name:string;agency:string};
type IdentityQuery={field:IdentityField;value:string};
type IdentityResults={query:IdentityQuery;rows:IdentityCandidate[];error?:string};
const identityText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
export default function CspManualNR({onSaved}:{onSaved:()=>void}){
 const [entry,setEntry]=useState<ManualNRPayload>({...initial});
 const [confirmed,setConfirmed]=useState(false);
 const [rows,setRows]=useState<Stored[]>([]);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [refresh,setRefresh]=useState(0);
 const [cancelTarget,setCancelTarget]=useState<Stored|null>(null);
 const [opened,setOpened]=useState(false);
 const [catalogAgencies,setCatalogAgencies]=useState<string[]|null>(null);
 const [catalogError,setCatalogError]=useState(false);
 const [lookup,setLookup]=useState<IdentityQuery|null>(null);
 const [lookupResults,setLookupResults]=useState<IdentityResults|null>(null);
 const [selectedIdentity,setSelectedIdentity]=useState(false);
 useEffect(()=>{
  if(!opened||catalogAgencies!==null)return;
  let active=true;setCatalogError(false);
  loadAgentCatalog().then(data=>{
   if(active){
    if(!Array.isArray(data.agencies))throw Error('Catalogue invalide');
    setCatalogAgencies([...new Set<string>(data.agencies.filter((v:unknown):v is string=>typeof v==='string'&&!isNRWithoutAgency({agency:v,nr:1})))].sort((a,b)=>a.localeCompare(b,'fr')));
   }
  }).catch(()=>{if(active)setCatalogError(true);});
  return()=>{active=false;};
 },[opened,catalogAgencies]);
 const lookupActive=lookup!==null&&lookup.value.trim().length>=2;
 const visibleResults=lookupResults?.query===lookup?lookupResults:null;
 useEffect(()=>{
  if(!lookup||lookup.value.trim().length<2)return;
  const controller=new AbortController();
  const timer=window.setTimeout(async()=>{
   try{
    const params=new URLSearchParams({view:'list',archive:'1',q:lookup.value.trim()});
    const response=await fetch('/api/agents?'+params,{cache:'no-store',signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw Error(data?.error||'Recherche indisponible');
    if(!Array.isArray(data.records))throw Error('Réponse de recherche invalide');
    const matches=new Map<string,IdentityCandidate>();
    const needle=identityText(lookup.value);
    for(const row of data.records){
     const nni=typeof row.nni==='string'?row.nni.trim().toUpperCase():'';
     const name=typeof row.name==='string'?row.name.trim():'';
     if(!/^[A-Z0-9]{6}$/.test(nni)||!name||matches.has(nni))continue;
     const haystack=identityText(lookup.field==='agentId'?nni:name);
     if(!haystack.includes(needle))continue;
     matches.set(nni,{nni,name,agency:typeof row.agency==='string'?row.agency:''});
    }
    const rank=(row:IdentityCandidate)=>{
     const value=identityText(lookup.field==='agentId'?row.nni:row.name);
     return value===needle?0:value.startsWith(needle)?1:2;
    };
    const rows=[...matches.values()].sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'fr')||a.nni.localeCompare(b.nni)).slice(0,12);
    if(!controller.signal.aborted)setLookupResults({query:lookup,rows});
   }catch{
    if(!controller.signal.aborted)setLookupResults({query:lookup,rows:[],error:'Recherche indisponible. Vous pouvez continuer la saisie manuellement.'});
   }
  },600);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[lookup]);
 useEffect(()=>{
  let alive=true;
  fetch('/api/csp?manual=1',{cache:'no-store'}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b?.error||'Historique indisponible');return b;})
   .then(b=>{if(alive)setRows(Array.isArray(b.entries)?b.entries:[]);})
   .catch(e=>{if(alive)setError(e.message);});
  return()=>{alive=false;};
 },[refresh]);
 const change=(patch:Partial<ManualNRPayload>)=>{setEntry(v=>({...v,...patch}));setConfirmed(false);setNotice('');};
 const editIdentity=(field:IdentityField,value:string)=>{
  if(value===entry[field])return;
  const patch:Partial<ManualNRPayload>=field==='agentId'?{agentId:value,attributingAgency:undefined}:{name:value,attributingAgency:undefined};
  if(selectedIdentity){if(field==='agentId')patch.name='';else patch.agentId='';}
  setSelectedIdentity(false);change(patch);setLookup({field,value});setLookupResults(null);
 };
 const chooseIdentity=(row:IdentityCandidate)=>{
  change({agentId:row.nni,name:row.name,attributingAgency:undefined});setSelectedIdentity(true);setLookup(null);setLookupResults(null);
 };
 const kind=manualNRKind(entry),transition=manualNRTransition(entry),label=manualNRLabel(entry);
 const changeKind=(movement:ManualNRKind)=>change({movement,reason:movement==='reclassement'?'reclassement_document_indisponible':'document_indisponible',arrivalConfirmed:false,arrivalAgency:undefined,arrivalEffective:undefined});
 const valid=validateManualNR(entry)&&confirmed;
 const save=async()=>{
  if(!valid)return;setLoading(true);setError('');setNotice('');
  try{
   const r=await fetch('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'manual-nr',entry,confirmed:true})});
   const b=await r.json().catch(()=>null);
   if(!r.ok||b?.ok!==true)throw Error(b?.error||'Mouvement non enregistré.');
   setNotice(label+' enregistré au '+day(entry.effective)+' : GF '+(b.gfFrom??transition.gfBefore)+' → '+(b.gfTo??transition.gfAfter)+' · NR '+b.from+' → '+b.to+'. '+(entry.arrivalConfirmed?'Arrivée provisoire ULM au '+day(entry.arrivalEffective!)+' ; le bordereau officiel reste à confirmer. ':'')+(entry.pot?'Pot : '+NR_POT_LABELS[entry.pot]+'. ':'')+'Cette décision est distincte des bordereaux CSP officiels.');
   setEntry({...initial});setLookup(null);setLookupResults(null);setSelectedIdentity(false);setConfirmed(false);setRefresh(x=>x+1);onSaved();
  }catch(e){setError((e as Error).message);}finally{setLoading(false);}
 };
 return <details className="document-folder csp-subsection" aria-label="Avancement NR manuel" onToggle={e=>setOpened(e.currentTarget.open)}>
  <summary><ChevronRight size={16} className="folder-chevron"/><PenLine size={20}/><strong>Avancement / reclassement manuel</strong><span className="badge">Saisie exceptionnelle</span></summary>
  <div className="document-folder-content"><section className="panel">
  <div className="panel-heading"><div><h2>Enregistrer un mouvement manuel</h2>
   <p>Enregistrer un avancement au choix, un reclassement ou une régularisation lorsque le bordereau CSP n’est pas disponible. Fonction générique pour tous les agents, réservée à l’administrateur.</p></div></div>
  <p className="filter-note">Le mouvement manuel est identifié séparément d’un ODJ/RD. Il est soumis au contrôle chronologique : aucun gain n’est enregistré si la situation précédente n’est pas confirmée. Avancement : +1 NR (+5). Reclassement : +1 GF et +2 NR (+10).</p>
  <div className="csp-editor">
   <label>Type de mouvement<select value={kind} disabled={loading} onChange={e=>changeKind(e.target.value as ManualNRKind)}><option value="avancement">Avancement (+1 NR)</option><option value="reclassement">Reclassement (+1 GF, +2 NR)</option></select></label>
   <label>NNI (6 caractères)<input value={entry.agentId} maxLength={6} autoComplete="off" placeholder="Rechercher un NNI" onChange={e=>editIdentity('agentId',e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''))}/></label>
   <label>Nom et prénom<input value={entry.name} maxLength={179} autoComplete="off" placeholder="Rechercher un nom ou prénom" onChange={e=>editIdentity('name',e.target.value)}/></label>
   <div style={{gridColumn:'1 / -1'}}>
    <small>Recherche dès 2 caractères. Sélectionnez un agent pour compléter automatiquement son NNI et son nom. La saisie manuelle reste possible.</small>
    {lookupActive&&<div className="notice" style={{marginTop:8}}>
     <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <strong>Agents proposés</strong><button type="button" className="btn" onClick={()=>{setLookup(null);setLookupResults(null);}}>Fermer</button>
     </div>
     {!visibleResults?<p role="status">Recherche en cours…</p>:visibleResults.error?<p role="status">{visibleResults.error}</p>:visibleResults.rows.length===0?<p role="status">Aucun agent trouvé. Précisez la recherche ou continuez manuellement.</p>:
      <div style={{display:'grid',gap:6,marginTop:8,maxHeight:240,overflowY:'auto'}}>
       {visibleResults.rows.map(row=><button type="button" className="btn" key={row.nni} onClick={()=>chooseIdentity(row)} style={{display:'block',width:'100%',textAlign:'left',whiteSpace:'normal',overflowWrap:'anywhere'}}><strong>{row.name}</strong><br/><small>{row.nni}{row.agency?' · '+row.agency:''}</small></button>)}
      </div>}
    </div>}
   </div>
   <label>Date d’effet<input type="date" value={entry.effective} onChange={e=>change({effective:e.target.value})}/></label>
   <label>GF avant<input type="number" min={1} max={kind==='reclassement'?29:30} value={entry.gf||''} onChange={e=>change({gf:Number(e.target.value)})}/></label>
   <label>GF après (calculé)<input readOnly value={entry.gf?transition.gfAfter:''} aria-label="GF après, calculé automatiquement"/></label>
   <label>NR avant<input type="number" min={5} max={kind==='reclassement'?985:990} step={5} value={entry.nrBefore||''} onChange={e=>change({nrBefore:Number(e.target.value)})}/></label>
   <label>NR après (calculé)<input readOnly value={entry.nrBefore?transition.nrAfter:''} aria-label="NR après, calculé automatiquement"/></label>
   <label>Motif du mouvement<select value={entry.reason} onChange={e=>change({reason:e.target.value as ManualNRReason})}>{manualNRReasonsForKind(kind).map(value=><option key={value} value={value}>{manualNRReasons[value]}</option>)}</select></label>
   <label>Pot de NR<select value={entry.pot||'ordinary'} onChange={e=>change({pot:e.target.value as NRPot,attributingAgency:undefined})}>{NR_POTS.map(p=><option key={p} value={p}>{NR_POT_LABELS[p]}</option>)}</select></label>
   {entry.pot==='ordinary'&&<label>Agence attributaire (AI)<select value={entry.attributingAgency||''} onChange={e=>change({attributingAgency:e.target.value||undefined})}><option value="">Automatique — agence de rattachement confirmée</option>{(catalogAgencies||[]).map(agency=><option key={agency} value={agency}>{agency}</option>)}</select>{catalogError&&<small>Liste des agences indisponible : l’agence automatique reste utilisable. Vous pourrez modifier l’imputation dans le Bilan de NR.</small>}</label>}
   <small style={{gridColumn:'1 / -1'}}>Le pot choisi s’applique à tous les NR de ce mouvement, indépendamment de l’observation. Vous pourrez le modifier ou répartir les NR entre plusieurs pots dans le Bilan de NR.</small>
   <label>Observation obligatoire (20 caractères minimum)<textarea value={entry.comment} maxLength={500} rows={3} onChange={e=>change({comment:e.target.value})} placeholder="Expliquer la situation vérifiée et l'absence éventuelle de bordereau."/></label>
  </div>
  {kind==='avancement'&&<div className="notice"><p><b>Dates indépendantes :</b> l’avancement au choix conserve sa date d’effet du 1er janvier. Si l’agent arrive ensuite dans l’ULM, l’avancement antérieur est repris lors de son arrivée, sans prétendre qu’il était présent dans l’unité dès janvier.</p><label className="check-label"><input type="checkbox" checked={!!entry.arrivalConfirmed} onChange={e=>change({arrivalConfirmed:e.target.checked,arrivalEffective:e.target.checked?(entry.arrivalEffective||''):undefined,arrivalAgency:e.target.checked?(entry.arrivalAgency||''):undefined})}/>Confirmer provisoirement l’arrivée de cet agent dans l’ULM à une autre date (en attente de confirmation du bordereau officiel).</label>{entry.arrivalConfirmed&&<div className="csp-editor"><label>Date réelle d’arrivée dans l’ULM<input type="date" value={entry.arrivalEffective||''} min={entry.effective} onChange={e=>change({arrivalEffective:e.target.value})}/></label><label>Agence d’arrivée<input value={entry.arrivalAgency||''} maxLength={180} onChange={e=>change({arrivalAgency:e.target.value})} placeholder="Agence de destination"/></label></div>}</div>}
  {kind==='reclassement'&&<p className="filter-note">Le reclassement doit s’appuyer sur une présence confirmée à sa date d’effet. Si une mutation manque, régulariser cette arrivée avant le reclassement.</p>}
  <label className="check-label"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Je confirme le NNI, le GF, le NR de départ, le motif, le pot de NR et la date d’effet du mouvement. {kind==='avancement'?'Si une arrivée provisoire est indiquée, je confirme sa date distincte, sans valider le bordereau officiel.':''}</label>
  <button type="button" className="btn primary" disabled={loading||!valid} onClick={()=>void save()}>{loading?'Vérification…':kind==='reclassement'?'Vérifier la chaîne et enregistrer +1 GF / +2 NR':'Vérifier la chaîne et enregistrer +1 NR'}</button>
  {error&&<p role="alert" className="notice">{error}</p>}
  {notice&&<p role="status" className="notice">{notice}</p>}
  <details><summary>Historique des mouvements manuels ({rows.length})</summary>
   {cancelTarget&&<CspCancellationForm key={cancelTarget.id} target={{mode:'manual',id:cancelTarget.id,eventId:cancelTarget.id,name:cancelTarget.name}} onClose={()=>setCancelTarget(null)} onSaved={()=>{setCancelTarget(null);setNotice('Mouvement annulé. La situation individuelle et le bilan de NR sont actualisés.');setRefresh(x=>x+1);onSaved();}}/>}
   {rows.length?<div className="table-scroll"><table><thead><tr><th>Agent</th><th>Effet</th><th>Type</th><th>GF / NR</th><th>Motif</th><th>Pot choisi à la saisie</th><th>Enregistrement</th><th>État / action</th></tr></thead><tbody>
    {rows.map(row=><tr key={row.id}><td>{row.name}</td><td>{day(row.effective)}{row.arrivalConfirmed&&<small>Arrivée provisoire ULM : {day(row.arrivalEffective||'')}</small>}</td><td>{manualNRLabel(row)}</td><td>GF {row.gf} → {manualNRTransition(row).gfAfter}<br/>NR {row.cancellationRebase?.adjustedBefore??row.nrBefore} → {row.cancellationRebase?.adjustedAfter??manualNRTransition(row).nrAfter}{row.cancellationRebase&&<small>Recalculé après annulation · original : {row.cancellationRebase.nrBefore} → {row.cancellationRebase.nrAfter}</small>}</td><td>{manualNRReasons[row.reason]}<small>{row.comment}</small></td><td>{row.pot?NR_POT_LABELS[row.pot]:'Automatique (voir bilan)'}</td><td>{day(row.created.slice(0,10))}<small>{row.actor}</small></td><td>{row.cancellation?<><span className="badge amber">Annulé</span><small>{day(row.cancellation.created.slice(0,10))} · {row.cancellation.reason}</small><small>{row.cancellation.actor}</small></>:<button type="button" className="btn" disabled={!!cancelTarget||loading} onClick={()=>setCancelTarget(row)}>Annuler le mouvement</button>}</td></tr>)}
   </tbody></table></div>:<p>Aucun mouvement manuel enregistré.</p>}
  </details>
 </section></div>
 </details>;
}

