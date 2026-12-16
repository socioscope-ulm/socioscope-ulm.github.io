import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {emptyNRBudget} from '../src/lib/nr-budget.ts';
import {createCachedRead} from '../server/result-cache.ts';

test('annual NR budget API is admin-only, stores aggregates per year and uses the closest complete individual file of the selected year',async()=>{
 const objects=new Map<string,string>();
 const event={id:'one',name:'AGENT FICTIF',agentId:'FA0011',kind:'avancement',effective:'2026-01-01',selected:true,approved:true,recordedBefore:{gf:8,nr:120,agency:'Agence A'},recordedAfter:{gf:8,nr:125,agency:'Agence A'}};
 const documents=[{id:'csp-fictif-1',name:'Document fictif',date:'2026-03-01',status:'validated',created:'2026-03-01T10:00:00Z',detail:JSON.stringify({kind:'csp',documentType:'rd',events:[event]})}];
 const calls:any[]=[];
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const currentYear=Number(today.slice(0,4));
 (globalThis as any).__nrBudgetFixture={objects,documents,calls,today};
 const bundle=await build({entryPoints:[new URL('../src/app/api/csp/route.ts',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'nr-budget-fixture',setup(build){
  build.onResolve({filter:/\/(store|agents-store)(\.ts)?$/},a=>({path:a.path.split('/').at(-1)!.replace('.ts',''),namespace:'nr-fixture'}));
  build.onResolve({filter:/\/storage(\.ts)?$/},()=>({path:'storage',namespace:'nr-storage-fixture'}));
  build.onLoad({filter:/.*/,namespace:'nr-storage-fixture'},()=>({contents:'export const db={};export const bucket={};'}));
  build.onLoad({filter:/.*/,namespace:'nr-fixture'},a=>({resolveDir:new URL('..',import.meta.url).pathname,contents:a.path==='agents-store'?`
   import {accessError} from '${new URL('../src/lib/access.ts',import.meta.url).pathname}';
   export async function agentAuth(req,write=false){const error=accessError(req,write);if(error)throw Object.assign(Error((await error.json()).error),{status:error.status});}
   export const agentError=e=>Response.json({error:e.message},{status:e.status||500});
   export async function cspIdentityData(data){return data;}
   export async function agentData(...args){globalThis.__nrBudgetFixture.calls.push(args);return {decisions:[],data:{sources:[
    {id:'annual',primary:true,date:'2025-12-31',label:'Photographie fictive'},
    {id:'earlier-2024',primary:true,date:'2024-06-30',label:'Photographie fictive ancienne'},
    {id:'older',primary:true,date:'2024-12-30',label:'Photographie antérieure fictive'},
    {id:'partial-2024',primary:false,status:'validated',date:'2024-12-31',label:'Photographie partielle fictive'},
    {id:'disabled-2024',primary:true,status:'disabled',date:'2024-12-31',label:'Photographie désactivée fictive'},
    {id:'current',primary:true,date:globalThis.__nrBudgetFixture.today,label:'Fichier individuel fictif courant'},
    {id:'projected',primary:true,kind:'csp',date:globalThis.__nrBudgetFixture.today,label:'Projection fictive'},
    {id:'future',primary:true,date:'2100-12-31',label:'Fichier futur fictif'},
    {id:'partial',primary:false,status:'validated',date:'2023-12-31',label:'Photographie partielle fictive'}
   ],records:[
    {agentId:'fict-a',nni:'fict-a',source:'annual',agency:'Agence A'},
    {agentId:'fict-b',nni:'fict-b',source:'annual',agency:'Agence B'},
    {agentId:'fict-c',nni:'fict-c',source:'annual',agency:'Agence A'},
    {agentId:'fict-c',nni:'fict-c',source:'older',agency:'Agence B'},
    {agentId:'fict-a',nni:'fict-a',source:'earlier-2024',agency:'Agence A'},
    {agentId:'fict-b',nni:'fict-b',source:'current',agency:'Agence A'},
    {agentId:'fict-c',nni:'fict-c',source:'projected',agency:'Agence B'}
   ],events:[],issues:[],updated:''}};}
  `:`
   export function resources(){const objects=globalThis.__nrBudgetFixture.objects;return {db:{prepare(query){return {bind(){return this;},async all(){return {results:query.includes('agent_imports')?globalThis.__nrBudgetFixture.documents:[]};}};}},bucket:{
    async get(key){return objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:null;},
    async put(key,value){objects.set(key,value);}
   }};}
  `}));
 }}]});
 const route=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 const get=(query:string,role='admin')=>route.GET(new Request('https://fixture.test/api/csp?'+query,{headers:{'oai-authenticated-user-id':'fixture','x-socioscope-role':role}}));
 const save=(budget:unknown,role='admin')=>route.PATCH(new Request('https://fixture.test/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json','oai-authenticated-user-id':'fixture','x-socioscope-role':role},body:JSON.stringify({action:'save-nr-budget',budget})}));
 assert.equal((await get('nrBudget=1&year=2027','viewer')).status,403);
 assert.equal((await get('nrBudget=headcounts','viewer')).status,403);
 assert.equal((await get('nrBudget=distributed&year=2026','viewer')).status,403);
 assert.equal((await get('nrBudget=distributed&year=2025')).status,400);
 const distributionResponse=await get('nrBudget=distributed&year=2026');
 assert.equal(distributionResponse.status,200);
 assert.equal(distributionResponse.headers.get('Cache-Control'),'no-store');
 const {distribution}=await distributionResponse.json();
 const report=await (await get('nrReport=1&year=2026')).json();
 assert.equal(distribution.totalUlm,report.totalUlm);
 assert.equal(distribution.totalUlm,1);
 assert.deepEqual(distribution.agencies,[{agency:'Agence A',distributed:1}]);
 documents[0].detail=JSON.stringify({kind:'csp',documentType:'rd',events:[{...event,recordedAfter:{...event.recordedAfter,nr:130}}]});
 assert.equal((await (await get('nrBudget=distributed&year=2026')).json()).distribution.totalUlm,2);

 assert.equal((await get('nrBudget=1&year=abc')).status,400);
 assert.deepEqual((await (await get('nrBudget=1&year=2027')).json()).budget,emptyNRBudget(2027));
 const response=await get('nrBudget=headcounts&year=2025');assert.equal(response.status,200);
 const {headcounts}=await response.json();
 assert.equal(headcounts.asOf,'2025-12-31');assert.equal(headcounts.sourceDate,'2025-12-31');
 assert.deepEqual(calls.at(-1),[true,undefined,'2025-12-31',false]);
 const previousYearResponse=await get('nrBudget=headcounts&year=2024');assert.equal(previousYearResponse.status,200);
 const previousPhoto=(await previousYearResponse.json()).headcounts;
 assert.equal(previousPhoto.sourceDate,'2024-12-30');
 assert.equal(previousPhoto.asOf,'2024-12-30');
 assert.deepEqual(previousPhoto.agencies,[{agency:'Agence B',effectif:1}]);
 assert.deepEqual(calls.at(-1),[true,undefined,'2024-12-31',false]);
 const currentResponse=await get('nrBudget=headcounts&year='+currentYear);assert.equal(currentResponse.status,200);
 const currentPhoto=(await currentResponse.json()).headcounts;
 assert.equal(currentPhoto.sourceDate,today);
 assert.equal(currentPhoto.asOf,today);
 assert.deepEqual(currentPhoto.agencies,[{agency:'Agence A',effectif:1}]);
 assert.deepEqual(calls.at(-1),[true,undefined,today,false]);
 assert.equal((await get('nrBudget=headcounts&year=2023')).status,404);
 const callCount=calls.length;
 assert.equal((await get('nrBudget=headcounts&year=2100')).status,409);
 assert.equal(calls.length,callCount);
 assert.equal((await get('nrBudget=headcounts&year=abc')).status,400);
 assert.deepEqual(headcounts.agencies,[{agency:'Agence A',effectif:2},{agency:'Agence B',effectif:1}]);
 const budget={...emptyNRBudget(2027),rate:1.8,weighting:10,unitDistributed:4,tracking:[{agency:'Agence A',allocated:5,distributed:3}]};
 assert.equal((await save(budget,'viewer')).status,403);
 assert.equal((await save({...budget,rate:-1})).status,400);
 assert.equal((await save({...budget,weighting:20})).status,400);
 assert.equal((await save({...budget,headcounts})).status,400);
 assert.equal(objects.size,0);
 assert.equal((await save(budget)).status,200);
 assert.equal(objects.size,1);
 assert.ok(objects.has('nr-budgets/2027.json'));
 assert.deepEqual((await (await get('nrBudget=1&year=2027')).json()).budget,budget);
 assert.deepEqual((await (await get('nrBudget=1&year=2028')).json()).budget,emptyNRBudget(2028));
 const historyBudget={...emptyNRBudget(2024),unitAllocated:20,unitDistributed:15,tracking:[{agency:'Agence historique fictive',allocated:5,distributed:2}]};
 assert.equal((await save(historyBudget)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2024')).json()).budget,historyBudget);
 const legacy={year:2023,rate:1.8,headcounts:null,unitAllocated:15,tracking:[{agency:'Agence historique fictive',allocated:15,distributed:12}]};
 objects.set('nr-budgets/2023.json',JSON.stringify(legacy));
 assert.deepEqual((await (await get('nrBudget=1&year=2023')).json()).budget,{...legacy,weighting:0,unitDistributed:null});
 const edited={...budget,rate:2.1,weighting:15,tracking:[{agency:'Agence A',allocated:5,distributed:4}]};
 assert.equal((await save(edited)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2027')).json()).budget,edited);
 assert.deepEqual((await (await get('nrBudget=1&year=2024')).json()).budget,historyBudget);
 const closed={...emptyNRBudget(2025),rate:1.8,headcounts};
 assert.equal((await save(closed)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2025')).json()).budget,closed);
 const refreshedHistory={...historyBudget,headcounts:previousPhoto};
 assert.equal((await save(refreshedHistory)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2024')).json()).budget,refreshedHistory);
 const oldRolling={...emptyNRBudget(2026),headcounts:{...headcounts,asOf:'2026-06-30'},unitAllocated:20};
 objects.set('nr-budgets/2026.json',JSON.stringify(oldRolling));
 const existing={...oldRolling,unitAllocated:25};
 assert.equal((await save(existing)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2026')).json()).budget,existing);
 assert.equal((await save({...existing,headcounts:{...existing.headcounts,asOf:'2026-07-01'}})).status,400);
 delete (globalThis as any).__nrBudgetFixture;
});

test('budget and current headcount reads bypass the agent result cache',async()=>{
 let computed=0;
 const read=createCachedRead({read:async()=>{throw Error('must not access cache');},claim:async()=>false,write:async()=>{},release:async()=>{}},'fixture');
 const compute=async()=>Response.json({computed:++computed});
 for(const query of ['nrBudget=1&year=2027','nrBudget=headcounts','nrBudget=distributed&year=2026','nrBudget=1&year=2027']){
  const r=await read(new Request('https://fixture.test/api/csp?'+query),'/api/csp','fixture:admin',compute);
  assert.equal(r.headers.get('X-Socioscope-Cache'),null);
 }
 assert.equal(computed,4);
});
