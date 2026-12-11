import {agentAuth,agentError} from './agents-store';
import {resources} from './store';
import {initialSA,flattenSA,normSA,codeSA,type SAState,type SADoc,type SARule,type SARow} from './services-actifs';
const PATH='services-actifs/state.json';
function fail(message:string,status=400):never{throw Object.assign(Error(message),{status});}
async function state(){const {bucket}=resources(),o=await bucket.get(PATH);return o?await o.json<SAState>():initialSA();}
async function sources(){
 const rows=(await resources().db.prepare("SELECT id,name,date,status,detail FROM agent_imports WHERE id LIKE ? ORDER BY date DESC,created DESC").bind('csp-%').all<any>()).results;
 return rows.flatMap(r=>{let d:any;try{d=JSON.parse(r.detail||'{}');}catch{return [];}if(d.kind!=='csp')return [];
  const hint=(d.reports||[]).some((p:any)=>/SERVICES (CIVILS|ACTIFS)/.test(normSA(p.section+' '+p.note)));
  const legacy=(d.reports||[]).some((p:any)=>p.status==='unsupported'||/RUBRIQUE NON RECONNUE|EN TETE D UNITE NON RECONNU/.test(normSA(p.note)));
  return [{id:r.id,name:r.name,date:r.date,status:r.status,odj:d.documentType==='cr',hint,legacy}];
 });
}
const active=(docs:Awaited<ReturnType<typeof sources>>)=>new Set(docs.filter(d=>!d.status.startsWith('disabled')).map(d=>d.id));
const meetings=(docs:Awaited<ReturnType<typeof sources>>)=>new Map(docs.map(d=>[d.id,d.date]));
const str=(v:any,max=500)=>typeof v==='string'&&v.length<=max;
const numberRate=(v:any)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
const dateValid=(v:any)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
function validateRules(rules:any):rules is SARule[]{return Array.isArray(rules)&&rules.length>0&&rules.length<=500&&rules.every(r=>str(r.family,30)&&r.family.trim()&&str(r.grid,30)&&str(r.label,500)&&r.label.trim()&&numberRate(r.base)&&(r.onCall===null||numberRate(r.onCall))&&dateValid(r.from)&&str(r.source,500)&&r.source.trim()&&(r.page===undefined||Number.isInteger(r.page)&&r.page>=1&&r.page<=250));}
function validateRows(rows:any):rows is SARow[]{return Array.isArray(rows)&&rows.length<=10000&&rows.every(r=>Number.isInteger(r.year)&&r.year>=2000&&r.year<=2100&&Number.isInteger(r.page)&&r.page>=1&&r.page<=250&&Number.isInteger(r.line)&&r.line>=1&&r.line<=1000&&['name','agency','service','college','job','family','grid','as','sd','nature','start','end','note'].every(k=>str(r[k],600))&&(r.rate===null||numberRate(r.rate))&&(r.correction===undefined||typeof r.correction==='boolean'));}
function validateExtraction(b:any){if(!validateRows(b.rows)||!Array.isArray(b.pages)||b.pages.length>250||!b.pages.every((p:any)=>Number.isInteger(p)&&p>=1&&p<=250)||!Array.isArray(b.warnings)||b.warnings.length>10000||!b.warnings.every((s:any)=>str(s,300))||b.rows.some((r:SARow)=>!b.pages.includes(r.page)))fail('Extraction services civils invalide.');}
async function pdfFile(f:FormData){const file=f.get('file');if(!(file instanceof File)||!file.size||file.size>20*1024*1024||!/\.pdf$/i.test(file.name))fail('PDF de moins de 20 Mo requis.');const bytes=await file.arrayBuffer();if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')fail('Fichier PDF invalide.');return {file,bytes};}
async function save(s:SAState){s.revision=crypto.randomUUID();await resources().bucket.put(PATH,JSON.stringify(s),{httpMetadata:{contentType:'application/json'}});const verified=await state();if(verified.revision!==s.revision)fail('Écriture non confirmée. Recharger le module.',409);}
const response=(s:SAState,docs:Awaited<ReturnType<typeof sources>>)=>({revision:s.revision,docs:s.docs.map(({rows,...d})=>({...d,count:rows.length,years:[...new Set(rows.map(r=>r.year))],active:!d.id.startsWith('csp-')||active(docs).has(d.id)})),rules:s.rules,references:s.references,sources:docs,rows:flattenSA(s,active(docs),meetings(docs))});
export async function servicesActifsGet(request:Request){try{
 await agentAuth(request,true);const p=new URL(request.url).searchParams,s=await state();
 if(p.get('file')){const id=p.get('file')!,ref=s.references.find(r=>r.id===id)||s.docs.find(r=>r.id===id&&!r.id.startsWith('csp-'));if(!ref)fail('Document introuvable.',404);const o=await resources().bucket.get('services-actifs/files/'+id);if(!o)fail('PDF introuvable.',404);return new Response(o.body,{headers:{'Content-Type':'application/pdf','Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(ref.name),'Cache-Control':'no-store'}});}
 const docs=await sources();
 if(p.has('agentName')){const name=normSA(p.get('agentName')).split(' ').sort().join(' ');const rows=flattenSA(s,active(docs),meetings(docs)).filter(r=>name&&normSA(r.name).split(' ').sort().join(' ')===name);return Response.json({rows,identity:'Correspondance nominative uniquement : les bordereaux ne contiennent pas de NNI.'},{headers:{'Cache-Control':'no-store'}});}
 return Response.json(response(s,docs),{headers:{'Cache-Control':'no-store'}});
}catch(e){return agentError(e);}}
export async function servicesActifsWrite(request:Request){try{
 await agentAuth(request,true);const multipart=request.headers.get('content-type')?.startsWith('multipart/form-data');const f=multipart?await request.formData():null;
 const b=f?JSON.parse(String(f.get('payload')||'{}')):await request.json();const s=await state();if(b.revision!==s.revision)fail('Le module a changé. Recharger avant de poursuivre.',409);
 const docs=await sources();
 if(b.action==='extract-csp'){
  validateExtraction(b);const doc=docs.find(d=>d.id===b.id&&!d.status.startsWith('disabled'));if(!doc)fail('CSP active introuvable.',404);
  if(!b.rows.length&&b.pages.length&&b.warnings.length)fail('Aucune ligne exploitable : '+b.warnings.slice(0,3).join(' '));
  const o=await resources().bucket.get('agents/'+doc.id+'/original');if(!o)fail('PDF original introuvable.',404);
  const existing=s.docs.find(d=>d.id===doc.id);if(existing?.rows.length&&!b.rows.length)fail('Extraction vide : les données existantes sont conservées.');
  const d:SADoc={id:doc.id,name:doc.name,rows:b.rows,pages:b.pages,warnings:b.warnings,saved:new Date().toISOString(),meeting:doc.date,readerVersion:2};
  s.docs=[...s.docs.filter(x=>x.id!==doc.id),d];
 }else if(b.action==='import-pdf'){
  if(!f)fail('PDF requis.');validateExtraction(b);if(!b.rows.length)fail('Aucune ligne Services civils ULM exploitable.');const {file,bytes}=await pdfFile(f);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');const old=s.docs.find(d=>d.hash===hash);const id=old?.id||'sa-'+crypto.randomUUID();
  await resources().bucket.put('services-actifs/files/'+id,bytes,{httpMetadata:{contentType:'application/pdf'}});
  s.docs=[...s.docs.filter(d=>d.id!==id),{id,name:file.name.slice(0,240),rows:b.rows,pages:b.pages,warnings:b.warnings,saved:new Date().toISOString(),hash,readerVersion:2}];
 }else if(b.action==='save-rules'){
  if(!validateRules(b.rules))fail('Taux ou date de référence invalides.');const seen=new Set<string>();for(const rule of b.rules){const key=[codeSA(rule.family),codeSA(rule.grid),rule.from].join('|');if(seen.has(key))fail('Plusieurs règles pour le même couple famille/grille et la même date.');seen.add(key);}
  // Each dated rule supersedes only the same family, grid and effective date.
  for(const rule of b.rules){const same=(r:SARule)=>codeSA(r.family)===codeSA(rule.family)&&codeSA(r.grid)===codeSA(rule.grid)&&r.from===rule.from;s.rules=[...s.rules.filter(r=>!same(r)),{...rule,family:codeSA(rule.family),grid:codeSA(rule.grid)}];}
 }else if(b.action==='reference'){
  if(!f)fail('PDF requis.');if(!dateValid(b.date))fail('Date d’application à renseigner.');const {file,bytes}=await pdfFile(f);
  const id='ref-'+crypto.randomUUID();await resources().bucket.put('services-actifs/files/'+id,bytes,{httpMetadata:{contentType:'application/pdf'}});s.references.push({id,name:file.name.slice(0,240),date:b.date});
 }else if(b.action==='review'){
  if(typeof b.key!=='string'||b.key.length>2500||!str(b.reason,1000)||b.reason.trim().length<5||!['justified','reviewed','reset'].includes(b.status))fail('Justification invalide.');
  if(!flattenSA(s,active(docs),meetings(docs)).some(r=>r.key===b.key))fail('Situation introuvable.');
  s.reviews=s.reviews.filter(r=>r.key!==b.key);if(b.status!=='reset')s.reviews.push({key:b.key,reason:b.reason.trim(),status:b.status,date:new Date().toISOString()});
 }else fail('Action inconnue.');
 await save(s);return Response.json(response(s,docs),{headers:{'Cache-Control':'no-store'}});
}catch(e){return agentError(e);}}
