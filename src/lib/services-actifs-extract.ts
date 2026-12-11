import {installPDFByteMethods} from '../../public/pdf-byte-compat.js';
import {normSA,codeSA,type SARow,type SARule} from './services-actifs';
type Item={text:string;x:number;y:number;h:number;w:number};
type Page={page:number;items:Item[]};
async function scan(file:File,progress:(s:string)=>void,consume:(p:Page)=>void){
 if(!/\.pdf$/i.test(file.name)||!file.size||file.size>20*1024*1024)throw Error('Choisir un PDF avec texte de moins de 20 Mo.');
 installPDFByteMethods();const pdfjs=await import('pdfjs-dist');pdfjs.GlobalWorkerOptions.workerSrc=import.meta.env.BASE_URL+'csp-pdf.worker.mjs';
 const pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 try{if(pdf.numPages>250)throw Error('PDF de plus de 250 pages.');for(let page=1;page<=pdf.numPages;page++){progress('Lecture locale · page '+page+' / '+pdf.numPages);const p=await pdf.getPage(page),v=p.getViewport({scale:1}),c=await p.getTextContent();
 const items:Item[]=c.items.filter((i:any)=>typeof i.str==='string'&&i.str.trim()&&Math.abs(i.transform[1])<.1&&Math.abs(i.transform[2])<.1).map((i:any)=>({text:i.str.trim(),x:i.transform[4]*841.68/v.width,y:(v.height-i.transform[5])*595.44/v.height,w:i.width*841.68/v.width,h:i.height*595.44/v.height}));
 consume({page,items});p.cleanup();}}finally{await pdf.destroy();}
}
const join=(items:Item[])=>items.sort((a,b)=>Math.abs(a.y-b.y)>2.1?a.y-b.y:a.x-b.x).map(i=>i.text).join(' ').replace(/\s+/g,' ').trim();
const columns=(items:Item[],bounds:number[])=>{const cells:Item[][]=Array.from({length:bounds.length+1},()=>[]);for(const i of items){let col=0;while(col<bounds.length&&i.x>=bounds[col]-.3)col++;cells[col].push(i);}return cells.map(join);};
const rate=(v:string)=>/^\d{1,3}(?:[,.]\d+)?%?$/.test(v.trim())?Number(v.replace('%','').replace(',','.')):null;
export async function readServicesActifs(file:File,progress:(s:string)=>void){
 const rows:SARow[]=[],pages:number[]=[],warnings:string[]=[];
 await scan(file,progress,({page,items})=>{
  const headerItems=items.filter(i=>i.y<92&&i.x<650&&i.h<20).sort((a,b)=>a.y-b.y);
  const headerLines:Item[][]=[];for(const item of headerItems){const row=headerLines.at(-1);if(row&&Math.abs(row[0].y-item.y)<2.1)row.push(item);else headerLines.push([item]);}
  const heading=headerLines.map(join).join(' ');
  const titleLines=headerLines.map(l=>({text:join(l),x:Math.min(...l.map(i=>i.x))}));
  const titleIndex=titleLines.findIndex(l=>/^SERVICES (?:CIVILS|ACTIFS)\b/.test(normSA(l.text)));
  if(titleIndex<0)return;
  const slip=titleLines.slice(titleIndex,titleIndex+5).filter(l=>Math.abs(l.x-titleLines[titleIndex].x)<45).map(l=>l.text).join(' ');
  const year=Number(normSA(slip).match(/\b(20\d{2})\b/)?.[1]);
  if(!year){warnings.push('Page '+page+' : année des services civils non reconnue.');return;}
  // Only the printed slip title defines scope; never a name in a foreign table.
  if(!/UNITE LOGISTIQUE (?:ET )?MAINTENANCE|\bULM\b/.test(normSA(slip)))return;
  const correction=/\bANNUL(?:E|ENT|ATION)\s+(?:ET\s+)?REMPLAC(?:E|ENT|EMENT)\b|\bRECTIFICATI(?:F|VE|ON)\b/.test(normSA(slip));
  pages.push(page);
  const h=items.filter(i=>i.y>=90&&i.y<115);
  const as=h.find(i=>normSA(i.text)==='AS'),sd=h.find(i=>normSA(i.text)==='SD');
  if(!as||!sd||!h.some(i=>normSA(i.text).includes('SDM'))){warnings.push('Page '+page+' : en-tête des colonnes non reconnu.');return;}
  const cadre=as.x<526;
  const bounds=cadre?[208.91,251.16,296.99,319.36,399.99,448.03,478.68,516.78,531.97,547.15,575.59,622.81,650.42,678.03]:[199.70,238.32,280.23,300.68,407.46,451.39,490.01,524.85,538.73,552.62,578.62,632.64,657.89,683.13];
  if(Math.abs(as.x-(cadre?522.1:529.7))>3||Math.abs(sd.x-(cadre?537.2:543.6))>3){warnings.push('Page '+page+' : disposition différente, contrôle manuel requis.');return;}
  const body=items.filter(i=>i.y>110&&i.y<575&&i.h<8&&i.x>35&&i.x<805);
  const anchors=body.filter(i=>normSA(i.text)==='ULM'&&i.x<65).sort((a,b)=>a.y-b.y);
  if(!anchors.length){warnings.push('Page '+page+' : aucune ligne ULM détectée.');return;}
  anchors.forEach((a,index)=>{
   const c=columns(body.filter(i=>Math.abs(i.y-a.y)<2.1),bounds);
   const v=rate(c[10]);const r:SARow={year,page,line:index+1,name:c[4],agency:c[1],service:c[2],college:c[3],job:c[5],family:c[6],grid:c[7],as:c[8],sd:c[9],rate:v!==null&&v>=0&&v<=100?v:null,nature:c[11],start:c[12],end:c[13],note:c[14],correction:correction||/\bANNUL(?:E|ENT) (?:ET )?REMPLAC(?:E|ENT)\b/.test(normSA(c[14]))};
   if(normSA(c[0])!=='ULM'||!r.name||!r.college||!r.agency||!r.family||!r.start||!r.end||r.rate===null)warnings.push('Page '+page+' ligne '+(index+1)+' : données incomplètes, à vérifier.');
   rows.push(r);
  });
 });
 return {rows,pages,warnings};
}
export async function readSAReference(file:File,from:string,progress:(s:string)=>void){
 const rules:SARule[]=[],warnings:string[]=[];
 await scan(file,progress,({page,items})=>{
  const head=join(items.filter(i=>i.y<75));if(!/SPECIFICITES? DES METIERS/.test(normSA(head)))return;
  const bounds=[105.4,167.2,294.65,340.6,385.85,548.83,591.43,683.5,733.06,783];
  const body=items.filter(i=>i.y>105&&i.y<548&&i.h<15);
  const anchors=body.filter(i=>i.x>=684&&i.x<733&&/^\d{1,3}\s*%$/.test(i.text)).sort((a,b)=>a.y-b.y);
  for(let k=0;k<anchors.length;k++){
   const a=anchors[k],lo=k?(anchors[k-1].y+a.y)/2:105,hi=k+1<anchors.length?(anchors[k+1].y+a.y)/2:548;
   const cells=columns(body.filter(i=>i.y>=lo&&i.y<hi),bounds);
   if(!/\bDTEAM\b/.test(normSA(cells[1]))&&!/TOUTES DIRECTIONS/.test(normSA(cells[0])))continue;
   const family=codeSA(cells[3]),grid=codeSA(cells[4]),base=rate(a.text.replace(/\s/g,'')),onCall=rate(cells[9].replace(/\s/g,''));
   if(!family||!cells[2]||base===null||base>100||!/^(?:\d+|0?1V15|10V15|50V15)$/.test(family)||grid&&!/^\d+(?:BIS|TER)?$/.test(grid)){warnings.push('Page '+page+' : ligne du référentiel non reconnue.');continue;}
   rules.push({family,grid,label:cells[2],base:base<20&&/SEDENTAIRES/.test(normSA(cells[7]))?0:base,onCall,from,source:file.name,page});
  }
 });
 return {rules,warnings};
}
