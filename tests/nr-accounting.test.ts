import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateNRReport} from '../src/lib/csp-nr-report.ts';
import {applyNRScopes} from '../src/lib/nr-allocation.ts';
import {summarizeNRDistribution} from '../src/lib/nr-budget.ts';
import {appendNRAccounting,cleanNRAccountingInput,decodeNRAccountingEntry,nrAccountingId,validateNRAccountingInput,type NRAccountingInput,type NRAccountingEntry} from '../src/lib/nr-accounting.ts';

const fictive:NRAccountingInput={year:2026,agentId:'ZX9876',name:'AGENT FICTIF',loanDate:'2025-08-15',restitutionDate:'',nr:2,agency:'Agence fictive',sourceUnit:'Unité fictive',reason:'Remboursement du prêt de NR confirmé.'};
const stored:NRAccountingEntry={...fictive,id:nrAccountingId(fictive),updatedAt:'2026-04-20T12:00:00Z',updatedBy:'administrateur fictif'};
test('restitution on a later year consumes AI without a CSP gain or new beneficiary',()=>{
 const raw=calculateNRReport([],2026);
 const initial=applyNRScopes(raw,[]);
 const r=appendNRAccounting(initial,[stored,stored]);
 assert.equal(r.totalAccounting,2);
 assert.equal(r.totalAI,2);
 assert.equal(r.potTotals.ordinary,2);
 assert.equal(r.totalUlm,2);
 assert.equal(r.totalRecorded,2);
 assert.equal(r.total,2);
 assert.equal(r.totalCsp,0);
 assert.equal(r.totalManual,0);
 assert.equal(r.agents,0);
 assert.equal(r.rows.length,1);
 assert.equal(r.rows[0].source,'accounting');
 assert.equal(r.rows[0].beforeNR,null);
 assert.equal(r.rows[0].afterNR,null);
 assert.equal(r.rows[0].beforeGF,null);
 assert.equal(r.rows[0].afterGF,null);
 assert.equal(r.rows[0].effective,'2026');
 assert.equal(r.rows[0].allocationReason,fictive.reason);
 assert.equal(r.rows[0].accountingEntry?.loanDate,'2025-08-15');
 assert.deepEqual(summarizeNRDistribution(r).agencies,[{agency:'Agence fictive',distributed:2}]);
 assert.equal(summarizeNRDistribution(r).totalUlm,2);
 assert.equal(initial.total,0);
 assert.equal(initial.rows.length,0);
 assert.equal(appendNRAccounting(applyNRScopes(calculateNRReport([],2025),[]),[stored]).totalAI,0);
});
test('accounting and individual movements coexist, and the restitution is not an individual advancement',()=>{
 const document={id:'rd-fictif',name:'RD fictif',date:'2026-04-01',status:'validated',documentType:'rd' as const,events:[{id:'sample',name:'AUTRE AGENT FICTIF',agentId:'ZX9877',kind:'avancement',effective:'2026-01-01',selected:true,approved:true,agency:'Agence fictive',recordedBefore:{gf:8,nr:120,agency:'Agence fictive'},recordedAfter:{gf:8,nr:125,agency:'Agence fictive'}}]};
 const initial=applyNRScopes(calculateNRReport([document],2026),[]);
 const r=appendNRAccounting(initial,[stored]);
 assert.equal(r.totalAI,initial.totalAI+2);
 assert.equal(r.agents,initial.agents);
 assert.deepEqual(r.rows.filter(row=>row.source!=='accounting'),initial.rows);
 assert.equal(r.totalCsp,initial.totalCsp);
 assert.equal(r.totalManual,initial.totalManual);
});
test('validate dates, quantity, imputation and identity of persisted accounting records',()=>{
 assert.ok(validateNRAccountingInput(fictive));
 for(const patch of [{nr:0},{nr:-2},{nr:1.5},{loanDate:'2026-02-31'},{loanDate:'2027-01-01'},{restitutionDate:'2025-12-01'},{agency:''},{agentId:'invalid'},{reason:'court'}]){
  assert.equal(validateNRAccountingInput({...fictive,...patch}),false,JSON.stringify(patch));
 }
 assert.ok(validateNRAccountingInput({...fictive,restitutionDate:'2026-01-01'}));
 assert.equal(cleanNRAccountingInput({...fictive,name:' AGENT FICTIF '}).name,'AGENT FICTIF');
 const row={id:stored.id,agent:stored.agentId,note:JSON.stringify(stored)};
 assert.deepEqual(decodeNRAccountingEntry(row),stored);
 assert.equal(decodeNRAccountingEntry({...row,agent:'ZX9877'}),null);
 assert.equal(decodeNRAccountingEntry({...row,id:'unrelated'}),null);
});
