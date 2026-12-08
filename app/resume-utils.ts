export const MAX_RESUME_BYTES=10*1024*1024;
export const RESUME_TYPES:Record<string,string>={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
export function validateResume(filename:string,bytes:Uint8Array){
 const ext=filename.split('.').pop()?.toLowerCase()||'';
 if(!RESUME_TYPES[ext])throw Error('Choose a PDF, DOC or DOCX resume.');
 if(!bytes.length)throw Error('The resume file is empty.');
 if(bytes.length>MAX_RESUME_BYTES)throw Error('Resume must be 10 MB or smaller.');
 const start=Array.from(bytes.slice(0,8));
 const valid=ext==='pdf'?new TextDecoder().decode(bytes.slice(0,5))==='%PDF-':ext==='doc'?start.join(',')==='208,207,17,224,161,177,26,225':start.slice(0,4).join(',')==='80,75,3,4';
 if(!valid)throw Error('File contents do not match the selected PDF or Word format.');
 return RESUME_TYPES[ext];
}
export async function sha256(bytes:ArrayBuffer){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');}
export async function compressResume(original:ArrayBuffer){
 const compressed=await new Response(new Blob([original]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
 // Verify the complete round trip before accepting compressed storage.
 const restored=await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 const hash=await sha256(original);
 if(await sha256(restored)!==hash)throw Error('Resume integrity verification failed. Please retry.');
 return {bytes:compressed.byteLength<original.byteLength?compressed:original,encoding:compressed.byteLength<original.byteLength?'gzip':'identity',hash};
}
