/** Application roles are read from the private membership table, not from user metadata. */
export type MemberRole='viewer'|'admin';
type Actor={email:string;role:string;enabled:boolean};
type Target={email:string;role:string;enabled:boolean};
type RoleChangeBody={email?:unknown;role?:unknown;expectedRole?:unknown};
type RoleDatabase={prepare:(query:string)=>{bind:(...args:any[])=>{first:<T=any>()=>Promise<T|null>}}};
const isRole=(value:unknown):value is MemberRole=>value==='viewer'||value==='admin';
const respond=(body:unknown,status=200)=>Response.json(body,{status});
export function createMemberRolePolicy(primaryEmail:string){
 const canManageRoles=(actor:Actor)=>actor.enabled&&actor.role==='admin'&&actor.email===primaryEmail;
 // Invitation/recovery links can confer control of another identity. Only
 // the primary administrator may generate them; other admins can still
 // authorise viewers, who use the normal personal registration/recovery flow.
 const canGenerateAccountLink=(actor:Actor,target:Target)=>canManageRoles(actor)&&
  target.enabled&&target.email!==primaryEmail&&target.email!==actor.email&&
  (target.role==='viewer'||target.role==='admin');
 async function changeRole(actor:Actor,db:RoleDatabase,body:RoleChangeBody|null):Promise<Response>{
  if(!canManageRoles(actor))return respond({error:'La modification des rôles est réservée à l’administrateur principal.'},403);
  const target=typeof body?.email==='string'?body.email.trim().toLowerCase():'';
  const role=body?.role,expected=body?.expectedRole;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)||target.length>254||!isRole(role)||!isRole(expected))
   return respond({error:'Adresse ou rôle invalide.'},400);
  if(target===primaryEmail||target===actor.email)
   return respond({error:'Le rôle du compte administrateur principal est protégé.'},403);
  if(role===expected)return respond({error:'Choisir un nouveau rôle.'},400);
  // Only an existing member can be promoted. Compare the previous role
  // atomically and never implicitly activate a disabled account.
  const updated=await db.prepare("UPDATE members SET role=? WHERE email=? AND role=? AND (enabled OR ?='viewer') RETURNING email,role,enabled")
   .bind(role,target,expected,role).first<Target>();
  if(!updated){
   const existing=await db.prepare('SELECT email,role,enabled FROM members WHERE email=?').bind(target).first<Target>();
   if(!existing)return respond({error:'Ce compte n’existe pas.'},404);
   if(role==='admin'&&!existing.enabled)return respond({error:'Réactiver ce compte avant de lui attribuer le rôle administrateur.'},409);
   return respond({error:'Le rôle a changé depuis l’affichage. Actualiser la liste avant de réessayer.'},409);
  }
  return respond({ok:true,member:updated});
 }
 return {canManageRoles,canGenerateAccountLink,changeRole};
}
