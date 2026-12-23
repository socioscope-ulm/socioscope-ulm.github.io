import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateNRReport,type NRReportEvent,type NRReportDocument} from '../src/lib/csp-nr-report.ts';
import {applyNRScopes,emptyNRPots,validNRPotCounts} from '../src/lib/nr-allocation.ts';
import {compareNRDisplayRows} from '../src/lib/nr-report-display.ts';

const event=(id:string,agentId:string,agency='') : NRReportEvent => ({
 id,name:'PERSONNE FICTIVE '+id,agentId,kind:'avancement',effective:'2026-01-01',
 selected:true,approved:true,recordedBefore:{gf:18,nr:350,...(agency?{agency}:{})},
 recordedAfter:{gf:18,nr:355,...(agency?{agency}:{})}
});
const doc:NRReportDocument={id:'csp-fictif',name:'Document fictif',status:'validated',date:'2026-09-01',documentType:'rd',events:[event('a','FA0011'),event('b','FB0022','DIRECTION'),event('c','FC0033','AMT EST')]};
test('Un NR sans agence reste visible dans le parcours, mais non imputé avant classement',()=>{
 const base=calculateNRReport([doc],2026),s=applyNRScopes(base,[]);
 assert.equal(base.total,3);assert.equal(s.totalRecorded,3);
 assert.equal(s.totalUlm,2);assert.equal(s.totalToClarify,1);
 assert.equal(s.totalOutside,0);
 assert.equal(s.rows.find(r=>r.agentId==='FA0011')?.allocationScope,'to_clarify');
 assert.equal(s.rows.find(r=>r.agentId==='FB0022')?.accountingAgency,'DIRECTION');
});
test('Un NR d’une unité externe peut conserver son agence actuelle sans la créditer',()=>{
 const base=calculateNRReport([doc],2026);
 const source=base.rows.find(r=>r.agentId==='FA0011')!;
 const original=JSON.stringify(base);
 const s=applyNRScopes(base,[{rowId:source.id,agentId:source.agentId,scope:'outside_ulm',relatedAgency:'DIRECTION',reason:'Attribué par unité extérieure avant arrivée dans ULM'}]);
 assert.equal(s.totalUlm,2);assert.equal(s.totalOutside,1);assert.equal(s.totalToClarify,0);
 const assigned=s.rows.find(r=>r.id===source.id)!;
 assert.equal(assigned.accountingAgency,'');
 assert.equal(assigned.relatedAgency,'DIRECTION');
 assert.equal(assigned.beforeNR,350);assert.equal(assigned.afterNR,355);
 assert.equal(JSON.stringify(base),original,'les événements et chiffres de carrière ne sont jamais modifiés');
});
test('Une agence ULM ne reçoit pas de NR externes ou à clarifier',()=>{
 const base=calculateNRReport([doc],2026);
 const source=base.rows.find(r=>r.agentId==='FA0011')!;
 const other=base.rows.find(r=>r.agentId==='FB0022')!;
 const s=applyNRScopes(base,[{rowId:source.id,agentId:source.agentId,scope:'ulm',agency:'AMT EST',reason:'Attribution ULM confirmée par document'}, {rowId:other.id,agentId:other.agentId,scope:'outside_ulm',relatedAgency:'DIRECTION',reason:'Attribution hors unité ULM confirmée'}]);
 assert.equal(s.totalUlm,2);assert.equal(s.totalOutside,1);
 assert.equal(s.rows.filter(r=>r.allocationScope==='ulm'&&r.accountingAgency==='AMT EST').reduce((v,r)=>v+r.nr!,0),2);
 assert.equal(s.rows.filter(r=>r.allocationScope==='ulm'&&r.accountingAgency==='DIRECTION').length,0);
});
test('Un classement obsolète avec un mauvais NNI ne peut pas influencer les totaux',()=>{
 const base=calculateNRReport([doc],2026),source=base.rows[0];
 const s=applyNRScopes(base,[{rowId:source.id,agentId:'OTHER1',scope:'outside_ulm',reason:'Ne doit pas être appliqué'}]);
 assert.equal(s.totalOutside,0);assert.equal(s.totalToClarify,1);
});


