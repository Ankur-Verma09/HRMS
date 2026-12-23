'use client';
import {useEffect,useState} from 'react';
import Portal from './portal';
import SessionLoader from './session-loader';
type User={name:string;email:string;role:string;isAdmin:boolean;hasAccess:boolean};
export default function SessionGate(){
 const [user,setUser]=useState<User|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
 const controller=new AbortController();let active=true;
 const timeout=setTimeout(()=>controller.abort(),15000);
 (async()=>{try{
 const r=await fetch('/auth/session',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
 if(!active)return;
 if(r.status===401){window.location.replace('/auth/login');return;}
 if(!r.ok)throw Error('Unable to check your session. Please try again.');
 const data=await r.json() as {authenticated:boolean;user:User};
 if(!data.authenticated||!data.user)throw Error('Unable to verify your session. Please try again.');
 if(active)setUser(data.user);
 }catch{if(active)setError('Unable to load your session. Check your connection and try again.');}finally{clearTimeout(timeout);}})();
 return()=>{active=false;clearTimeout(timeout);controller.abort();};
 },[attempt]);
 if(error)return <main className="session-screen"><img src="/vcs-logo.svg" alt="Verma Consultancy Services" width="264" height="54"/><h1>Unable to connect</h1><p role="alert">{error}</p><button className="primary" onClick={()=>{setError('');setAttempt(n=>n+1);}}>Try again</button></main>;
 if(!user)return <SessionLoader/>;
 if(!user.hasAccess&&!user.isAdmin)return <main className="session-screen"><img src="/vcs-logo.svg" alt="Verma Consultancy Services" width="264" height="54"/><h1>Access pending</h1><p>Signed in as {user.email}. Ask your VCS administrator to enable People Hub access.</p><a className="primary" href="/auth/login?switch=1">Switch account</a></main>;
 return <Portal userName={user.name||user.email||'VCS User'} userRole={user.role}/>;
}
