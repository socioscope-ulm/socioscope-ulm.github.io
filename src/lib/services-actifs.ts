// Services civils: independent of career decisions. The published rates are
// attached to an occupation and a period, not to today's GF/NR.
export type SARule={family:string;grid:string;label:string;base:number;onCall:number|null;from:string;source:string;page?:number};
export type SARow={year:number;page:number;line:number;name:string;agency:string;service:string;college:string;job:string;family:string;grid:string;as:string;sd:string;rate:number|null;nature:string;start:string;end:string;note:string;correction?:boolean};
export type SADoc={id:string;name:string;rows:SARow[];pages:number[];warnings:string[];saved:string;hash?:string;meeting?:string;readerVersion?:number};
export type SAReview={key:string;reason:string;status:'justified'|'reviewed';date:string};
export type SAState={revision:string;docs:SADoc[];rules:SARule[];reviews:SAReview[];references:{id:string;name:string;date:string}[]};
export const normSA=(v:unknown)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
export const codeSA=(v:unknown)=>{const s=normSA(v).replaceAll(' ','');return /^\d+$/.test(s)?String(+s):s;};
const seed:[string,string,string,number,number|null,number][]=[
 ['01V15','','Emplois sédentaires transverses',0,20,2],['10V15','','Emplois sédentaires production',0,20,2],['50V15','','Emplois sédentaires réseaux',0,20,2],
 ['4','','Services continus transverses',100,null,2],['13','','Services continus production',100,null,2],['53','','Services continus réseaux',100,null,2],['5','','Travail de nuit transverse',100,null,2],['14','','Travail de nuit production',100,null,2],['54','','Travail de nuit réseaux',100,null,2],
 ['17','1','Agent d’intervention maintenance thermique',100,null,12],['40','25','Technicien exploitation simulateur',40,null,12],['40','26','Télécom hydraulique',40,null,12],['40','27','Télécom centralisé',21,null,12],['40','28','Télécom CNPE',20,40,12],
 ['40','43','Chargé affaires télécom',26,null,13],['34','45','Manager première ligne maintenance',30,null,13],['34','46','Préparateur ingénierie méthodes',25,null,13],['01V15','76','Chef de projets télécom (sédentaire)',0,null,13],['01V15','77','Expert télécom (sédentaire)',0,null,13],
 ['103','105','Conducteur transport lourd',80,100,13],['103','106','Contremaître transport lourd',63,83,13],['103','107','Mécanicien / technicien entretien TL',60,null,13],['103','108','Technicien transport lourd',63,83,13],
 ['41','109','Magasinier',60,80,14],['102','110','Chargé prestations techniques TL',35,null,14],['100','111','Contremaître stockage',40,60,14],['102','112','Chargé étude transport lourd',21,null,14],['15','18','Chargé affaires / méthodes maintenance',59,79,14],['23','19','Agent intervention surveillance maintenance',80,100,14],['31','19BIS','Agent manutention',100,null,14],['20','20','Agent / technicien appui process THF',70,90,14],['15','37','Coordinateur chef de site',55,75,14],['33','38','Inspecteur SIR',36,56,14],['34','57','Préparateur chargé affaires / coordinateur',35,55,14],
 ['34','95','Contrôleur travaux ODD',50,null,15],['33','96','Contrôleur travaux essais',47,null,15],['33','97','Contrôleur travaux chantiers neufs',45,null,15],['10V15','98','Encadrement (sédentaire)',0,null,15],['10V15','99','Chargé affaires / ingénieur études (sédentaire)',0,null,15],['34','103','MPL services techniques',30,50,15],['10V15','104','MDL / direction (sédentaire)',0,35,15],['19','119','Agent technicien exploitation TAC',70,90,15],['13','135','Agent technicien exploitation',100,100,15],['15','183','Technicien maintenance confirmé HTB',58,null,15],['15','186','Chargé affaires CCG',54,null,15],['36','24','Responsable activité maintenance (RA/RAC)',60,null,15],['34','47','Responsable prestations maintenance',40,null,16],['34','78','Ingénieur réalisation maintenance',25,null,16]
];
export const initialSA=():SAState=>({revision:'initial',docs:[],reviews:[],references:[],rules:seed.map(([family,grid,label,base,onCall,page])=>({family,grid,label,base,onCall,from:'2024-06-01',source:'DRH-A 24-28 · taux attribuable (sédentaire = 0)',page}))});
const day=(year:number,d:string)=>{const m=/^(\d{2})-(\d{2})$/.exec(d);if(!m)return '';const s=year+'-'+m[2]+'-'+m[1];const x=new Date(s+'T00:00:00Z');return Number.isFinite(+x)&&x.toISOString().slice(0,10)===s?s:'';};
export const rowKey=(r:SARow)=>JSON.stringify([r.year,normSA(r.name),normSA(r.agency),normSA(r.service),normSA(r.college),normSA(r.job),codeSA(r.family),codeSA(r.grid),r.as,r.sd,r.rate,normSA(r.nature),r.start,r.end,normSA(r.note)]);
export function evaluateSA(r:SARow,rules:SARule[]){
 const start=day(r.year,r.start),end=day(r.year,r.end);
 const bad=(reason:string)=>({status:'À vérifier',expected:null as number|null,delta:null as number|null,reason,reference:''});
 if(!start||!end||start>end)return bad(!r.start&&!r.end?'Dates de début et de fin manquantes.':!r.start?'Date de début manquante.':!r.end?'Date de fin manquante.':'Période invalide : vérifier les dates déclarées.');
 if(r.rate===null||r.rate<0||r.rate>100||!r.family||!r.name||!r.job)return bad('Données de taux ou de code incomplètes.');
 const match=rules.filter(x=>codeSA(x.family)===codeSA(r.family)&&codeSA(x.grid)===codeSA(r.grid)).sort((a,b)=>b.from.localeCompare(a.from));
 const rule=match.find(x=>x.from<=start);
 if(!rule)return bad('Aucune référence exacte applicable à ce couple famille / grille.');
 if(match.some(x=>x.from>start&&x.from<=end))return bad('Référentiel modifié pendant la période : découpage à vérifier.');
 if(r.as&&normSA(r.as)!=='X')return bad('Indicateur AS non reconnu.');
 if(r.sd&&normSA(r.sd)!=='X')return bad('Indicateur SD non reconnu.');
 if(r.as&&rule.onCall===null)return bad('Astreinte indiquée mais taux avec astreinte non documenté.');
 const expected=r.as?rule.onCall!:rule.base,delta=Math.round((r.rate-expected)*100)/100;
 const nature=normSA(r.nature);
 const natureMismatch=(r.rate===0&&nature.startsWith('SA '))||(r.rate>0&&nature.startsWith('SSED'));
 // A nature-label inconsistency is retained as an observation, not a blocking rate-control result.
 const status=delta<0?'Taux inférieur':delta>0?'Taux supérieur':r.as?'Conforme avec astreinte':'Conforme';
 return {status,expected,delta,reason:[natureMismatch?'Nature des services incohérente avec le taux : observation à contrôler, sans modifier le résultat du contrôle du taux.':'',r.sd?'SD renseigné : majoration à vérifier.':'',delta>0?'Majoration possible : ne pas réduire automatiquement.':''].filter(Boolean).join(' '),reference:rule.source+(rule.page?' · p. '+rule.page:'')};
}
export function annualSA(base:number,months:number){return months>9?100:Math.min(100,Math.round(base*(12-months)/12+10*months));}
export function flattenSA(state:SAState,active:Set<string>,meetings:Map<string,string>=new Map()){
 type Source={id:string;name:string;page:number;line:number;meeting:string;correction:boolean};
 const map=new Map<string,{row:SARow;docs:Source[]}>();
 for(const d of state.docs){if(d.id.startsWith('csp-')&&!active.has(d.id))continue;for(const row of d.rows){const key=rowKey(row),old=map.get(key),src={id:d.id,name:d.name,page:row.page,line:row.line,meeting:meetings.get(d.id)||d.meeting||'',correction:!!row.correction};if(old){old.docs.push(src);}else map.set(key,{row,docs:[src]});}}
 const entries=[...map.entries()].map(([key,v])=>({key,...v.row,...evaluateSA(v.row,state.rules),docs:v.docs,review:state.reviews.find(r=>r.key===key),superseded:false,replacedBy:'',replacementKeys:[] as string[],identityNote:''}));
 // A later CSP is authoritative for the same complete, unambiguous period,
 // whether or not its slip explicitly says "annule et remplace".
 // Rate checks are independent of identity resolution. Never infer a missing
 // meeting date or replace a declaration belonging to a different occupation.
 const person=(r:SARow)=>JSON.stringify([r.year,normSA(r.name)]);
 const occupation=(r:SARow)=>[normSA(r.agency),normSA(r.college),normSA(r.service),normSA(r.job),codeSA(r.family),codeSA(r.grid)];
 const identity=(r:SARow)=>JSON.stringify([person(r),...occupation(r)]);
 // Known distinct employment attributes distinguish the declarations for rate
 // checking, but do not prove that the names refer to two different people.
 const distinct=(a:SARow,b:SARow)=>occupation(a).some((v,i)=>!!v&&!!occupation(b)[i]&&v!==occupation(b)[i]);
 const sameRate=(a:SARow,b:SARow)=>a.rate!==null&&a.rate===b.rate&&a.start===b.start&&a.end===b.end&&periodValid(a)&&periodValid(b);
 const periodValid=(r:SARow)=>!!day(r.year,r.start)&&!!day(r.year,r.end)&&day(r.year,r.start)<=day(r.year,r.end);
 const complete=(r:SARow)=>periodValid(r)&&!!normSA(r.name)&&!!normSA(r.agency)&&!!normSA(r.college)&&!!normSA(r.job)&&!!codeSA(r.family)&&typeof r.rate==='number'&&Number.isFinite(r.rate)&&r.rate>=0&&r.rate<=100&&(!r.as||normSA(r.as)==='X')&&(!r.sd||normSA(r.sd)==='X');
 const overlap=(a:SARow,b:SARow)=>periodValid(a)&&periodValid(b)&&day(a.year,a.start)<=day(b.year,b.end)&&day(b.year,b.start)<=day(a.year,a.end);
 // Known boundaries may exclude an overlap even when the other date is missing.
 // Never infer missing dates; an incomplete line cannot prove a contradiction.
 const possibleOverlap=(a:SARow,b:SARow)=>{
  const as=day(a.year,a.start),ae=day(a.year,a.end),bs=day(b.year,b.start),be=day(b.year,b.end);
  return !(as&&be&&as>be||bs&&ae&&bs>ae);
 };
 // An extension of a declaration can replace an older contained period
 // only if all rate-relevant attributes are unchanged.
 const covers=(newer:SARow,older:SARow)=>periodValid(newer)&&periodValid(older)&&day(newer.year,newer.start)<=day(older.year,older.start)&&day(newer.year,newer.end)>=day(older.year,older.end);
 const sameConditions=(a:SARow,b:SARow)=>a.rate!==null&&a.rate===b.rate&&normSA(a.as)===normSA(b.as)&&normSA(a.sd)===normSA(b.sd)&&normSA(a.nature)===normSA(b.nature);
 const latest=(r:typeof entries[number])=>r.docs.map(d=>d.meeting).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1)||'';
 const flag=(r:typeof entries[number],reason:string)=>{r.status='À vérifier';if(!r.reason.includes(reason))r.reason=[r.reason,reason].filter(Boolean).join(' ');};
 const identityNote=(r:typeof entries[number],note:string)=>{if(!r.identityNote.includes(note))r.identityNote=[r.identityNote,note].filter(Boolean).join(' ');};
 const groups=new Map<string,typeof entries>();
 for(const r of entries){if(!normSA(r.name))continue;const key=person(r),group=groups.get(key)||[];group.push(r);groups.set(key,group);}
 // Resolve only source-backed, unambiguous period restructurings before
 // applying ordinary chronological priority. The code pair, not a changing
 // job label, identifies the same rate reference for a split declaration.
 const attachment=(r:SARow)=>JSON.stringify([person(r),normSA(r.agency),normSA(r.college),normSA(r.service)]);
 const rateContext=(r:SARow)=>JSON.stringify([attachment(r),codeSA(r.family),codeSA(r.grid)]);
 const strictCoverage=(outer:SARow,inner:SARow)=>covers(outer,inner)&&(outer.start!==inner.start||outer.end!==inner.end);
 const time=(r:SARow,which:'start'|'end')=>Date.parse(day(r.year,r[which])+'T00:00:00Z');
 const supersede=(old:typeof entries[number],retained:typeof entries,reason:string)=>{
  old.superseded=true;old.replacedBy=retained[0].key;old.replacementKeys=retained.map(r=>r.key);old.status='Remplacé';old.reason=reason;
  for(const r of retained){r.reason=[r.reason,reason].filter(Boolean).join(' ');}
 };
 for(const group of groups.values()){
  // Same slip/date: a strictly contained line is redundant if an unchanged,
  // unique larger declaration covers it and no contradictory peer overlaps.
  const longest=[...group].sort((a,b)=>(time(b,'end')-time(b,'start'))-(time(a,'end')-time(a,'start'))||a.key.localeCompare(b.key));
  for(const outer of longest){
   const date=latest(outer);if(outer.superseded||!date||!complete(outer))continue;
   const sourceIds=new Set(outer.docs.filter(d=>d.meeting===date).map(d=>d.id));
   const sameSlip=(a:typeof entries[number])=>latest(a)===date&&a.docs.some(d=>d.meeting===date&&sourceIds.has(d.id));
   const peers=group.filter(a=>a.key!==outer.key&&!a.superseded&&sameSlip(a)&&attachment(a)===attachment(outer)&&(!periodValid(a)||overlap(a,outer)));
   const contained=peers.filter(a=>complete(a)&&identity(a)===identity(outer)&&strictCoverage(outer,a)&&sameConditions(a,outer));
   if(!contained.length||peers.some(a=>!contained.includes(a)))continue;
   for(const a of contained)supersede(a,[outer],'Même bordereau : période partielle intégralement couverte à emploi et conditions identiques.');
  }
  // Later slip: a precise, contiguous partition of an older period replaces
  // that period, retaining the actual new rows and their source references.
  // Never synthesize a period, bridge gaps, merge competing rows or infer
  // equivalence from name alone.
  const chronological=[...group].sort((a,b)=>latest(a).localeCompare(latest(b))||a.key.localeCompare(b.key));
  for(const old of chronological){
   const date=latest(old);if(old.superseded||!date||!complete(old)||!normSA(old.service))continue;
   const related=group.filter(a=>a.key!==old.key&&!a.superseded&&attachment(a)===attachment(old)&&(!periodValid(a)||overlap(a,old)));
   if(related.some(a=>!latest(a)||latest(a)===date))continue;
   const later=related.filter(a=>latest(a)>date);
   if(later.length<2)continue;
   const newest=later.map(latest).sort().at(-1)!;
   const parts=later.filter(a=>latest(a)===newest).sort((a,b)=>time(a,'start')-time(b,'start'));
   if(parts.length<2||parts.some(a=>!complete(a)||rateContext(a)!==rateContext(old)||!sameConditions(a,old)||!covers(old,a)))continue;
   const commonDoc=parts[0].docs.some(d=>d.meeting===newest&&parts.every(a=>a.docs.some(x=>x.id===d.id&&x.meeting===newest)));
   if(!commonDoc||parts[0].start!==old.start||parts.at(-1)!.end!==old.end)continue;
   if(parts.some((a,i)=>i>0&&time(a,'start')!==time(parts[i-1],'end')+86400000))continue;
   // Other older overlapping declarations must be resolvable on their own;
   // do not silently discard any intermediate contradictory statement.
   if(related.some(a=>latest(a)<newest&&!parts.includes(a)&&!sameConditions(a,old)))continue;
   supersede(old,parts,'CSP du '+newest+' : période intégralement redécoupée, sans interruption ni contradiction de taux.');
  }
  const ordered=[...group].sort((a,b)=>latest(a).localeCompare(latest(b)));
  for(const r of ordered){
   if(r.superseded||!periodValid(r))continue;
   const date=latest(r),explicit=r.docs.some(d=>d.correction);
   const incompletePeers=group.filter(a=>a.key!==r.key&&!a.superseded&&!periodValid(a)&&!distinct(a,r)&&possibleOverlap(a,r));
   if(incompletePeers.length){
    identityNote(r,'Autre période incomplète du même rattachement : rapprochement à vérifier séparément, sans modifier le contrôle de cette période.');
   }
   const overlapping=group.filter(a=>a.key!==r.key&&!a.superseded&&overlap(a,r));
   const separate=overlapping.filter(a=>distinct(a,r));
   if(separate.length){
    const note='Nom identique, rattachement professionnel différent : taux contrôlés séparément. Identité à distinguer ; aucun remplacement entre ces rattachements.';
    identityNote(r,note);for(const a of separate)identityNote(a,note);
   }
   const peers=overlapping.filter(a=>!distinct(a,r));
   const prior=peers.filter(a=>!!latest(a)&&latest(a)<date);
   const uncertain=peers.filter(a=>!date||!latest(a)||latest(a)===date);
   if(!prior.length&&!uncertain.length){
    if(explicit&&!group.some(a=>a.key!==r.key&&overlap(a,r)&&!distinct(a,r))&&!r.docs.some(d=>!d.correction&&d.meeting&&d.meeting<date)){
     identityNote(r,'Rectification sans ancienne période correspondante dans le même rattachement : vérifier le lien, sans bloquer le contrôle du taux.');
    }
    continue;
   }
   const exact=prior.filter(a=>identity(a)===identity(r)&&a.start===r.start&&a.end===r.end&&periodValid(a));
   const extensions=prior.filter(a=>identity(a)===identity(r)&&complete(a)&&covers(r,a)&&sameConditions(a,r));
   // Keep the existing exact-period priority, including rate corrections.
   // For different periods require unchanged conditions and one unambiguous
   // predecessor; overlapping or competing rows remain in review.
   const match=exact.length===1?exact[0]:extensions.length===1?extensions[0]:null;
   if(!complete(r)||uncertain.length||prior.length!==1||!match||incompletePeers.length){
    const candidates=[...prior,...uncertain];
    if(complete(r)&&candidates.length&&candidates.every(a=>sameRate(a,r)&&complete(a))){
     const note='Déclarations de même taux et période : contrôle du taux indépendant, identité ou doublon à distinguer. Aucun remplacement ambigu.';
     identityNote(r,note);for(const a of candidates)identityNote(a,note);continue;
    }
    const reason='Déclarations concurrentes : période, identité, date de CSP ou données ambiguës. Aucun remplacement automatique.';
    flag(r,reason);for(const a of candidates)flag(a,reason);continue;
   }
   const a=match;
   const extended=a.start!==r.start||a.end!==r.end;
   a.superseded=true;a.replacedBy=r.key;a.replacementKeys=[r.key];a.status='Remplacé';a.reason='Remplacé par la déclaration de la CSP du '+date+(extended?' : période intégralement couverte à taux et conditions identiques.':'.');
   // An older conflict resolved by a later complete statement is recomputed;
   // preserve the source rows and the historical review, not stale warnings.
   Object.assign(r,evaluateSA(r,state.rules));
   r.reason=[r.reason,extended?'CSP la plus récente : période élargie à taux et conditions identiques ; ancienne situation conservée dans l’historique.':'CSP la plus récente : ancienne situation conservée dans l’historique.'].filter(Boolean).join(' ');
  }
 }
 return entries;
}
