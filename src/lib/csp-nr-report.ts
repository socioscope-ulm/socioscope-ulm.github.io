/** Lecture comptable des NR gagnés : aucun effet sur la projection ou la validation CSP. */
export type NRReportEvent = {
  id:string; name:string; agentId?:string; kind:string; effective:string; selected?:boolean;
  approved?:boolean; approvedAt?:string; candidacy?:boolean; nonRetained?:boolean; nonRetainedByRD?:unknown;
  acknowledgedByDocument?:{id?:string;eventId?:string;[key:string]:unknown}; acknowledgedByRD?:{id?:string;eventId?:string};
  movementReason?:string; observations?:string; bordereauTitle?:string; note?:string;
  agency?:string; job?:string; team?:string; reference?:string; gfDelta?:number;
  gfBefore?:number; gfAfter?:number; nrBefore?:number; nrAfter?:number; nrSteps?:number;
  mutationSalaryConfirmed?:boolean; newAgent?:boolean; provisionalArrival?:boolean; scopeOrigin?:string;
  recordedBefore?:{gf?:number;nr?:number;agency?:string};
  recordedAfter?:{gf?:number;nr?:number;agency?:string;nrProvisional?:boolean};
};
export type NRReportDocument = {id:string;name:string;date:string;status:string;documentType?:'cr'|'rd';events:NRReportEvent[];manual?:boolean};
export type NRReportRow = {
 id:string;agentId:string;name:string;effective:string;agency:string;
 kind:string;motif:string;beforeNR:number|null;afterNR:number|null;
 beforeGF:number|null;afterGF:number|null;nr:number|null;source:'csp'|'manual'|'accounting';
 pot?:NRAutomaticPot;potEvidence?:string;
 documentId:string;document:string;meetingDate:string;supportingDocument?:string;reconciledRowIds?:string[];justification:'écart NR'|'nombre de NR déclaré'|'à vérifier'|'mouvement comptable';
};
const labels:Record<string,string>={avancement:'Avancement au choix',reclassement:'Reclassement',nomination:'Nomination',mesure:'Mesure salariale',posthume:'Avancement à titre posthume',mutation:'Mutation d’office'};
const hasNR=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=1000&&x%5===0;
const hasGF=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=30;
const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
/** Le pot dépend d'un accord explicitement identifié, non du statut syndical de l'agent. */
export function isNRAgreementText(value:unknown):boolean{
 if(typeof value!=='string')return false;
 const n=normalized(value).replace(/[^A-Z0-9 ]+/g,' ').replace(/\s+/g,' ');
 const parcours=/\b(?:ACCORDS? )?PARCOURS (?:DES? |DU )?MANDATEE?S?\b/.test(n)&&
  !/\b(?:HORS|SAUF|EXCLU[ST]?|NON|SANS) (?:L |DE L |DE |DU )?(?:ACCORDS? )?PARCOURS (?:DES? |DU )?MANDATEE?S?\b/.test(n);
 const benevoles=/\b(?:ACCORDS? )?MOYENS? BENEVOLES?\b/.test(n)&&
  !/\b(?:HORS|SAUF|EXCLU[ST]?|NON|SANS) (?:L |DE L |DE |DU |DES )?(?:ACCORDS? )?MOYENS? BENEVOLES?\b/.test(n);
 return parcours||benevoles;
}
// Keep historical keys for existing stored reports and clients.
export const NR_AGREEMENTS_LABEL='Accords Parcours mandatés et Moyens bénévoles';
export const NR_POT_LABELS={ordinary:'AI (avancements individuels)',ega_pro:'Égalité professionnelle (Éga pro)',posthume:'À titre posthume',parcours_mandates:'Détachés syndicaux et sociaux — '+NR_AGREEMENTS_LABEL,salary_rebalance:'Rééquilibrage salarial',training:'Formation promotionnelle et autres formations',cedantes:'Unités cédantes',to_clarify:'À clarifier'} as const;
export type NRPot=keyof typeof NR_POT_LABELS;
export type NRAutomaticPot=NRPot;
export const NR_SPECIAL_POTS=['ega_pro','posthume','parcours_mandates','salary_rebalance','training'] as const;
export const nrPotLabel=(row:Pick<NRReportRow,'pot'>)=>NR_POT_LABELS[row.pot||'ordinary'];
const cleanMotif=(value:unknown)=>typeof value==='string'?normalized(value).replace(/[^A-Z0-9 ]+/g,' ').replace(/\s+/g,' ').trim():'';
// Reject explicitly negated categories. A generic salary measure or a union
// membership alone does not establish a specific NR contingent.
function explicitMotif(value:unknown,pattern:string):boolean{
 const n=cleanMotif(value);
 return new RegExp('\\b(?:'+pattern+')\\b').test(n)&&!new RegExp('\\b(?:HORS|SAUF|SANS|NON|EXCLU[ST]?) (?:L |DE L |DE |DU |DES )?(?:(?:ACCORDS?|MESURES?|NRS?) )?(?:'+pattern+')\\b').test(n);
}
export function isNRSalaryRebalanceText(value:unknown):boolean{
 return explicitMotif(value,'(?:REEQUILIBRAGE|RECALAGE|RATTRAPAGE|REAJUSTEMENT) (?:DE |DES |DU )?(?:NRS? |INDICE )?(?:SALARIAL(?:E|ES|AUX)?|SMIC)|(?:REVALORISATION|AUGMENTATION|REMISE A NIVEAU|MISE AU NIVEAU) (?:DU |AU |DE L |DE )?SMIC|SMIC');
}
// A generic mention of training or an employee's job is not sufficient.
export function isNRTrainingText(value:unknown):boolean{
 return explicitMotif(value,'FORMATIONS? PROMOTIONNELLES?|AUTRES FORMATIONS');
}
export function classifyNRText(value:unknown):NRAutomaticPot[]{
 const pots:NRAutomaticPot[]=[];
 if(isNRAgreementText(value)||explicitMotif(value,'(?:DETACHE[ES]* (?:SOCIAUX|SOCIAL(?:E|ES)?|SYNDICAUX|SYNDICAL(?:E|ES)?|SOCIAUX ET SYNDICAUX)|DETACHEMENTS? (?:SOCIAUX|SOCIAL|SYNDICAUX|SYNDICAL))'))pots.push('parcours_mandates');
 if(explicitMotif(value,'EGA ?PRO|EGALITE PRO(?:FESSIONNELLE)?'))pots.push('ega_pro');
 if(explicitMotif(value,'(?:A TITRE )?POSTHUME[S]?'))pots.push('posthume');
 if(isNRSalaryRebalanceText(value))pots.push('salary_rebalance');
 if(isNRTrainingText(value))pots.push('training');
 if(explicitMotif(value,'(?:NRS? |AVANCEMENTS? )(?:ATTRIBUE[ES]*|OCTROYE[ES]*|ACCORDE[ES]*) PAR (?:L |LA |SON |LEUR )?(?:ANCIENNE UNITE|UNITE CEDANTE)'))pots.push('cedantes');
 return pots;
}
const agencyOf=(e:NRReportEvent)=>String(e.recordedBefore?.agency||e.recordedAfter?.agency||e.agency||'').trim()||'Agence non renseignée';