test('Le classement manuel du RD rapproché reste appliqué à l’ODJ conservé',()=>{
 const odj={...event('odj','AAA111','AMT EST'),name:'AGENT FICTIF',nrBefore:350,nrAfter:355,nrSteps:1};
 const rd={...event('rd','AAA111','AMT EST'),name:odj.name,nrSteps:1,recordedBefore:{gf:18,nr:355,agency:'AMT EST'},recordedAfter:undefined};
 const base=calculateNRReport([{...doc,id:'odj-doc',documentType:'cr',events:[odj]},{...doc,id:'rd-doc',documentType:'rd',events:[rd]}],2026);
 assert.equal(base.total,1);
 const earlier={rowId:'rd-doc:rd',agentId:'AAA111',scope:'outside_ulm' as const,reason:'Attribution externe confirmée'};
 assert.equal(applyNRScopes(base,[earlier]).totalOutside,1);
 assert.equal(applyNRScopes(base,[earlier,{rowId:'odj-doc:odj',agentId:'AAA111',scope:'ulm',agency:'AMT EST',reason:'Attribution ULM rectifiée'}]).totalUlm,1);
});

test('AI, cinq mesures spécifiques et unités cédantes sont exclusifs et conservent le total',()=>{
 const e=(id:string,kind:string,annotation:string,nr=1)=>({...event(id,'FA00'+id,'AMT EST'),kind,movementReason:annotation,recordedAfter:{gf:18,nr:350+nr*5,agency:'AMT EST'}});
 const base=calculateNRReport([{...doc,events:[e('1','avancement','Avancement au choix'),e('2','avancement','Mesure Éga-pro'),e('3','posthume','',4),e('4','reclassement','Accord Parcours des Mandatés',2),e('5','avancement','Accord Moyens bénévoles'),e('6','mesure','Rééquilibrage salarial'),e('7','avancement','Attribution unité cédante'),e('8','avancement','Hors accord Éga pro'),e('9','mesure','Mesure salariale générale'),e('10','avancement','Formation promotionnelle',2)]}],2026);
 const c=base.rows.find(r=>r.agentId==='FA007')!;
 const report=applyNRScopes(base,[{rowId:c.id,agentId:c.agentId,scope:'outside_ulm',reason:'Attribution par unité cédante'}]);
 assert.deepEqual(report.potTotals,{ordinary:3,ega_pro:1,posthume:4,parcours_mandates:3,salary_rebalance:1,training:2,cedantes:1,to_clarify:0});
 assert.equal(report.totalAI,3);assert.equal(report.totalSpecific,11);assert.equal(report.totalUlm,14);assert.equal(report.totalRecorded,15);
 assert.equal(Object.values(report.potTotals).reduce((a,b)=>a+b,0),base.total);
});
test('une ancienne saisie hors ULM pour recalage SMIC est reclassée mais les véritables unités cédantes restent exclues',()=>{
 const base=calculateNRReport([{...doc,manual:true,events:[event('a','FA0011','AMT NORD-OUEST'),event('b','FB0022','DIRECTION')]}],2026);
 const override=(agentId:string,reason:string)=>({agentId,rowId:base.rows.find(r=>r.agentId===agentId)!.id,scope:'outside_ulm' as const,reason,relatedAgency:'AMT NORD-OUEST'});
 const report=applyNRScopes(base,[override('FA0011','RECALAGE DE NR SUITE A AUGMENTATION DU SMIC'),override('FB0022','NR octroyé par l’ancienne unité')]);
 assert.equal(report.totalSpecific,1);assert.equal(report.totalOutside,1);assert.equal(report.totalAI,0);assert.equal(report.totalRecorded,2);
 const row=report.rows.find(r=>r.agentId==='FA0011')!;assert.equal(row.potCounts.salary_rebalance,1);assert.equal(row.accountingAgency,'AMT NORD-OUEST');
});
test('répartition manuelle partielle prioritaire, pas de double comptage, rejet des nombres obsolètes et des agences inconnues',()=>{
 const base=calculateNRReport([{...doc,events:[{...event('a','FA0011','AMT EST'),kind:'posthume',recordedAfter:{gf:18,nr:365,agency:'AMT EST'}}]}],2026);
 const {id,agentId}=base.rows[0];const potCounts={ordinary:1,ega_pro:1,posthume:0,parcours_mandates:0,salary_rebalance:0,training:0,cedantes:1,to_clarify:0};
 const entry={rowId:id,agentId,scope:'ulm' as const,agency:'AMT EST',reason:'Répartition confirmée par direction',potCounts};
 const report=applyNRScopes(base,[entry]);assert.equal(report.totalAI,1);assert.equal(report.totalSpecific,1);assert.equal(report.totalOutside,1);assert.equal(report.totalRecorded,3);assert.equal(report.rows[0].automaticPotCounts.posthume,3);
 let stale=applyNRScopes(base,[{...entry,potCounts:{...potCounts,ordinary:2}}]);assert.equal(stale.totalToClarify,3);assert.equal(stale.rows[0].allocationNeedsReview,true);assert.equal(stale.totalAI,0);
 stale=applyNRScopes({...base,rows:[{...base.rows[0],agency:'Agence non renseignée'}]},[{...entry,agency:''}]);assert.equal(stale.totalAI,0);assert.equal(stale.totalToClarify,1);
});
test('des indications spécifiques concurrentes restent à clarifier, jamais comptées deux fois',()=>{
 const base=calculateNRReport([{...doc,events:[{...event('a','FA0011','AMT EST'),movementReason:'Éga pro',observations:'Rééquilibrage salarial'}]}],2026);
 const report=applyNRScopes(base,[]);assert.equal(report.totalToClarify,1);assert.equal(report.totalAI,0);assert.equal(report.totalSpecific,0);
});

