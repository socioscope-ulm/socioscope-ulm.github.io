'use client';
import {useEffect,useRef,useState} from 'react';
export type CancellationTarget={mode:'manual'|'csp';id:string;eventId:string;name:string};
type Situation={gf:number|null;nr:number|null;agency:string;job:string}|null;
type Impact={name:string;effective:string;before:Situation;after:Situation;year:number;removedNR:number;rebases?:{kind:string;effective:string;gfBefore:number;gfAfter:number;nrBefore:number;nrAfter:number;adjustedBefore:number;adjustedAfter:number;documents:string[]}[];linked:{document:string;documentId:string;eventId:string}[]};
const situation=(r:Situation)=>r?'GF '+(r.gf??'—')+' · NR '+(r.nr??'—')+(r.agency?' · '+r.agency:'')+(r.job?' · '+r.job:''):'Absent de la situation de référence';
export default function CspCancellationForm({target,onClose,onSaved}:{target:CancellationTarget;onClose:()=>void;onSaved:()=>void|Promise<void>}){
 const [reason,setReason]=useState(''),[check,setCheck]=useState<{impact:Impact;token:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [allowRebase,setAllowRebase]=useState(false);
 const ref=useRef<HTMLElement>(null);
 useEffect(()=>{ref.current?.scrollIntoView({behavior:'smooth',block:'start'});},[]);
 const submit=async(save:boolean)=>{
  if(reason.trim().length<12||save&&(!confirmed||!check))return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({action:save?'cancel-decision':'preview-cancellation',mode:target.mode,id:target.id,eventId:target.eventId,reason,allowRebase,confirmed:save&&confirmed,token:check?.token})});
   const body=await response.json().catch(()=>null);
   if(!response.ok||!body)throw Error(body?.error||'Vérification indisponible. Actualiser la situation avant de réessayer.');
   if(save){if(body.ok!==true)throw Error('Annulation non confirmée.');await onSaved();}
   else {setCheck(body);setConfirmed(false);}
  }catch(e){setError((e as Error).message);setCheck(null);setConfirmed(false);}
  finally{setBusy(false);}
 };
 return <section ref={ref} className="notice" aria-label="Annuler une décision">
  <h3>Annuler {target.mode==='manual'?'le mouvement manuel':'la décision'} — {target.name}</h3>
  <p>La décision d’origine reste consultable avec le motif, la date et l’auteur de l’annulation. Le bilan de NR et la situation individuelle seront recalculés. Les autres mouvements sont conservés.</p>
  <label>Motif obligatoire (12 caractères minimum)<textarea value={reason} disabled={busy} maxLength={500} rows={3} onChange={e=>{setReason(e.target.value);setCheck(null);setConfirmed(false);}} placeholder="Indiquer le justificatif de l’annulation."/></label>
  <label className="check-label"><input type="checkbox" checked={allowRebase} disabled={busy} onChange={e=>{setAllowRebase(e.target.checked);setCheck(null);setConfirmed(false);}}/>Recalculer les mouvements suivants en conservant leurs gains GF/NR (annule et remplace).</label>
  {allowRebase&&<small>Si une décision ultérieure reprend le NR annulé comme départ, l’outil peut décaler son NR avant/après sans modifier son nombre de GF ou de NR. Seuls les mouvements salariaux cohérents et entièrement justifiés sont recalculés.</small>}
  {check&&<div role="status"><p><b>Situation avant :</b> {situation(check.impact.before)}</p><p><b>Situation après :</b> {situation(check.impact.after)}</p>
   <p><b>Bilan {check.impact.year} :</b> {check.impact.removedNR===0?'aucun NR retiré du bilan (une autre preuve ou une décision sans gain peut subsister).':check.impact.removedNR+' NR retiré(s) de leur pot d’imputation.'}</p>
   <p><b>Pièces concernées :</b> {check.impact.linked.map((r,i)=><span key={r.documentId+':'+r.eventId}>{i>0?' · ':''}{r.document}</span>)}</p>
   {!!check.impact.rebases?.length&&<div className="table-scroll"><h4>Mouvements suivants recalculés</h4><table><thead><tr><th>Le mouvement</th><th>NR d’origine</th><th>NR recalculé</th><th>GF conservé</th></tr></thead><tbody>{check.impact.rebases.map((r,i)=><tr key={i}><td>{r.documents.join(' · ')}<small>Effet : {r.effective}</small></td><td>{r.nrBefore} → {r.nrAfter}</td><td><b>{r.adjustedBefore} → {r.adjustedAfter}</b></td><td>{r.gfBefore} → {r.gfAfter}</td></tr>)}</tbody></table></div>}
   <label className="check-label"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Je confirme cette annulation et ses conséquences.</label>
  </div>}
  {error&&<p role="alert">{error}</p>}
  <div className="analysis-options">
   <button type="button" className="btn" disabled={busy} onClick={onClose}>Fermer</button>
   <button type="button" className="btn" disabled={busy||reason.trim().length<12} onClick={()=>void submit(false)}>{busy?'Vérification…':'Vérifier l’impact'}</button>
   <button type="button" className="btn primary" style={{background:'#b42318',borderColor:'#b42318'}} disabled={busy||!check||!confirmed} onClick={()=>void submit(true)}>Confirmer l’annulation</button>
  </div>
 </section>;
}
