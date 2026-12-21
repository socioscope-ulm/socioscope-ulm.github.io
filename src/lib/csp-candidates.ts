import {constantNominationAdvancement} from './csp-constant-nomination.ts';
import {reclassementReferenceChecks,reclassementReferenceSupported} from './csp-reclassement-reference.ts';
import {scopeCspPreparation} from './csp-scope.ts';
import {nominationReferenceChecks,nominationReferenceSupported} from './csp-nomination-reference.ts';
import {mutationArrivalReferences} from './csp-mutation-arrival.ts';
import {activeCspEvents} from './csp-validation.ts';
import {cumulativeNomination} from './csp-cumulative.ts';
import {resolveNominationOutcomes} from './csp-nomination-outcomes.ts';
import {acknowledgeCspDecisions} from './csp-acknowledgement.ts';
import {salaryReferenceChecks} from './csp-salary-reference.ts';
import {normalName} from './agents.ts';
import {cspNameKey} from './csp-rup.ts';
import {prepareCsp,salaryReferenceSupported,cspNonRetained,cspNRSteps,validDate} from './csp.ts';
import type {CspEvent,CspImport,CspPreview} from './csp.ts';
import type {AgentData,AgentRecord} from './agents.ts';

// Documents are evidence, including drafts. Only `prior` contains applicable
// approved movements. Import timestamps never determine ODJ/RD matching.

export function preparePendingCspArrivals(data:AgentData,events:CspEvent[],date:string,documents:CspImport[],current?:{id:string;documentType:'rd'|'cr'}):CspEvent[]{
 if(current?.documentType!=='rd')return events;
 const known=new Set([...data.records.filter(r=>r.nni).map(r=>cspNameKey(r.name)),...(data.cspIdentities||[]).map(r=>cspNameKey(r.name))]);
 const odjs=documents.filter(d=>d.id!==current.id&&d.date===date&&d.documentType==='cr'&&!d.status.startsWith('disabled'));
 return events.map(event=>{
  if(event.approved||!event.selected||event.candidacy||event.agentId&&!event.agentId.startsWith('pending-csp-')||known.has(cspNameKey(event.name)))return event;
  if(event.kind==='admission')return event.newAgent===true&&event.gfAfter!==undefined&&!!event.agency&&!!event.job&&validDate(event.effective)?{...event,identityPending:true}:event;
  if(event.kind!=='nomination'||![0,1,2].includes(event.gfDelta??-1)||!event.reference||!event.agency||!event.job||!validDate(event.effective))return event;
  const matches=odjs.flatMap(d=>d.events.filter(c=>c.candidacy&&c.selected&&!c.nonRetained&&!c.nonRetainedByRD&&!c.extractionIssue&&c.kind==='nomination'&&c.reference===event.reference&&cspNameKey(c.name)===cspNameKey(event.name)&&c.gfBefore!==undefined&&c.nrBefore!==undefined&&(!c.agency||normalName(c.agency)===normalName(event.agency))&&(!c.job||normalName(c.job)===normalName(event.job))));
  if(matches.length!==1)return event;
  const c=matches[0];
  if(event.gfBefore!==undefined&&event.gfBefore!==c.gfBefore||event.nrBefore!==undefined&&event.nrBefore!==c.nrBefore)return event;
  // A documented +1/+2 GF nomination follows the same +2 NR rule as an
  // identified appointment. Explicit NR instructions always take precedence.
  const defaultNR=(event.gfDelta??0)>0&&event.nrAfter===undefined&&event.nrSteps===undefined&&!event.nrConfirmed;
  return {...event,agentId:undefined,newAgent:true,identityPending:true,gfBefore:c.gfBefore,nrBefore:c.nrBefore,...(defaultNR?{nrSteps:2}:{})};
 });
}

