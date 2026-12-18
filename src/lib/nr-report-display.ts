/** Sort the visible NR decisions as a whole before pagination or CSV export. */
const frenchNames=new Intl.Collator('fr',{sensitivity:'base',ignorePunctuation:true});
type NRDisplayRow={name:string;agentId:string;effective:string;meetingDate:string;id:string};
export function compareNRDisplayRows(a:NRDisplayRow,b:NRDisplayRow):number{
 return frenchNames.compare(a.name.trim(),b.name.trim())||
  a.agentId.localeCompare(b.agentId,'fr')||
  a.effective.localeCompare(b.effective)||
  a.meetingDate.localeCompare(b.meetingDate)||a.id.localeCompare(b.id);
}
