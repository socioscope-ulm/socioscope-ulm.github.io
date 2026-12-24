'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {BarChart3,ChevronRight,Download,RefreshCw} from 'lucide-react';
import {loadAgentCatalog} from '../lib/agent-catalog';
import {isNRWithoutAgency,NR_POT_LABELS,NR_SPECIAL_POTS,type NRPot} from '../lib/csp-nr-report';
import {NR_POTS,emptyNRPots,ulmNRCount,specificNRCount,validNRPotCounts,scopeForPots,type NRPotCounts,type AccountedNRRow,type NRAccountingSummary} from '../lib/nr-allocation';
import NRBudgetPanel from './nr-budget';
import NRAccountingPanel from './nr-accounting';
import {compareNRDisplayRows} from '../lib/nr-report-display';
type Report=NRAccountingSummary&{year:number;totalCsp:number;totalManual:number;total:number;toVerify:number;agents:number;totalAccounting?:number};
type DetailFilter='all'|'specific'|'unchecked'|NRPot;
const fmt=(v:number)=>new Intl.NumberFormat('fr-FR').format(v);
const dated=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s.slice(8)+'/'+s.slice(5,7)+'/'+s.slice(0,4):s;
const searchKey=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
const minimumReasonLength=12;
const shortLabels:Record<NRPot,string>={ordinary:'AI',ega_pro:'Éga pro',posthume:'Posthumes',parcours_mandates:'Détachés syndicaux et sociaux',salary_rebalance:'Rééquilibrage salarial',training:NR_POT_LABELS.training,cedantes:'Unités cédantes',to_clarify:'À clarifier'};
const count=(r:AccountedNRRow,p:DetailFilter)=>p==='all'?(r.nr??0):p==='specific'?specificNRCount(r.potCounts):p==='unchecked'?Number(r.nr===null):r.potCounts[p];
const sumPot=(rows:AccountedNRRow[],p:DetailFilter)=>rows.reduce((s,r)=>s+count(r,p),0);
const label=(p:DetailFilter)=>p==='all'?'Toutes les décisions':p==='specific'?'Mesures spécifiques':p==='unchecked'?'Situations dont le gain est à vérifier':NR_POT_LABELS[p];
function CspNRAttributedReport({onChanged,externalRevision=0}:{onChanged:()=>void;externalRevision?:number}){
 const [year,setYear]=useState(new Date().getFullYear());
 const [report,setReport]=useState<Report|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0),[hasOpened,setHasOpened]=useState(false);
 const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
 const exportExcel=async(rows:AccountedNRRow[],selectedYear:number,filter:DetailFilter='all')=>{if(exporting)return;setExporting(true);setExportError('');try{const {downloadNRWorkbook}=await import('../lib/nr-report-export');downloadNRWorkbook(rows,selectedYear,filter);}catch(e){setExportError('Export Excel impossible : '+(e instanceof Error?e.message:String(e)));}finally{setExporting(false);}};
 const [agency,setAgency]=useState(''),[kind,setKind]=useState(''),[search,setSearch]=useState('');
 const [showDetail,setShowDetail]=useState(false),[page,setPage]=useState(0),[detailFilter,setDetailFilter]=useState<DetailFilter>('all');
 const [editing,setEditing]=useState<AccountedNRRow|null>(null),[draft,setDraft]=useState<NRPotCounts>(emptyNRPots),[mode,setMode]=useState<NRPot|'split'>('ordinary');
 const [draftAgency,setDraftAgency]=useState(''),[relatedAgency,setRelatedAgency]=useState(''),[catalogAgencies,setCatalogAgencies]=useState<string[]|null>(null);
 const [reason,setReason]=useState(''),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState(''),[saveNotice,setSaveNotice]=useState('');
 const [showAllCsp,setShowAllCsp]=useState(false),[detailRequest,setDetailRequest]=useState(0);
 const detailRef=useRef<HTMLDivElement>(null),editorRef=useRef<HTMLFormElement>(null);
 const reasonLength=reason.trim().length;
 const attributingAgencyMissing=draft.ordinary>0&&isNRWithoutAgency({agency:draftAgency,nr:1});
 const validSplit=editing!==null&&validNRPotCounts(draft,editing.nr??0);
 const openDetail=(filter:DetailFilter)=>{setDetailFilter(filter);setShowDetail(true);setSearch('');setPage(0);setDetailRequest(v=>v+1);};
 const edit=(r:AccountedNRRow)=>{setEditing(r);setDraft({...r.potCounts});const positive=NR_POTS.filter(p=>r.potCounts[p]>0);setMode(positive.length===1?positive[0]:'split');setDraftAgency(r.accountingAgency||(!isNRWithoutAgency(r)?r.agency:''));setRelatedAgency(r.relatedAgency||(!isNRWithoutAgency(r)?r.agency:''));setReason(r.allocationReason||'');setSaveError('');setSaveNotice('');};
 const changeMode=(p:NRPot|'split')=>{setMode(p);if(p!=='split'&&editing)setDraft({...emptyNRPots(),[p]:editing.nr??0});};
 const save=async()=>{if(!editing||saving||!validSplit||attributingAgencyMissing||reasonLength<minimumReasonLength)return;setSaving(true);setSaveError('');try{const res=await fetch('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'set-nr-allocation',rowId:editing.id,agentId:editing.agentId,year,scope:scopeForPots(draft),potCounts:draft,expectedNr:editing.nr,agency:draftAgency,relatedAgency,reason})});const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true)throw Error(body?.error||'Classement non enregistré (HTTP '+res.status+').');setSaveNotice('Classement enregistré.');setEditing(null);setRevision(v=>v+1);onChanged();}catch(e){setSaveError((e as Error).message);}finally{setSaving(false);}};
 useEffect(()=>{if(!editing)return;editorRef.current?.scrollIntoView({behavior:'smooth',block:'start'});editorRef.current?.focus({preventScroll:true});},[editing]);
 useEffect(()=>{if(!editing||catalogAgencies!==null)return;let active=true;loadAgentCatalog().then(data=>{if(active&&Array.isArray(data.agencies))setCatalogAgencies(data.agencies.filter((v:unknown):v is string=>typeof v==='string'));}).catch(()=>{});return ()=>{active=false;};},[editing,catalogAgencies]);
 useEffect(()=>{if(detailRequest){detailRef.current?.scrollIntoView({behavior:'smooth',block:'start'});detailRef.current?.focus({preventScroll:true});}},[detailRequest]);
 useEffect(()=>setPage(0),[report,search,kind,agency]);
 useEffect(()=>setShowAllCsp(false),[year,agency,kind]);
 useEffect(()=>{
  if(!hasOpened)return;
  const controller=new AbortController();setBusy(true);setError('');setReport(null);
  fetch('/api/csp?nrReport=1&year='+year,{cache:'no-store',signal:controller.signal}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error||'Bilan indisponible.');if(!b.potTotals||!Object.hasOwn(b.potTotals,'training')||!Object.hasOwn(b,'totalAccounting'))throw Error('Le nouveau bilan n’est pas encore disponible sur le serveur. Réessayer après le déploiement.');return b as Report;}).then(b=>{if(!controller.signal.aborted)setReport(b);}).catch(e=>{if(!controller.signal.aborted)setError((e as Error).message);}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});return ()=>controller.abort();
 },[hasOpened,year,revision,externalRevision]);
 const agencyOf=(r:AccountedNRRow)=>r.accountingAgency||r.relatedAgency||r.agency||'Agence non renseignée';
 const agencies=useMemo(()=>[...new Set(report?.rows.map(agencyOf)||[])].sort((a,b)=>a.localeCompare(b,'fr')),[report]);
 const allocationAgencies=useMemo(()=>[...new Set([...(catalogAgencies||[]),...(report?.rows.flatMap(r=>[r.agency,r.accountingAgency,r.relatedAgency])||[])].map(v=>v.trim()).filter(v=>!isNRWithoutAgency({agency:v,nr:1})))].sort((a,b)=>a.localeCompare(b,'fr')),[catalogAgencies,report]);
 const agencyOptions=(selected:string)=><>{selected&&!allocationAgencies.includes(selected)&&<option value={selected}>{selected}</option>}{allocationAgencies.map(v=><option key={v} value={v}>{v}</option>)}</>;
 const rows=useMemo(()=>report?.rows.filter(r=>(!agency||agencyOf(r)===agency)&&(!kind||r.kind===kind)).sort(compareNRDisplayRows)||[],[report,agency,kind]);
 const detailRows=rows.filter(r=>(detailFilter==='all'||count(r,detailFilter)>0)&&(!search||searchKey(r.name+' '+r.agentId).includes(searchKey(search))));
 const ai=sumPot(rows,'ordinary'),specific=sumPot(rows,'specific'),external=sumPot(rows,'cedantes'),unresolved=sumPot(rows,'to_clarify'),unchecked=sumPot(rows,'unchecked');
 const total=ai+specific,accountingTotal=rows.filter(r=>r.source==='accounting').reduce((n,r)=>n+(r.nr??0),0),agents=new Set(rows.filter(r=>r.source!=='accounting'&&ulmNRCount(r.potCounts)>0).map(r=>r.agentId||r.name)).size;
 const agenciesTable=agencies.map(name=>({name,rows:rows.filter(r=>agencyOf(r)===name)})).filter(r=>r.rows.length);
 const documents=Object.values(rows.filter(r=>r.nr!==null).reduce<Record<string,{id:string;name:string;date:string;rows:AccountedNRRow[]}>>((acc,r)=>{const item=acc[r.documentId]||{id:r.documentId,name:r.document,date:r.meetingDate,rows:[]};item.rows.push(r);acc[r.documentId]=item;return acc;},{})).sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'fr'));
 const years=Array.from({length:Math.max(1,new Date().getFullYear()-2023)},(_,i)=>new Date().getFullYear()-i);
 const summaryButton=(title:string,value:number,p:DetailFilter,large=false)=><button key={p} type="button" className={`nr-pot-card${large?' nr-pot-main':''}`} aria-controls="nr-report-details" aria-expanded={showDetail&&detailFilter===p} onClick={()=>openDetail(p)}><span>{title}</span><strong>{fmt(value)}</strong><small>Voir les situations</small></button>;
 const tableCells=(r:AccountedNRRow[]) => <>{[sumPot(r,'ordinary'),sumPot(r,'specific'),sumPot(r,'cedantes'),sumPot(r,'to_clarify'),sumPot(r,'all')].map((n,i)=><td key={i}>{fmt(n)}</td>)}</>;
 return <details className="document-folder" aria-label="NR attribués" onToggle={event=>{if(event.currentTarget.open)setHasOpened(true);}}>
  <summary><ChevronRight size={16} className="folder-chevron"/><BarChart3 size={20}/><strong>NR attribués</strong><span className="badge">Afficher le bilan</span></summary>
  <div className="document-folder-content">
   <p>Attributions validées et restitutions comptables, classées par année. Chaque NR est affecté à un seul contingent. Le classement manuel et les restitutions ne modifient pas les décisions CSP ni les fiches agents.</p>
   <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,margin:'14px 0'}}>
    <label>Année<select disabled={saving} value={year} onChange={e=>{setYear(Number(e.target.value));setAgency('');setKind('');setEditing(null);setSaveNotice('');}}>{years.map(y=><option value={y} key={y}>{y}</option>)}</select></label>
    <label>Agence<select value={agency} onChange={e=>setAgency(e.target.value)}><option value="">Toute l’ULM</option>{agencies.map(a=><option value={a} key={a}>{a}</option>)}</select></label>
    <label>Motif<select value={kind} onChange={e=>setKind(e.target.value)}><option value="">Tous</option><option value="avancement">Avancement au choix</option><option value="reclassement">Reclassement</option><option value="nomination">Nomination</option><option value="mutation">Mutation d’office</option><option value="mesure">Mesure salariale</option><option value="posthume">Avancement à titre posthume</option><option value="nr-accounting">Restitution comptable</option></select></label>
    <button className="btn" disabled={busy||saving} onClick={()=>{setEditing(null);setRevision(v=>v+1);onChanged();}}><RefreshCw size={15}/>Actualiser</button>
    <button className="btn" disabled={exporting||!report||!rows.length} onClick={()=>void exportExcel(rows,year)}><Download size={15}/>{exporting?'Export en cours…':'Exporter Excel'}</button>
   </div>
   {exportError&&<p role="alert" className="notice">{exportError}</p>}{busy&&<p>Calcul du bilan…</p>}{error&&<p role="alert" className="notice">{error}</p>}{saveNotice&&<p role="status" className="notice">{saveNotice}</p>}
   {report&&!busy&&<>
    <div className="nr-pots-grid">
     <div className="nr-pot-group">{summaryButton('Pot AI',ai,'ordinary',true)}{accountingTotal>0&&<p className="filter-note">Dont {fmt(accountingTotal)} NR restitués (sans avancement)</p>}{year===2026&&!agency&&!kind&&<p className="filter-note">Référence Direction : <strong>1 076</strong> · Écart : <strong>{ai>=1076?'+':''}{fmt(ai-1076)}</strong></p>}</div>
     <div className="nr-pot-group nr-specific-group">{summaryButton('Pot mesures spécifiques',specific,'specific',true)}<div className="nr-specific-grid">{NR_SPECIAL_POTS.map(p=>summaryButton(shortLabels[p],sumPot(rows,p),p))}</div></div>
     <div className="nr-pot-group">{summaryButton('Pot unités cédantes',external,'cedantes',true)}<p className="filter-note">Hors enveloppe ULM</p></div>
    </div>
    <div className="nr-pots-grid nr-pot-controls">{summaryButton('NR à affectation à clarifier',unresolved,'to_clarify')}{summaryButton('Gains à vérifier',unchecked,'unchecked')}<div className="nr-pot-card"><span>Total NR ULM (AI + spécifiques)</span><strong>{fmt(total)}</strong><small>{fmt(agents)} agents bénéficiaires</small></div><div className="nr-pot-card"><span>Total NR collectés</span><strong>{fmt(sumPot(rows,'all'))}</strong><small>Tous contingents + à clarifier</small></div></div>
    <NRAccountingPanel key={year} year={year} entries={report.rows.flatMap(r=>r.accountingEntry?[r.accountingEntry]:[])} reportAgencies={agencies} onChanged={()=>{setRevision(v=>v+1);onChanged();}}/>
     <p className="filter-note">Les accords Parcours mandatés et Moyens bénévoles sont inclus dans le contingent des détachés syndicaux et sociaux. Le suivi des enveloppes par agence ne décompte que les AI.</p>
    {!agency&&<div className="table-scroll"><table><thead><tr><th>Agence</th><th>AI</th><th>Spécifiques</th><th>Unités cédantes</th><th>À clarifier</th><th>Total collecté</th></tr></thead><tbody>{agenciesTable.map(r=><tr key={r.name}><td>{r.name}</td>{tableCells(r.rows)}</tr>)}<tr><th>Ensemble ULM</th>{tableCells(rows)}</tr></tbody></table></div>}
    <h3 style={{marginTop:20}}>Répartition par CSP / saisie / restitution</h3>
    <div className="table-scroll"><table><thead><tr><th>Date de séance</th><th>Document</th><th>AI</th><th>Spécifiques</th><th>Unités cédantes</th><th>À clarifier</th><th>Total collecté</th></tr></thead><tbody>{(showAllCsp?documents:documents.slice(0,3)).map(r=><tr key={r.id}><td>{dated(r.date)}</td><td>{r.name}</td>{tableCells(r.rows)}</tr>)}{!documents.length&&<tr><td colSpan={7}>Aucune attribution validée pour la sélection.</td></tr>}</tbody></table></div>
    {documents.length>3&&<button className="btn" onClick={()=>setShowAllCsp(v=>!v)}>{showAllCsp?'Réduire':'Afficher toutes les CSP ('+documents.length+')'}</button>}
    <button type="button" className="btn" onClick={()=>{if(showDetail){setShowDetail(false);setEditing(null);}else openDetail('all');}}>{showDetail?'Masquer le détail':'Afficher toutes les décisions et classer ('+rows.length+')'}</button>
    {showDetail&&<div id="nr-report-details" ref={detailRef} tabIndex={-1} style={{outline:'none',marginTop:20}}>
     <h3>{label(detailFilter)} — {fmt(detailRows.length)} situation(s)</h3>
     <div style={{display:'flex',flexWrap:'wrap',gap:10,alignItems:'end'}}><label>Contingent<select value={detailFilter} onChange={e=>{setDetailFilter(e.target.value as DetailFilter);setPage(0);}}><option value="all">Toutes les décisions</option><option value="specific">Toutes les mesures spécifiques</option>{NR_POTS.map(p=><option key={p} value={p}>{NR_POT_LABELS[p]}</option>)}<option value="unchecked">Gains à vérifier</option></select></label><label>Rechercher un agent<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nom, prénom ou NNI"/></label><button className="btn" disabled={exporting||!detailRows.length} onClick={()=>void exportExcel(detailRows,year,detailFilter)}><Download size={15}/>Exporter la sélection (Excel)</button></div>
     {editing&&<form ref={editorRef} tabIndex={-1} className="notice nr-allocation-editor" onSubmit={event=>{event.preventDefault();void save();}}>
      <h4>Classement comptable — {editing.name}</h4><p>{dated(editing.effective)} · {editing.motif} · {editing.nr} NR · {editing.document}</p>
      <p>Proposition automatique : {NR_POTS.filter(p=>editing.automaticPotCounts[p]>0).map(p=>`${editing.automaticPotCounts[p]} ${shortLabels[p]}`).join(' + ')}{editing.potEvidence?' · '+editing.potEvidence:''}</p>
      <label>Affecter les NR<select value={mode} disabled={saving} onChange={e=>changeMode(e.target.value as NRPot|'split')}>{NR_POTS.map(p=><option value={p} key={p}>{NR_POT_LABELS[p]}</option>)}<option value="split">Répartir entre plusieurs pots</option></select></label>
      {mode==='split'&&<div className="nr-allocation-fields">{NR_POTS.map(p=><label key={p}>{shortLabels[p]}<input aria-label={shortLabels[p]} type="number" min="0" max={editing.nr??0} step="1" value={draft[p]} disabled={saving} onChange={e=>setDraft(v=>({...v,[p]:e.target.value===''?0:Number(e.target.value)}))}/></label>)}</div>}
      <p role="status"><strong>{fmt(NR_POTS.reduce((v,p)=>v+draft[p],0))} / {editing.nr} NR répartis</strong>{!validSplit?' — la somme doit être égale au total.':''}</p>
      <div className="nr-allocation-fields">{ulmNRCount(draft)>0&&<label>Agence ULM attributaire{draft.ordinary>0?'':' (facultative)'}<select required={draft.ordinary>0} value={draftAgency} disabled={saving} onChange={e=>setDraftAgency(e.target.value)}><option value="">Non renseignée</option>{agencyOptions(draftAgency)}</select></label>}<label>Agence de rattachement (facultative)<select value={relatedAgency} disabled={saving} onChange={e=>setRelatedAgency(e.target.value)}><option value="">Non renseignée</option>{agencyOptions(relatedAgency)}</select></label></div>
      <label>Justification du classement<textarea rows={4} required value={reason} disabled={saving} onChange={e=>setReason(e.target.value)} maxLength={500} placeholder="Préciser le contingent et la source qui le confirme"/></label>
      <p>Minimum {minimumReasonLength} caractères. {reasonLength} saisi(s).{attributingAgencyMissing?' Sélectionner l’agence attributaire AI.':''}</p>{saveError&&<p role="alert">{saveError}</p>}
      <div className="nr-allocation-actions"><button type="submit" className="btn primary" disabled={saving||!validSplit||reasonLength<minimumReasonLength||attributingAgencyMissing}>{saving?'Enregistrement…':'Enregistrer le classement'}</button><button type="button" className="btn" disabled={saving} onClick={()=>setEditing(null)}>Annuler</button></div>
     </form>}
     <div className="table-scroll"><table><thead><tr><th>Agent / identifiant</th><th>Date d’effet</th><th>Agence</th><th>Motif / provenance</th><th>GF avant / après</th><th>NR avant / après</th><th>NR collectés</th><th>Contingent(s)</th><th>Document de référence</th><th>Date de séance</th><th>Classement</th></tr></thead><tbody>{detailRows.slice(page*50,(page+1)*50).map(r=><tr key={r.id}><td>{r.name}<br/><small>{r.agentId||'Identifiant non renseigné'}</small></td><td>{dated(r.effective)}</td><td>{r.agency}{r.accountingAgency&&r.accountingAgency!==r.agency&&<small>Imputation : {r.accountingAgency}</small>}</td><td>{r.motif}<br/><small>{r.source==='accounting'?'Comptable hors CSP · sans avancement':r.source==='manual'?'Administratif hors CSP':'CSP'}</small></td><td>{r.beforeGF??'—'} / {r.afterGF??'—'}</td><td>{r.beforeNR??'—'} / {r.afterNR??'—'}</td><td>{r.nr===null?'À vérifier':fmt(r.nr)}{detailFilter!=='all'&&detailFilter!=='unchecked'&&count(r,detailFilter)!==r.nr&&<small>Dans ce pot : {count(r,detailFilter)}</small>}</td><td>{NR_POTS.filter(p=>r.potCounts[p]>0).map(p=><div key={p}><strong>{r.potCounts[p]} · {shortLabels[p]}</strong></div>)}{r.potEvidence&&<small>{r.potEvidence}</small>}{r.allocationNeedsReview&&<small>Répartition à revoir : le mouvement ou le nombre de NR a changé.</small>}</td><td>{r.document||'Document non renseigné'}{r.supportingDocument&&<><br/><small>Pièce associée : {r.supportingDocument} (comptée une seule fois)</small></>}</td><td>{dated(r.meetingDate)}</td><td>{r.allocationConfirmed?<strong>Manuel</strong>:<small>Automatique</small>}{r.allocationReason&&<><br/><small>{r.allocationReason}</small></>}{r.source!=='accounting'&&r.nr!==null&&r.nr>0&&<><br/><button disabled={saving} type="button" className="btn" onClick={()=>edit(r)}>Classer / modifier</button></>}</td></tr>)}{!detailRows.length&&<tr><td colSpan={11}>Aucune situation pour les filtres sélectionnés.</td></tr>}</tbody></table></div>
     <div style={{display:'flex',gap:10,alignItems:'center',marginTop:10}}><button className="btn" disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}>Précédent</button><span>Page {page+1} / {Math.max(1,Math.ceil(detailRows.length/50))}</span><button className="btn" disabled={(page+1)*50>=detailRows.length} onClick={()=>setPage(p=>p+1)}>Suivant</button></div>
    </div>}
    <p className="filter-note" style={{marginTop:12}}>Les décisions ODJ/RD rapprochées ne sont comptées qu’une fois. Les gains indéterminés restent à vérifier, hors des totaux. Les décisions non validées et les NR constants sont exclus. Les restitutions comptables ne constituent pas des gains de NR individuels.</p>
   </>}
  </div>
 </details>;
}
export default function CspNRReport({revision=0}:{revision?:number}={}){
 const [reportRevision,setReportRevision]=useState(0);
 return <details className="document-folder" aria-label="Bilan de NR"><summary><ChevronRight size={16} className="folder-chevron"/><BarChart3 size={20}/><strong>Bilan de NR</strong><span className="badge">2 sous-rubriques</span></summary><div className="document-folder-content"><CspNRAttributedReport externalRevision={revision} onChanged={()=>setReportRevision(v=>v+1)}/><NRBudgetPanel revision={revision} reportRevision={reportRevision}/></div></details>;
}