test('la provenance unité cédante n’est automatique que si l’attribution est explicite',()=>{
 const base=calculateNRReport([{...doc,events:[{...event('a','FA0011','AMT EST'),observations:'NR octroyé par l’ancienne unité'},{...event('b','FB0022','AMT EST'),observations:'Mutation depuis unité cédante'}]}],2026);
 const report=applyNRScopes(base,[]);assert.equal(report.totalAI,1);assert.equal(report.totalOutside,1);assert.equal(report.totalRecorded,2);
});


test('la visualisation des NR est alphabétique, indépendamment de la date, de l’agence et du pot, avant pagination',()=>{
 const row=(id:string,name:string,agency:string,pot:string,effective:string,agentId=id)=>({id,name,agency,pot,effective,agentId,meetingDate:'2026-03-01'});
 const source=[row('z','ZEBRE ALAIN','ALN','ordinary','2026-01-01'),row('a','ÉVRARD CÉLINE','AMT EST','ordinary','2026-03-01'),row('b','BERNARD JEAN','DIRECTION','cedantes','2026-01-01'),row('e2','ÉVRARD CÉLINE','AMT EST','ordinary','2026-06-01','a'),row('c','ABADIE LUC','AMT EST','parcours_mandates','2026-09-01'),row('d','DURAND ANNE','ALN','ordinary','2026-01-01')];
 const sorted=[...source].sort(compareNRDisplayRows);
 assert.deepEqual(sorted.map(r=>r.id),['c','b','d','a','e2','z']);
 assert.deepEqual(sorted.filter(r=>r.pot==='ordinary').map(r=>r.id),['d','a','e2','z']);
 assert.deepEqual(sorted.filter(r=>r.agency==='AMT EST').map(r=>r.id),['c','a','e2']);
 assert.deepEqual(sorted.slice(0,3).map(r=>r.id),['c','b','d']);
 assert.deepEqual(source.map(r=>r.id),['z','a','b','e2','c','d']);
});

test('Les anciens classements restent valides et les répartitions Formation sont exclusives',()=>{
 const base=calculateNRReport([{...doc,events:[{...event('a','ZX0001','Agence fictive'),recordedAfter:{gf:18,nr:365,agency:'Agence fictive'}}]}],2026);
 const {id,agentId}=base.rows[0];
 const full={...emptyNRPots(),ordinary:1,ega_pro:2};
 const {training:_,...legacy}=full;
 const override={rowId:id,agentId,scope:'ulm' as const,reason:'Ventilation historique confirmée',agency:'Agence fictive'};
 const old=applyNRScopes(base,[{...override,potCounts:legacy}]);
 assert.deepEqual(old.rows[0].potCounts,full);
 assert.equal(old.rows[0].allocationNeedsReview,false);
 assert.equal(old.totalRecorded,3);
 assert.equal(old.totalSpecific,2);
 const newPots={...emptyNRPots(),ordinary:1,training:2};
 assert.ok(validNRPotCounts(newPots,3));
 const classified=applyNRScopes(base,[{...override,potCounts:newPots}]);
 assert.equal(classified.totalAI,1);
 assert.equal(classified.potTotals.training,2);
 assert.equal(classified.totalSpecific,2);
 assert.equal(classified.totalUlm,3);
 assert.equal(classified.totalRecorded,old.totalRecorded);
 assert.equal(classified.rows[0].allocationConfirmed,true);
 const stale=applyNRScopes(base,[{...override,potCounts:{...legacy,ordinary:2}}]);
 assert.equal(stale.rows[0].allocationNeedsReview,true);
 assert.equal(stale.totalToClarify,3);
});
