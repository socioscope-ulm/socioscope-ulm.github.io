import {unheadedAvancements} from './csp-unheaded-avancement.ts';
import {cspNameHeader} from './csp-table-header.ts';
import {readCspRowAnnotations,textItemOverlapsColumn} from './csp-row-annotations.ts';
import {cleanCspPrintedCell,isCspPageFooter} from './csp-quarterly-document-text.ts';
import {normalName} from './agents.ts';
import {cspWithdrawalAptitude,validDate} from './csp.ts';
import type {CspEvent,CspKind} from './csp.ts';
import type {CspPage,CspPageReport,CspTextItem} from './csp-extract.ts';

type Column={label:string;center:number;left:number;right:number};
const center=(i:CspTextItem)=>i.x+i.width/2;
const text=(items:CspTextItem[])=>items.filter(i=>i.str.trim()).sort((a,b)=>Math.abs(a.y-b.y)<2?a.x-b.x:b.y-a.y).map(i=>i.str.trim()).join(' ').replace(/\s+/g,' ').trim();
const date=(v:string)=>{const m=v.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);const d=m?`${m[3]}-${m[2]}-${m[1]}`:'';return validDate(d)?d:'';};
const cleanAgency=(v:string)=>v.replace(/^UNITE LOGISTIQUE MAINTENANCE\s*\/\s*/i,'').replace(/-\s+/g,'-').trim();

export function crTable(pg:CspPage){
 const found=cspNameHeader(pg.items);if(!found)return undefined;const {head,members}=found;
 const header=[...pg.items.filter(i=>!members.includes(i)&&i.str.trim()&&i.y>=Math.min(...members.map(m=>m.y))-12&&i.y<=Math.max(...members.map(m=>m.y))+12),head];
 const groups:{center:number;items:CspTextItem[]}[]=[];
 for(const i of header){let g=groups.find(g=>Math.abs(g.center-center(i))<5&&!g.items.some(j=>Math.abs(j.y-i.y)<2));if(!g){g={center:center(i),items:[]};groups.push(g);}g.items.push(i);}
 const columns:Column[]=groups.sort((a,b)=>a.center-b.center).map((g,ix,all)=>({label:normalName(text(g.items)),center:g.center,left:ix?(all[ix-1].center+g.center)/2:0,right:ix+1<all.length?(g.center+all[ix+1].center)/2:pg.width}));
 return {head,header,columns};
}

// Some RD documents use the same absolute before/after columns as ODJ.
const oldGF=/^(?:ANCIEN GF|GF AVANT|GF INITIAL)$/;
const newGF=/^(?:NOUVEAU GF|GF APRES|GF FINAL)$/;
const oldNR=/^(?:ANCIEN NR|NR AVANT|NR INITIAL)$/;
const newNR=/^(?:NOUVEAU NR|NR APRES|NR FINAL)$/;
export function rdReclassementLayout(pg:CspPage){
 const table=crTable(pg);if(!table)return undefined;
 const {columns}=table;
 const find=(pattern:RegExp)=>columns.find(c=>pattern.test(c.label));
 const absolute=columns.some(c=>[oldGF,newGF,oldNR,newNR].some(p=>p.test(c.label)));
 if(absolute)return {kind:'absolute' as const};
 const countColumns=columns.filter(c=>/^(?:(?:NOMBRE|NB|GAIN) (?:DE )?GF(?: ACCORDES?| ATTRIBUES?| GAGNES?)?|GF (?:ACCORDES?| ATTRIBUES?| GAGNES?))$/.test(c.label));
 const name=find(/^NOM PRENOM$/);
 if(!name||countColumns.length!==1)return undefined;
 return {kind:'relative' as const,name,count:countColumns[0],agency:find(/^(?:UM DUM|UM|DUM|LOCALISATION|AGENCE)$/),date:find(/^DATE D EFFET$/),bottom:Math.min(...table.header.map(i=>i.y))};
}

