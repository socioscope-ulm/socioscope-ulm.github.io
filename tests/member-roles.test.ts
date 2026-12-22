import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {createMemberRolePolicy} from '../server/member-roles.ts';

const primary='principal@example.test',delegate='admin@example.test',viewer='viewer@example.test',disabled='disabled@example.test';
const actor=(email:string,role:string,enabled=true)=>({email,role,enabled});
test('role changes and personal account links are reserved to the enabled primary administrator',()=>{
 const policy=createMemberRolePolicy(primary);
 assert.equal(policy.canManageRoles(actor(primary,'admin')),true);
 assert.equal(policy.canManageRoles(actor(primary,'viewer')),false);
 assert.equal(policy.canManageRoles(actor(primary,'admin',false)),false);
 assert.equal(policy.canManageRoles(actor(delegate,'admin')),false);
 assert.equal(policy.canManageRoles(actor(viewer,'viewer')),false);
 assert.equal(policy.canGenerateAccountLink(actor(primary,'admin'),actor(primary,'admin')),false);
 assert.equal(policy.canGenerateAccountLink(actor(primary,'admin'),actor(viewer,'viewer')),true);
 assert.equal(policy.canGenerateAccountLink(actor(primary,'admin'),actor(delegate,'admin')),true);
 assert.equal(policy.canGenerateAccountLink(actor(primary,'admin'),actor(disabled,'viewer',false)),false);
 assert.equal(policy.canGenerateAccountLink(actor(delegate,'admin'),actor(primary,'admin')),false);
 assert.equal(policy.canGenerateAccountLink(actor(delegate,'admin'),actor(viewer,'viewer')),false);
});

