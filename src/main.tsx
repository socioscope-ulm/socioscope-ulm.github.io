import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';import {Eye,EyeOff} from 'lucide-react';
import Dashboard from './app/dashboard';import {GuideDownload} from './app/guide';import {auth,apiFetch,login,logout,session,importAuthCallback,SUPABASE_URL,diagnoseConnection} from './session';import './app/globals.css';import './auth.css';
function PasswordInput(props:React.InputHTMLAttributes<HTMLInputElement>){const [visible,setVisible]=useState(false);return <span className="password-field"><input {...props} type={visible?'text':'password'}/><button type="button" className="password-toggle" aria-label={visible?'Masquer le mot de passe':'Afficher le mot de passe'} aria-pressed={visible} title={visible?'Masquer le mot de passe':'Afficher le mot de passe'} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}</button></span>;}
function App(){const [user,setUser]=useState<any>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[mode,setMode]=useState('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[remember,setRemember]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[members,setMembers]=useState<any[]|null>(null),[newEmail,setNewEmail]=useState(''),[accountLink,setAccountLink]=useState('');
 const [roleCapability,setRoleCapability]=useState<boolean|null>(null),[roleDrafts,setRoleDrafts]=useState<Record<string,'viewer'|'admin'>>({}),[memberNotice,setMemberNotice]=useState('');
 const [checkingConnection,setCheckingConnection]=useState(false),[connectionCheck,setConnectionCheck]=useState('');
 const testConnection=async()=>{
  setCheckingConnection(true);setConnectionCheck('');
  try{
   const result=await diagnoseConnection();
   const format=(status:number)=>status===0?'INJOIGNABLE':status<500?'accessible (HTTP '+status+')':'erreur HTTP '+status;
   setConnectionCheck('Identification Supabase : '+format(result.auth)+' · API Socioscope : '+format(result.api)+'. '+(
    result.auth===0||result.api===0?'Un accès réseau est bloqué sur cet appareil (navigateur, extension, pare-feu ou proxy).':result.auth>=500||result.api>=500?'Le serveur répond avec une erreur temporaire.':'Les deux serveurs répondent ; réessayez la connexion.'
   ));
  }catch{setConnectionCheck('Test réseau impossible depuis ce navigateur.');}
  finally{setCheckingConnection(false);}
 };
 const verify=async()=>{const r=await apiFetch('/api/session');const b=await r.json();if(!r.ok)throw Error(b.error);setUser(b);};
 useEffect(()=>{importAuthCallback().then(async recovery=>{if(recovery){setMode('set-password');return;}if(session)await verify();}).catch(e=>setError(e.message)).finally(()=>setLoading(false));const expire=()=>{setUser(null);setMode('login');setError('Session expirée. Veuillez vous reconnecter.');};window.addEventListener('socioscope-expired',expire);return()=>window.removeEventListener('socioscope-expired',expire);},[]);
 useEffect(()=>{
  const suspended=()=>setUser((old:any)=>old&&old.role!=='admin'?{...old,consultationSuspended:true}:old);
  window.addEventListener('socioscope-suspended',suspended);
  return()=>window.removeEventListener('socioscope-suspended',suspended);
 },[]);
 useEffect(()=>{
  if(!user)return;
  const refresh=()=>{void verify().catch(()=>{});};
  const timer=window.setInterval(refresh,60_000);window.addEventListener('focus',refresh);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};
 },[user?.role,user?.email]);
 useEffect(()=>{if(user?.role!=='admin'){setMembers(null);setAccountLink('');setRoleDrafts({});setRoleCapability(null);setMemberNotice('');}},[user?.role]);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError('');setNotice('');try{
 if(mode==='login'){await login(email.trim(),password,remember);await verify();setPassword('');}
 else if(mode==='signup'){if(password!==confirm)throw Error('Les deux mots de passe doivent être identiques.');await auth('signup?redirect_to='+encodeURIComponent(location.origin+import.meta.env.BASE_URL),{email:email.trim(),password});setNotice('Si votre adresse est autorisée, confirmez votre compte avec le lien reçu par mail, puis connectez-vous.');setMode('login');setPassword('');setConfirm('');}
 else if(mode==='reset'){await auth('recover?redirect_to='+encodeURIComponent(location.origin+import.meta.env.BASE_URL),{email:email.trim()});setNotice('Si le compte existe, un lien de réinitialisation a été envoyé.');}
 else if(mode==='set-password'){if(password!==confirm)throw Error('Les deux mots de passe doivent être identiques.');await auth('user',{password},'PUT',session?.access_token);setPassword('');setConfirm('');setMode('login');await verify();}
 }catch(err){setError((err as Error).message);}finally{setBusy(false);}};
 const makeLink=async(email:string,type:string)=>{setBusy(true);setError('');try{const r=await apiFetch('/api/members/link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,type})});let b=await r.json();if(!r.ok&&type==='invite'&&r.status===400){const retry=await apiFetch('/api/members/link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,type:'recovery'})});b=await retry.json();if(!retry.ok)throw Error(b.error||'Impossible de créer un lien de récupération.');}else if(!r.ok)throw Error(b.error||'Impossible de créer ce lien.');setAccountLink(b.link);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const loadMembers=async()=>{const r=await apiFetch('/api/members');const b=await r.json();if(!r.ok)throw Error(b.error);setMembers(b.members);setRoleCapability(typeof b.canManageRoles==='boolean'?b.canManageRoles:null);setRoleDrafts({});};
 const saveRole=async(member:{email:string;role:'viewer'|'admin';enabled:boolean})=>{
  const role=roleDrafts[member.email];
  if(roleCapability!==true||!role||role===member.role||member.email===user?.email)return;
  if(role==='admin'&&!member.enabled)return;
  const message=role==='admin'?'Attribuer le rôle Administrateur à '+member.email+' ? Cette personne pourra importer, modifier et valider les données du Socioscope.':'Ramener '+member.email+' en consultation seule ? Les droits d’administration seront retirés.';
  if(!window.confirm(message))return;
  setBusy(true);setError('');setMemberNotice('');setAccountLink('');
  try{
   const r=await apiFetch('/api/members',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:member.email,role,expectedRole:member.role})});
   const b=await r.json();
   if(!r.ok||!b.ok){if(r.status===409)await loadMembers();throw Error(b.error||'Modification du rôle indisponible.');}
   await loadMembers();
   setMemberNotice('Rôle mis à jour : '+(role==='admin'?'Administrateur':'Consultation seule')+'. Les identifiants restent inchangés.');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const saveMember=async(e:string,enabled:boolean)=>{setBusy(true);setError('');try{const r=await apiFetch('/api/members',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e,enabled})});const b=await r.json();if(!r.ok)throw Error(b.error);await loadMembers();setNewEmail('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 if(loading)return <div className="login-screen"><section className="login-card"><h1>Socioscope ULM</h1><p>Vérification de la connexion…</p></section></div>;
 if(user&&mode!=='set-password')return <><div className="account-bar"><div><GuideDownload/>{user.role==='admin'&&<button onClick={()=>loadMembers().catch(e=>setError(e.message))}>Gérer les accès</button>}<button onClick={()=>{setUser(null);setMode('set-password');}}>Changer mon mot de passe</button><button onClick={logout}>Déconnexion</button></div></div>{error&&<div className="notice" role="alert">{error}</div>}{user.role==='admin'&&members&&<div className="members-backdrop"><section className="login-card members-card"><button className="text-btn" onClick={()=>{setMembers(null);setAccountLink('');setMemberNotice('');setRoleDrafts({});}}>Fermer</button><h2>Personnes autorisées</h2><p>Les nouveaux accès sont en consultation seule. Chaque personne doit utiliser sa propre adresse et son mot de passe.</p>
 {roleCapability===true?<p style={{marginTop:10}}>Tu peux modifier le rôle des comptes existants. Ton compte administrateur principal reste protégé.</p>:roleCapability===false?<p style={{marginTop:10}}>L’attribution des rôles et les liens personnels sont réservés à l’administrateur principal. Les utilisateurs peuvent créer ou récupérer leur compte eux-mêmes.</p>:<p style={{marginTop:10}}>La modification des rôles sera disponible après la mise à jour de l’API du Socioscope.</p>}<form onSubmit={e=>{e.preventDefault();saveMember(newEmail,true);}}><label>Adresse mail<input type="email" required value={newEmail} onChange={e=>setNewEmail(e.target.value)}/></label><button className="btn primary" disabled={busy}>Autoriser cette adresse</button></form>{memberNotice&&<p className="notice" role="status">{memberNotice}</p>}
 {members.map(m=>{
  const isOwnAccount=m.email===user.email;
  const draft=roleDrafts[m.email]??m.role;
  const mayEdit=roleCapability===true&&!isOwnAccount;
  // With the updated API, recovery links are only generated by the primary
  // administrator. Keep the existing behaviour on the old API during rollout.
  const mayLink=m.enabled&&!isOwnAccount&&(roleCapability===true||roleCapability===null);
  return <div className="member-row" key={m.email}>
   <div className="member-identity"><span>{m.email}</span><small>{isOwnAccount&&roleCapability===true?'Administrateur principal · protégé':(m.role==='admin'?'Administrateur':'Consultation seule')+(m.enabled?'':' · Accès désactivé')}</small></div>
   <div className="member-actions">
    {mayEdit&&<div className="member-role-editor">
     <label>Rôle<select aria-label={'Rôle de '+m.email} value={draft} disabled={busy} onChange={e=>setRoleDrafts(previous=>({...previous,[m.email]:e.target.value as 'viewer'|'admin'}))}>
      <option value="viewer">Consultation</option><option value="admin" disabled={!m.enabled&&m.role!=='admin'}>Administrateur</option>
     </select></label>
     <button type="button" className="btn" disabled={busy||draft===m.role||(draft==='admin'&&!m.enabled)} onClick={()=>void saveRole(m)}>Enregistrer le rôle</button>
    </div>}
    {mayLink&&<><button className="text-btn" disabled={busy} onClick={()=>makeLink(m.email,'invite')}>Lien d’activation</button><button className="text-btn" disabled={busy} onClick={()=>makeLink(m.email,'recovery')}>Réinitialiser</button></>}
    {m.role!=='admin'&&<button className="btn" disabled={busy} onClick={()=>saveMember(m.email,!m.enabled)}>{m.enabled?'Désactiver':'Réactiver'}</button>}
   </div>
  </div>;
 })}{accountLink&&<label>Lien personnel à transmettre à la personne concernée<input readOnly value={accountLink}/><small>Ce lien permet de choisir son mot de passe. Ne le diffusez pas à d’autres personnes.</small><button className="btn" onClick={()=>navigator.clipboard.writeText(accountLink)}>Copier le lien</button></label>}{error&&<p role="alert">{error}</p>}</section></div>}{user.role!=='admin'&&user.consultationSuspended?<div className="login-screen"><section className="login-card" role="status"><h1>Consultations temporairement suspendues</h1><p>L’administrateur a suspendu les consultations pour préserver le quota de consommation. Votre compte et vos données sont conservés.</p><button className="btn" onClick={()=>verify().catch(e=>setError(e.message))}>Vérifier la réouverture</button></section></div>:<Dashboard key={user.role} isAdmin={user.role==='admin'} serverVersion={user.serverVersion}/>}</>;
 return <div className="login-screen"><section className="login-card"><div className="eyebrow">OBSERVATOIRE SOCIAL · CGT ULM</div><h1>Socioscope ULM</h1><p className="notice" role="status"><strong>Information accès EDF :</strong> les connexions depuis les PC professionnels EDF sont actuellement indisponibles. Vous pouvez continuer à utiliser l’application depuis un PC personnel ou un téléphone professionnel ou personnel disposant d’un accès réseau fonctionnel.</p><p>{mode==='set-password'?'Choisissez votre mot de passe personnel.':mode==='signup'?'Créez votre mot de passe avec l’adresse autorisée par l’administrateur.':mode==='reset'?'Recevez un lien pour choisir un nouveau mot de passe.':'Connectez-vous avec votre adresse mail et votre mot de passe.'}</p><form onSubmit={submit}>{mode!=='set-password'&&<label>Adresse mail<input name="email" type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>}{mode!=='reset'&&<label>Mot de passe<PasswordInput name="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='login'?undefined:12} required value={password} onChange={e=>setPassword(e.target.value)}/></label>}{['signup','set-password'].includes(mode)&&<label>Confirmer le mot de passe<PasswordInput autoComplete="new-password" minLength={12} required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>}{mode==='login'&&<label className="remember"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>Rester connecté sur cet appareil</label>}{error&&<p className="auth-error" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}<button className="btn primary" disabled={busy} type="submit">{busy?'Patientez…':mode==='login'?'Se connecter':mode==='signup'?'Créer mon compte':mode==='reset'?'Recevoir le lien':'Enregistrer mon mot de passe'}</button></form><div className="auth-links">{mode!=='login'&&<button className="text-btn" onClick={()=>{setMode('login');setError('');}}>Retour à la connexion</button>}{mode==='login'&&<><button className="text-btn" onClick={()=>{setMode('reset');setError('');}}>Mot de passe oublié</button><button className="text-btn" onClick={()=>{setMode('signup');setError('');}}>Première connexion</button></>}<button type="button" className="text-btn" disabled={checkingConnection} onClick={()=>void testConnection()}>{checkingConnection?'Test en cours…':'Tester la connexion'}</button></div>{connectionCheck&&<p className="notice" role="status">{connectionCheck}</p>}<p className="auth-foot">Accès réservé aux personnes autorisées.</p></section></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