// ODJ tables usually print absolute situations, whereas the RD tables often print increments.
// Locate columns by their headers instead of reusing the RD's fixed positions.
export function extractCrPage(pg:CspPage,kind:CspKind,report:CspPageReport):CspEvent[]{
 const table=crTable(pg);if(!table){if(kind==='avancement')return unheadedAvancements(pg,report);report.status='unsupported';report.note='En-tête du tableau non reconnu.';return [];}
 const {head,header,columns}=table;
 const find=(pattern:RegExp,last=false)=>{const found=columns.filter(c=>pattern.test(c.label));return last?found.at(-1):found[0];};
 const nameCol=find(/^NOM PRENOM$/),dateCol=find(kind==='admission'?/^DATE DEBUT STAGE$/:kind==='titularisation'?/^DATE TITULARISATION$/:/^DATE D EFFET$/);
 const beforeGF=find(oldGF)||(kind==='mutation'?find(/^GF$/):undefined),afterGF=find(newGF)||(kind==='admission'||kind==='mutation'?find(/^GF$/,true):undefined);
 const beforeNR=find(oldNR)||(kind==='mutation'?find(/^NR$/):undefined),afterNR=find(newNR)||(['admission','mutation'].includes(kind)?find(/^NR$/,true):undefined);
 const constantGF=find(/^GF$/);
 const inColumn=(i:CspTextItem,c?:Column)=>!!c&&center(i)>=c.left&&center(i)<c.right;
 const content=pg.items.filter(i=>i.str.trim()&&i.y<Math.min(...header.map(i=>i.y))-7&&i.y>pg.height*.07);
 const numeric=kind==='titularisation'?find(/^NR$/):afterNR||beforeNR||afterGF||beforeGF;
 // Numeric cells have one baseline per person, even when their name wraps.
 const anchors=content.filter(i=>inColumn(i,numeric)&&/^\d{1,3}$/.test(i.str.trim())).map(i=>i.y);
 if(dateCol)for(const i of content.filter(i=>inColumn(i,dateCol)&&date(i.str)))if(!anchors.some(y=>Math.abs(y-i.y)<2))anchors.push(i.y);
 if(!anchors.length)anchors.push(...content.filter(i=>inColumn(i,nameCol)).map(i=>i.y));
 const ys=[...new Set(anchors)].sort((a,b)=>b-a),events:CspEvent[]=[];
 if(!nameCol||!dateCol||!ys.length){report.status='unsupported';report.note='Colonnes ou lignes de l’ODJ non reconnues : aucune décision appliquée.';return [];}
 for(let ix=0;ix<ys.length;ix++){
  const hi=ix?(ys[ix-1]+ys[ix])/2:head.y-12,lo=ix+1<ys.length?(ys[ix]+ys[ix+1])/2:pg.height*.07;
  const band=content.filter(i=>i.y<hi&&i.y>lo),cell=(c?:Column)=>text(band.filter(i=>inColumn(i,c))),num=(c?:Column)=>{const v=cell(c);return /^\d{1,3}$/.test(v)?Number(v):undefined;};
  const name=cell(nameCol);if(!name||!/[A-ZÀ-Ÿ]/.test(name))continue;
  const e:CspEvent={id:`p${pg.page}r${ix}`,name,kind,effective:date(cell(dateCol)),page:pg.page,selected:true};
  Object.assign(e,readCspRowAnnotations(pg,head.y,band));
  const printedUnit=cell(find(/^(?:UM DUM|UM)$/));if(printedUnit)e.scopeUnit=printedUnit.slice(0,500);
  // ODJ tables already have reliable column positions from crTable().
  // Read annotation cells through those positions as a second independent
  // method; PDFs may split/offset MOTIF headings over multiple lines.
  const annotationCell=(c?:Column)=>cleanCspPrintedCell(text(band.filter(i=>
   !!c&&textItemOverlapsColumn(i,c.left,c.right)&&!isCspPageFooter(i,pg))));
  const printedMotif=annotationCell(find(/^MOTIFS?(?: |$)/));
  const printedObservations=annotationCell(find(/^(?:OBSERVATIONS?|COMMENTAIRES?|REMARQUES?)(?: |$)/));
  // The header-aware, width-adjusted reader is the primary source.
  // Do not overwrite a complete sentence with a shorter centre-only reading
  // from crTable: that was truncating genuine ODJ motifs.
  if(printedMotif&&!e.movementReason)e.movementReason=printedMotif;
  if(printedObservations&&!e.observations)e.observations=printedObservations;
  const issues:string[]=[];
  const readNumber=(column:Column|undefined,key:'gfBefore'|'gfAfter'|'nrBefore'|'nrAfter')=>{const n=num(column);if(n!==undefined&&n>=1&&n<=(key.startsWith('gf')?30:999))e[key]=n;else issues.push(`${key.startsWith('gf')?'GF':'NR'} ${key.endsWith('Before')?'avant':'après'} absent ou illisible`);};
  if(kind==='reclassement'){
   readNumber(beforeGF,'gfBefore');readNumber(afterGF,'gfAfter');readNumber(beforeNR,'nrBefore');readNumber(afterNR,'nrAfter');
   if(e.gfBefore!==undefined&&e.gfAfter!==undefined&&e.gfAfter>e.gfBefore&&e.gfAfter-e.gfBefore<=10)e.gfDelta=e.gfAfter-e.gfBefore;else issues.push('progression GF à vérifier');
   if(e.gfDelta!==undefined&&e.nrBefore!==undefined&&e.nrAfter!==e.nrBefore+10*e.gfDelta){
    // A documented "repositionnement en GF" can increase GF without NR.
    // Only recognize the exception when all four absolute cells are present,
    // the NR is explicitly unchanged and the printed motif confirms it.
    const documentedGFOnly=/REPOSITIONNEMENT EN GF/.test(normalName(text(band)));
    if(documentedGFOnly&&e.nrAfter===e.nrBefore&&e.gfAfter===e.gfBefore!+e.gfDelta){
     e.reclassementNRConfirmed=true;e.nrSteps=0;
    }else issues.push('progression NR différente de la règle de reclassement');
   }
  }else if(['avancement','posthume','mesure'].includes(kind)){
   readNumber(beforeNR,'nrBefore');readNumber(afterNR,'nrAfter');
   const gf=num(constantGF);if(gf!==undefined&&gf>=1&&gf<=30)e.gfBefore=gf;else issues.push('GF absent ou illisible');
   if(e.nrBefore!==undefined&&e.nrAfter!==undefined){const steps=(e.nrAfter-e.nrBefore)/5;if(Number.isInteger(steps)&&steps>0&&steps<=20)e.nrSteps=steps;else issues.push('progression NR à vérifier');}
  }else if(kind==='admission'){
   readNumber(afterGF,'gfAfter');readNumber(afterNR,'nrAfter');
   e.agency=cleanAgency(cell(find(/^UM DUM$/)));e.team=cell(find(/^SDUM FSDUM/)).split('/')[0].trim();e.job=cell(find(/^EMPLOI$/));
   if(!e.agency||!e.job)issues.push('agence ou emploi d’admission absent');
  }else if(kind==='titularisation'){
   // These are the observed, unchanged salary values, not an award.
   // Keep them so a known identity with an incomplete photograph needs no re-entry.
   readNumber(constantGF,'gfBefore');readNumber(find(/^NR$/),'nrBefore');
   e.gfAfter=e.gfBefore;e.nrAfter=e.nrBefore;e.gfDelta=0;
  }else if(kind==='mutation'){
   readNumber(beforeGF,'gfBefore');readNumber(afterGF,'gfAfter');readNumber(beforeNR,'nrBefore');readNumber(afterNR,'nrAfter');
   e.gfDelta=0;e.job=cell(find(/^NOUVEL EMPLOI$/));e.location=cell(find(/^LOCALISATION$/,true));const locations=columns.filter(c=>/^LOCALISATION$/.test(c.label));if(locations.length>1)e.scopeOrigin=cell(locations[0]).slice(0,500);
   const parts=cleanAgency(e.location).split('/').map(s=>s.trim());e.agency=parts[0];e.team=parts[1]||'';
   if(e.gfBefore!==e.gfAfter||e.nrBefore!==e.nrAfter)issues.push('mutation d’office avec changement de GF ou de NR');
   if(!e.agency||!e.job)issues.push('destination de la mutation absente');
  }
  if(!e.effective){e.selected=false;issues.push('date d’effet absente ou invalide');}
  if(issues.length)e.extractionIssue=issues.join(' ; ')+'. Vérifier le document et corriger la ligne.';
  events.push(e);
 }
 report.count=events.length;if(!events.length){report.status='unsupported';report.note='Aucune ligne nominative lisible.';}
 else if(events.some(e=>e.extractionIssue))report.note='Certaines lignes nécessitent une vérification de lecture.';
 return events;
}

