import {photoRoute} from './photos';
import {trombinoscopeRoute} from './trombinoscopes';
import {guideRoute} from './guide';
import {createAccountLink} from './invite';
import {createMemberRolePolicy} from './member-roles';
import {parseDeploymentVersion} from './version';
import * as cspRoute from '../src/app/api/csp/route';
import * as route0 from '../src/app/api/agents/[id]/route';
import * as route1 from '../src/app/api/agents/decision/route';
import * as route2 from '../src/app/api/agents/files/[id]/route';
import * as route3 from '../src/app/api/agents/import/[id]/route';
import * as route4 from '../src/app/api/agents/import/route';
import * as route5 from '../src/app/api/agents/route';
import * as route6 from '../src/app/api/data/route';
import * as route7 from '../src/app/api/files/[id]/route';
import * as route8 from '../src/app/api/import/route';
import * as route9 from '../src/app/api/payroll/files/[id]/route';
import * as route10 from '../src/app/api/payroll/import/[id]/route';
import * as route11 from '../src/app/api/payroll/import/route';
import * as route12 from '../src/app/api/payroll/route';
import * as route13 from '../src/app/api/review/[id]/route';
import * as route14 from '../src/app/api/rows/route';
import * as route15 from '../src/app/api/rup/route';
import {suspensionMessage} from './usage';
import {db,bucket,projectURL,serviceKey,usage} from './storage';
import {cachedAgentRead} from './private-cache';
import {loadSeeds} from './seeds';import {seedsForPath} from './seed-loader';import {initializeBase} from '../src/lib/store';
const PRIMARY_ADMIN_EMAIL='fnme.pointage@gmail.com';
const memberRolePolicy=createMemberRolePolicy(PRIMARY_ADMIN_EMAIL);
const CLIENT_ORIGIN='https://socioscope-ulm.github.io';
// All authenticated app operations now originate from the autonomous site only.
// The historical Pages site continues to redirect old email links to this origin.
const ALLOWED_ORIGINS=new Set([CLIENT_ORIGIN]);
// Supabase documents DENO_DEPLOYMENT_ID as: project_ref_function_id_version.
// Read the deployed version at runtime rather than keeping a hard-coded number.
const currentServerVersion=()=>parseDeploymentVersion(Deno.env.get('DENO_DEPLOYMENT_ID'));
const routes:any[]=[[new RegExp('^/api/csp$'),cspRoute],[new RegExp('^/api/agents/decision$'),route1],[new RegExp('^/api/agents/import$'),route4],[new RegExp('^/api/payroll/import$'),route11],[new RegExp('^/api/agents$'),route5],[new RegExp('^/api/data$'),route6],[new RegExp('^/api/import$'),route8],[new RegExp('^/api/payroll$'),route12],[new RegExp('^/api/rows$'),route14],[new RegExp('^/api/rup$'),route15],[new RegExp('^/api/agents/files/([^/]+)$'),route2],[new RegExp('^/api/agents/import/([^/]+)$'),route3],[new RegExp('^/api/payroll/files/([^/]+)$'),route9],[new RegExp('^/api/payroll/import/([^/]+)$'),route10],[new RegExp('^/api/agents/([^/]+)$'),route0],[new RegExp('^/api/files/([^/]+)$'),route7],[new RegExp('^/api/review/([^/]+)$'),route13]];
const json=(body:any,status=200)=>Response.json(body,{status});
export async function handler(req:Request){
 const origin=req.headers.get('origin');const cors:any={'Access-Control-Allow-Origin':origin&&ALLOWED_ORIGINS.has(origin)?origin:CLIENT_ORIGIN,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'GET,POST,PUT,PATCH,DELETE,OPTIONS','Access-Control-Expose-Headers':'Content-Disposition,Content-Type','Cache-Control':'no-store','Vary':'Origin'};
 let meter=false;
 const finish=async(r:Response)=>{
  if(meter){
   try{
    const size=r.headers.get('content-length');
    const bytes=size!==null&&/^\d+$/.test(size)?Number(size):r.headers.get('content-type')?.includes('application/json')?(await r.clone().arrayBuffer()).byteLength:r.body===null?0:undefined;
    usage.record('api',bytes);await usage.flush();
   }catch{ /* Estimates must never prevent access to the application. */ }
  }
  const h=new Headers(r.headers);for(const [k,v]of Object.entries(cors))h.set(k,String(v));return new Response(r.body,{status:r.status,headers:h});
 };
 if(origin&&!ALLOWED_ORIGINS.has(origin))return finish(json({error:'Origine non autorisée.'},403));
 if(req.method==='OPTIONS')return finish(new Response(null,{status:204}));
 try{
 const authorization=req.headers.get('authorization')||'';
 if(!authorization.startsWith('Bearer '))return finish(json({error:'Connexion requise.'},401));
 const verification=await fetch(projectURL+'/auth/v1/user',{headers:{apikey:serviceKey,authorization}});
 if(!verification.ok)return finish(json({error:'Session expirée. Veuillez vous reconnecter.'},401));
 const user=await verification.json();if(!user.id||!user.email_confirmed_at)return finish(json({error:'Veuillez confirmer votre adresse mail.'},403));
 const email=String(user.email||'').toLowerCase();
 const member=await db.prepare('SELECT email,role,enabled,user_id FROM members WHERE email=?').bind(email).first<any>();
 if(!member?.enabled || member.user_id&&member.user_id!==user.id)return finish(json({error:'Votre adresse ne dispose pas d’un accès au Socioscope.'},403));
 meter=true;
 if(!member.user_id)await db.prepare('UPDATE members SET user_id=? WHERE email=? AND user_id IS NULL').bind(user.id,email).run();
 const u=new URL(req.url);const path=u.pathname.replace(/^\/socioscope-api(?=\/|$)/,'').replace(/^\/functions\/v1\/socioscope-api(?=\/|$)/,'')||'/';
 // The guide remains available to authenticated viewers even if consultations are suspended.
 if(path==='/api/guide'||path==='/api/guide/file')return finish(await guideRoute(req,path,member.role==='admin'));
 if(path==='/api/session')return finish(json({email,role:member.role,consultationSuspended:member.role==='admin'?false:(await usage.control()).suspended,...(member.role==='admin'?{serverVersion:currentServerVersion()}:{})}));
 if(path==='/api/usage'){
  if(member.role!=='admin')return finish(json({error:'Administration uniquement.'},403));
  if(req.method==='GET')return finish(json(await usage.report()));
  if(req.method==='PATCH'){
   const body=await req.json().catch(()=>null);
   if(!body||typeof body.suspended!=='boolean'||Object.keys(body).length!==1)return finish(json({error:'Paramètre de suspension invalide.'},400));
   return finish(json({settings:await usage.setSuspended(body.suspended)}));
  }
  return finish(json({error:'Méthode non autorisée.'},405));
 }
 // Check the current database role and suspension before files, calculations
 // or saved results. An administrator can always reopen consultation.
 if(member.role!=='admin'&&(await usage.control()).suspended)return finish(json({code:'CONSULTATION_SUSPENDED',error:suspensionMessage},423));

 if(path==='/api/prime-settings'){
  const defaults={engagementRate:3.5,autonomieRate:4,asctMonthly:54.67,afeMonthly:113.63,familialMonthly:116.56};
  if(req.method==='GET'){
   const record=await db.prepare("SELECT settings,updated_at FROM prime_settings WHERE key='current'").first<any>();
   return finish(json({settings:{...defaults,...(record?.settings||{})},updatedAt:record?.updated_at||null}));
  }
  if(req.method==='PATCH'){
   if(member.role!=='admin')return finish(json({error:'Réservé à l’administration.'},403));
   const incoming=await req.json().catch(()=>({}));const proposed=incoming?.settings;
   if(!proposed||typeof proposed!=='object'||Array.isArray(proposed)||Object.keys(proposed).sort().join(',')!==Object.keys(defaults).sort().join(','))return finish(json({error:'Les cinq paramètres de primes sont requis.'},400));
   const settings:any={};
   for(const key of Object.keys(defaults)){
    const value=proposed[key];
    const max=key.endsWith('Rate')?100:100000;
    if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>max)return finish(json({error:'Valeur non valide pour '+key+'.'},400));
    settings[key]=Math.round(value*100)/100;
   }
   await db.prepare("INSERT INTO prime_settings(key,settings,updated_at) VALUES ('current',?::jsonb,now()) ON CONFLICT(key) DO UPDATE SET settings=excluded.settings,updated_at=now()").bind(JSON.stringify(settings)).run();
   return finish(json({settings,updated:true}));
  }
  return finish(json({error:'Méthode non autorisée.'},405));
 }

 if(!['GET','HEAD'].includes(req.method)&&member.role!=='admin')return finish(json({error:'Modification réservée à l’administrateur.'},403));
 if(path==='/api/trombinoscopes'||path.startsWith('/api/trombinoscopes/'))return finish(await trombinoscopeRoute(req,path,member.role==='admin'));
 if(['/api/photos','/api/photos/image'].includes(path))return finish(await photoRoute(req,path,member.role==='admin'));
 if(path==='/api/members/link'&&req.method==='POST'){
  if(member.role!=='admin')return finish(json({error:'Administration uniquement.'},403));
  const body=await req.json();const target=String(body.email||'').trim().toLowerCase();
  const allowed=await db.prepare('SELECT email,role,enabled FROM members WHERE email=?').bind(target).first<any>();
  if(!allowed?.enabled)return finish(json({error:'Autoriser cette adresse avant de créer un lien.'},400));
  if(!memberRolePolicy.canGenerateAccountLink(member,allowed))return finish(json({error:'La création de liens personnels est réservée à l’administrateur principal. Utiliser la récupération personnelle ou le contacter.'},403));
  return finish(await createAccountLink(req,projectURL,serviceKey,target,body.type==='recovery'?'recovery':'invite'));
 }
 if(path==='/api/members'){
  if(member.role!=='admin')return finish(json({error:'Administration uniquement.'},403));
  if(req.method==='GET')return finish(json({members:(await db.prepare('SELECT email,role,enabled,user_id FROM members ORDER BY role,email').all()).results,canManageRoles:memberRolePolicy.canManageRoles(member)}));
  if(req.method==='PATCH')return finish(await memberRolePolicy.changeRole(member,db,await req.json().catch(()=>null)));
  if(req.method==='POST'){const b=await req.json();const e=String(b.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)||e.length>254)return finish(json({error:'Adresse mail invalide.'},400));if(e===PRIMARY_ADMIN_EMAIL)return finish(json({error:'Le compte administrateur est conservé.'},400));const saved=await db.prepare("INSERT INTO members(email,role,enabled) VALUES (?,'viewer',?) ON CONFLICT(email) DO UPDATE SET enabled=EXCLUDED.enabled WHERE members.role='viewer' RETURNING email").bind(e,b.enabled!==false).first();if(!saved)return finish(json({error:'Modifier le rôle de ce compte avant de désactiver son accès.'},403));return finish(json({ok:true}));}
 }
 if(path.startsWith('/sources/')){const key=path.slice(1);if(key.includes('..')||key.split('/').length!==2)return finish(json({error:'Fichier invalide.'},400));const f=await bucket.get(key);if(!f)return finish(json({error:'Fichier introuvable.'},404));const h=new Headers();f.writeHttpMetadata(h);h.set('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(path.split('/').at(-1)!));return finish(new Response(f.body,{headers:h}));}
 for(const [pattern,route]of routes){const match=path.match(pattern);if(!match)continue;const fn=route[req.method];if(!fn)return finish(json({error:'Méthode non autorisée.'},405));
  const h=new Headers(req.headers);h.delete('oai-authenticated-user-id');h.delete('oai-authenticated-user-email');h.delete('x-socioscope-role');h.set('oai-authenticated-user-id',user.id);h.set('oai-authenticated-user-email',email);h.set('x-socioscope-role',member.role);
  const trustedOrigin=origin&&ALLOWED_ORIGINS.has(origin)?origin:CLIENT_ORIGIN;
  const internal=new Request(trustedOrigin+path+u.search,{method:req.method,headers:h,...(!['GET','HEAD'].includes(req.method)?{body:await req.arrayBuffer()}:{})});
  return finish(await cachedAgentRead(internal,path,user.id+':'+member.role,async()=>{
   const requiredSeeds:import('./seed-loader').SeedName[]=path==='/api/csp'?['agents-seed','rup-seed']:seedsForPath(path);await loadSeeds([...requiredSeeds]);if(requiredSeeds.includes('seed'))initializeBase();
   return await fn(internal,{params:Promise.resolve({id:match[1]?decodeURIComponent(match[1]):''})});
  }));
 }
 return finish(json({error:'Page introuvable.'},404));
 }catch(error){console.error('Socioscope request failed',error instanceof Error?error.name:'Error');return finish(json({error:'Service momentanément indisponible. Réessayer dans quelques instants.'},503));}
}
Deno.serve(handler);

