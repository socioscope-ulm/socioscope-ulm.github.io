import {cspCanPurge} from '../src/lib/csp-validation';
import {db,bucket} from './storage';
type Kind='social'|'rup'|'csp';
const fail=(message:string,status=409):never=>{throw Object.assign(Error(message),{status});};
export async function purgeDisabledImport(kind:Kind,id:string){
 const prefix=kind==='social'?'imp-':kind==='rup'?'rup-imp-':'csp-';
 if(!id.startsWith(prefix)||!/^[-a-zA-Z0-9]+$/.test(id)||id.length>150)fail('Document non supprimable.',400);
 return db.transaction(async tx=>{
  // Serialize against other writes to import references while checking dependencies.
  await tx.prepare('LOCK TABLE imports, changes, agent_imports, rup_source_exclusions, agent_decisions IN SHARE ROW EXCLUSIVE MODE').run();
  const social=kind==='social';
  const row=await tx.prepare(social?'SELECT id,status FROM imports WHERE id=?':'SELECT id,status,detail FROM agent_imports WHERE id=?').bind(id).first<any>();
  if(!row)fail('Document introuvable.',404);
  if(social){
   if(!['disabled:review','disabled:validated'].includes(row.status))fail('Désactiver le document avant de le supprimer.');
   if(await tx.prepare("SELECT id FROM imports WHERE id<>? AND position(? in records)>0 LIMIT 1").bind(id,id).first())fail('Une autre source référence encore ce document.');
   if(await tx.prepare("SELECT id FROM changes WHERE source<>? AND position(? in payload)>0 LIMIT 1").bind(id,id).first())fail('Un historique référence encore ce document.');
  }else{
   if(JSON.parse(row.detail||'{}').kind!==kind)fail('Type de document non conforme.');
   if(kind==='rup'){
    if(row.status!=='validated'||!await tx.prepare('SELECT source_id FROM rup_source_exclusions WHERE source_id=?').bind(id).first())fail('Désactiver le RUP avant de le supprimer.');
   }else if(!cspCanPurge(row.status))fail('Désactiver le relevé avant de le supprimer.');
   if(await tx.prepare("SELECT id FROM agent_imports WHERE id<>? AND position(? in detail)>0 LIMIT 1").bind(id,id).first())fail('Un autre document référence encore cet import.');
   if(await tx.prepare("SELECT id FROM agent_decisions WHERE source=? OR position(? in COALESCE(note,''))>0 OR position(? in id)>0 LIMIT 1").bind(id,id,id).first())fail('Une décision ou une correction individuelle référence encore cet import.');
  }
  const folder=(social?'imports/':'agents/')+id+'/';
  const keys=(await tx.prepare("SELECT name FROM storage.objects WHERE bucket_id='socioscope-private' AND left(name,length(?))=?").bind(folder,folder).all<{name:string}>()).results.map(x=>x.name);
  if(kind==='rup'){
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(folder+'records.json'))),x=>x.toString(16).padStart(2,'0')).join('');
   keys.push('derived-json/v1/'+hash+'.bin');
  }
  if(keys.length>1000)fail('Trop de fichiers associés à ce document.');
  await bucket.remove(keys);
  if(social){
   await tx.prepare('DELETE FROM changes WHERE source=?').bind(id).run();
   await tx.prepare('DELETE FROM imports WHERE id=?').bind(id).run();
  }else{
   if(kind==='rup')await tx.prepare('DELETE FROM rup_source_exclusions WHERE source_id=?').bind(id).run();
   await tx.prepare('DELETE FROM agent_imports WHERE id=?').bind(id).run();
  }
  return {ok:true,id};
 });
}
