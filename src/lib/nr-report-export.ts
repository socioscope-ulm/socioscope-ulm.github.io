import * as XLSX from 'xlsx';
import {NR_POT_LABELS,NR_SPECIAL_POTS,type NRPot} from './csp-nr-report.ts';
import {NR_POTS,type AccountedNRRow} from './nr-allocation.ts';
import {compareNRDisplayRows} from './nr-report-display.ts';

export type NRExportFilter='all'|'specific'|'unchecked'|NRPot;
export const NR_EXPORT_SHEETS:Record<NRPot,string>={
 ordinary:'AI',ega_pro:'Éga pro',posthume:'Posthumes',
 parcours_mandates:'Détachés syndicaux et sociaux',salary_rebalance:'Rééquilibrage salarial',
 cedantes:'Unités cédantes',to_clarify:'À clarifier'
};
const header=[
 'Identifiant','Agent','Agence au moment du mouvement','Agence attributaire','Agence de rattachement',
 'Date d’effet','Motif','GF avant','GF après','NR avant','NR après',
 'NR attribués dans cet onglet','NR collectés (mouvement entier)','Classement manuel',
 'Justification du classement','Proposition automatique','Preuve documentaire','Provenance',
 'Date de CSP','Document','Contrôle','Identifiant du mouvement'
];
const widths=[14,30,30,25,25,15,32,12,12,12,12,28,30,18,55,40,55,18,15,65,28,40];
type Cell=string|number;
const rowValues=(r:AccountedNRRow,allocated:number|null):Cell[]=>[
 r.agentId,r.name,r.agency,r.accountingAgency,r.relatedAgency,
 r.effective,r.motif,r.beforeGF??'',r.afterGF??'',r.beforeNR??'',r.afterNR??'',
 allocated??'',r.nr??'',r.allocationConfirmed?'Oui':'Non',
 r.allocationReason,NR_POTS.filter(p=>r.automaticPotCounts[p]>0).map(p=>r.automaticPotCounts[p]+' '+NR_EXPORT_SHEETS[p]).join(' + '),
 r.potEvidence??'',r.source==='manual'?'Administratif':'CSP',r.meetingDate,
 r.supportingDocument?r.document+' / Pièce associée : '+r.supportingDocument:r.document,
 r.justification,r.id
];

/** Exporter les affectations finales, y compris les classements manuels et les répartitions.
 * Le nombre de NR dans chaque onglet est sa part réelle, jamais le gain complet du mouvement.
 * Les filtres appliqués dans la visualisation restent valables à l'export.
 */
export function buildNRWorkbook(rows:AccountedNRRow[],year:number,filter:NRExportFilter='all'):XLSX.WorkBook{
 const sorted=[...rows].sort(compareNRDisplayRows);
 const pots:readonly NRPot[]=filter==='all'?NR_POTS:filter==='specific'?NR_SPECIAL_POTS:filter==='unchecked'?[]:[filter];
 const wb=XLSX.utils.book_new();
 const sheets:{name:string;label:string;rows:AccountedNRRow[];amount:(r:AccountedNRRow)=>number|null;known:boolean}[]=
  pots.map(p=>({name:NR_EXPORT_SHEETS[p],label:NR_POT_LABELS[p],rows:sorted.filter(r=>r.potCounts[p]>0),amount:r=>r.potCounts[p],known:true}));
 if(filter==='all'||filter==='unchecked'){
  sheets.push({name:'Gains à vérifier',label:'Situations dont le gain est à vérifier',rows:sorted.filter(r=>r.nr===null),amount:()=>null,known:false});
 }
 // Preserve any zero-gain decisions from a complete export without assigning them to a pot.
 if(filter==='all'&&sorted.some(r=>r.nr===0))sheets.push({name:'Sans NR',label:'Situations sans gain de NR',rows:sorted.filter(r=>r.nr===0),amount:()=>0,known:true});
 const included=new Set<string>();
 let total=0;
 const summaryRows:Cell[][]=sheets.map(s=>{
  s.rows.forEach(r=>included.add(r.id));
  const amount=s.rows.reduce((sum,r)=>sum+(s.amount(r)??0),0);
  if(s.known)total+=amount;
  return [s.name,s.label,s.rows.length,s.known?amount:''];
 });
 const selectedLabel=filter==='all'?'Toutes les décisions':filter==='specific'?'Mesures spécifiques':filter==='unchecked'?'Gains à vérifier':NR_POT_LABELS[filter];
 const summary=XLSX.utils.aoa_to_sheet([
  ['Bilan de NR ULM',year],['Contingent exporté',selectedLabel],
  ['Comptage : additionner uniquement les NR attribués dans chaque onglet.'],
  ['Une situation répartie entre plusieurs contingents figure dans chaque onglet concerné, avec sa part de NR.'],
  [],
  ['Onglet','Contingent','Situations','NR attribués'],
  ...summaryRows,
  ['Total de la sélection','Situations distinctes',included.size,total]
 ]);
 summary['!cols']=[{wch:35},{wch:82},{wch:16},{wch:20}];
 XLSX.utils.book_append_sheet(wb,summary,'Synthèse');
 for(const s of sheets){
  const ws=XLSX.utils.aoa_to_sheet([header,...s.rows.map(r=>rowValues(r,s.amount(r)))]);
  ws['!cols']=widths.map(wch=>({wch}));
  if(ws['!ref'])ws['!autofilter']={ref:ws['!ref']};
  XLSX.utils.book_append_sheet(wb,ws,s.name);
 }
 return wb;
}

export function downloadNRWorkbook(rows:AccountedNRRow[],year:number,filter:NRExportFilter='all'){
 const wb=buildNRWorkbook(rows,year,filter);
 XLSX.writeFile(wb,'bilan-nr-ulm-'+year+(filter==='all'?'':'-'+filter)+'.xlsx',{compression:true});
}
