import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {compressResume,MAX_RESUME_BYTES,validateResume,sha256} from '../../resume-utils';
export const dynamic='force-dynamic';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function candidate(id:string){return env.DB!.prepare("SELECT id FROM records WHERE id=? AND kind='candidates'").bind(id).first();}
export async function POST(req:Request){
 if(!await getChatGPTUser())return json({error:'Please sign in to upload a resume.'},401);
 if(req.headers.get('origin')!==new URL(req.url).origin)return json({error:'Invalid request origin.'},403);
 if(!env.BUCKET)return json({error:'Resume storage is not available. Please retry later.'},503);
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!await candidate(id))return json({error:'Save the candidate before attaching a resume.'},404);
 let filename:string;
 try{filename=decodeURIComponent(req.headers.get('X-Resume-Filename')||'').replace(/[\x00-\x1f\x7f/\\]/g,'_').trim();}catch{return json({error:'Invalid filename.'},400);}
 if(!filename||filename.length>180)return json({error:'Use a filename of 1–180 characters.'},400);
 const length=Number(req.headers.get('content-length')||0);
 if(length>MAX_RESUME_BYTES)return json({error:'Resume must be 10 MB or smaller.'},413);
 if(!req.body)return json({error:'Choose a resume file.'},400);
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RESUME_BYTES){await reader.cancel();return json({error:'Resume must be 10 MB or smaller.'},413);}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 const mime=validateResume(filename,bytes),packed=await compressResume(bytes.buffer);
 const old=await env.DB!.prepare('SELECT object_key FROM resumes WHERE candidate_id=?').bind(id).first<{object_key:string}>();
 const key='resumes/'+id+'/'+crypto.randomUUID();
 await env.BUCKET.put(key,packed.bytes,{httpMetadata:{contentType:'application/octet-stream'},customMetadata:{sha256:packed.hash}});
 const now=new Date().toISOString();
 try{await env.DB!.prepare('INSERT INTO resumes (candidate_id,object_key,filename,mime,original_size,stored_size,encoding,sha256,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(candidate_id) DO UPDATE SET object_key=excluded.object_key,filename=excluded.filename,mime=excluded.mime,original_size=excluded.original_size,stored_size=excluded.stored_size,encoding=excluded.encoding,sha256=excluded.sha256,updated_at=excluded.updated_at').bind(id,key,filename,mime,size,packed.bytes.byteLength,packed.encoding,packed.hash,now).run();}
 catch(e){await env.BUCKET.delete(key).catch(()=>{});throw e;}
 if(old)await env.BUCKET.delete(old.object_key).catch(()=>{});
 return json({filename,originalSize:size,storedSize:packed.bytes.byteLength,updatedAt:now});
 }catch(e:any){return json({error:e.message||'Could not upload resume. Please retry.'},400);}
}
export async function GET(req:Request){
 if(!await getChatGPTUser())return json({error:'Please sign in to download a resume.'},401);
 if(!env.BUCKET)return json({error:'Resume storage is not available.'},503);
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!await candidate(id))return json({error:'Candidate not found.'},404);
 const meta=await env.DB!.prepare('SELECT * FROM resumes WHERE candidate_id=?').bind(id).first<any>();
 if(!meta)return json({error:'No resume attached to this candidate.'},404);
 const object=await env.BUCKET.get(meta.object_key);
 if(!object)return json({error:'Resume file is unavailable. Please re-upload it.'},404);
 const stored=await object.arrayBuffer();
 const original=meta.encoding==='gzip'?await new Response(new Blob([stored]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():stored;
 if(original.byteLength!==meta.original_size||await sha256(original)!==meta.sha256)return json({error:'Resume integrity check failed. Please re-upload the original.'},500);
 const fallback=meta.filename.replace(/[^a-zA-Z0-9._ -]/g,'_');
 return new Response(original,{headers:{'Content-Type':meta.mime,'Content-Length':String(original.byteLength),'Content-Disposition':`attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(meta.filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
