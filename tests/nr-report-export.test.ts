import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {buildNRWorkbook,NR_EXPORT_SHEETS} from '../src/lib/nr-report-export.ts';
import {emptyNRPots,NR_POTS,type AccountedNRRow,type NRPotCounts} from '../src/lib/nr-allocation.ts';

function row(id:string,name:string,nr:number|null,counts:Partial<NRPotCounts>,manual=false):AccountedNRRow{
 return {id,agentId:'001'+id,name,effective:'2026-01-01',agency:'AMT EST',kind:'avancement',motif:'Avancement',
 beforeNR:150,afterNR:nr===null?null:150+5*nr,beforeGF:9,afterGF:9,nr,source:'csp',
 documentId:'rd',document:'RD.pdf',meetingDate:'2026-02-01',justification:nr===null?'à vérifier':'écart NR',
 allocationScope:'ulm',accountingAgency:'AMT EST',relatedAgency:'AMT EST',allocationReason:manual?'Classement manuel validé':'',
 allocationConfirmed:manual,potCounts:{...emptyNRPots(),...counts},automaticPotCounts:{...emptyNRPots(),ordinary:nr??0}};
}
const data=[
 row('1','ZOLA',2,{ordinary:2}),row('2','ÉVRARD',3,{ordinary:1,ega_pro:2},true),
 row('3','ADAM',1,{parcours_mandates:1},true),row('4','BENOIT',4,{posthume:4}),
 row('5','DUPONT',1,{salary_rebalance:1}),row('6','DURAND',2,{cedantes:2}),
 row('7','FAVRE',1,{to_clarify:1}),row('8','GARCIA',null,{}),row('9','HERVE',0,{}),row('10','AGENT FICTIF FORMATION',3,{ordinary:1,training:2},true)
];
const allRows=(book:XLSX.WorkBook,name:string)=>XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[name],{defval:''});
const details=(book:XLSX.WorkBook,name:string)=>allRows(book,name).slice(0,-1);
const share='NR attribués dans cet onglet';
test('Excel : onglets par contingent, total exact et split manuel sans double comptage',()=>{
 const book=buildNRWorkbook(data,2026);
 const reopened=XLSX.read(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
 assert.deepEqual(reopened.SheetNames,['Synthèse',...NR_POTS.map(p=>NR_EXPORT_SHEETS[p]),'Gains à vérifier','Sans NR']);
 const ai=details(reopened,'AI'),ega=details(reopened,'Éga pro');
 assert.deepEqual(ai.map(r=>r.Agent),['AGENT FICTIF FORMATION','ÉVRARD','ZOLA']);
 assert.equal(ai[1][share],1);
 assert.equal(ega[0][share],2);
 assert.equal(ega[0]['NR collectés (mouvement entier)'],3);
 assert.equal(ega[0]['Classement manuel'],'Oui');
 assert.equal(ega[0]['Identifiant du mouvement'],ai[1]['Identifiant du mouvement']);
 assert.equal(ega[0].Identifiant,'0012');
 assert.equal(details(reopened,'Gains à vérifier')[0][share],'');
 assert.equal(details(reopened,'Sans NR')[0][share],0);
 const total=NR_POTS.flatMap(p=>details(reopened,NR_EXPORT_SHEETS[p])).reduce((sum,r)=>sum+Number(r[share]),0);
 assert.equal(total,data.reduce((sum,r)=>sum+(r.nr??0),0));
 const summary=XLSX.utils.sheet_to_json<unknown[]>(reopened.Sheets['Synthèse'],{header:1});
 assert.deepEqual(summary.at(-1),['Total de la sélection','Situations distinctes',10,17]);
});
test('Excel : export filtré ne réintroduit pas les autres contingents ni les agents absents de la sélection',()=>{
 const selection=data.filter(r=>r.id!=='3');
 const specific=buildNRWorkbook(selection,2026,'specific');
 assert.deepEqual(specific.SheetNames,['Synthèse','Éga pro','Posthumes','Détachés syndicaux et sociaux','Rééquilibrage salarial','Formation promo. et autres']);
 assert.equal(details(specific,'Détachés syndicaux et sociaux').length,0);
 assert.equal(details(specific,'Éga pro')[0][share],2);
 const ai=buildNRWorkbook(data,2026,'ordinary');
 assert.deepEqual(ai.SheetNames,['Synthèse','AI']);
 assert.equal(details(ai,'AI').length,3);
 const unchecked=buildNRWorkbook(data,2026,'unchecked');
 assert.deepEqual(unchecked.SheetNames,['Synthèse','Gains à vérifier']);
 assert.deepEqual(details(unchecked,'Gains à vérifier').map(r=>r.Agent),['GARCIA']);
});

test('Excel : chaque feuille se termine par un total exact, hors filtre, sans sommer les NR de référence',()=>{
 const reopened=XLSX.read(XLSX.write(buildNRWorkbook(data,2026),{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
 for(const p of NR_POTS){
  const name=NR_EXPORT_SHEETS[p],rows=allRows(reopened,name),footer=rows.at(-1)!;
  const n=rows.length-1,total=data.reduce((sum,r)=>sum+r.potCounts[p],0);
  assert.match(String(footer.Agent),new RegExp('^TOTAL ONGLET \\('+n+' situation'));
  assert.equal(footer[share],total);
  assert.equal(footer['NR collectés (mouvement entier)'],'');
  assert.equal(reopened.Sheets[name]['!autofilter']?.ref,'A1:V'+(n+1));
  assert.equal(reopened.Sheets[name]['L'+(n+2)].f,'SUM(L2:L'+(n+1)+')');
 }
 const unknown=allRows(reopened,'Gains à vérifier').at(-1)!;
 assert.equal(unknown[share],'');
 assert.equal(unknown.Agent,'TOTAL ONGLET (1 situation)');
 const empty=buildNRWorkbook([],2026,'ordinary');
 assert.equal(allRows(empty,'AI').at(-1)![share],0);
 assert.equal(empty.Sheets.AI['!autofilter']?.ref,'A1:V1');
});

test('Excel : le pot Formation est exportable seul avec la part exacte et son total',()=>{
 const book=buildNRWorkbook(data,2026,'training');
 const name=NR_EXPORT_SHEETS.training;
 assert.deepEqual(book.SheetNames,['Synthèse',name]);
 assert.equal(details(book,name)[0][share],2);
 assert.equal(allRows(book,name).at(-1)?.[share],2);
 assert.equal(book.Sheets[name].L3.f,'SUM(L2:L2)');
});

test('Excel : restitution comptable dans AI, sans fausse évolution de classement',()=>{
 const adjustment:AccountedNRRow={...row('adjustment','AGENT FICTIF RESTITUTION',2,{ordinary:2},true),
  source:'accounting',kind:'nr-accounting',motif:'Restitution à l’unité cédante',
  beforeNR:null,afterNR:null,beforeGF:null,afterGF:null,justification:'mouvement comptable',
  potEvidence:'Mutation / prêt initial : 2025-08-15',meetingDate:'',document:'Restitutions comptables (hors CSP)'};
 const book=buildNRWorkbook([adjustment],2026,'ordinary'),entry=details(book,'AI')[0];
 assert.equal(entry[share],2);
 assert.equal(entry['NR avant'],'');
 assert.equal(entry['NR après'],'');
 assert.equal(entry['GF avant'],'');
 assert.equal(entry['GF après'],'');
 assert.match(String(entry.Provenance),/sans avancement/);
 assert.equal(allRows(book,'AI').at(-1)?.[share],2);
});