// A matching RD confirms the admission itself. The ODJ can supply the
// printed entry NR; it is not an independent second career movement.
function completeRdAdmissions(data:AgentData,events:CspEvent[],date:string,documents:CspImport[],current?:{id:string;documentType:'rd'|'cr'}):CspEvent[]{
 if(current?.documentType!=='rd')return events;
 const odjs=documents.filter(d=>d.id!==current.id&&d.date===date&&d.documentType==='cr'&&!d.status.startsWith('disabled'));
 const identities=new Map<string,Set<string>>();
 const add=(name:string,id:string)=>{const key=cspNameKey(name),ids=identities.get(key)||new Set<string>();ids.add(id);identities.set(key,ids);};
 for(const r of data.records)if(r.nni)add(r.name,r.nni);
 for(const r of data.cspIdentities||[])add(r.name,r.nni);
 return events.map(e=>{
  if(e.kind!=='admission'||e.approved||!e.selected||e.candidacy||e.extractionIssue||!validDate(e.effective)||!e.agency?.trim()||!e.job?.trim()||!Number.isInteger(e.gfAfter)||e.gfAfter!<1||e.gfAfter!>30)return e;
  const name=cspNameKey(e.name);
  const matches=odjs.flatMap(d=>d.events.filter(a=>a.kind==='admission'&&a.selected&&!a.candidacy&&cspNameKey(a.name)===name).map(a=>({d,a})));
  if(!matches.length)return e;
  const blocked=(problem:string)=>({...e,extractionIssue:'Admission ODJ/RD : '+problem});
  if(matches.length!==1)return blocked('plusieurs admissions ODJ possibles ; vérifier le rapprochement.');
  const {d,a}=matches[0];
  const nnis=identities.get(name)||new Set<string>();
  if(nnis.size>1)return blocked('plusieurs NNI possibles ; confirmer le NNI.');
  if(a.extractionIssue||a.effective!==e.effective||a.gfAfter!==e.gfAfter||
   !a.agency||!a.job||['agency','job','team','m3e'].some(k=>(e as any)[k]&&(a as any)[k]&&normalName((e as any)[k])!==normalName((a as any)[k]))||
   (e.agentId&&a.agentId&&!e.agentId.startsWith('pending-csp-')&&!a.agentId.startsWith('pending-csp-')&&e.agentId!==a.agentId)||
   (a.agentId&&!a.agentId.startsWith('pending-csp-')&&nnis.size===1&&!nnis.has(a.agentId))||
   (e.agentId&&!e.agentId.startsWith('pending-csp-')&&nnis.size===1&&!nnis.has(e.agentId))||
   (e.gfBefore!==undefined&&e.gfBefore!==e.gfAfter)||(a.gfBefore!==undefined&&a.gfBefore!==e.gfAfter)||
   (e.nrAfter!==undefined&&a.nrAfter!==undefined&&e.nrAfter!==a.nrAfter)||
   (e.nrBefore!==undefined&&a.nrBefore!==undefined&&e.nrBefore!==a.nrBefore)||
   !!e.gfDelta||!!a.gfDelta||!!e.nrSteps||!!a.nrSteps)
   return blocked('informations contradictoires ou incomplètes ; vérifier les deux bordereaux.');
  const nr=e.nrAfter??a.nrAfter;
  if(nr!==undefined&&(!Number.isInteger(nr)||nr<1||nr>999)||
   (e.nrBefore!==undefined&&nr!==undefined&&e.nrBefore!==nr)||(a.nrBefore!==undefined&&nr!==undefined&&a.nrBefore!==nr))
   return blocked('NR d’admission incohérent ; vérifier les deux bordereaux.');
  const provisional=nnis.size===0&&(!e.agentId||e.agentId.startsWith('pending-csp-'))&&(!a.agentId||a.agentId.startsWith('pending-csp-'));
  // An admission with no permanent identity is allowed only after the two
  // documents match. Never derive a permanent NNI from the name.
  const note='Admission confirmée par le RD ; données concordantes avec l’ODJ « '+d.name+' », page '+a.page+'.';
  return {...e,...(provisional?{newAgent:true,identityPending:true,gfBefore:e.gfAfter}:{}),nrAfter:nr,
   note:[e.note?.includes(note)?undefined:e.note,note].filter(Boolean).join(' · ').slice(0,500)};
 });
}

