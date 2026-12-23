import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
const sqlite=new DatabaseSync(':memory:');
for(const name of ['0000_handy_random.sql','0001_cooing_chronomancer.sql','0002_amused_purple_man.sql'])sqlite.exec(await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8'));
const db={prepare(sql){return {values:[],bind(...v){this.values=v;return this;},async first(){return sqlite.prepare(sql).get(...this.values)||null;},async all(){return {results:sqlite.prepare(sql).all(...this.values)};},async run(){return sqlite.prepare(sql).run(...this.values);}}},async batch(statements){sqlite.exec('BEGIN');try{for(const s of statements)await s.run();sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
const env={DB:db,APP_ORIGIN:'https://people.vcs.org.in',VCS_ORIGIN:'https://vcs.org.in'};
const context=vm.createContext({console,crypto,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,Date,Uint8Array,ArrayBuffer,btoa,atob,AbortSignal,fetch});
const cache=new Map();
async function load(path){path=resolve(path);if(cache.has(path))return cache.get(path);const code=ts.transpileModule(await readFile(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;const m=new vm.SourceTextModule(code,{context,identifier:path});cache.set(path,m);await m.link(async(spec,ref)=>{if(spec==='cloudflare:workers'){const m=new vm.SyntheticModule(['env'],function(){this.setExport('env',env);},{context});return m;}if(spec==='next/headers')return new vm.SyntheticModule(['cookies'],function(){this.setExport('cookies',async()=>({get(){return null}}));},{context});if(spec==='next/navigation')return new vm.SyntheticModule(['redirect'],function(){this.setExport('redirect',url=>{throw Error('Redirect '+url)});},{context});return load(resolve(ref.identifier,'..',spec+'.ts'));});return m;}
const helper=await load('app/vcs-auth.ts');await helper.evaluate();
const login=await load('app/auth/login/route.ts');await login.evaluate();
const session=await load('app/auth/session/route.ts');await session.evaluate();
const logout=await load('app/auth/logout/route.ts');await logout.evaluate();
const callback=await load('app/auth/callback/route.ts');await callback.evaluate();
const token='qa-session',csrf='qa-csrf';
const now=Date.now();sqlite.prepare('INSERT INTO auth_sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(await helper.namespace.sha256Hex(token),'qa-user','qa@example.test','QA User','client',1,null,await helper.namespace.sha256Hex(csrf),now+60000,now+3600000,new Date().toISOString(),now);
const cookie='__Host-vcs_people_session='+token+'; __Host-vcs_people_csrf='+csrf;
let r=await login.namespace.GET(new Request(env.APP_ORIGIN+'/auth/login',{headers:{cookie}}));assert.equal(r.status,302);assert.equal(r.headers.get('location'),env.APP_ORIGIN+'/');assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM login_transactions').get().n,0);
r=await session.namespace.GET(new Request(env.APP_ORIGIN+'/auth/session',{headers:{cookie}}));assert.equal(r.status,200);assert.equal((await r.json()).user.name,'QA User');
r=await login.namespace.GET(new Request(env.APP_ORIGIN+'/auth/login?return_to=%2F',{headers:{}}));assert.equal(new URL(r.headers.get('location')).pathname,'/api/auth/oidc/authorize');assert.equal(new URL(r.headers.get('location')).searchParams.get('code_challenge_method'),'S256');
r=await logout.namespace.POST(new Request(env.APP_ORIGIN+'/auth/logout',{method:'POST',headers:{cookie,origin:env.APP_ORIGIN}}));assert.equal(r.status,403);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM auth_sessions').get().n,1);
r=await logout.namespace.POST(new Request(env.APP_ORIGIN+'/auth/logout',{method:'POST',headers:{cookie,origin:env.APP_ORIGIN,'x-csrf-token':csrf}}));assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/Max-Age=0/);assert.equal(new URL((await r.json()).logoutUrl).pathname,'/api/auth/oidc/logout');
r=await session.namespace.GET(new Request(env.APP_ORIGIN+'/auth/session',{headers:{cookie}}));assert.equal(r.status,401);
if(process.argv[2]){
const vcs=await import(pathToFileURL(resolve(process.argv[2],'functions/api/auth/[[route]].js')));
sqlite.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,name TEXT,role TEXT,is_active INTEGER); CREATE TABLE sessions(token TEXT,user_id TEXT,expires_at REAL,absolute_expires_at REAL,last_seen_at REAL,mfa_verified_at REAL); CREATE TABLE web_tokens(token_hash TEXT,parent_token TEXT,client_id TEXT,expires_at REAL); CREATE TABLE web_clients(id TEXT PRIMARY KEY,redirect_uri TEXT,enabled INTEGER); CREATE TABLE prep_sso_code(code_hash TEXT,client_id TEXT,redirect_uri TEXT,challenge TEXT,state TEXT,parent_token TEXT,expires_at INTEGER,nonce TEXT); INSERT INTO users VALUES('qa-user','qa@example.test','QA User','client',1); INSERT INTO web_clients VALUES('vcs-people','https://people.vcs.org.in/auth/callback',1);`);
sqlite.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?)').run('qa-vcs','qa-user',now/1000+3600,now/1000+3600,now/1000,null);
const url=new URL('https://vcs.org.in/api/auth/oidc/authorize');url.search=new URLSearchParams({client_id:'vcs-people',redirect_uri:env.APP_ORIGIN+'/auth/callback',response_type:'code',state:'a'.repeat(43),nonce:'b'.repeat(24),code_challenge:'c'.repeat(43),code_challenge_method:'S256'}).toString();
r=await vcs.onRequest({request:new Request(url,{headers:{cookie:'vcs_token=qa-vcs'}}),env:{my_app_db:db}});assert.equal(r.status,302);assert.equal(new URL(r.headers.get('location')).origin,env.APP_ORIGIN);assert(new URL(r.headers.get('location')).searchParams.get('code'));assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM prep_sso_code').get().n,1);
r=await vcs.onRequest({request:new Request(url),env:{my_app_db:db}});assert.equal(r.status,302);assert.equal(new URL(r.headers.get('location')).pathname,'/login.html');assert.equal(new URL(r.headers.get('location')).search,url.search);
url.searchParams.set('redirect_uri','https://attacker.test/');r=await vcs.onRequest({request:new Request(url,{headers:{cookie:'vcs_token=qa-vcs'}}),env:{my_app_db:db}});assert.equal(r.status,302);assert.equal(new URL(r.headers.get('location')).origin,'https://vcs.org.in');assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM prep_sso_code').get().n,1);
}
// Full People Hub callback with real RSA verification and a mocked identity provider.
const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk=await crypto.subtle.exportKey('jwk',keys.publicKey);jwk.kid='qa-signing-key';
const base64url=v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url');
async function jwt(claims,kid='qa-signing-key'){const content=base64url({alg:'RS256',kid})+'.'+base64url(claims);const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(content));return content+'.'+Buffer.from(sig).toString('base64url');}
r=await login.namespace.GET(new Request(env.APP_ORIGIN+'/auth/login'));const target=new URL(r.headers.get('location'));const state=target.searchParams.get('state');const stateCookie=r.headers.getSetCookie().find(x=>x.startsWith('__Host-vcs_people_login_state_')).split(';')[0];
const nonce=target.searchParams.get('nonce');const claims={iss:env.VCS_ORIGIN,aud:'vcs-people',sub:'qa-sso-user',email:'qa-sso@example.test',name:'QA SSO',role:'client',nonce,exp:Math.floor(Date.now()/1000)+300};
const signed=await jwt(claims);
context.fetch=async(url,options)=>{
 if(url.endsWith('/oidc/token')){const data=new URLSearchParams(options.body);assert.equal(await helper.namespace.sha256Base64Url(data.get('code_verifier')),target.searchParams.get('code_challenge'));return Response.json({access_token:'qa-provider',id_token:signed});}
 if(url.endsWith('/jwks.json'))return Response.json({keys:[jwk]});
 if(url.endsWith('/access/check'))return Response.json({enabled:true,role:'client'});
 throw Error('Unexpected provider request');
};
r=await callback.namespace.GET(new Request(env.APP_ORIGIN+'/auth/callback?code=qa-code&state='+state,{headers:{cookie:stateCookie}}));assert.equal(r.status,302);assert.equal(r.headers.get('location'),env.APP_ORIGIN+'/');
const sessionCookie=r.headers.getSetCookie().find(x=>x.startsWith('__Host-vcs_people_session=')).split(';')[0];assert.match(r.headers.get('set-cookie'),/HttpOnly/);
r=await session.namespace.GET(new Request(env.APP_ORIGIN+'/auth/session',{headers:{cookie:sessionCookie}}));assert.equal(r.status,200);assert.equal((await r.json()).user.name,'QA SSO');
r=await login.namespace.GET(new Request(env.APP_ORIGIN+'/auth/login?switch=1',{headers:{cookie:sessionCookie}}));assert.equal(new URL(r.headers.get('location')).pathname,'/login.html');assert.equal(new URL(r.headers.get('location')).searchParams.get('prompt'),'login');
await assert.rejects(helper.namespace.verifyIdToken(await jwt({...claims,nonce:'wrong-nonce'}),nonce),/nonce mismatch/);
await assert.rejects(helper.namespace.verifyIdToken(await jwt({...claims,aud:'other-app'}),nonce),/audience mismatch/);
await assert.rejects(helper.namespace.verifyIdToken(await jwt(claims,'unknown-key'),nonce),/signing key not found/);
r=await callback.namespace.GET(new Request(env.APP_ORIGIN+'/auth/callback?code=qa-code&state='+state,{headers:{cookie:stateCookie}}));assert.equal(new URL(r.headers.get('location')).searchParams.get('auth_error'),'transaction_expired');
sqlite.close();console.log('PASS: existing-session fast path, session status, PKCE handoff, CSRF-protected logout, session invalidation, VCS direct SSO, untrusted redirect rejection, full signed callback, PKCE, nonce/audience/key checks, forced account switch and replay protection.');
