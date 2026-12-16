'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {BarChart3,ChevronRight,Download,RefreshCw} from 'lucide-react';
import {loadAgentCatalog} from '../lib/agent-catalog';
import {isNRWithoutAgency,nrPotLabel,type NRReportRow} from '../lib/csp-nr-report';
import type {AccountedNRRow,NRAllocationScope} from '../lib/nr-allocation';
import NRBudgetPanel from './nr-budget';
type Report={year:number;rows:AccountedNRRow[];totalCsp:number;totalManual:number;total:number;toVerify:number;agents:number;totalUlm:number;totalOutside:number;totalToClarify:number;totalRecorded:number;cspUlm:number;manualUlm:number};
const fmt=(v:number)=>new Intl.NumberFormat('fr-FR').format(v);
const dated=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s.slice(8)+'/'+s.slice(5,7)+'/'+s.slice(0,4):s;
const minimumReasonLength=12;
const isMandate=(r:NRReportRow)=>r.pot==='parcours_mandates';
const sumNR=(r:NRReportRow[])=>r.reduce((sum,e)=>sum+(e.nr??0),0);
function csv(rows:NRReportRow[],year:number,mandates=false){
 const values=[['Identifiant','Agent','Agence au moment du mouvement','Date d’effet','Motif','GF avant','GF après','NR avant','NR après','NR attribués','Pot de NR','Justificatif du pot','Provenance','Date de CSP','Document','Contrôle'],
 ...rows.map(r=>[r.agentId,r.name,r.agency,r.effective,r.motif,r.beforeGF??'',r.afterGF??'',r.beforeNR??'',r.afterNR??'',r.nr??'',nrPotLabel(r),r.potEvidence??'',r.source==='manual'?'Administratif':'CSP',r.meetingDate,r.supportingDocument?r.document+' / Pièce associée : '+r.supportingDocument:r.document,r.justification])];
 const contents='\ufeff'+values.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob([contents],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='bilan-nr-ulm-'+year+(mandates?'-parcours-mandates':'')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function CspNRAttributedReport({onChanged,externalRevision=0}:{onChanged:()=>void;externalRevision?:number}){
 const [year,setYear]=useState(new Date().getFullYear());
 const [report,setReport]=useState<Report|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [revision,setRevision]=useState(0);
 const [hasOpened,setHasOpened]=useState(false);
 const [agency,setAgency]=useState('');
 const [kind,setKind]=useState('');
 const [showDetail,setShowDetail]=useState(false);
 const [page,setPage]=useState(0);
 const [detailFilter,setDetailFilter]=useState<'all'|'manual'|'ordinary'|'csp_ordinary'|'mandates'|'unchecked'|'unresolved'|'outside'>('all');
 const [editing,setEditing]=useState<AccountedNRRow|null>(null);
 const [scope,setScope]=useState<NRAllocationScope>('to_clarify');
 const [draftAgency,setDraftAgency]=useState('');
 const [relatedAgency,setRelatedAgency]=useState('');
 const [catalogAgencies,setCatalogAgencies]=useState<string[]|null>(null);
 const [reason,setReason]=useState('');
 const [saving,setSaving]=useState(false);
 const [saveError,setSaveError]=useState('');
 const editorOpen=editing!==null;
 const reasonLength=reason.trim().length;
 const attributingAgencyMissing=scope==='ulm'&&isNRWithoutAgency({agency:draftAgency,nr:1});
 const detailRef=useRef<HTMLDivElement>(null);
 const [detailRequest,setDetailRequest]=useState(0);
 const openDetail=(filter:'manual'|'ordinary'|'csp_ordinary'|'mandates'|'unchecked'|'unresolved'|'outside')=>{setDetailFilter(filter);setShowDetail(true);setPage(0);setDetailRequest(v=>v+1);};
 const edit=(r:AccountedNRRow)=>{setEditing(r);setScope(r.allocationScope);setDraftAgency(r.accountingAgency||(!isNRWithoutAgency(r)?r.agency:''));setRelatedAgency(r.relatedAgency||(!isNRWithoutAgency(r)?r.agency:''));setReason(r.allocationReason||'');setSaveError('');};
 const save=async()=>{if(!editing||saving||attributingAgencyMissing||reasonLength<minimumReasonLength)return;setSaving(true);setSaveError('');try{const res=await fetch('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'set-nr-allocation',rowId:editing.id,agentId:editing.agentId,year,scope,agency:draftAgency,relatedAgency,reason})});const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true)throw Error(body?.error||'Classement non enregistré (HTTP '+res.status+').');setEditing(null);setRevision(v=>v+1);onChanged();}catch(e){setSaveError((e as Error).message);}finally{setSaving(false);}};
 useEffect(()=>{
  if(!editorOpen||catalogAgencies!==null)return;
  let active=true;
  loadAgentCatalog().then(data=>{
   if(active&&Array.isArray(data.agencies))setCatalogAgencies(data.agencies.filter((value:unknown):value is string=>typeof value==='string'));
  }).catch(()=>{/* Les agences du bilan restent proposées si le catalogue est indisponible. */});
  return ()=>{active=false;};
 },[editorOpen,catalogAgencies]);
 useEffect(()=>{if(detailRequest){detailRef.current?.scrollIntoView({behavior:'smooth',block:'start'});detailRef.current?.focus({preventScroll:true});}},[detailRequest]);
 useEffect(()=>setPage(0),[report]);
 const [showAllCsp,setShowAllCsp]=useState(false);
 useEffect(()=>setShowAllCsp(false),[year,agency,kind]);
 useEffect(()=>{
  // Avoid reading Supabase until the administrator first opens this report.
  if(!hasOpened)return;
  const controller=new AbortController();setBusy(true);setError('');setReport(null);
  fetch('/api/csp?nrReport=1&year='+year,{cache:'no-store',signal:controller.signal})
   .then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error||'Bilan indisponible.');return b as Report;})
   .then(b=>{if(!controller.signal.aborted)setReport(b);})
   .catch(e=>{if(!controller.signal.aborted)setError((e as Error).message);})
   .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return ()=>controller.abort();
 },[hasOpened,year,revision,externalRevision]);
 const agencies=useMemo(()=>[...new Set(report?.rows.filter(r=>r.allocationScope==='ulm').map(r=>r.accountingAgency).filter(Boolean)||[])].sort((a,b)=>a.localeCompare(b,'fr')),[report]);
 const allocationAgencies=useMemo(()=>{
  const known=[...(catalogAgencies||[]),...(report?.rows.flatMap(r=>[r.agency,r.accountingAgency,r.relatedAgency])||[])];
  return [...new Set(known.map(value=>value.trim()).filter(value=>!isNRWithoutAgency({agency:value,nr:1})))].sort((a,b)=>a.localeCompare(b,'fr'));
 },[catalogAgencies,report]);
 const agencyOptions=(selected:string)=>(
  <>{selected&&!allocationAgencies.includes(selected)&&<option value={selected}>{selected}</option>}
   {allocationAgencies.map(value=><option key={value} value={value}>{value}</option>)}</>
 );
 const rows=useMemo(()=>report?.rows.filter(r=>(!agency||r.allocationScope==='ulm'&&r.accountingAgency===agency)&&(!kind||r.kind===kind))||[],[report,agency,kind]);
 const detailRows=(detailFilter==='unresolved'||detailFilter==='outside'?(report?.rows||[]):rows).filter(r=>detailFilter==='mandates'?isMandate(r)&&r.nr!==null&&r.allocationScope==='ulm':detailFilter==='ordinary'?!isMandate(r)&&r.nr!==null&&r.allocationScope==='ulm':detailFilter==='csp_ordinary'?r.source==='csp'&&!isMandate(r)&&r.nr!==null&&r.allocationScope==='ulm':detailFilter==='manual'?r.source==='manual'&&!isMandate(r)&&r.nr!==null&&r.allocationScope==='ulm':detailFilter==='unchecked'?r.nr===null:detailFilter==='unresolved'?r.allocationScope==='to_clarify'&&r.nr!==null:detailFilter==='outside'?r.allocationScope==='outside_ulm':true);
 const valid=rows.filter(r=>r.nr!==null&&r.allocationScope==='ulm');
 const csp=sumNR(valid.filter(r=>r.source==='csp'&&!isMandate(r)));
 const manual=sumNR(valid.filter(r=>r.source==='manual'&&!isMandate(r)));
 const mandates=sumNR(valid.filter(isMandate));
 const total=csp+manual+mandates;
 const agents=new Set(valid.map(r=>r.agentId||r.name)).size;
 const unchecked=rows.filter(r=>r.nr===null).length;
 const unresolved=(report?.rows||[]).filter(r=>r.allocationScope==='to_clarify'&&r.nr!==null);
 const external=(report?.rows||[]).filter(r=>r.allocationScope==='outside_ulm');
 const unresolvedNR=unresolved.reduce((sum,r)=>sum+r.nr!,0);
 const externalNR=external.reduce((sum,r)=>sum+r.nr!,0);
 const agenciesTable=agencies.filter(name=>!isNRWithoutAgency({agency:name,nr:1})).map(name=>{const r=rows.filter(e=>e.accountingAgency===name&&e.allocationScope==='ulm');const certain=r.filter(e=>e.nr!==null);return {name,total:sumNR(certain),mandates:sumNR(certain.filter(isMandate)),agents:new Set(certain.map(e=>e.agentId||e.name)).size,unchecked:r.filter(e=>e.nr===null).length};});
 const documents=Object.values(valid.filter(r=>r.source==='csp').reduce<Record<string,{id:string;name:string;date:string;total:number;mandates:number;agents:Set<string>}>>((acc,r)=>{
  const item=acc[r.documentId]||{id:r.documentId,name:r.document,date:r.meetingDate,total:0,mandates:0,agents:new Set<string>()};
  item.total+=r.nr!;if(isMandate(r))item.mandates+=r.nr!;item.agents.add(r.agentId||r.name);acc[r.documentId]=item;return acc;
 },{})).sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'fr'));
 const years=Array.from({length:Math.max(1,new Date().getFullYear()-2023)},(_,i)=>new Date().getFullYear()-i);
 return <details className="document-folder" aria-label="NR attribués" onToggle={event=>{if(event.currentTarget.open)setHasOpened(true);}}>
  <summary><ChevronRight size={16} className="folder-chevron"/><BarChart3 size={20}/><strong>NR attribués</strong><span className="badge">Afficher le bilan</span></summary>
  <div className="document-folder-content">
  <p>Attributions validées du 1er janvier au 31 décembre, classées par date d’effet. Ce bilan est indépendant des règles de validation des CSP.</p>
  <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,margin:'14px 0'}}>
   <label>Année<select value={year} onChange={e=>{setYear(Number(e.target.value));setAgency('');setKind('');setPage(0);}}>{years.map(y=><option value={y} key={y}>{y}</option>)}</select></label>
   <label>Agence<select value={agency} onChange={e=>{setAgency(e.target.value);setPage(0);}}><option value="">Toute l’ULM</option>{agencies.map(a=><option value={a} key={a}>{a}</option>)}</select></label>
   <label>Motif<select value={kind} onChange={e=>{setKind(e.target.value);setPage(0);}}><option value="">Tous</option><option value="avancement">Avancement au choix</option><option value="reclassement">Reclassement</option><option value="nomination">Nomination</option><option value="mesure">Mesure salariale</option><option value="posthume">Avancement à titre posthume</option></select></label>
   <button className="btn" disabled={busy} onClick={()=>{setRevision(v=>v+1);onChanged();}}><RefreshCw size={15}/>Actualiser</button>
   <button className="btn" disabled={!report||!rows.length} onClick={()=>csv(rows,year)}><Download size={15}/>Exporter CSV</button>
  </div>
  {busy&&<p>Calcul du bilan…</p>}
  {error&&<p role="alert" className="notice">{error}</p>}
  {report&&!busy&&<>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(135px,1fr))',gap:12,margin:'18px 0'}}>
    {([['NR hors accord Parcours mandatés',csp+manual],['NR accord Parcours mandatés',mandates],['Total NR distribués par ULM',total],['NR CSP hors parcours mandatés',csp],['NR administratifs hors parcours mandatés',manual],['NR attribués hors ULM',externalNR],['NR à affectation à clarifier',unresolvedNR],['Agents bénéficiaires ULM',agents],['NR dont le gain est à vérifier',unchecked]] as const).map(([label,value])=>{const filter=label==='NR accord Parcours mandatés'?'mandates':label==='NR hors accord Parcours mandatés'?'ordinary':label==='NR CSP hors parcours mandatés'?'csp_ordinary':label==='NR administratifs hors parcours mandatés'?'manual':label==='NR dont le gain est à vérifier'?'unchecked':label==='NR à affectation à clarifier'?'unresolved':label==='NR attribués hors ULM'?'outside':null;const content=<><small>{label}</small><div style={{fontWeight:700,fontSize:24,marginTop:4}}>{fmt(value)}</div>{filter&&<small>Voir les situations</small>}</>;return filter?<button key={label} type="button" aria-controls="nr-report-details" aria-expanded={showDetail&&detailFilter===filter} onClick={()=>openDetail(filter)} style={{border:filter==='mandates'?'2px solid #668875':'1px solid #668875',borderRadius:12,padding:12,textAlign:'left',background:showDetail&&detailFilter===filter?'rgba(102,136,117,.18)':'transparent',color:'inherit',font:'inherit',cursor:'pointer'}}>{content}</button>:<div key={label} style={{border:'1px solid #dce3dd',borderRadius:12,padding:12}}>{content}</div>;})}
   </div>
   <p>Les NR de l’accord Parcours mandatés constituent un pot distinct, inclus une seule fois dans le total ULM.</p>
   {(unresolvedNR>0||externalNR>0)&&<p className="notice">{fmt(report.totalRecorded)} NR dans les parcours : {fmt(report.totalUlm)} distribués par l’ULM, {fmt(externalNR)} attribués hors ULM et {fmt(unresolvedNR)} à affectation à clarifier. Les deux dernières catégories ne sont pas imputées aux agences ULM.</p>}
    {unchecked>0&&<p className="notice">{fmt(unchecked)} décision(s) dont le gain de NR n’est pas établi avec certitude ne sont pas ajoutées au total. Elles sont consultables dans le détail.</p>}
   {!agency&&<div className="table-scroll"><table><thead><tr><th>Agence</th><th>NR hors accord</th><th>NR Parcours mandatés</th><th>Total NR</th><th>Agents</th><th>À vérifier</th></tr></thead><tbody>{agenciesTable.map(r=><tr key={r.name}><td>{r.name}</td><td>{fmt(r.total-r.mandates)}</td><td>{fmt(r.mandates)}</td><td>{fmt(r.total)}</td><td>{fmt(r.agents)}</td><td>{r.unchecked||'—'}</td></tr>)}<tr><th>Ensemble ULM</th><th>{fmt(total-mandates)}</th><th>{fmt(mandates)}</th><th>{fmt(total)}</th><th>{fmt(agents)}</th><th>{unchecked||'—'}</th></tr></tbody></table></div>}
   <h3 style={{marginTop:20}}>Répartition par CSP</h3>
   <div className="table-scroll"><table><thead><tr><th>Date de séance</th><th>Document</th><th>NR hors accord</th><th>NR Parcours mandatés</th><th>Total NR</th><th>Agents</th></tr></thead><tbody>{(showAllCsp?documents:documents.slice(0,3)).map(r=><tr key={r.id}><td>{dated(r.date)}</td><td>{r.name}</td><td>{fmt(r.total-r.mandates)}</td><td>{fmt(r.mandates)}</td><td>{fmt(r.total)}</td><td>{fmt(r.agents.size)}</td></tr>)}{!documents.length&&<tr><td colSpan={6}>Aucune attribution validée pour la sélection.</td></tr>}</tbody></table></div>
   {documents.length>3&&<div style={{marginTop:8}}><button className="btn" aria-expanded={showAllCsp} onClick={()=>setShowAllCsp(v=>!v)}>{showAllCsp?'Réduire la liste des CSP':'Afficher toutes les CSP ('+fmt(documents.length)+')'}</button></div>}
   <div style={{marginTop:14}}><button className="btn" aria-controls="nr-report-details" aria-expanded={showDetail} onClick={()=>{setShowDetail(v=>!v);setDetailFilter('all');setPage(0);}}>{showDetail?'Masquer les décisions':'Afficher toutes les décisions ('+fmt(rows.length)+')'}</button></div>
   {showDetail&&<div id="nr-report-details" ref={detailRef} tabIndex={-1} style={{marginTop:12,scrollMarginTop:20}}>
    <h3>{detailFilter==='mandates'?'NR accord Parcours mandatés':detailFilter==='ordinary'?'NR hors accord Parcours mandatés':detailFilter==='csp_ordinary'?'NR CSP hors accord Parcours mandatés':detailFilter==='manual'?'NR administratifs hors accord Parcours mandatés':detailFilter==='unchecked'?'Situations à vérifier':detailFilter==='unresolved'?'NR à affectation à clarifier':detailFilter==='outside'?'NR attribués hors ULM':'Toutes les décisions'} — {fmt(detailRows.length)} situation(s)</h3>
    <p>{detailFilter==='mandates'?'Attributions validées rattachées à l’accord par le motif, les observations ou le titre du bordereau.':detailFilter==='ordinary'?'Toutes les autres attributions validées par l’ULM.':detailFilter==='csp_ordinary'?'Autres attributions validées en CSP.':detailFilter==='manual'?'Attributions administratives hors accord Parcours mandatés.':detailFilter==='unchecked'?'Le gain de NR de ces décisions ne peut pas être établi avec certitude : elles sont exclues des totaux.':detailFilter==='unresolved'?'Ces NR figurent dans les parcours, mais leur organisme attributaire doit être confirmé. Ils ne sont pas imputés à l’ULM avant classement.':detailFilter==='outside'?'NR attribués par une autre unité : ils restent dans les historiques individuels, sans créditer le bilan ULM.':'Détail des décisions pour les filtres sélectionnés.'}</p>
    {detailFilter==='mandates'&&<button className="btn" disabled={!detailRows.length} onClick={()=>csv(detailRows,year,true)}><Download size={15}/>Exporter ce pot</button>}
    {detailFilter!=='all'&&<button className="btn" onClick={()=>{setDetailFilter('all');setPage(0);}}>Voir toutes les décisions</button>}
    <div className="table-scroll"><table><thead><tr><th>Agent / identifiant</th><th>Date d’effet</th><th>Agence</th><th>Motif / provenance</th><th>GF avant / après</th><th>NR avant / après</th><th>NR attribués</th><th>Explication / contrôle</th><th>Document de référence</th><th>Date de séance / saisie</th><th>Affectation comptable</th></tr></thead><tbody>{detailRows.slice(page*50,(page+1)*50).map(r=><tr key={r.id}><td>{r.name}<br/><small>{r.agentId||'Identifiant non renseigné'}</small></td><td>{dated(r.effective)}</td><td>{r.agency}</td><td>{r.motif}<br/><strong>{nrPotLabel(r)}</strong>{r.potEvidence&&<><br/><small>{r.potEvidence}</small></>}<br/><small>{r.source==='manual'?'Administratif hors CSP':'CSP'}</small></td><td>{r.beforeGF??'—'} / {r.afterGF??'—'}</td><td>{r.beforeNR??'—'} / {r.afterNR??'—'}</td><td>{r.nr===null?'À vérifier':fmt(r.nr)}</td><td>{r.allocationScope==='outside_ulm'?'NR attribué hors ULM : non imputé à la comptabilité des agences ULM.':r.allocationScope==='to_clarify'?'Origine de l’attribution à clarifier : pas d’imputation ULM tant que la situation n’est pas classée.':r.nr===null?(r.beforeNR!==null&&r.afterNR!==null?'NR après inférieur au NR avant : gain à vérifier.':'NR avant ou après manquant ou invalide et gain non établi.') :r.justification==='nombre de NR déclaré'?'Nombre de NR déclaré dans la décision.':'Écart entre les indices NR avant et après, divisé par 5.'}</td><td>{r.document||'Document non renseigné'}{r.supportingDocument&&<><br/><small>Pièce associée : {r.supportingDocument} (décision comptée une seule fois)</small></>}</td><td>{r.meetingDate?dated(r.meetingDate):'—'}</td><td><strong>{r.allocationScope==='outside_ulm'?'Hors ULM':r.allocationScope==='to_clarify'?'À clarifier':'ULM'}</strong>{r.relatedAgency&&<><br/><small>Rattachement : {r.relatedAgency}</small></>}{r.allocationReason&&<><br/><small>{r.allocationReason}</small></>}{r.nr!==null&&r.nr>0&&<><br/><button type="button" className="btn" onClick={()=>edit(r)}>Classer / modifier</button></>}</td></tr>)}{!detailRows.length&&<tr><td colSpan={11}>Aucune situation pour les filtres sélectionnés.</td></tr>}</tbody></table></div>
    {editing&&<form className="notice nr-allocation-editor" onSubmit={event=>{event.preventDefault();void save();}}>
     <h4>Classement comptable — {editing.name}</h4>
     <p>{dated(editing.effective)} · {editing.motif} · {editing.nr} NR · {editing.document}</p>
     <div className="nr-allocation-fields">
      <label>Origine du NR<select value={scope} onChange={e=>setScope(e.target.value as NRAllocationScope)}><option value="to_clarify">À clarifier</option><option value="ulm">Attribué par ULM</option><option value="outside_ulm">Attribué hors ULM</option></select></label>
      {scope==='ulm'&&<label>Agence ULM attributaire<select required value={draftAgency} onChange={e=>setDraftAgency(e.target.value)}><option value="">Choisir une agence</option>{agencyOptions(draftAgency)}</select></label>}
      <label>Agence de rattachement (facultative)<select value={relatedAgency} onChange={e=>setRelatedAgency(e.target.value)}><option value="">Non renseignée</option>{agencyOptions(relatedAgency)}</select></label>
     </div>
     <label>Justification du classement<textarea rows={4} required value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} placeholder="Préciser l’origine de l’attribution et la source qui la confirme" aria-describedby="nr-allocation-reason-help"/></label>
     <p id="nr-allocation-reason-help">Minimum {minimumReasonLength} caractères. {reasonLength} caractère{reasonLength>1?'s':''} saisi{reasonLength>1?'s':''}.</p>
     {attributingAgencyMissing&&<p>Sélectionner l’agence attributaire pour enregistrer le classement.</p>}
     <p style={{fontSize:13}}>Cette action modifie uniquement le bilan de répartition des NR, jamais le GF/NR, l’historique ou les CSP validées. « À clarifier » conserve le dossier en attente d’attribution fiable.</p>
     {saveError&&<p role="alert">{saveError}</p>}
     <div className="nr-allocation-actions"><button type="submit" className="btn primary" disabled={saving||reasonLength<minimumReasonLength||attributingAgencyMissing}>{saving?'Enregistrement…':'Enregistrer le classement'}</button><button type="button" className="btn" disabled={saving} onClick={()=>setEditing(null)}>Annuler</button></div>
    </form>}
    <div style={{display:'flex',gap:10,alignItems:'center',marginTop:10}}><button className="btn" disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}>Précédent</button><span>Page {page+1} / {Math.max(1,Math.ceil(detailRows.length/50))}</span><button className="btn" disabled={(page+1)*50>=detailRows.length} onClick={()=>setPage(p=>p+1)}>Suivant</button></div>
   </div>}
   <p className="filter-note" style={{marginTop:12}}>Une décision déjà reconnue par un autre ODJ/RD n’est comptée qu’une fois. Nominations à NR constant, candidatures non retenues et mouvements non approuvés sont exclus. Les corrections manuelles sont présentées séparément.</p>
  </>}
  </div>
 </details>;
}


/** Two independent panels, with lazy loading of both reports. */
export default function CspNRReport({revision=0}:{revision?:number}={}){
 const [reportRevision,setReportRevision]=useState(0);
 return <details className="document-folder" aria-label="Bilan de NR">
  <summary><ChevronRight size={16} className="folder-chevron"/><BarChart3 size={20}/><strong>Bilan de NR</strong><span className="badge">2 sous-rubriques</span></summary>
  <div className="document-folder-content"><CspNRAttributedReport externalRevision={revision} onChanged={()=>setReportRevision(v=>v+1)}/><NRBudgetPanel revision={revision} reportRevision={reportRevision}/></div>
 </details>;
}