// Fill a missing RD agency from exactly one matching candidature. Never
// replace a stated destination or use a contradictory ODJ as evidence.
function completeNominationAgencies(events:CspEvent[],date:string,documents:CspImport[],current?:{id:string;documentType:'rd'|'cr'}){
 if(current?.documentType!=='rd')return events;
 return events.map(e=>{
  if(e.approved||!e.selected||e.candidacy||e.kind!=='nomination'||e.agency?.trim()||e.extractionIssue||!e.reference)return e;
  const matches=documents.filter(d=>d.id!==current.id&&d.documentType==='cr'&&d.date===date&&!d.status.startsWith('disabled'))
   .flatMap(d=>d.events.filter(c=>c.candidacy&&c.selected&&!c.nonRetained&&!c.nonRetainedByRD&&c.kind==='nomination'&&c.reference===e.reference&&cspNameKey(c.name)===cspNameKey(e.name)));
  if(matches.length!==1)return e;
  const c=matches[0];
  if(!c.agency?.trim()||c.extractionIssue||e.agentId&&c.agentId&&e.agentId!==c.agentId||
   ['job','team','m3e'].some(k=>(e as any)[k]&&(c as any)[k]&&normalName((e as any)[k])!==normalName((c as any)[k]))||
   ['gfBefore','nrBefore'].some(k=>(e as any)[k]!==undefined&&(c as any)[k]!==undefined&&(e as any)[k]!== (c as any)[k]))return e;
  return {...e,agency:c.agency};
 });
}

// A relative entry in the final RD is not a second award after its ODJ.
// Existing concordant counterparts are acknowledged above. If the two
// documents disagree, do not apply the proposed increment to the already
// advanced salary: require a verified revision of the original decision
// using the RD (or explicit proof that they are independent awards).
function checkEarlierSalaryAward(e:CspPreview,date:string,documents:CspImport[],current?:{id:string;documentType:'rd'|'cr'}):string|undefined {
 if(!current||!e.selected||e.approved||e.candidacy||cspNonRetained(e)||!e.agentId||
  !['avancement','mesure','posthume'].includes(e.kind)||!validDate(e.effective))return;
 const counterparts=documents.filter(d=>d.id!==current.id&&d.date===date&&d.status==='validated'&&
  ((d.documentType==='cr'?'cr':'rd')!==current.documentType||current.documentType==='rd'&&d.documentType==='rd')&&!d.id.startsWith('manual-nr-'))
  .flatMap(d=>d.events.filter(a=>a.selected&&a.approved===true&&!a.candidacy&&!cspNonRetained(a)&&
   !a.acknowledgedByDocument&&!a.acknowledgedByRD&&a.agentId===e.agentId&&
   a.kind===e.kind&&a.effective===e.effective).map(a=>({d,a})));
 if(!counterparts.length)return;
 // Explicitly document independent, disjoint intervals AND references.
 // A calculated recordedBefore after the ODJ is never such evidence.
 const distinct=counterparts.every(({a})=>!!e.reference&&!!a.reference&&e.reference!==a.reference&&
  [e.nrBefore,e.nrAfter,a.nrBefore,a.nrAfter].every(Number.isInteger)&&
  e.nrAfter!>e.nrBefore!&&a.nrAfter!>a.nrBefore!&&
  (e.nrBefore!>=a.nrAfter!||a.nrBefore!>=e.nrAfter!));
 if(distinct)return;
 const proof=counterparts[0];
 return 'Rapprochement des documents CSP : '+(counterparts.length>1?'plusieurs décisions déjà validées correspondent':'un avancement est déjà validé')+
  ' dans « '+proof.d.name+' », page '+proof.a.page+'. Le RD fait foi : vérifier les deux bordereaux et corriger la décision initiale avant tout nouveau NR. Aucun cumul automatique.';
}

