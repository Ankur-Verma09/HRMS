import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
import { kinds, recordSchema, applicationSchema } from '../../model';
export const dynamic = 'force-dynamic';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(){
 if(!await getChatGPTUser()) return json({error:'Please sign in to continue.'},401);
 const [r,a,files]=await Promise.all([env.DB!.prepare('SELECT * FROM records ORDER BY created_at DESC').all(),env.DB!.prepare('SELECT * FROM applications ORDER BY created_at DESC').all(),env.DB!.prepare('SELECT candidate_id,filename,original_size,stored_size,updated_at FROM resumes').all()]);
 const resumes=new Map(files.results.map((f:any)=>[f.candidate_id,{filename:f.filename,originalSize:f.original_size,storedSize:f.stored_size,updatedAt:f.updated_at}]));
 return json({records:r.results.map((r:any)=>({...JSON.parse(r.data),id:r.id,kind:r.kind,createdAt:r.created_at,updatedAt:r.updated_at,resume:resumes.get(r.id)||null})),applications:a.results.map((r:any)=>({...JSON.parse(r.data),id:r.id,candidateId:r.candidate_id,jdId:r.jd_id,createdAt:r.created_at,updatedAt:r.updated_at}))});
}
export async function POST(req:Request){
 if(!await getChatGPTUser()) return json({error:'Please sign in to continue.'},401);
 const origin=req.headers.get('origin');
 if(origin && origin!==new URL(req.url).origin)return json({error:'Invalid request origin'},403);
 try{
 const body=await req.json() as any;
 const now=new Date().toISOString();
 if(body.kind==='applications'){
 const d=applicationSchema.parse(body.data);
 const [c,j]=await Promise.all([env.DB!.prepare('SELECT kind FROM records WHERE id=?').bind(d.candidateId).first<any>(),env.DB!.prepare('SELECT kind FROM records WHERE id=?').bind(d.jdId).first<any>()]);
 if(c?.kind!=='candidates'||j?.kind!=='jds')return json({error:'Choose an existing candidate and JD.'},400);
 const id=body.id||'APP-'+crypto.randomUUID().toUpperCase();
 if(body.id){const old=await env.DB!.prepare('SELECT id FROM applications WHERE id=? AND candidate_id=? AND jd_id=?').bind(id,d.candidateId,d.jdId).first();if(!old)return json({error:'Application not found.'},404);
 await env.DB!.prepare('UPDATE applications SET data=?,updated_at=? WHERE id=?').bind(JSON.stringify(d),now,id).run();}
 else {const result=await env.DB!.prepare('INSERT INTO applications (id,candidate_id,jd_id,data,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(candidate_id,jd_id) DO NOTHING').bind(id,d.candidateId,d.jdId,JSON.stringify(d),now,now).run();if(!result.meta.changes)return json({error:'This candidate is already linked to this JD. Edit the existing application.'},409);}
 return json({id});
 }
 if(!kinds.includes(body.kind))return json({error:'Invalid record type.'},400);
 const d=recordSchema.parse(body.data);
 const validStatuses:Record<string,string[]>={employees:['Active','On leave','Exited'],candidates:['Available','Placed','Unavailable'],jds:['Open','On hold','Closed'],partners:['Active','Inactive']};
 if(!validStatuses[body.kind].includes(d.status))return json({error:'Choose a valid status.'},400);
 if(body.kind==='jds'){
 if(!d.partnerId||!d.description.trim())return json({error:'Partner and job description are required.'},400);
 const p=await env.DB!.prepare('SELECT kind FROM records WHERE id=?').bind(d.partnerId).first<any>();if(p?.kind!=='partners')return json({error:'Partner not found.'},400);
 }
 const prefix:Record<string,string>={employees:'EMP',candidates:'CAN',jds:'JD',partners:'PTR'};
 const id=body.id||prefix[body.kind]+'-'+crypto.randomUUID().toUpperCase();
 if(body.id){const exists=await env.DB!.prepare('SELECT id FROM records WHERE id=? AND kind=?').bind(id,body.kind).first();if(!exists)return json({error:'Record not found.'},404);await env.DB!.prepare('UPDATE records SET data=?,updated_at=? WHERE id=?').bind(JSON.stringify(d),now,id).run();}
 else await env.DB!.prepare('INSERT INTO records (id,kind,data,created_at,updated_at) VALUES (?,?,?,?,?)').bind(id,body.kind,JSON.stringify(d),now,now).run();
 return json({id});
 }catch(e:any){return json({error:e.issues?.[0]?.message||'Could not save. Please check your details and try again.'},400);}
}
