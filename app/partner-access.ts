/** A partner may see only candidates submitted to one of its own JDs. */
export async function partnerCanViewCandidate(db:D1Database,partnerId:string|null,candidateId:string){
 if(!partnerId)return false;
 return Boolean(await db.prepare(`SELECT a.id FROM applications a
   JOIN records j ON j.id=a.jd_id AND j.kind='jds'
   JOIN records c ON c.id=a.candidate_id AND c.kind='candidates'
   WHERE a.candidate_id=? AND json_extract(j.data,'$.partnerId')=? LIMIT 1`)
   .bind(candidateId,partnerId).first());
}