test('real API handler: grant and revoke only from the primary account, no identity or activation changes',async()=>{
 const records:Record<string,{email:string;role:string;enabled:boolean;user_id:string|null}>={};
 for(const [email,role,enabled] of [[primary,'admin',true],[delegate,'admin',true],[viewer,'viewer',true],[disabled,'viewer',false]] as const)
  records[email]={email,role,enabled,user_id:'id-'+email};
 const fixture={records,actor:primary,updates:0,links:0};
 (globalThis as any).__memberRoleFixture=fixture;
 const result=await build({entryPoints:[new URL('../server/index.ts',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'esm',plugins:[{
  name:'fake-members',setup(b){
   // Substitute the configured owner only within the isolated test bundle.
   b.onLoad({filter:/server\/index\.ts$/},args=>({loader:'ts',contents:readFileSync(args.path,'utf8').replace(/const PRIMARY_ADMIN_EMAIL='[^']+';/,"const PRIMARY_ADMIN_EMAIL='principal@example.test';")}));
   b.onResolve({filter:/\/(storage|private-cache|seeds|invite)(\.ts)?$/},args=>({path:args.path.split('/').at(-1)!.replace('.ts',''),namespace:'members-test'}));
   b.onLoad({filter:/.*/,namespace:'members-test'},args=>({contents:args.path==='storage'?`
    export const db={prepare(query){return {bind(...values){return {async first(){const f=globalThis.__memberRoleFixture;
     if(query.startsWith('UPDATE members SET role=')){const [role,email,expected]=values;const row=f.records[email];if(!row||row.role!==expected||(role==='admin'&&!row.enabled))return null;f.updates++;row.role=role;return {...row};}
     if(query.startsWith('INSERT INTO members')){const [email,enabled]=values;const row=f.records[email];if(row?.role==='admin')return null;if(row)row.enabled=enabled;else f.records[email]={email,role:'viewer',enabled,user_id:null};return {email};}
     return f.records[values[0]]?{...f.records[values[0]]}:null;}}},async all(){return {results:Object.values(globalThis.__memberRoleFixture.records).map(r=>({...r}))};}}}};
    export const usage={record(){},async flush(){},async control(){return {suspended:false};}};
    export async function storageFetch(){throw Error('Storage must not be accessed in this test');}
    export const bucket={};export const projectURL='https://fixture.supabase.co';export const serviceKey='fixture';export const env={DB:db,BUCKET:bucket};
   `:args.path==='private-cache'?`export async function cachedAgentRead(req,path,scope,compute){return Response.json({scope});}`:args.path==='invite'?`export async function createAccountLink(){globalThis.__memberRoleFixture.links++;return Response.json({link:'https://fixture.example.test'});}`:`
    export let seed={},packedText='',rupSeedText='';export async function loadSeeds(){throw Error('No seed reads for member operations');}
   `}));
  }
 }]});
 const previousDeno=(globalThis as any).Deno,previousFetch=globalThis.fetch;
 try{
  (globalThis as any).Deno={env:{get:()=>undefined},serve:()=>{}};
  globalThis.fetch=async()=>Response.json({id:'id-'+fixture.actor,email:fixture.actor,email_confirmed_at:'2026-01-01'});
  const {handler}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
  async function call(path='/api/members',method='GET',body?:unknown,auth=true){
   const headers:Record<string,string>={'Content-Type':'application/json','x-socioscope-role':'admin'};
   if(auth)headers.Authorization='Bearer fake';
   return handler(new Request('https://fixture.supabase.co/functions/v1/socioscope-api'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
  }
  const promote={email:viewer,role:'admin',expectedRole:'viewer'};
  assert.equal((await call('/api/members','PATCH',promote,false)).status,401);
  fixture.actor=viewer;
  assert.equal((await call('/api/members','PATCH',promote)).status,403);
  fixture.actor=delegate;
  assert.equal((await (await call()).json()).canManageRoles,false);
  assert.equal((await call('/api/members','PATCH',promote)).status,403);
  assert.equal((await call('/api/members/link','POST',{email:primary,type:'recovery'})).status,403);
  assert.equal((await call('/api/members/link','POST',{email:viewer,type:'recovery'})).status,403);
  assert.equal((await call('/api/members','POST',{email:primary,enabled:false})).status,400);
  assert.equal((await call('/api/members','POST',{email:delegate,enabled:false})).status,403);
  assert.equal(fixture.updates,0);
  assert.equal(fixture.links,0);
  // A role passed to the existing account-approval endpoint cannot grant admin.
  const fourth='new@example.test';
  assert.equal((await call('/api/members','POST',{email:fourth,enabled:true,role:'admin'})).status,200);
  assert.equal(records[fourth].role,'viewer');

  fixture.actor=primary;
  assert.equal((await (await call()).json()).canManageRoles,true);
  assert.equal((await call('/api/members','PATCH',{email:primary,role:'viewer',expectedRole:'admin'})).status,403);
  assert.equal((await call('/api/members','PATCH',{...promote,role:'superadmin'})).status,400);
  assert.equal((await call('/api/members','PATCH',{...promote,expectedRole:'viewer',role:'viewer'})).status,400);
  assert.equal((await call('/api/members','PATCH',{...promote,email:disabled})).status,409);
  assert.equal((await call('/api/members','PATCH',{...promote,email:'missing@example.test'})).status,404);
  assert.equal(fixture.updates,0);
  assert.equal((await call('/api/members','PATCH',promote)).status,200);
  assert.deepEqual(records[viewer],{email:viewer,role:'admin',enabled:true,user_id:'id-'+viewer});
  assert.equal((await call('/api/members','PATCH',promote)).status,409);
  assert.equal(fixture.updates,1);

  fixture.actor=viewer;
  assert.equal((await (await call('/api/session')).json()).role,'admin');
  assert.equal((await call('/api/members','PATCH',{email:delegate,role:'viewer',expectedRole:'admin'})).status,403);
  fixture.actor=primary;
  assert.equal((await call('/api/members/link','POST',{email:viewer,type:'recovery'})).status,200);
  assert.equal(fixture.links,1);
  assert.equal((await call('/api/members/link','POST',{email:primary,type:'recovery'})).status,403);
  assert.equal((await call('/api/members','PATCH',{email:viewer,role:'viewer',expectedRole:'admin'})).status,200);
  assert.deepEqual(records[viewer],{email:viewer,role:'viewer',enabled:true,user_id:'id-'+viewer});
  fixture.actor=viewer;
  assert.equal((await (await call('/api/session')).json()).role,'viewer');
  assert.equal((await call()).status,403);
  assert.equal((await call('/api/members','PATCH',promote)).status,403);
 }finally{globalThis.fetch=previousFetch;(globalThis as any).Deno=previousDeno;delete (globalThis as any).__memberRoleFixture;}
});

test('access manager only offers role editor after server capability, confirms and refreshes session for all roles',()=>{
 const source=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.match(source,/roleCapability===true&&!isOwnAccount/);
 assert.match(source,/window\.confirm\(message\)/);
 assert.match(source,/apiFetch\('\/api\/members',\{method:'PATCH'/);
 assert.match(source,/expectedRole:member\.role/);
 assert.match(source,/Dashboard key=\{user\.role\}/);
 assert.doesNotMatch(source,/if\(!user\|\|user\.role==='admin'\)return/);
});