export function prepareCspDocuments(data:AgentData,events:CspEvent[],prior:CspImport[],date:string,documents:CspImport[]=[],current?:{id:string;name:string;documentType:'rd'|'cr';status?:string;created?:string}):CspPreview[]{
 // Recognize an already approved admission before the ODJ/RD completion
 // check. A previous RD may legitimately have corrected the effective date.
 if(current?.documentType==='rd'&&events.some(e=>e.kind==='admission'&&!e.approved)){
  const rows=[...documents.filter(d=>d.id!==current.id),{...current,date,status:current.status??'review',events}]
   .map(d=>({...d,detail:{documentType:d.documentType,perEventValidation:true,events:d.events}}));
  const recognized=acknowledgeCspDecisions(rows).find(d=>d.id===current.id)!.detail.events;
  const matches=new Map(recognized.filter(e=>e.kind==='admission'&&e.acknowledgedByDocument).map(e=>[e.id,e]));
  events=events.map(e=>matches.get(e.id)||e);
 }
 events=completeNominationAgencies(events,date,documents,current);
 events=completeRdAdmissions(data,events,date,documents,current);
 const scoped=scopeCspPreparation(data,events,prior);data=scoped.data;prior=scoped.prior;
 // Keep the saved status: approved ODJ decisions may be the original evidence
 // for acknowledged RD rows. Opening a preview must not turn that ODJ into a
 // draft and make an otherwise complete RD look partially validated.
 // An approved administrative +1 NR entry is an explicitly identified,
 // auditable bridge for a later official salary measure. It is never an ODJ.
 // Only clear the exact "missing earlier NR" warning; keep other warnings.
 const bridged=events.map(e=>{
  if(e.approved||e.kind!=='mesure'||!e.salaryReference||!e.agentId||!e.extractionIssue)return e;
  const warning=e.extractionIssue.match(/^Décision antérieure manquante : justificatif du passage NR (\d+) à (\d+) non intégré\.[^;]*/);
  if(!warning)return e;
  const from=Number(warning[1]),to=Number(warning[2]),reference=e.salaryReference;
  if(from+5!==to||e.nrBefore!==to||e.nrAfter!==to+5||
   reference.nni!==e.agentId||reference.nr!==to||reference.nrAfter!==e.nrAfter||reference.gf!==e.gfBefore)return e;
  const proof=prior.filter(d=>d.id.startsWith('manual-nr-')&&d.status==='validated').flatMap(d=>d.events)
   .find(p=>p.kind==='avancement'&&p.approved===true&&p.agentId===e.agentId&&
    p.gfBefore===e.gfBefore&&p.gfAfter===e.gfBefore&&p.nrBefore===from&&p.nrAfter===to&&
    p.effective<=e.effective&&p.note?.startsWith('Saisie administrative manuelle · '));
  if(!proof)return e;
  const other=e.extractionIssue.slice(warning[0].length).replace(/^\s*;\s*/,'').trim();
  const evidence='Justificatif antérieur remplacé par un avancement administratif manuel '+proof.id+
   ' (NR '+from+' à '+to+'), enregistrement tracé séparément.';
  return {...e,extractionIssue:other||undefined,note:[e.note,evidence].filter(Boolean).join(' · ').slice(0,500)};
 });
 events=bridged;
 const arrivals=mutationArrivalReferences(events,date,documents,current?.id);events=preparePendingCspArrivals(data,arrivals.events,date,documents,current);
 const evidence=current?[...documents.filter(d=>d.id!==current.id),{...current,date,status:current.status??'review',events}]:documents;
 if(current){const acknowledged=acknowledgeCspDecisions(evidence.map(d=>({...d,detail:{documentType:d.documentType,perEventValidation:true,events:d.events}})));events=acknowledged.find(d=>d.id===current.id)!.detail.events;}
 if(!current){const id='csp-outcome-preview';events=resolveNominationOutcomes([...documents.map(d=>({...d,detail:{documentType:d.documentType,perEventValidation:true,events:d.events}})),{id,name:'Aperçu ODJ',date,status:'review',detail:{documentType:'cr',events}}]).find(d=>d.id===id)!.detail.events;}
 const context=prior.map(d=>({...d,events:d.events.filter(e=>(!e.salaryReference||salaryReferenceSupported(e,evidence))&&(!e.nominationReference||nominationReferenceSupported(e,evidence))&&(!e.reclassementReference||reclassementReferenceSupported(e,evidence)))}));
 const initial=prepareCsp(data,events,context,date);
 const checks=salaryReferenceChecks(data,events,date,evidence);
 const reclassifications=reclassementReferenceChecks(initial,date,evidence,current?.documentType==='rd'?current.id:undefined);
 checks.reclassementReferences=reclassifications.references;
 for(const p of initial)if(['ready','scheduled','covered','duplicate'].includes(p.state)) {reclassifications.references.delete(p.id);if(!reclassifications.problems.get(p.id)?.includes('valeurs explicites du RD'))reclassifications.problems.delete(p.id);}
 for(const [id,problem] of reclassifications.problems)checks.problems.set(id,problem);
 const nominations=nominationReferenceChecks(data,events,date,evidence);
 checks.nominationReferences=nominations.references;
 for(const p of initial){
  if(p.before?.gf!==undefined&&p.before?.nr!==undefined){nominations.references.delete(p.id);if(!nominations.problems.get(p.id)?.includes('classement cible explicite'))nominations.problems.delete(p.id);continue;}
  const ref=nominations.references.get(p.id);if(!ref)continue;
  if(p.before?.gf!==undefined&&p.before.gf!==ref.gf||p.before?.nr!==undefined&&p.before.nr!==ref.nr)checks.problems.set(p.id,'Nomination : la situation connue contredit les GF/NR du candidat dans l’ODJ.');
 }
 for(const [id,problem] of nominations.problems)checks.problems.set(id,problem);
 // Keep independent annual references independent from documentary fallback.
 for(const p of initial){
  const ref=checks.references.get(p.id);
  if(ref&&!p.approved&&!['duplicate','covered'].includes(p.state)&&((p.before?.gf!==undefined&&p.before.gf!==ref.gf)||(p.before?.nr!==undefined&&p.before.nr!==ref.nr)))checks.problems.set(p.id,'Mesure salariale : la situation connue contredit les valeurs avant de l’ODJ. Vérifier la référence GF/NR.');
  if(p.before?.gf!==undefined&&p.before?.nr!==undefined)checks.references.delete(p.id);
 }
 const preview=checks.references.size||checks.nominationReferences.size||checks.reclassementReferences.size||checks.problems.size?prepareCsp(data,events,context,date,checks):initial;
 const rd=documents.filter(d=>d.documentType!=='cr'&&d.date===date&&!d.status.startsWith('disabled'));
 // Resolve identities against the complete history above, then examine each RD
 // using only that person's history. Rebuilding the full name/snapshot indexes
 // for every candidature exceeded the Edge Function CPU limit on validation.
 const wanted=new Set(preview.filter(p=>p.candidacy&&p.selected&&p.agentId).map(p=>p.agentId!));
 const records=new Map<string,AgentRecord[]>();
 if(wanted.size)for(const r of data.records)if(wanted.has(r.agentId)){const rows=records.get(r.agentId)||[];rows.push(r);records.set(r.agentId,rows);}
 const scopedData=new Map<string,AgentData>();
 const forAgent=(id:string)=>{let scoped=scopedData.get(id);if(!scoped){scoped={...data,records:records.get(id)||[],cspIdentities:data.cspIdentities?.filter(i=>i.nni===id)};scopedData.set(id,scoped);}return scoped;};
 return preview.map(p=>{
  const awardConflict=checkEarlierSalaryAward(p,date,evidence,current);
  if(awardConflict)return {...p,state:'blocked',problem:awardConflict};
  if(arrivals.problems.has(p.id)&&!p.approved)return {...p,state:'blocked',problem:arrivals.problems.get(p.id)!};
  if(!p.candidacy||!p.selected)return p;
  if(cspNonRetained(p))return p;
  const blocked=(problem:string):CspPreview=>({...p,state:'blocked',problem});
  if(p.extractionIssue)return blocked(p.extractionIssue);
  if(!p.reference)return blocked('Numéro de publication du poste absent : vérifier l’ODJ.');
  const samePost=rd.flatMap(d=>d.events.filter(e=>!e.candidacy&&e.kind==='nomination'&&e.reference===p.reference).map(e=>({d,e})));
  const matches=samePost.filter(({e})=>e.selected&&cspNameKey(e.name)===cspNameKey(p.name));
  if(!matches.length)return blocked('En attente du RD : aucune nomination retenue et concordante pour ce candidat et ce poste.');
  if(!p.agentId)return blocked('Candidat non rapproché avec certitude : vérifier le NNI dans les RUP.');
  if((p.candidates?.length||0)>1&&matches.some(({e})=>!e.approved&&(!e.agentId||e.identityMethod==='rup'||e.identityMethod==='annual')))return blocked('Plusieurs NNI possibles pour la nomination du RD : confirmer son rapprochement RUP.');
  const checked=matches.map(({d,e})=>{
   // Keep earlier approved decisions from this same RD in the reference, but
   // exclude the matched decision so that its GF increase is never replayed.
   const own={...d,events:d.events.filter(other=>other.id!==e.id&&other.selected&&other.approved&&!other.candidacy)};
   const current:CspImport={id:'csp-current-approved',name:'Décisions déjà validées de ce document',date,status:'validated',events:activeCspEvents({events,perEventValidation:true})};
   const context=[...prior.filter(i=>i.id!==d.id),own,current];
   const scopedContext=context.map(i=>({...i,events:i.events.filter(event=>event.agentId===p.agentId)}));
   const decision=prepareCspDocuments(forAgent(p.agentId!),[e],scopedContext,d.date,evidence,{id:d.id,name:d.name,documentType:'rd',status:d.status})[0];
   return {d,e,decision};
  });
  if(checked.some(({decision})=>decision.agentId!==p.agentId))return blocked('Le ODJ et le RD ne désignent pas le même NNI : vérifier le rapprochement RUP.');
  if(checked.some(({decision})=>!['ready','scheduled','covered','duplicate'].includes(decision.state)))return blocked('Nomination du RD à vérifier : '+checked.find(({decision})=>!['ready','scheduled','covered','duplicate'].includes(decision.state))!.decision.problem);
  const signature=({e,decision}:{e:CspEvent;decision:CspPreview})=>JSON.stringify([e.effective,e.gfDelta,e.gfAfter,e.nrAfter,e.nrConfirmed,normalName(e.agency),normalName(e.job),decision.after]);
  if(new Set(checked.map(signature)).size>1)return blocked('Plusieurs RD actifs donnent des nominations différentes pour ce poste et ce candidat.');
  const {d,e,decision}=checked[0];
  const cumulative=cumulativeNomination(p,preview,d);
  const constantAdvance=constantNominationAdvancement(p,decision,date,evidence);
  if(!decision.agency||!decision.job)return blocked('Destination de la nomination incomplète dans le RD : vérifier l’agence et l’emploi.');
  for(const [field,key] of [['gfBefore','gf'],['nrBefore','nr']] as const){
   const expected=e[field]??decision.before?.[key]??e.recordedBefore?.[key];
   if(p[field]!==undefined&&expected!==undefined&&p[field]!==expected&&!cumulative&&!constantAdvance)return blocked(`${key.toUpperCase()} du candidat dans l’ODJ (${p[field]}) différent de la situation avant du RD (${expected}). Vérifier les documents.`);
  }
  for(const field of ['agency','job'] as const)if(p[field]&&e[field]&&normalName(p[field])!==normalName(e[field]))return blocked('Destination différente entre l’ODJ et le RD : vérifier '+(field==='job'?'l’emploi.':'l’agence.'));
  return {...p,state:decision.state==='scheduled'?'scheduled':'ready',effective:e.effective,before:decision.before||e.recordedBefore,after:decision.after||e.recordedAfter,matchedRD:{id:d.id,eventId:e.id,name:d.name,page:e.page,approved:e.approved===true},problem:(constantAdvance?'Nomination à GF/NR constants : l’avancement validé en CSP explique le passage NR '+constantAdvance.before+' à '+constantAdvance.after+'. Le NR actualisé est conservé. ':cumulative?'Cumul nomination (+2 NR) et avancement (+'+(cspNRSteps(cumulative.advance)||0)+' NR) concordant malgré un ordre différent entre ODJ et RD. ':'')+'Candidat retenu confirmé par le RD « '+d.name+' ». La prise de poste est appliquée uniquement par le RD validé, sans double comptage.'};
 });
}

// Backfill only the formerly ignored candidature rows. Existing decisions,
// annotations, PDF and approvals are left intact, even for fully validated CRs.
export function addCrCandidates(detail:any,status:string,candidates:CspEvent[]){
 const saved:CspEvent[]=detail.events||[],keys=new Set(saved.filter(e=>e.candidacy).map(e=>cspNameKey(e.name)+'|'+e.reference));
 const additions=candidates.filter(e=>{const key=cspNameKey(e.name)+'|'+e.reference;if(keys.has(key))return false;keys.add(key);return true;});
 const ids=new Set(saved.map(e=>e.id));
 const added=additions.map((e,ix)=>{let id=e.id;while(ids.has(id))id='candidate-'+ix+'-'+id;ids.add(id);const {approved,approvedAt,recordedBefore,recordedAfter,...candidate}=e;return {...candidate,id,candidacy:true,selected:true};});
 const old=saved.map(e=>status==='validated'&&!detail.perEventValidation&&e.selected?{...e,approved:true}:e);
 return {...detail,candidateVersion:1,perEventValidation:status==='validated'?true:detail.perEventValidation,events:[...old,...added]};
}

