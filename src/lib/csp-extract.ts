import {extractBeneficiaryAdvancements} from './csp-beneficiary-advancements.ts';
import {unheadedAvancements} from './csp-unheaded-avancement.ts';
import {cspNameHeader} from './csp-table-header.ts';
import {readCspRowAnnotations} from './csp-row-annotations.ts';
import {detectCspDocumentType} from './csp-document-type.ts';
import {installPDFByteMethods} from '../../public/pdf-byte-compat.js';
import {normalName} from './agents.ts';
import {cspWithdrawalAptitude,deduplicateCsp,validDate} from './csp.ts';
import {extractCrPage,extractCrCandidates,rdReclassementLayout} from './csp-cr-extract.ts';
import type {CspEvent,CspKind} from './csp.ts';
export type CspTextItem={str:string;x:number;y:number;width:number;height:number};
export type CspPage={page:number;width:number;height:number;items:CspTextItem[]};
export type CspPageReport={page:number;section:string;count:number;status:'read'|'empty'|'unsupported';note:string};
const iso=(v:string)=>{const m=v.match(/(\d{2})\/(\d{2})\/(\d{4})/);const d=m?`${m[3]}-${m[2]}-${m[1]}`:'';return validDate(d)?d:'';};
function lines(items:CspTextItem[]){const groups:{y:number;items:CspTextItem[]}[]=[];for(const it of items){if(!it.str)continue;let row=groups.find(r=>Math.abs(r.y-it.y)<2);if(!row){row={y:it.y,items:[]};groups.push(row);}row.items.push(it);}return groups.sort((a,b)=>b.y-a.y).map(r=>{r.items.sort((a,b)=>a.x-b.x);let text='',end=0;for(const i of r.items){text+=(text?(i.x-end>3?'   ':''):'')+i.str;end=i.x+i.width;}return {...r,text};});}
const textOf=(items:CspTextItem[])=>lines(items).map(r=>r.text.trim()).join(' ').replace(/\s+/g,' ').trim();

// The unit printed directly below the decision title takes priority over
// identity lookups. Missing or ambiguous headings are never silently excluded.
export const ulmHeading=(v:string)=>/\b(?:ULM|UNITE LOGISTIQUE MAINTENANCE|UNITE LOGISTIQUE ET MAINTENANCE|ALN|AGENCE LOGISTIQUE NUCLEAIRE|AMT(?:NO|SO|VDR|C|E|O)|AMT (?:NORD OUEST|SUD OUEST|OUEST|CENTRE|EST|VDR|VALLEE DU RHONE))\b/.test(normalName(v));
const decisionHeading=/^(?:ADMISSIONS? AU STAGE|TITULARISATIONS?|MUTATIONS? D OFFICE|RECLASSEMENTS?|AVANCEMENTS? AU CHOIX|AVANCEMENTS? A TITRE POSTHUME|MESURES SALARIALES|NOMINATIONS? AUX POSTES VACANTS|BORDEREAU DES CANDIDATS(?: A L EMPLOI)?)(?: |$)/;
export function cspPrintedUnit(pg:CspPage):{unit:string;scope:'ulm'|'outside'|'unknown'}{
 const rows=lines(pg.items),head=cspNameHeader(pg.items)?.head;
 for(let i=0;i<rows.length-1;i++){
  const title=rows[i],next=rows[i+1];
  if(!decisionHeading.test(normalName(title.text))||title.y<=pg.height*.35||head&&next.y<=head.y+5)continue;
  const height=Math.max(8,...title.items.map(t=>t.height),...next.items.map(t=>t.height));
  if(title.y-next.y>height*3.5||Math.abs(title.items[0].x-next.items[0].x)>pg.width*.08)continue;
  const unit=next.text.trim().replace(/\s+/g,' '),n=normalName(unit);
  if(ulmHeading(unit))return {unit,scope:'ulm'};
  const pair=unit.match(/^([A-Z][A-Z0-9]{1,14})\s*[-–—]\s*(.+)$/i);
  if(pair&&/^(?:DIRIN|DTEAM|DPN|DPNT|DIPNN|DOAAT|DP2D|DTEO|DT|PI|DIN|DSI|DSIT|DI|DSP|DIPDE|DPIH)$/i.test(pair[1])&&/[A-ZÀ-Ÿ]{3}/i.test(pair[2]))return {unit,scope:'outside'};
  if(pair&&/^(?:DIR(?:ECTION)?|UNITE|CNPE|CLE NUCLEAIRE|CENTRE|DIVISION|UP|EDF HYDRO)\b/.test(normalName(pair[2])))return {unit,scope:'outside'};
  if(/^(?:UNITE INGENIERIE EXPLOITATION|DIR(?:ECTION)? STANDARDS INTEGR|DIR(?:ECTION)? TECHNIQUE|CNPE DE |CLE NUCLEAIRE DE |CENTRE INGENIERIE HYDRAULIQUE)/.test(n))return {unit,scope:'outside'};
 }
 return {unit:'',scope:'unknown'};
}

