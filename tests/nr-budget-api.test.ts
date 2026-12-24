import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {emptyNRBudget} from '../src/lib/nr-budget.ts';
import {createCachedRead} from '../server/result-cache.ts';

test('annual NR budget API is admin-only, stores aggregates per year and uses the closest document or rolling population with recorded provenance',async()=>{
 const objects=new Map<string,string>();
 const event={id:'one',name:'AGENT FICTIF',agentId:'FA0011',kind:'avancement',effective:'2026-01-01',selected:true,approved:true,recordedBefore:{gf:8,nr:120,agency:'Agence A'},recordedAfter:{gf:8,nr:125,agency:'Agence A'}};
 const documents=[{id:'csp-fictif-1',name:'Document fictif',date:'2026-03-01',status:'validated',created:'2026-03-01T10:00:00Z',detail:JSON.stringify({kind:'csp',documentType:'rd',events:[event]})}];
 const calls:any[]=[];const allocations:any[]=[];const accounting:any[]=[];const manualMovements:any[]=[];const cancellations:any[]=[];
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const currentYear=Number(today.slice(0,4));
 const currentRupDate=currentYear+'-11-30',recentIndividualDate=today>=currentRupDate?currentYear+'-09-30':today;
 const archive={sources:[
  {id:'rup-tie',name:'RUP fictif égalité',date:'2025-12-31',status:'validated',count:1},
  {id:'rup-archive',name:'RUP fictif de janvier',date:'2024-01-15',status:'validated',count:2},
  {id:'rup-excluded',name:'RUP fictif désactivé',date:'2023-12-31',status:'validated',count:1}
 ],records:[
  {source:'rup-tie',nni:'ZA0001',agence:'Agence C'},
  {source:'rup-archive',nni:'ZA0002',agence:'Agence B'},
  {source:'rup-archive',nni:'ZA0002',agence:'Agence B'},
  {source:'rup-excluded',nni:'ZA0003',agence:'Agence C'}
 ]};
 const rupImports=[{id:'rup-import-fictif',name:'RUP fictif importé',date:'2024-12-31',status:'validated',count:3,detail:JSON.stringify({kind:'rup'})},{id:'rup-current-fictif',name:'RUP fictif de novembre',date:currentRupDate,status:'validated',count:2,detail:JSON.stringify({kind:'rup'})}];
 const rupObjects=new Map([['agents/rup-import-fictif/records.json',JSON.stringify([{nni:'ZA0004',agence:'Agence C'},{nni:'ZA0004',agence:'Agence C'},{nni:'ZA0005',agence:'Agence B'}])],['agents/rup-current-fictif/records.json',JSON.stringify([{nni:'ZA0006',agence:'Agence B'},{nni:'ZA0007',agence:'Agence B'}])]]);
 (globalThis as any).__nrBudgetFixture={objects,documents,calls,today,recentIndividualDate,archive,rupImports,rupObjects,allocations,accounting,manualMovements,cancellations,manualEnabled:false,cancellationEnabled:false};
 const bundle=await build({entryPoints:[new URL('../src/app/api/csp/route.ts',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'nr-budget-fixture',setup(build){
  build.onResolve({filter:/\/(store|agents-store)(\.ts)?$/},a=>({path:a.path.split('/').at(-1)!.replace('.ts',''),namespace:'nr-fixture'}));
  build.onResolve({filter:/\/seeds(\.ts)?$/},()=>({path:'seeds',namespace:'nr-seed-fixture'}));
  build.onLoad({filter:/.*/,namespace:'nr-seed-fixture'},()=>({contents:'export const rupSeedText=JSON.stringify(globalThis.__nrBudgetFixture.archive);export async function loadSeeds(){}'}));
  build.onResolve({filter:/\/storage(\.ts)?$/},()=>({path:'storage',namespace:'nr-storage-fixture'}));
  build.onLoad({filter:/.*/,namespace:'nr-storage-fixture'},()=>({contents:'export const db={};export const bucket={};'}));
  build.onLoad({filter:/.*/,namespace:'nr-fixture'},a=>({resolveDir:new URL('..',import.meta.url).pathname,contents:a.path==='agents-store'?`
   import {accessError} from '${new URL('../src/lib/access.ts',import.meta.url).pathname}';
   export async function agentAuth(req,write=false){const error=accessError(req,write);if(error)throw Object.assign(Error((await error.json()).error),{status:error.status});}
   export const agentError=e=>Response.json({error:e.message},{status:e.status||500});
   export async function cspIdentityData(data){return data;}
   export async function agentData(...args){globalThis.__nrBudgetFixture.calls.push(args);return {decisions:[],cspImports:[{id:'csp-rolling-fictif',name:'CSP fictive',date:'2022-12-01',status:'validated',documentType:'rd',events:[{id:'rolling-mutation',agentId:'Z00007',name:'AGENT FICTIF C',kind:'mutation',effective:'2022-12-01',selected:true,approved:true,page:1,gfDelta:0,gfBefore:7,gfAfter:7,nrBefore:110,nrAfter:110,agency:'Agence C'}]},...(globalThis.__nrBudgetFixture.cancellationEnabled?globalThis.__nrBudgetFixture.documents.map(d=>({...d,events:JSON.parse(d.detail).events})):[])],data:{sources:[
    {id:'annual',primary:true,date:'2025-12-31',label:'Photographie fictive'},
    {id:'old-2022',primary:true,date:'2022-10-31',label:'Fichier individuel fictif ancien'},
    {id:'earlier-2024',primary:true,date:'2024-06-30',label:'Photographie fictive ancienne'},
    {id:'older',primary:true,date:'2024-12-30',label:'Photographie antérieure fictive'},
    {id:'partial-2024',primary:false,status:'validated',date:'2024-12-31',label:'Photographie partielle fictive'},
    {id:'disabled-2024',primary:true,status:'disabled',date:'2024-12-31',label:'Photographie désactivée fictive'},
    {id:'current',primary:true,date:globalThis.__nrBudgetFixture.recentIndividualDate,label:'Fichier individuel fictif courant',...(globalThis.__nrBudgetFixture.cancellationEnabled?{status:'disabled'}:{})},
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
    {agentId:'fict-c',nni:'fict-c',source:'projected',agency:'Agence B'},
    {id:'fict-old',agentId:'Z00007',nni:'Z00007',name:'AGENT FICTIF C',source:'old-2022',agency:'Agence A',gf:7,nr:110,row:1},
    ...(globalThis.__nrBudgetFixture.manualEnabled?[{id:'fict-manual',agentId:'ZX2198',nni:'ZX2198',name:'AGENT FICTIF RECLASSEMENT',source:'annual',agency:'Agence fictive D',gf:8,nr:120,row:2}]:[]),
    ...(globalThis.__nrBudgetFixture.cancellationEnabled?[{id:'fict-cancel',agentId:'A12345',nni:'A12345',name:'AGENT FICTIF ANNULATION',source:'annual',agency:'Agence fictive D',gf:8,nr:120,row:3},{id:'fict-rebase',agentId:'A12346',nni:'A12346',name:'AGENT FICTIF REMPLACEMENT',source:'annual',agency:'Agence fictive D',gf:8,nr:120,row:4}]:[])
   ],events:[],issues:[],updated:''}};}
  `:`
   export function resources(){const objects=globalThis.__nrBudgetFixture.objects;return {db:{async transaction(work){return work(this);},prepare(query){return {args:[],bind(...args){this.args=args;return this;},async run(){const f=globalThis.__nrBudgetFixture;if(query.includes("'nr_accounting'")){
     if(query.startsWith('INSERT')){const [id,agent,source,note,created]=this.args;if(f.accounting.some(r=>r.id===id))return {meta:{changes:0}};f.accounting.push({id,agent,source,note,created});}
     else if(query.startsWith('UPDATE')){const [note,id,source,previous]=this.args;const r=f.accounting.find(r=>r.id===id&&r.source===source&&r.note===previous);if(!r)return {meta:{changes:0}};r.note=note;}
     else if(query.startsWith('DELETE')){const [id,source,previous]=this.args;const index=f.accounting.findIndex(r=>r.id===id&&r.source===source&&r.note===previous);if(index<0)return {meta:{changes:0}};f.accounting.splice(index,1);}
    }else if(query.includes("'csp_cancellation'")&&query.startsWith('INSERT')){const [id,agent,note,created]=this.args;if(f.cancellations.some(r=>r.id===id))return {meta:{changes:0}};f.cancellations.push({id,agent,kind:'csp_cancellation',note,created});}else if(query.includes('INSERT INTO agent_decisions')&&this.args[2]==='manual_nr'){const [id,agent,kind,target,source,note,created]=this.args;if(f.manualMovements.some(r=>r.id===id))return {meta:{changes:0}};f.manualMovements.push({id,agent,kind,source,note,created});}else if(query.includes('INSERT INTO agent_decisions')){const [id,agent,note,created]=this.args;f.allocations=f.allocations.filter(r=>r.id!==id);f.allocations.push({id,agent,note,created});}return {meta:{changes:1}};},async all(){const fixture=globalThis.__nrBudgetFixture;return {results:query.includes('rup_source_exclusions')?[{source_id:'rup-excluded'}]:query.includes('WHERE date >=')?fixture.rupImports:query.includes('agent_imports')?fixture.documents:query.includes("kind='csp_cancellation'")?fixture.cancellations:query.includes("kind='nr_allocation'")?fixture.allocations:query.includes("kind='nr_accounting'")?fixture.accounting.filter(r=>r.source===this.args[0]):query.includes("kind='manual_nr'")?fixture.manualMovements.filter(r=>!this.args.length||r.agent===this.args[0]):[]};}};}},bucket:{
    async get(key){return objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:globalThis.__nrBudgetFixture.rupObjects.has(key)?{json:async()=>JSON.parse(globalThis.__nrBudgetFixture.rupObjects.get(key))}:null;},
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
 const split={action:'set-nr-allocation',rowId:'csp-fictif-1:one',agentId:'FA0011',year:2026,scope:'ulm',agency:'Agence A',relatedAgency:'',reason:'Ventilation direction confirmée',expectedNr:2,potCounts:{ordinary:1,ega_pro:1,posthume:0,parcours_mandates:0,salary_rebalance:0,training:0,cedantes:0,to_clarify:0}};
 const assign=(body:any,role='admin')=>route.PATCH(new Request('https://fixture.test/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json','oai-authenticated-user-id':'fixture','x-socioscope-role':role},body:JSON.stringify(body)}));
 assert.equal((await assign(split,'viewer')).status,403);
 assert.equal((await assign({...split,expectedNr:1})).status,409);
 assert.equal((await assign({...split,potCounts:{...split.potCounts,ega_pro:2}})).status,409);
 assert.equal((await assign({...split,agency:''})).status,400);
 assert.equal((await assign(split)).status,200);
 const assigned=await (await get('nrReport=1&year=2026')).json();assert.equal(assigned.totalAI,1);assert.equal(assigned.totalSpecific,1);assert.equal(assigned.totalRecorded,2);assert.equal(assigned.rows[0].allocationConfirmed,true);
 assert.equal((await (await get('nrBudget=distributed&year=2026')).json()).distribution.totalUlm,1);
 assert.equal((await assign({...split,potCounts:{...split.potCounts,ega_pro:0,training:1}})).status,200);
 const training=await (await get('nrReport=1&year=2026')).json();
 assert.equal(training.potTotals.training,1);
 assert.equal(training.totalAI,1);
 assert.equal(training.totalSpecific,1);
 assert.equal(training.totalUlm,2);
 assert.equal(training.totalRecorded,2);
 assert.equal((await (await get('nrBudget=distributed&year=2026')).json()).distribution.totalUlm,1);


 assert.equal((await get('nrBudget=1&year=abc')).status,400);
 assert.deepEqual((await (await get('nrBudget=1&year=2027')).json()).budget,emptyNRBudget(2027));
 const response=await get('nrBudget=headcounts&year=2025');assert.equal(response.status,200);
 const {headcounts}=await response.json();
 assert.equal(headcounts.asOf,'2025-12-31');assert.equal(headcounts.sourceDate,'2025-12-31');assert.equal(headcounts.basis,'individual');assert.equal(headcounts.referenceDate,'2025-12-31');
 assert.deepEqual(calls.at(-1),[true,undefined,'2025-12-31',false]);
 const previousYearResponse=await get('nrBudget=headcounts&year=2024');assert.equal(previousYearResponse.status,200);
 const previousPhoto=(await previousYearResponse.json()).headcounts;
 assert.equal(previousPhoto.sourceDate,'2024-12-31');
 assert.equal(previousPhoto.asOf,'2024-12-31');
 assert.equal(previousPhoto.basis,'rup');
 assert.deepEqual(previousPhoto.agencies,[{agency:'Agence B',effectif:1},{agency:'Agence C',effectif:1}]);
 assert.deepEqual(calls.at(-1),[true,undefined,'2024-12-31',false]);
 const archiveResponse=await get('nrBudget=headcounts&year=2023');assert.equal(archiveResponse.status,200);
 const archivePhoto=(await archiveResponse.json()).headcounts;
 assert.equal(archivePhoto.basis,'rup');assert.equal(archivePhoto.sourceDate,'2024-01-15');
 assert.equal(archivePhoto.referenceDate,'2023-12-31');
 assert.deepEqual(archivePhoto.agencies,[{agency:'Agence B',effectif:1}]);
 const rollingResponse=await get('nrBudget=headcounts&year=2022');assert.equal(rollingResponse.status,200);
 const rollingPhoto=(await rollingResponse.json()).headcounts;
 assert.equal(rollingPhoto.basis,'rolling');assert.equal(rollingPhoto.asOf,'2022-12-31');
 assert.equal(rollingPhoto.sourceDate,'2022-10-31');
 assert.deepEqual(rollingPhoto.agencies,[{agency:'Agence C',effectif:1}]);
 assert.deepEqual(calls.at(-1),[true,undefined,'2022-12-31',false]);
 const currentResponse=await get('nrBudget=headcounts&year='+currentYear);assert.equal(currentResponse.status,200);
 const currentPhoto=(await currentResponse.json()).headcounts;
 const nearby=today>=currentRupDate;
 assert.equal(currentPhoto.sourceDate,nearby?currentRupDate:recentIndividualDate);
 assert.equal(currentPhoto.asOf,nearby?currentRupDate:today);
 assert.equal(currentPhoto.basis,nearby?'rup':'rolling');
 assert.deepEqual(currentPhoto.agencies,[{agency:nearby?'Agence B':'Agence A',effectif:nearby?2:1}]);
 assert.deepEqual(calls.at(-1),[true,undefined,today,false]);
 const futureResponse=await get('nrBudget=headcounts&year=2100');assert.equal(futureResponse.status,200);
 const futurePhoto=(await futureResponse.json()).headcounts;
 assert.equal(futurePhoto.basis,'rolling');assert.equal(futurePhoto.asOf,today);
 assert.equal(futurePhoto.referenceDate,'2100-12-31');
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
 const rollingBudget={...emptyNRBudget(2022),headcounts:rollingPhoto};
 assert.equal((await save(rollingBudget)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2022')).json()).budget,rollingBudget);
 const archiveBudget={...emptyNRBudget(2023),headcounts:archivePhoto};
 assert.equal((await save(archiveBudget)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2023')).json()).budget,archiveBudget);
 const oldRolling={...emptyNRBudget(2026),headcounts:{...headcounts,asOf:'2026-06-30'},unitAllocated:20};
 objects.set('nr-budgets/2026.json',JSON.stringify(oldRolling));
 const existing={...oldRolling,unitAllocated:25};
 assert.equal((await save(existing)).status,200);
 assert.deepEqual((await (await get('nrBudget=1&year=2026')).json()).budget,existing);
 assert.equal((await save({...existing,headcounts:{...existing.headcounts,asOf:'2026-07-01'}})).status,400);
 // A loan from another year can be reimbursed only once and has no CSP effect.
 const accountYear=currentYear;
 const accountEntry={year:accountYear,agentId:'Z00007',name:'AGENT FICTIF C',loanDate:'2022-12-01',restitutionDate:'',nr:2,agency:'Agence C',sourceUnit:'Unité fictive',reason:'Restitution comptable d’un prêt confirmé.'};
 const accountingPatch=(body:unknown,role='admin')=>route.PATCH(new Request('https://fixture.test/api/csp',{method:'PATCH',headers:{'Content-Type':'application/json','oai-authenticated-user-id':'fixture','x-socioscope-role':role},body:JSON.stringify(body)}));
 const saveAccount={action:'save-nr-accounting',entry:accountEntry,confirmed:true};
 const beforeAccount=await (await get('nrReport=1&year='+accountYear)).json();
 assert.equal((await accountingPatch(saveAccount,'viewer')).status,403);
 assert.equal((await accountingPatch({...saveAccount,confirmed:false})).status,400);
 assert.equal((await accountingPatch({...saveAccount,entry:{...accountEntry,name:'IDENTITE INCONNUE'}})).status,400);
 assert.equal((await accountingPatch(saveAccount)).status,200);
 assert.equal((await accountingPatch(saveAccount)).status,409);
 const afterAccount=await (await get('nrReport=1&year='+accountYear)).json();
 assert.equal(afterAccount.totalAI,beforeAccount.totalAI+2);
 assert.equal(afterAccount.agents,beforeAccount.agents);
 assert.equal(afterAccount.totalCsp,beforeAccount.totalCsp);
 assert.equal(afterAccount.totalManual,beforeAccount.totalManual);
 const accountingEntry=afterAccount.rows.find(r=>r.source==='accounting').accountingEntry;
 assert.equal(accountingEntry.nr,2);
 assert.equal(accountingEntry.loanDate,'2022-12-01');
 assert.equal((await get('nrReport=1&year=2022')).status,200);
 assert.equal((await (await get('nrReport=1&year=2022')).json()).totalAccounting,0);
 if(accountYear>=2026){
  const dist=(await (await get('nrBudget=distributed&year='+accountYear)).json()).distribution;
  assert.equal(dist.totalUlm,afterAccount.totalAI);
  assert.ok(dist.agencies.some(r=>r.agency==='Agence C'&&r.distributed>=2));
 }
 assert.equal((await accountingPatch({...saveAccount,entry:{...accountEntry,nr:3},expectedUpdatedAt:'obsolete'})).status,409);
 assert.equal((await accountingPatch({...saveAccount,entry:{...accountEntry,nr:3},expectedUpdatedAt:accountingEntry.updatedAt})).status,200);
 const editedAccount=(await (await get('nrReport=1&year='+accountYear)).json()).rows.find(r=>r.source==='accounting').accountingEntry;
 assert.equal(editedAccount.nr,3);
 assert.equal((await accountingPatch({action:'delete-nr-accounting',year:accountYear,id:editedAccount.id,expectedUpdatedAt:editedAccount.updatedAt,confirmed:true})).status,200);
 assert.equal((await (await get('nrReport=1&year='+accountYear)).json()).totalAI,beforeAccount.totalAI);
 // Manual reclassement uses the same standard salary movement as CSP.
 (globalThis as any).__nrBudgetFixture.manualEnabled=true;
 const manualEntry={agentId:'ZX2198',name:'AGENT FICTIF RECLASSEMENT',effective:'2026-03-01',gf:8,nrBefore:120,
  movement:'reclassement',reason:'reclassement_document_indisponible',pot:'ordinary',comment:'Reclassement fictif confirmé ; un autre mouvement relève de l’égalité professionnelle.'};
 const manualRequest={action:'manual-nr',entry:manualEntry,confirmed:true};
 const beforeManual=await (await get('nrReport=1&year=2026')).json();
 assert.equal((await accountingPatch(manualRequest,'viewer')).status,403);
 assert.equal((await accountingPatch({...manualRequest,confirmed:false})).status,400);
 assert.equal((await accountingPatch({...manualRequest,entry:{...manualEntry,nrBefore:125}})).status,409);
 assert.equal(manualMovements.length,0);
 const acceptedManual=await accountingPatch(manualRequest);
 assert.equal(acceptedManual.status,200,await acceptedManual.clone().text());
 const transition=await acceptedManual.json();
 assert.deepEqual([transition.gfFrom,transition.gfTo,transition.from,transition.to,transition.nrSteps,transition.movement],[8,9,120,130,2,'reclassement']);
 assert.equal(manualMovements.length,1);
 assert.equal(JSON.parse(manualMovements[0].note).accountingAgency,'Agence fictive D');
 assert.equal((await accountingPatch(manualRequest)).status,409);
 const afterManual=await (await get('nrReport=1&year=2026')).json();
 assert.equal(afterManual.totalAI,beforeManual.totalAI+2);
 assert.equal(afterManual.totalManual,beforeManual.totalManual+2);
 const countedManual=afterManual.rows.find(r=>r.agentId===manualEntry.agentId);
 assert.equal(countedManual.kind,'reclassement');
 assert.equal(countedManual.nr,2);
 assert.equal(countedManual.accountingAgency,'Agence fictive D');
 assert.equal(countedManual.allocationConfirmed,true);
 assert.equal(countedManual.potCounts.ordinary,2);
 assert.equal(countedManual.potCounts.ega_pro,0);
 assert.equal(JSON.parse(manualMovements[0].note).pot,'ordinary');
 const reassignment={action:'set-nr-allocation',year:2026,rowId:countedManual.id,agentId:manualEntry.agentId,scope:'ulm',agency:'Agence fictive D',relatedAgency:'Agence fictive D',
  reason:'Correction comptable fictive confirmée.',potCounts:{...countedManual.potCounts,ordinary:0,ega_pro:2},expectedNr:2};
 assert.equal((await accountingPatch(reassignment)).status,200);
 const editedManual=await (await get('nrReport=1&year=2026')).json();
 assert.equal(editedManual.totalAI,beforeManual.totalAI);
 assert.equal(editedManual.rows.find(r=>r.id===countedManual.id).potCounts.ega_pro,2);

 const history=await (await get('manual=1')).json();
 assert.equal(history.entries.find(r=>r.agentId===manualEntry.agentId).movement,'reclassement');
 // A checked cancellation is atomic, keeps the original manual record,
 // removes even its subsequent accounting reassignment and is admin-only.
 (globalThis as any).__nrBudgetFixture.cancellationEnabled=true;
 const cancelManual={action:'preview-cancellation',mode:'manual',id:transition.id,eventId:transition.id,reason:'Annulation fictive confirmée.'};
 assert.equal((await accountingPatch(cancelManual,'viewer')).status,403);
 const previewManual=await accountingPatch(cancelManual);
 assert.equal(previewManual.status,200,await previewManual.clone().text());
 const manualImpact=await previewManual.json();
 assert.equal(manualImpact.impact.removedNR,2);
 assert.equal(manualImpact.impact.before.nr,130);
 assert.equal(manualImpact.impact.after.nr,120);
 assert.equal((await accountingPatch({...cancelManual,action:'cancel-decision',confirmed:true,token:'stale'})).status,409);
 assert.equal(cancellations.length,0);
 assert.equal((await accountingPatch({...cancelManual,action:'cancel-decision',confirmed:true,token:manualImpact.token})).status,200);
 assert.equal(manualMovements.length,1);
 assert.equal(cancellations.length,1);
 const afterCancelManual=await (await get('nrReport=1&year=2026')).json();
 assert.equal(afterCancelManual.total,beforeManual.total);
 assert.equal(afterCancelManual.potTotals.ega_pro,beforeManual.potTotals.ega_pro);
 const canceledHistory=await (await get('manual=1')).json();
 assert.equal(canceledHistory.entries.find(r=>r.id===transition.id).cancellation.reason,cancelManual.reason);
 assert.equal((await accountingPatch(cancelManual)).status,409);
 // Exact ODJ/RD duplicates and subsequent exact reimports cannot re-credit
 // a cancelled official award, while another fictitious award remains.
 const official={...event,id:'fict-cancel-award',agentId:'A12345',name:'AGENT FICTIF ANNULATION',effective:'2026-03-01',page:1,gfDelta:0,
  gfBefore:8,gfAfter:8,nrBefore:120,nrAfter:125,nrSteps:1,agency:'Agence fictive D',recordedBefore:{gf:8,nr:120},recordedAfter:{gf:8,nr:125}};
 const officialDoc={id:'csp-fict-cancel-rd',name:'RD fictif d’annulation',date:'2026-03-10',status:'validated',created:'2026-03-10T12:00:00Z',detail:JSON.stringify({kind:'csp',documentType:'rd',perEventValidation:true,events:[official]})};
 const duplicate={...officialDoc,id:'csp-fict-cancel-odj',name:'ODJ fictif d’annulation',detail:JSON.stringify({kind:'csp',documentType:'cr',perEventValidation:true,events:[{...official,id:'fict-cancel-copy'}]})};
 documents.push(officialDoc,duplicate);
 const cancelOfficial={action:'preview-cancellation',mode:'csp',id:officialDoc.id,eventId:official.id,reason:'Annulation du bordereau fictif.'};
 const checkedOfficial=await accountingPatch(cancelOfficial);
 assert.equal(checkedOfficial.status,200,await checkedOfficial.clone().text());
 const officialImpact=await checkedOfficial.json();
 assert.equal(officialImpact.impact.removedNR,1);
 assert.equal(officialImpact.impact.linked.length,2);
 assert.equal((await accountingPatch({...cancelOfficial,action:'cancel-decision',confirmed:true,token:officialImpact.token})).status,200);
 assert.equal(documents.find(d=>d.id===officialDoc.id).detail,officialDoc.detail);
 const officialHistory=await (await get('id='+officialDoc.id)).json();
 assert.equal(officialHistory.events[0].cancellation.reason,cancelOfficial.reason);
 assert.equal(officialHistory.events[0].selected,false);
 const freshCopy={...officialDoc,id:'csp-fict-cancel-later',date:'2026-04-10',detail:JSON.stringify({kind:'csp',documentType:'rd',events:[{...official,id:'fict-later-copy'}]})};
 documents.push(freshCopy);
 const afterCancelOfficial=await (await get('nrReport=1&year=2026')).json();
 assert.equal(afterCancelOfficial.total,beforeManual.total);
 assert.equal(afterCancelOfficial.rows.some(r=>r.agentId===official.agentId),false);
 // A later validated relative reclassement (same effective date) is
 // recalculated only with express opt-in; its original stored PDF row is unchanged.
 const rebaseAgent={agentId:'A12346',name:'AGENT FICTIF REMPLACEMENT'};
 const earlierAward={...official,...rebaseAgent,id:'fict-rebase-first',gfBefore:8,gfAfter:8,nrBefore:120,nrAfter:125,nrSteps:1,recordedBefore:{gf:8,nr:120},recordedAfter:{gf:8,nr:125}};
 const laterAward={...earlierAward,id:'fict-rebase-second',kind:'reclassement',gfDelta:1,gfBefore:8,gfAfter:9,nrBefore:125,nrAfter:135,nrSteps:undefined,recordedBefore:{gf:8,nr:125},recordedAfter:{gf:9,nr:135}};
 const firstDoc={...officialDoc,id:'csp-fake-rebase-first',detail:JSON.stringify({kind:'csp',documentType:'cr',perEventValidation:true,events:[earlierAward]})};
 const laterDoc={...officialDoc,id:'csp-fake-rebase-second',date:'2026-06-10',detail:JSON.stringify({kind:'csp',documentType:'cr',perEventValidation:true,events:[laterAward]})};
 documents.push(firstDoc,laterDoc);
 const cancelRebase={action:'preview-cancellation',mode:'csp',id:firstDoc.id,eventId:earlierAward.id,reason:'Annulation fictive au profit du reclassement.'};
 assert.equal((await accountingPatch(cancelRebase)).status,409);
 const checkedRebase=await accountingPatch({...cancelRebase,allowRebase:true});
 assert.equal(checkedRebase.status,200,await checkedRebase.clone().text());
 const checkedImpact=await checkedRebase.json();
 assert.equal(checkedImpact.impact.before.nr,135);assert.equal(checkedImpact.impact.after.nr,130);
 assert.equal(checkedImpact.impact.rebases.length,1);assert.equal(checkedImpact.impact.removedNR,1);
 assert.equal((await accountingPatch({...cancelRebase,action:'cancel-decision',confirmed:true,token:checkedImpact.token})).status,409);
 assert.equal((await accountingPatch({...cancelRebase,allowRebase:true,action:'cancel-decision',confirmed:true,token:checkedImpact.token})).status,200);
 const newReport=await (await get('nrReport=1&year=2026')).json();
 assert.equal(newReport.rows.filter(r=>r.agentId===rebaseAgent.agentId).reduce((n,r)=>n+(r.nr||0),0),2);
 const rebased=await (await get('id='+laterDoc.id)).json();
 assert.equal(rebased.events[0].nrBefore,120);assert.equal(rebased.events[0].nrAfter,130);
 assert.equal(rebased.events[0].cancellationRebase.nrAfter,135);
 assert.equal(JSON.parse(documents.find(d=>d.id===laterDoc.id).detail).events[0].nrAfter,135);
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