// A candidature records a person's observed situation, never a nomination.
export function extractCrCandidates(pg:CspPage,report:CspPageReport):CspEvent[]{
 const table=crTable(pg);if(!table){report.status='unsupported';report.note='En-tête des candidatures non reconnu.';return [];}
 const {head,header,columns}=table;
 const find=(label:string)=>columns.find(c=>c.label===label);
 const inColumn=(i:CspTextItem,c?:Column)=>!!c&&center(i)>=c.left&&center(i)<c.right;
 const top=pg.items.filter(i=>i.y>head.y+15&&i.str.trim());
 const valueAfter=(label:string)=>{const h=top.find(i=>normalName(i.str)===label);return h?text(top.filter(i=>Math.abs(i.y-h.y)<2&&i.x>=h.x+h.width-1)):'';};
 const ref=text(top).match(/\b\d{2}-\d{5}\.\d{2}\b/)?.[0]||'';
 const emploi=top.find(i=>normalName(i.str)==='EMPLOI'),publication=top.find(i=>/publication\s*:/i.test(i.str)&&!/Date/i.test(i.str));
 const datePublication=top.find(i=>/Date de publication/i.test(i.str));
 const job=emploi?text(top.filter(i=>i.x>=emploi.x+emploi.width-1&&i.x<(publication?.x||pg.width*.38)&&i.y<emploi.y+20&&i.y>(datePublication?.y??emploi.y-25)+8)).replace(/\bH\/F\b/g,'').trim():'';
 const agency=valueAfter('DUM'),team=valueAfter('SDUM'),scopeUnit=valueAfter('UM').slice(0,500);
 const gfRange=valueAfter('GF DE PUBLICATION').match(/^\s*\d+(?:\s*-\s*\d+)+/)?.[0].match(/\d+/g)?.map(Number)||[];
 const m3e=gfRange.length>1?String(Math.min(...gfRange)).padStart(2,'0')+String(Math.max(...gfRange)).padStart(2,'0'):undefined;
 const nameCol=find('NOM PRENOM'),gfCol=find('GF'),nrCol=find('NR');
 const targetGF=columns.find(c=>newGF.test(c.label)),targetNR=columns.find(c=>newNR.test(c.label)),aptitude=find('APTITUDE');
 const content=pg.items.filter(i=>i.str.trim()&&i.y<Math.min(...header.map(i=>i.y))-7&&i.y>pg.height*.07);
 const anchors=content.filter(i=>inColumn(i,nrCol)&&/^\d{1,3}$/.test(i.str.trim())).map(i=>i.y);
 if(!anchors.length)anchors.push(...content.filter(i=>inColumn(i,nameCol)).map(i=>i.y));
 const ys=[...new Set(anchors)].sort((a,b)=>b-a),events:CspEvent[]=[];
 for(let ix=0;ix<ys.length;ix++){
  const hi=ix?(ys[ix-1]+ys[ix])/2:head.y-12,lo=ix+1<ys.length?(ys[ix]+ys[ix+1])/2:pg.height*.07;
  const band=content.filter(i=>i.y<hi&&i.y>lo),cell=(c?:Column)=>text(band.filter(i=>inColumn(i,c)));
  const name=cell(nameCol);if(!name||/PAS DE CANDIDAT/.test(normalName(name)))continue;
  const gf=cell(gfCol),nr=cell(nrCol);
  const g=cell(targetGF)||cell(aptitude).match(/^GF\s*(\d{1,2})$/i)?.[1]||'',n=cell(targetNR);
  events.push({id:`p${pg.page}c${ix}`,name,kind:'nomination',candidacy:true,effective:'',page:pg.page,selected:true,reference:ref,job,agency,team,m3e,scopeUnit,scopeOrigin:cell(find('LOCALISATION')).slice(0,500),...readCspRowAnnotations(pg,head.y,band),...(/^\d{1,2}$/.test(gf)&&+gf>0&&+gf<=30?{gfBefore:+gf}:{}),...(/^\d{1,3}$/.test(nr)&&+nr>0?{nrBefore:+nr}:{}),...(/^\d{1,2}$/.test(g)&&+g>0&&+g<=30?{gfAfter:+g}:{}),...(/^\d{1,3}$/.test(n)&&+n>0?{nrAfter:+n}:{}),...(cspWithdrawalAptitude(cell(aptitude))?{nonRetained:true,withdrawal:true,note:'Désistement explicite dans la colonne Aptitude : '+cell(aptitude).slice(0,350)}:{note:'Candidature de l’ODJ : en attente de confirmation par un RD.'})});
 }
 report.section='Candidatures';report.count=events.length;report.status=events.length?'read':text(pg.items).includes('PAS DE CANDIDAT')?'empty':'unsupported';
 report.note=events.length?'Candidatures en attente du RD : aucune prise de poste appliquée.':report.status==='empty'?'Aucun candidat : aucun mouvement individuel.':'Aucune candidature lisible : vérifier le PDF.';
 return events;
}