export function extractCspPages(pages:CspPage[],documentType:'rd'|'cr'='rd'){
 const events:CspEvent[]=[],reports:CspPageReport[]=[];const meetingDates=new Set<string>();
 const scopes=new Map(pages.map(pg=>[pg.page,cspPrintedUnit(pg)]));
 const mixed=[...scopes.values()].some(s=>s.scope==='outside');
 const explicitForeign=(v:string)=>/\b(?:CNPE|CLE NUCLEAIRE|EDF HYDRO|HYDRO ALPES|HYDRO MAINTENANCE|DIR STANDARDS INTEGR|DIR TECHNIQUE|RESSOURCES EDVANCE|CENTRE INGENIERIE HYDRAULIQUE|UNITE INGENIERIE EXPLOITATION|EPR2|EPR 2)\b/.test(normalName(v));
 for(const pg of pages){
  const rows=lines(pg.items),all=rows.map(r=>r.text).join('\n'),n=normalName(all);const header=rows.filter(r=>r.y>pg.height*.8).map(r=>r.text).join(' ');const md=iso(header);if(md)meetingDates.add(md);
  let kind:CspKind|undefined;
  if(n.includes('NOMINATIONS AUX POSTES VACANTS'))kind='nomination';else if(n.includes('ADMISSION AU STAGE'))kind='admission';else if(n.includes('TITULARISATION'))kind='titularisation';else if(n.includes('MUTATION D OFFICE'))kind='mutation';else if(n.includes('RECLASSEMENT'))kind='reclassement';else if(n.includes('AVANCEMENT A TITRE POSTHUME'))kind='posthume';else if(n.includes('MESURES SALARIALES'))kind='mesure';else if(/\bAVANCEMENTS? AU CHOIX\b/.test(n)&&!n.includes('LONGUE MALADIE'))kind='avancement';
  const report:CspPageReport={page:pg.page,section:kind||'Autre rubrique',count:0,status:'read',note:''};reports.push(report);
  const scope=scopes.get(pg.page);
  const transfer=kind==='mutation'||kind==='nomination'||n.includes('BORDEREAU DES CANDIDATS');
  if(scope?.scope==='outside'&&!transfer){
   report.status='empty';report.note='Bordereau hors périmètre ULM — '+scope.unit+' ; aucune situation extraite.';continue;
  }
  if(documentType==='cr'&&n.includes('BORDEREAU DES CANDIDATS')){events.push(...extractCrCandidates(pg,report));continue;}
  if(!kind){report.status=n.includes('LONGUE MALADIE')?'empty':'unsupported';report.note=n.includes('LONGUE MALADIE')?'Information collective : aucun changement individuel importé.':'Mise en page ou rubrique non reconnue : à examiner.';continue;}
  if(kind==='avancement'){const compact=extractBeneficiaryAdvancements(pg,report);if(compact!==undefined){events.push(...compact);continue;}}
  if(documentType==='cr'&&kind!=='nomination'){events.push(...extractCrPage(pg,kind,report));continue;}
  const reclassementLayout=kind==='reclassement'&&documentType==='rd'?rdReclassementLayout(pg):undefined;
  if(reclassementLayout?.kind==='absolute'){
   const absoluteEvents=extractCrPage(pg,kind,report);
   if(absoluteEvents.some(e=>e.extractionIssue)){report.status='unsupported';report.note='Reclassement RD avant/après reconnu : certaines valeurs restent à vérifier.';}
   events.push(...absoluteEvents);continue;
  }
  const relative=reclassementLayout?.kind==='relative'?reclassementLayout:undefined;
  const head=cspNameHeader(pg.items)?.head;
  if(!head){if(kind==='avancement'){events.push(...unheadedAvancements(pg,report));continue;}report.status='unsupported';report.note='En-tête du tableau non reconnu.';continue;}
  const headerY=relative?Math.min(head.y,relative.bottom):head.y;
  let cutoff=pg.width*(kind==='reclassement'?.35:kind==='avancement'?.32:kind==='mutation'?.18:kind==='nomination'?.255:.20);
  if(relative)cutoff=relative.name.right;
  if(kind==='admission'){
   // Admission forms may reserve more than 20% of a portrait page for names.
   // Derive the boundary from the next printed column instead of truncating it.
   const next=pg.items.find(i=>Math.abs(i.y-headerY)<=18&&/^UM DUM$/.test(normalName(i.str))&&i.x>head.x+head.width);
   if(next)cutoff=(head.x+head.width/2+next.x+next.width/2)/2;
  }
  const content=pg.items.filter(i=>i.y<headerY-7&&i.y>pg.height*.07);
  let nameRows=lines(content.filter(i=>i.x+i.width/2<cutoff)).filter(r=>/^[A-ZÀ-Ÿ][A-ZÀ-Ÿ '\-’]+$/iu.test(r.text.replace(/\s+/g,' ').trim())&&r.text.trim().length>4&&!/NOM PRENOM|PAGE |C2 LIMITE|PAS DE CANDIDAT|LA SITUATION/.test(normalName(r.text)));
  // One person may occupy several printed name baselines. Merge only short
  // continuations tied to the SAME dated row; distinct dated people stay separate.
  const dateAnchors=lines(content.filter(i=>i.x+i.width/2>=cutoff&&!!iso(i.str)));
  const nearest=(y:number)=>dateAnchors.reduce<number>((best,r,ix)=>best<0||Math.abs(r.y-y)<Math.abs(dateAnchors[best].y-y)?ix:best,-1);
  const joined:typeof nameRows=[];
  for(const row of nameRows){
   const previous=joined.at(-1),last=previous?.items.reduce((y,i)=>Math.min(y,i.y),Infinity);
   const height=Math.max(...row.items.map(i=>i.height),...(previous?.items.map(i=>i.height)||[0]),8);
   const close=previous&&last!-row.y>0&&last!-row.y<=height*2.4;
   const fragments=previous&&(/[-‐‑]$/.test(previous.text.trim())||/^[-‐‑]/.test(row.text.trim())||previous.text.trim().split(/\s+/).length===1||row.text.trim().split(/\s+/).length===1);
   const anchor=nearest(row.y),prior=previous?nearest(previous.y):-1;
   if(close&&fragments&&anchor>=0&&anchor===prior&&Math.abs(dateAnchors[anchor].y-row.y)<=height*3&&Math.abs(dateAnchors[anchor].y-previous!.y)<=height*3){
    previous!.text=previous!.text.trim()+(/[-‐‑]$/.test(previous!.text.trim())?'':' ')+row.text.trim();previous!.items.push(...row.items);
   }else joined.push({...row,items:[...row.items]});
  }
  nameRows=joined;
  if(!nameRows.length){report.status=/PAS DE CANDIDAT/.test(n)?'empty':'unsupported';report.note=report.status==='empty'?'Aucun candidat : aucun mouvement individuel.':'Aucune ligne nominative lisible.';continue;}
  const upper=rows.filter(r=>r.y>headerY+10&&r.y<pg.height*.75).flatMap(r=>r.items);
  // The vacancy's destination is in the upper panel; row localization is the origin.
  let destJob='',destAgency='',destTeam='',destM3e='',reference='';
  if(kind==='nomination'){
   const publication=rows.find(r=>/GF de publication/i.test(r.text));const left=textOf(upper.filter(i=>i.x>pg.width*.20&&i.x<pg.width*.405&&i.y>(publication?.y||0)+8));reference=left.match(/\d{2}-\d{5}\.\d{2}/)?.[0]||'';
   destJob=left.replace(/\d{2}-\d{5}\.\d{2}/,'').replace(/GF de publication.*$/i,'').replace(/\bH\/F\b/,'').trim();
   const dum=rows.find(r=>r.y>headerY&&r.y<pg.height*.75&&/\bDUM\s*:/.test(r.text)&&!/FSDUM|SDUM/.test(r.text));
   if(dum)destAgency=textOf(dum.items.filter(i=>i.x>pg.width*.44&&i.x<pg.width*.64)).replace(/^DUM\s*:\s*/,'').trim();
   const sdum=rows.find(r=>r.y>headerY&&/\bSDUM\s*:/.test(r.text)&&!/FSDUM/.test(r.text));if(sdum)destTeam=textOf(sdum.items.filter(i=>i.x>pg.width*.4&&i.x<pg.width*.70)).replace(/^SDUM\s*:\s*/,'').trim();
   const bounds=publication?.text.match(/GF de publication\s*:\s*([\d -]+)/i)?.[1].match(/\d+/g)?.map(Number)||[];if(bounds.length>1)destM3e=String(Math.min(...bounds)).padStart(2,'0')+String(Math.max(...bounds)).padStart(2,'0');
  }
  for(let ix=0;ix<nameRows.length;ix++){
   const anchor=nameRows[ix];const hi=ix?(nameRows[ix-1].y+anchor.y)/2:headerY-7,lo=ix+1<nameRows.length?(anchor.y+nameRows[ix+1].y)/2:pg.height*.07;
   const band=content.filter(i=>i.y<=hi&&i.y>lo);const text=textOf(band),name=anchor.text.replace(/\s+/g,' ').trim();const effective=iso(relative?.date?textOf(band.filter(i=>i.x+i.width/2>=relative.date!.left&&i.x+i.width/2<relative.date!.right)):text);
   const e:CspEvent={id:'p'+pg.page+'r'+ix,name,kind,effective,page:pg.page,selected:true};
   Object.assign(e,readCspRowAnnotations(pg,headerY,band));
   const cell=(left:number,right:number)=>textOf(band.filter(i=>(i.x+i.width/2)/pg.width>=left&&(i.x+i.width/2)/pg.width<right));
   if(kind==='reclassement'&&relative){
    const read=(col?:{left:number;right:number})=>col?textOf(band.filter(i=>i.x+i.width/2>=col.left&&i.x+i.width/2<col.right)):'';
    e.agency=read(relative.agency).replace(/^UNITE LOGISTIQUE MAINTENANCE\s*\/\s*/i,'');
    const printed=read(relative.count),match=printed.match(/^\+?\s*(\d{1,2})\s*(?:GF)?$/i);
    const count=match?Number(match[1]):undefined;
    if(count!==undefined&&count>=1&&count<=10)e.gfDelta=count;
    else{e.extractionIssue='Nombre de GF de reclassement absent, illisible ou hors limites. Vérifier la ligne.';report.status='unsupported';report.note='Certaines lignes de reclassement restent à vérifier.';}
   }else if(kind==='reclassement'||kind==='avancement'){
    e.agency=cell(kind==='reclassement'?.35:.32,kind==='reclassement'?.75:.70).replace(/^UNITE LOGISTIQUE MAINTENANCE\s*\/\s*/i,'');
    const val=cell(kind==='reclassement'?.75:.70,kind==='reclassement'?.835:.82).match(/\b\d+\b/);if(val){if(kind==='reclassement')e.gfDelta=+val[0];else e.nrSteps=+val[0];}
    if(!val)e.note='Nombre de GF/NR non reconnu : à renseigner.';
   }else if(kind==='mesure'||kind==='posthume'){
    e.nrSteps=Number(cell(.70,.84).match(/\b\d+\b/)?.[0])||(kind==='mesure'?1:undefined);
    // These location columns describe an observation, not a mutation; keep existing assignment.
   }else if(kind==='admission'){
    e.agency=cell(.20,.43).replace(/^UNITE LOGISTIQUE MAINTENANCE\s*\/\s*/i,'');e.team=cell(.43,.65).split('/')[0].trim();e.job=cell(.77,.91);e.gfAfter=Number(cell(.91,1).match(/\d+/)?.[0])||undefined;
   }else if(kind==='titularisation'){
    // Titularisation date is not an arrival date and does not alter GF/NR.
    e.gfDelta=0;
   }else if(kind==='mutation'){
    e.job=cell(.43,.56);e.location=cell(.70,.815);e.scopeOrigin=cell(.18,.43).slice(0,500);const loc=e.location.split('/').map(s=>s.trim());if(loc.length>=2&&normalName(loc[0]).includes('UNITE LOGISTIQUE MAINTENANCE')){e.agency=loc[1];e.team=loc[2]||'';}
    const gf=cell(.815,.895);e.gfDelta=/GF constant/i.test(gf)?0:Number(gf.match(/\d+/)?.[0])||0;
   }else if(kind==='nomination'){
    const aptitude=cell(.80,1);if(!/CANDIDATURE RETENUE/.test(normalName(aptitude))){e.selected=false;e.note='Candidature non retenue : aucun changement.';}
    e.reference=reference;e.job=destJob;e.agency=destAgency;e.team=destTeam;if(destM3e)e.m3e=destM3e;e.location=cell(.54,.80);e.scopeOrigin=e.location.slice(0,500);
    e.gfDelta=/GF constant/i.test(aptitude)?0:Number(aptitude.match(/(\d+)\s*GF/i)?.[1])||undefined;
    if(cspWithdrawalAptitude(aptitude)){e.candidacy=true;e.nonRetained=true;e.withdrawal=true;e.selected=true;e.effective='';delete e.gfDelta;e.note='Désistement explicite dans la colonne Aptitude : '+aptitude.slice(0,350);}
    else e.note=[e.note,'Vérifier les situations avant/après ; le NR après doit être renseigné.'].filter(Boolean).join(' ');
   }
   if(!effective&&!e.withdrawal){e.selected=false;e.note=[e.note,'Date d’effet non reconnue : à renseigner.'].filter(Boolean).join(' ');if(relative){report.status='unsupported';report.note='Certaines dates d’effet du reclassement restent à vérifier.';}}
   events.push(e);report.count++;
  }
 }
 // The printed unit has priority. A foreign vacancy or transfer is
 // retained only if its origin/destination explicitly concerns ULM.
 // Unknown scopes are sent to the server for historical identity checking.
 for(const report of reports){
  const scope=scopes.get(report.page);
  const rows=events.filter(e=>e.page===report.page);
  if(!rows.length)continue;
  const rejected=new Set<string>();
  for(const e of rows){
   if(scope?.unit)e.scopeUnit=scope.unit.slice(0,500);
   if(scope?.scope==='ulm')continue;
   const related=[e.agency,e.location,e.scopeOrigin,e.scopeUnit].some(v=>ulmHeading(v||''));
   if(related)continue;
   if(scope?.scope==='outside'){
    // Keep a candidate only if its printed origin is ULM; uncertain
    // missing origins are left to the server rather than assumed foreign.
    if(e.kind==='nomination'&&e.scopeOrigin?.trim()||e.kind==='mutation'&&e.scopeOrigin?.trim()){
     rejected.add(e.id);continue;
    }
   }
   if(mixed&&scope?.scope==='unknown'&&e.kind==='admission'&&explicitForeign(e.agency||'')){rejected.add(e.id);continue;}
   if(mixed){
    e.scopeUnit=e.scopeUnit||'';
    e.note=[e.note,'Périmètre ULM à confirmer par le RUP.'].filter(Boolean).join(' ').slice(0,500);
   }
  }
  if(rejected.size){for(let i=events.length-1;i>=0;i--)if(events[i].page===report.page&&rejected.has(events[i].id))events.splice(i,1);}
  report.count=rows.length-rejected.size;
  if(!report.count&&rejected.size){report.status='empty';report.note='Bordereau hors périmètre ULM — '+(scope?.unit||'origine et destination hors ULM');}
  else if(mixed&&scope?.scope==='unknown')report.note=[report.note,'Périmètre ULM : en-tête d’unité non reconnu ; vérifier le rattachement.'].filter(Boolean).join(' ');
 }
 const unique=deduplicateCsp(events);return {date:meetingDates.size===1?[...meetingDates][0]:'',events:unique,reports,rawCount:events.length,duplicates:events.length-unique.length};
}
// The existing explicit ODJ/RD parsers are shared by automatic and confirmed imports.
export function analyzeCspDocument(pages:CspPage[],filename:string,override?:'rd'|'cr'){
 const detection=detectCspDocumentType(pages,filename),documentType=override||detection.documentType;
 if(!documentType)return {date:extractCspPages(pages,'rd').date,events:[] as CspEvent[],reports:[] as CspPageReport[],rawCount:0,duplicates:0,documentType:undefined,detection,pages};
 const result=extractCspPages(pages,documentType);
 if(!result.events.length&&result.reports.some(r=>r.note.startsWith('Bordereau hors périmètre ULM'))&&result.reports.every(r=>r.status==='empty'))throw Error('Aucune situation ULM détectée : les bordereaux identifiés sont hors périmètre. Aucun mouvement importé.');
 if(!result.events.length){if(!override)return {...result,documentType:undefined,detection:{needsConfirmation:true,reason:'Aucune décision reconnue avec le type détecté. Confirmer ODJ ou RD et vérifier que le PDF contient du texte.'},pages};throw Error('Aucune décision reconnue. Vérifier le type de document et utiliser un PDF avec texte.');}
 return {...result,documentType,detection,pages};
}
export async function readCspPDF(file:File,progress:(value:string)=>void,documentType:'rd'|'cr'|'auto'='rd'){
 if(!/\.pdf$/i.test(file.name)||file.size>20*1024*1024)throw Error('Choisir un PDF avec texte de moins de 20 Mo.');
 installPDFByteMethods();const pdfjs=await import('pdfjs-dist');pdfjs.GlobalWorkerOptions.workerSrc=import.meta.env.BASE_URL+'csp-pdf.worker.mjs';
 const pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 try{
  if(pdf.numPages>250)throw Error('Le relevé dépasse 250 pages.');
  const pages:CspPage[]=[];
  for(let page=1;page<=pdf.numPages;page++){
   progress(`Lecture locale du document CSP : page ${page} / ${pdf.numPages}`);const p=await pdf.getPage(page),v=p.getViewport({scale:1});const content=await p.getTextContent();
   const items=content.items.filter((i:any)=>typeof i.str==='string'&&Math.abs(i.transform[1])<.1&&Math.abs(i.transform[2])<.1).map((i:any)=>({str:i.str,x:i.transform[4],y:i.transform[5],width:i.width,height:i.height}));pages.push({page,width:v.width,height:v.height,items});p.cleanup();
  }
  return analyzeCspDocument(pages,file.name,documentType==='auto'?undefined:documentType);
 }finally{await pdf.destroy();}
}