/** Repère les NR déjà attribués qui ne peuvent pas être ventilés par agence. */
export const isNRWithoutAgency=(row:Pick<NRReportRow,'agency'|'nr'>):boolean=>
 row.nr!==null&&row.nr>0&&['','AGENCE NON RENSEIGNEE','NON RENSEIGNEE','NON RENSEIGNE','AGENCE INCONNUE','INCONNUE','INCONNU','SANS AGENCE'].includes(normalized(row.agency||''));

/** Les pièces ODJ/RD reconnues ne sont jamais réattribuées. */
export function calculateNRReport(documents:NRReportDocument[],year:number):{year:number;rows:NRReportRow[];totalCsp:number;totalManual:number;total:number;toVerify:number;agents:number}{
 const rows:NRReportRow[]=[];
 const signatures=new Map<string,NRReportRow>();
 // Reconciliation uses immutable, validated source data only.
 // Historical ODJ records can contain the *final* recorded situation
 // (after several simultaneous decisions), rather than the before/after
 // of the specific reclassement. If the same validated meeting contains
 // exactly one matching approved RD reclassement with complete GF/NR,
 // count the RD once and treat the incomplete ODJ line as its source.
 // This reconciliation is read-only and does not change validated events.
 const alreadyReportedOdj=new Set<string>();
 const odjProofForRd=new Map<string,string>();
 const odjRowForRd=new Map<string,string>();
 const approved=(e:NRReportEvent)=>e.selected===true&&e.approved===true&&
  !e.candidacy&&!e.nonRetained&&!e.nonRetainedByRD&&
  !e.acknowledgedByDocument&&!e.acknowledgedByRD;
 const odjDocs=documents.filter(d=>d.status==='validated'&&d.documentType==='cr');
 const rdDocs=documents.filter(d=>d.status==='validated'&&d.documentType==='rd');
 const matchIdentity=(a:NRReportEvent,b:NRReportEvent)=>
  normalized(a.name)===normalized(b.name)&&
  (!a.agentId||!b.agentId||a.agentId===b.agentId)&&
  a.kind===b.kind&&a.effective===b.effective;
 for(const odj of odjDocs)for(const e of odj.events||[]){
  if(!approved(e)||e.kind!=='reclassement'||!/^\d{4}-\d{2}-\d{2}$/.test(e.effective)||
     hasNR(e.nrAfter)||hasNR(e.recordedAfter?.nr)||!hasGF(e.gfBefore)||
     !hasGF(e.gfAfter)||e.gfAfter!==e.gfBefore+1||e.gfDelta!==1)continue;
  const beforeGF=e.gfBefore,afterGF=e.gfAfter;
  // Exactly one ODJ decision may describe this GF transition.
  const competing=odjDocs.flatMap(d=>d.date===odj.date?
   (d.events||[]).filter(v=>approved(v)&&matchIdentity(e,v)&&
    v.gfBefore===beforeGF&&v.gfAfter===afterGF):[]);
  if(competing.length!==1)continue;
  const evidence=rdDocs.flatMap(rd=>rd.date===odj.date?
   (rd.events||[]).filter(v=>approved(v)&&matchIdentity(e,v)&&
    v.gfDelta===1&&v.recordedBefore?.gf===beforeGF&&
    v.recordedAfter?.gf===afterGF&&
    hasNR(v.recordedBefore?.nr)&&hasNR(v.recordedAfter?.nr)&&
    v.recordedAfter.nr===v.recordedBefore.nr+10)
    .map(v=>({rd,e:v})):[]);
  if(evidence.length!==1)continue;
  const {rd,e:source}=evidence[0];
  // The RD must be the unique approved occurrence of this movement.
  const allRdMatches=rdDocs.flatMap(d=>d.date===odj.date?
   (d.events||[]).filter(v=>approved(v)&&matchIdentity(e,v)&&
    v.recordedBefore?.gf===beforeGF&&v.recordedAfter?.gf===afterGF):[]);
  if(allRdMatches.length!==1)continue;
  alreadyReportedOdj.add(odj.id+':'+e.id);
  odjProofForRd.set(rd.id+':'+source.id,odj.name);
  odjRowForRd.set(rd.id+':'+source.id,odj.id+':'+e.id);
 }
 // Match already-approved ODJ/RD advancements from one meeting by their
 // *documented* NR interval. The stored situation can reflect a later
 // cumulative state, so it must not create a second accounting award.
 // Require a one-to-one ODJ/RD match with an explicit and equal NR interval.
 for(const odj of odjDocs)for(const e of odj.events||[]){
  if(!approved(e)||e.kind!=='avancement'||!hasNR(e.nrBefore)||!hasNR(e.nrAfter)||
     e.nrAfter<=e.nrBefore||e.nrSteps!==(e.nrAfter-e.nrBefore)/5)continue;
  const odjPeers=odjDocs.flatMap(d=>d.date===odj.date?
   (d.events||[]).filter(v=>approved(v)&&matchIdentity(e,v)&&
    v.nrBefore===e.nrBefore&&v.nrAfter===e.nrAfter):[]);
  if(odjPeers.length!==1)continue;
  const rdMatches=rdDocs.flatMap(rd=>rd.date===odj.date?
   (rd.events||[]).filter(v=>approved(v)&&matchIdentity(e,v)&&
    v.nrSteps===e.nrSteps&&v.recordedBefore?.nr===e.nrBefore&&
    v.recordedAfter?.nr===e.nrAfter).map(v=>({rd,event:v})):[]);
  if(rdMatches.length!==1)continue;
  alreadyReportedOdj.add(odj.id+':'+e.id);
  const match=rdMatches[0];
  if(!odjProofForRd.has(match.rd.id+':'+match.event.id))
   odjProofForRd.set(match.rd.id+':'+match.event.id,odj.name);
  odjRowForRd.set(match.rd.id+':'+match.event.id,odj.id+':'+e.id);
 }
 // Reconcile approved ODJ/RD salary awards without changing their history.
 // Same NNI and meeting, kind, effective date and a unique counterpart are
 // required; punctuation differences in the name are not a second person.
 const alreadyReportedRd=new Set<string>();
 const rdProofForOdj=new Map<string,{name:string;rowId:string}>();
 const directIntervalForOdj=new Set<string>();
 const sameKnown=(a:unknown,b:unknown)=>a===undefined||a===null||a===b;
 const absent=(v:unknown)=>v===undefined||v===null;
 const nameTokens=(s:string)=>normalized(s).replace(/[^A-Z0-9]+/g,' ').trim();
 const sameMovement=(a:NRReportEvent,b:NRReportEvent)=>!!a.agentId&&a.agentId===b.agentId&&
  nameTokens(a.name)===nameTokens(b.name)&&a.kind===b.kind&&a.effective===b.effective;
 const explicitAward=(e:NRReportEvent)=>hasNR(e.nrBefore)&&hasNR(e.nrAfter)&&
  e.nrAfter>e.nrBefore&&Number.isInteger(e.nrSteps)&&e.nrSteps===(e.nrAfter-e.nrBefore)/5;
 const confirmedAward=(e:NRReportEvent)=>hasGF(e.recordedBefore?.gf)&&e.recordedAfter?.gf===e.recordedBefore.gf&&
  hasNR(e.recordedBefore?.nr)&&hasNR(e.recordedAfter?.nr)&&
  e.recordedAfter.nr-e.recordedBefore.nr===e.nrSteps!*5;
 for(const odj of odjDocs.filter(d=>!d.manual))for(const e of odj.events||[]){
  const odjKey=odj.id+':'+e.id;
  if(alreadyReportedOdj.has(odjKey)||!approved(e)||!['avancement','posthume'].includes(e.kind)||!e.agentId||
     !/^\d{4}-\d{2}-\d{2}$/.test(e.effective)||!explicitAward(e)||
     !hasGF(e.recordedBefore?.gf)||!sameKnown(e.gfDelta,0)||
     !sameKnown(e.gfAfter,e.gfBefore??e.recordedBefore.gf))continue;
  const sameAward=(v:NRReportEvent)=>approved(v)&&sameMovement(e,v);
  // A second independent award in either source makes the pairing ambiguous.
  const odjPeers=odjDocs.filter(d=>!d.manual&&d.date===odj.date).flatMap(d=>(d.events||[]).filter(sameAward));
  const rdPeers=rdDocs.filter(d=>!d.manual&&d.date===odj.date).flatMap(d=>(d.events||[]).filter(sameAward).map(event=>({doc:d,event})));
  if(odjPeers.length!==1||rdPeers.length!==1)continue;
  const {doc:rd,event:v}=rdPeers[0],rdKey=rd.id+':'+v.id;
  const gf=e.recordedBefore.gf;
  if(alreadyReportedRd.has(rdKey)||v.recordedBefore?.gf!==gf||
     !sameKnown(v.gfBefore,gf)||!sameKnown(v.gfAfter,gf)||!sameKnown(v.recordedAfter?.gf,gf)||!sameKnown(v.gfDelta,0)||
     e.reference&&v.reference&&e.reference!==v.reference||
     !isNRWithoutAgency({nr:1,agency:agencyOf(e)})&&!isNRWithoutAgency({nr:1,agency:agencyOf(v)})&&normalized(agencyOf(e))!==normalized(agencyOf(v)))continue;
  // A relative RD validated after the ODJ may carry the ODJ's already
  // attained NR as BEFORE, with no RD AFTER. The confirmed ODJ delta and
  // its documentary interval must independently prove the same award size,
  // even where the stored historical classification precedes the printed one.
  const repeatedRelative=v.nrSteps===e.nrSteps&&absent(v.nrAfter)&&absent(v.recordedAfter?.nr)&&
   sameKnown(v.nrBefore,e.nrBefore)&&confirmedAward(e)&&v.recordedBefore?.nr===e.recordedAfter?.nr;
  // A unique posthumous award with matching declared count on both pieces:
  // if neither has recorded AFTER, mixing the earlier stored BEFORE with
  // the printed AFTER inflates the award. Use the complete explicit interval.
  const incompletePosthumous=e.kind==='posthume'&&v.nrSteps===e.nrSteps&&
   absent(e.recordedAfter?.nr)&&absent(v.recordedAfter?.nr)&&absent(v.nrAfter)&&absent(v.nrBefore)&&
   hasNR(e.recordedBefore?.nr)&&v.recordedBefore?.nr===e.recordedBefore.nr&&sameKnown(e.gfBefore,gf);
  // A later validated posthumous correction in the same ODJ can replace a
  // shorter RD award. Require the exact earlier acknowledged ODJ/RD pair,
  // the same starting classification, explicit old AND new intervals,
  // and a strictly later approval. Never choose the larger number by default.
  const earlierPosthumous=e.kind==='posthume'&&confirmedAward(e)&&e.recordedBefore.nr===e.nrBefore&&
   e.recordedAfter?.nr===e.nrAfter&&absent(v.nrBefore)&&absent(v.nrAfter)&&
   confirmedAward(v)&&v.recordedBefore?.nr===e.nrBefore&&v.nrSteps!==e.nrSteps?
   (odj.events||[]).filter(old=>old!==e&&old.selected===true&&old.approved===true&&sameMovement(e,old)&&
    old.acknowledgedByDocument?.id===rd.id&&old.acknowledgedByDocument.eventId===v.id&&
    explicitAward(old)&&old.nrBefore===e.nrBefore&&old.nrAfter===v.recordedAfter?.nr&&old.nrSteps===v.nrSteps&&
    sameKnown(old.gfBefore,gf)&&sameKnown(old.gfAfter,gf)&&
    Number.isFinite(Date.parse(e.approvedAt||''))&&Date.parse(e.approvedAt!)>Date.parse(old.approvedAt||'')&&
    Date.parse(e.approvedAt!)>Date.parse(v.approvedAt||'')):[];
  if(!repeatedRelative&&!incompletePosthumous&&earlierPosthumous.length!==1)continue;
  alreadyReportedRd.add(rdKey);
  rdProofForOdj.set(odjKey,{name:rd.name,rowId:rdKey});
  if(incompletePosthumous)directIntervalForOdj.add(odjKey);
 }
 // A previously validated exceptional allocation at unchanged GF may be
 // carried forward in the NR before/after of a later GF repositioning.
 // Because it is the same interval on the same effective date, counting the
 // later reclassement's recorded NR delta would award the same NR twice.
 // Repeated NR interval in a later GF reposition is not a second award.
 // The GF repositioning remains in the career history; only the duplicate
 // *accounting* award is excluded.
 const gfRepositionWithoutNewNr=new Set<string>();
 for(const rd of rdDocs)for(const move of rd.events||[]){
  if(!approved(move)||move.kind!=='reclassement'||move.gfDelta!==1||
     !hasGF(move.recordedBefore?.gf)||!hasGF(move.recordedAfter?.gf)||
     move.recordedAfter.gf!==move.recordedBefore.gf+1||
     !hasNR(move.recordedBefore?.nr)||!hasNR(move.recordedAfter?.nr)||
     move.recordedAfter.nr!==move.recordedBefore.nr+10)continue;
  const earlier=odjDocs.flatMap(odj=>odj.date<rd.date?
   (odj.events||[]).filter(e=>approved(e)&&e.kind==='avancement'&&
    normalized(e.name)===normalized(move.name)&&
    (!e.agentId||!move.agentId||e.agentId===move.agentId)&&
    e.effective===move.effective&&e.nrSteps===2&&
    e.recordedBefore?.gf===move.recordedBefore?.gf&&
    e.recordedAfter?.gf===move.recordedBefore?.gf&&
    e.recordedBefore.nr===move.recordedBefore.nr&&
    e.recordedAfter.nr===move.recordedAfter.nr):[]);
  if(earlier.length!==1)continue;
  const competing=rdDocs.flatMap(d=>d.date===rd.date?
   (d.events||[]).filter(e=>approved(e)&&e.kind==='reclassement'&&
    normalized(e.name)===normalized(move.name)&&
    e.effective===move.effective&&e.recordedBefore?.gf===move.recordedBefore?.gf&&
    e.recordedAfter?.gf===move.recordedAfter?.gf&&
    e.recordedBefore?.nr===move.recordedBefore?.nr&&
    e.recordedAfter?.nr===move.recordedAfter?.nr):[]);
  if(competing.length!==1)continue;
  gfRepositionWithoutNewNr.add(rd.id+':'+move.id);
 }
 // An approved ODJ candidacy may establish the starting NR of its *exact*
 // approved RD decision. This is an accounting-only reconciliation: the
 // source events and their provisional fields are never modified.
 const approvedOdjCandidates:{doc:NRReportDocument;event:NRReportEvent}[]=[];
 const odjByRd=new Map<string,{doc:NRReportDocument;event:NRReportEvent}[]>();
 for(const odj of documents.filter(d=>d.status==='validated'&&!d.manual))
  for(const candidate of odj.events||[]){
   const link=candidate.acknowledgedByDocument;
   if(candidate.kind!=='nomination'||candidate.candidacy!==true||candidate.selected!==true||
      candidate.approved!==true)continue;
   // Historical validated ODJ records may lack an acknowledgement marker.
   // In that case, require an unambiguous match on reference and all available
   // assignment fields in the exact same CSP meeting.
   approvedOdjCandidates.push({doc:odj,event:candidate});
   if(!link?.id||!link?.eventId)continue;
   const key=JSON.stringify([link.id,link.eventId]);
   const matches=odjByRd.get(key)||[];
   matches.push({doc:odj,event:candidate});odjByRd.set(key,matches);
  }
 for(const doc of [...documents.filter(d=>!d.manual),...documents.filter(d=>d.manual)]){
  if(doc.status!=='validated')continue;
  for(const e of doc.events||[]){
   if(alreadyReportedOdj.has(doc.id+':'+e.id)||alreadyReportedRd.has(doc.id+':'+e.id)||gfRepositionWithoutNewNr.has(doc.id+':'+e.id))continue;
   if(e.selected!==true||e.approved!==true||e.candidacy||e.nonRetained||e.nonRetainedByRD||e.acknowledgedByDocument||e.acknowledgedByRD||e.kind==='mutation'||!Object.hasOwn(labels,e.kind)||!/^\d{4}-\d{2}-\d{2}$/.test(e.effective)||Number(e.effective.slice(0,4))!==year)continue;
   let beforeNR:number|null=hasNR(e.recordedBefore?.nr)?e.recordedBefore.nr:hasNR(e.nrBefore)?e.nrBefore:null;
   const directInterval=directIntervalForOdj.has(doc.id+':'+e.id);
   if(directInterval)beforeNR=e.nrBefore!;
   const afterNR=directInterval?e.nrAfter!:hasNR(e.recordedAfter?.nr)?e.recordedAfter.nr:hasNR(e.nrAfter)?e.nrAfter:null;
   const beforeGF=hasGF(e.recordedBefore?.gf)?e.recordedBefore.gf:hasGF(e.gfBefore)?e.gfBefore:null;
   const afterGF=hasGF(e.recordedAfter?.gf)?e.recordedAfter.gf:hasGF(e.gfAfter)?e.gfAfter:null;
   // In historical RD nominations, gfDelta may be absent even when the
   // approved ODJ gives GF/NR before and the approved RD gives identical
   // GF/NR after. A unique, strictly matching ODJ/RD pair can establish a
   // zero-NR nomination for this accounting report without rewriting either
   // source or approving any decision. A declared GF or NR increase, an
   // incompatible explicit GF, or any ambiguity must remain "A verifier".
   // This rule covers validated older ODJ/RD imports with no gfDelta field; do not change approved source records.
   if(!doc.manual&&e.kind==='nomination'&&(e.gfDelta===0||e.gfDelta===undefined)&&
      e.nrSteps===undefined&&beforeNR===null&&afterNR!==null&&afterGF!==null&&
      (beforeGF===null||beforeGF===afterGF)){
    const matches=approvedOdjCandidates.filter(({doc:odj,event:original})=>
     odj.id!==doc.id&&odj.date===doc.date&&normalized(original.name)===normalized(e.name)&&
     !!original.reference&&original.reference===e.reference&&
     hasNR(original.nrBefore)&&original.nrBefore===afterNR&&
     hasGF(original.gfBefore)&&original.gfBefore===afterGF&&
     (!original.agentId||!e.agentId||original.agentId===e.agentId)&&
     (!original.job||!e.job||normalized(original.job)===normalized(e.job))&&
     (!original.team||!e.team||normalized(original.team)===normalized(e.team))&&
     (!original.agency||!e.agency||normalized(original.agency)===normalized(e.agency))&&
     // If the ODJ is explicitly linked, it must reference this exact RD event.
     (!original.acknowledgedByDocument||
       original.acknowledgedByDocument.id===doc.id&&original.acknowledgedByDocument.eventId===e.id)
    );
    // A conflicting explicit link or multiple competing identical references
    // must not be quietly accepted as a constant-NR nomination.
    const explicit=odjByRd.get(JSON.stringify([doc.id,e.id]))||[];
    if(matches.length===1&&(!explicit.length||explicit.length===1&&explicit[0].event===matches[0].event))
     beforeNR=matches[0].event.nrBefore!;
   }
   let nr:number|null=null;
   let justification:NRReportRow['justification']='à vérifier';
   if(beforeNR!==null&&afterNR!==null){
    const delta=afterNR-beforeNR;
    if(delta>=0&&delta%5===0){nr=delta/5;justification='écart NR';}
   }else if(Number.isInteger(e.nrSteps)&&e.nrSteps!>=0&&e.nrSteps!<=30){
    nr=e.nrSteps!;justification='nombre de NR déclaré';
   }
   // Une promotion à indice constant ne constitue pas une attribution.
   if(nr===0)continue;
   const agentId=(e.agentId||'').trim();
   const signature=JSON.stringify([agentId||normalized(e.name),e.kind,e.effective,beforeNR,afterNR,nr,beforeGF,afterGF]);
   const already=signatures.get(signature);
   if(already){
    // If a later official document proves the same manual salary movement,
    // preserve its manual allocation ID, without adding the NR again.
    if(doc.manual&&['avancement','reclassement'].includes(e.kind)&&already.source==='csp'){
     already.reconciledRowIds=[...new Set([...(already.reconciledRowIds||[]),doc.id+':'+e.id])];
     if(isNRWithoutAgency(already)&&!isNRWithoutAgency({nr,agency:agencyOf(e)}))already.agency=agencyOf(e);
    }
    continue;
   }
   const rdProof=rdProofForOdj.get(doc.id+':'+e.id);
   const reportRow:NRReportRow={id:doc.id+':'+e.id,agentId,name:e.name,effective:e.effective,agency:agencyOf(e),kind:e.kind,motif:labels[e.kind],beforeNR,afterNR,beforeGF,afterGF,nr,
    source:doc.manual?'manual':'csp',documentId:doc.id,document:doc.name,meetingDate:doc.date,
    supportingDocument:rdProof?.name||odjProofForRd.get(doc.id+':'+e.id),...(rdProof?{reconciledRowIds:[rdProof.rowId]}:{}),justification};
   rows.push(reportRow);signatures.set(signature,reportRow);
  }
 }
 // A later validated confirmation may only contain the already attained
 // classification. Suppress its incomplete accounting row only if an earlier
 // counted reclassement uniquely proves the same transition and no fields conflict.
 const countedReclass=rows.filter(r=>(r.source==='csp'||r.source==='manual')&&r.kind==='reclassement'&&r.agentId&&r.nr===2&&Number.isInteger(r.beforeGF)&&r.afterGF===r.beforeGF!+1&&Number.isInteger(r.beforeNR)&&r.afterNR===r.beforeNR!+10);
 const byId=new Map(documents.filter(d=>d.status==='validated'&&!d.manual).flatMap(d=>(d.events||[]).map(e=>[d.id+':'+e.id,e] as const)));
 for(let i=rows.length-1;i>=0;i--){
  const r=rows[i];
  if(r.source!=='csp'||r.kind!=='reclassement'||r.nr!==null||!r.agentId)continue;
  const e=byId.get(r.id);if(!e||e.gfDelta!==1)continue;
  const matches=countedReclass.filter(c=>c.agentId===r.agentId&&c.effective===r.effective&&c.meetingDate<r.meetingDate&&e.recordedBefore?.gf===c.afterGF&&e.recordedBefore?.nr===c.afterNR&&
   ([['gfBefore',c.beforeGF],['gfAfter',c.afterGF],['nrBefore',c.beforeNR],['nrAfter',c.afterNR],['nrSteps',2]] as const).every(([key,value])=>e[key]===undefined||e[key]===null||e[key]===value)&&
   (e.recordedAfter?.gf===undefined||e.recordedAfter.gf===c.afterGF)&&(e.recordedAfter?.nr===undefined||e.recordedAfter.nr===c.afterNR));
  if(new Set(matches.map(c=>JSON.stringify([c.beforeGF,c.afterGF,c.beforeNR,c.afterNR]))).size===1)rows.splice(i,1);
 }
 // A manual reclassement already supplies the exact transition. A later
 // official +2 NR row is the same award only when its explicit starting or
 // ending GF/NR pair agrees and no other available field contradicts it.
 for(let i=rows.length-1;i>=0;i--){
  const r=rows[i];if(r.source!=='csp'||r.kind!=='reclassement'||r.nr!==2||!r.agentId)continue;
  const event=byId.get(r.id);if(!event||event.gfDelta!==1)continue;
  const matches=rows.filter(m=>m.source==='manual'&&m.kind==='reclassement'&&m.nr===2&&m.agentId===r.agentId&&m.effective===r.effective&&
   (r.beforeGF!==null&&r.beforeNR!==null&&r.beforeGF===m.beforeGF&&r.beforeNR===m.beforeNR||r.afterGF!==null&&r.afterNR!==null&&r.afterGF===m.afterGF&&r.afterNR===m.afterNR)&&
   (['beforeGF','afterGF','beforeNR','afterNR'] as const).every(k=>r[k]===null||r[k]===m[k]));
  if(matches.length!==1)continue;
  const m=matches[0];
  m.reconciledRowIds=[...new Set([...(m.reconciledRowIds||[]),r.id,...(r.reconciledRowIds||[])])];
  m.supportingDocument=r.document;
  if(isNRWithoutAgency(m)&&!isNRWithoutAgency(r))m.agency=r.agency;
  rows.splice(i,1);
 }
 // A mutation is not automatically an award: only a validated, explicitly
 // confirmed documentary salary increase can create an accounting row.
 // Use the printed interval, not a possibly already projected recorded state.
 // Keep this calculation independent of career validation and projection.
 const mutationReviews=new Map<string,string>();
 const mutationGroups=new Map<string,{doc:NRReportDocument;event:NRReportEvent}[]>();
 const mutationKey=(e:NRReportEvent)=>JSON.stringify([e.agentId,e.effective,e.gfBefore,e.gfAfter,e.nrBefore,e.nrAfter]);
 for(const doc of documents.filter(d=>d.status==='validated'&&!d.manual))for(const e of doc.events||[]){
  if(!approved(e)||e.kind!=='mutation'||e.mutationSalaryConfirmed!==true||!e.agentId||
     !/^\d{4}-\d{2}-\d{2}$/.test(e.effective)||Number(e.effective.slice(0,4))!==year||
     !hasGF(e.gfBefore)||!hasGF(e.gfAfter)||!hasNR(e.nrBefore)||!hasNR(e.nrAfter)||e.nrAfter<=e.nrBefore)continue;
  const key=mutationKey(e),group=mutationGroups.get(key)||[];
  group.push({doc,event:e});mutationGroups.set(key,group);
 }
 // Prefer the confirmed piece whose stored transition also matches the
 // document; otherwise prefer its RD, then a stable document identifier.
 const mutationProofScore=(s:{doc:NRReportDocument;event:NRReportEvent})=>{
  const e=s.event;
  return 2*Number(e.recordedBefore?.nr===e.nrBefore&&e.recordedAfter?.nr===e.nrAfter&&
   e.recordedBefore?.gf===e.gfBefore&&e.recordedAfter?.gf===e.gfAfter)+Number(s.doc.documentType==='rd');
 };
 const mutationSources=[...mutationGroups.values()].map(group=>group.sort((a,b)=>
  mutationProofScore(b)-mutationProofScore(a)||a.doc.id.localeCompare(b.doc.id)||a.event.id.localeCompare(b.event.id)))
  .sort((a,b)=>a[0].event.effective.localeCompare(b[0].event.effective)||a[0].doc.date.localeCompare(b[0].doc.date)||
   a[0].event.nrBefore!-b[0].event.nrBefore!||a[0].doc.id.localeCompare(b[0].doc.id));
 for(const group of mutationSources){
  const {doc,event:e}=group[0],id=doc.id+':'+e.id;
  const beforeNR=e.nrBefore!,afterNR=e.nrAfter!,beforeGF=e.gfBefore!,afterGF=e.gfAfter!;
  // A mutation may merely reproduce a salary award already counted elsewhere.
  // Match an overlap only at the same effective date/meeting, or if the
  // validated prior state explicitly shows that the interval was attained.
  const covered=new Set<number>();
  for(const other of rows){
   if(other.agentId!==e.agentId||other.nr===null||other.nr<=0||
      other.beforeNR===null||other.afterNR===null||other.effective>e.effective||
      (other.effective!==e.effective&&other.meetingDate!==doc.date&&
       !(hasNR(e.recordedBefore?.nr)&&e.recordedBefore.nr>=other.afterNR&&other.afterNR<=afterNR)))continue;
   for(let nr=Math.max(beforeNR,other.beforeNR);nr<Math.min(afterNR,other.afterNR);nr+=5)covered.add(nr);
  }
  const nr=(afterNR-beforeNR)/5-covered.size;
  if(nr<=0)continue;
  const groupIds=new Set(group.map(s=>s.doc.id+':'+s.event.id));
  const links=documents.filter(d=>d.status==='validated'&&!d.manual).flatMap(d=>(d.events||[]).filter(v=>{
   const link=v.acknowledgedByDocument||v.acknowledgedByRD;
   return v.kind==='mutation'&&v.agentId===e.agentId&&v.effective===e.effective&&v.selected===true&&v.approved===true&&
    !v.candidacy&&!v.nonRetained&&!v.nonRetainedByRD&&!!link?.id&&!!link.eventId&&groupIds.has(link.id+':'+link.eventId);
  }).map(v=>({doc:d,event:v})));
  const external=[...group,...links].some(({event:v})=>v.newAgent||v.provisionalArrival||
   !!v.scopeOrigin&&!/\b(?:ULM|UNITE LOGISTIQUE MAINTENANCE)\b/.test(normalized(v.scopeOrigin)));
  const related=[...new Set([...group.slice(1),...links].map(s=>s.doc.id+':'+s.event.id))].filter(key=>key!==id);
  if(external||covered.size>0)mutationReviews.set(id,[
   ...(external?['Mutation interunités : classement AI par défaut, sauf attribution explicite par une unité cédante']:[]),
   ...(covered.size>0?[covered.size+' NR déjà comptabilisé(s) dans un autre mouvement ; seuls les NR restants sont repris']:[])
  ].join(' — '));
  rows.push({id,agentId:e.agentId!,name:e.name,effective:e.effective,agency:agencyOf(e),kind:e.kind,motif:labels.mutation,
   beforeNR,afterNR,beforeGF,afterGF,nr,source:'csp',documentId:doc.id,document:doc.name,meetingDate:doc.date,
   ...(related.length?{reconciledRowIds:related,supportingDocument:group[1]?.doc.name||links[0]?.doc.name}:{}),justification:'écart NR'});
 }
 // Classify only after accounting/deduplication. No NR is added or removed.
 // An exact acknowledgement or accounting reconciliation may transmit the
 // printed motive from one piece to the retained row, never to another award.
 const sourceRecords=documents.filter(d=>d.status==='validated').flatMap(doc=>(doc.events||[])
  .filter(e=>e.selected===true&&e.approved===true&&!e.candidacy&&!e.nonRetained&&!e.nonRetainedByRD)
  .map(event=>({doc,event,id:doc.id+':'+event.id})));
 const sourcesById=new Map(sourceRecords.map(s=>[s.id,s]));
 const movementKey=(s:typeof sourceRecords[number])=>JSON.stringify([s.doc.date,s.event.agentId,nameTokens(s.event.name),s.event.kind,s.event.effective]);
 const sourcesByMovement=new Map<string,typeof sourceRecords>();
 for(const source of sourceRecords){
  const key=movementKey(source),group=sourcesByMovement.get(key)||[];
  group.push(source);sourcesByMovement.set(key,group);
 }
 const evidence=(s:typeof sourceRecords[number])=>{
  const e=s.event;
  return [e.movementReason,e.observations,e.bordereauTitle,...(s.doc.manual?[e.note]:[])].flatMap(annotation=>
   classifyNRText(annotation).map(pot=>({pot,proof:annotation+' — '+s.doc.name})));
 };
 // A repeated RD is documentary evidence of the original award, including
 // when the user has already assigned its copy to a pot. Keep the row ID of
 // the original, but let a manual allocation of the copy follow that row.
 const repeatedRdLinks=new Map<string,string[]>();
 for(const copy of sourceRecords){
  const link=copy.event.acknowledgedByDocument;
  if(copy.doc.documentType!=='rd'||link?.documentType!=='rd'||!link.id||!link.eventId)continue;
  const rootId=link.id+':'+link.eventId,root=sourcesById.get(rootId);
  if(!root||root.doc.documentType!=='rd'||root.doc.date!==copy.doc.date||!sameMovement(root.event,copy.event))continue;
  const ids=repeatedRdLinks.get(rootId)||[];ids.push(copy.id);repeatedRdLinks.set(rootId,ids);
 }
 for(const row of rows){
  const linked=[row.id,...(row.reconciledRowIds||[])].flatMap(id=>repeatedRdLinks.get(id)||[]);
  if(linked.length)row.reconciledRowIds=[...new Set([...(row.reconciledRowIds||[]),...linked])];
  row.pot=row.kind==='posthume'?'posthume':'ordinary';
  if(row.pot==='posthume'){row.potEvidence='Décision à titre posthume';continue;}
  const own=sourcesById.get(row.id);
  if(!own)continue;
  const exactLinks=new Set([...(row.reconciledRowIds||[]),odjRowForRd.get(row.id)].filter(Boolean));
  const linkOf=(e:NRReportEvent)=>e.acknowledgedByDocument||e.acknowledgedByRD;
  const link=linkOf(own.event);
  if(link?.id&&link.eventId)exactLinks.add(link.id+':'+link.eventId);
  const related=(sourcesByMovement.get(movementKey(own))||[]).filter(s=>{
   if(s.id===row.id||s.doc.manual||own.doc.manual||s.doc.date!==own.doc.date||
    !sameMovement(own.event,s.event))return false;
   const back=linkOf(s.event);
   if(exactLinks.has(s.id)||back?.id===own.doc.id&&back.eventId===own.event.id)return true;
   // An identical documentary NR interval from a duplicate source is safe
   // even where old imports have no explicit acknowledgement.
   return ['cr','rd'].includes(s.doc.documentType||'')&&s.doc.documentType!==own.doc.documentType&&
    hasNR(s.event.nrBefore)&&hasNR(s.event.nrAfter)&&s.event.nrBefore===row.beforeNR&&
    s.event.nrAfter===row.afterNR;
  });
  // Mutation awards belong to the AI envelope unless the documents expressly
  // identify another attributing unit. An arrival alone is not that proof.
  const proofs=[...evidence(own),...related.flatMap(evidence)].filter(p=>row.kind!=='mutation'||p.pot==='cedantes');
  const pots=[...new Set(proofs.map(p=>p.pot))];
  if(pots.length===1){row.pot=pots[0];row.potEvidence=proofs[0].proof;}
  else if(pots.length>1){row.pot='to_clarify';row.potEvidence='Motifs spécifiques concurrents : '+[...new Set(proofs.map(p=>p.proof))].join(' / ');}
 }
 for(const row of rows){
  const review=mutationReviews.get(row.id);
  if(review)row.potEvidence=[review,row.potEvidence].filter(Boolean).join(' — ');
 }
 rows.sort((a,b)=>a.effective.localeCompare(b.effective)||a.agency.localeCompare(b.agency,'fr')||a.name.localeCompare(b.name,'fr'));
 const counted=rows.filter(r=>r.nr!==null);
 const totalCsp=counted.filter(r=>r.source==='csp').reduce((s,r)=>s+r.nr!,0);
 const totalManual=counted.filter(r=>r.source==='manual').reduce((s,r)=>s+r.nr!,0);
 return {year,rows,totalCsp,totalManual,total:totalCsp+totalManual,toVerify:rows.filter(r=>r.nr===null).length,agents:new Set(counted.map(r=>r.agentId||normalized(r.name))).size};
}


