const base='http://127.0.0.1:5173';
const assert=(v,m)=>{if(!v)throw Error(m)};
let r=await fetch(base+'/api/data');assert(r.status===401,'anonymous API blocked');
r=await fetch(base+'/signin-with-chatgpt?return_to=/',{redirect:'manual'});const cookie=r.headers.get('set-cookie')?.split(';')[0];assert(cookie,'local auth cookie');
const get=async()=>{let r=await fetch(base+'/api/data',{headers:{cookie}});assert(r.ok,'load data');return r.json()};
const initial=await get();assert(initial.records.length===0,'fresh DB');
async function save(kind,data,id){const r=await fetch(base+'/api/data',{method:'POST',headers:{cookie,'Content-Type':'application/json',origin:base},body:JSON.stringify({kind,data,id})});return {status:r.status,...await r.json()};}
const p=await save('partners',{name:'QA Partner',status:'Active'});assert(p.id,'partner saved');
const c=await save('candidates',{name:'QA Candidate',status:'Available',email:'qa@example.com',skills:'React'});assert(c.id,'candidate saved');
const ids=[];for(const name of ['QA Engineer','QA Lead']){const j=await save('jds',{name,status:'Open',partnerId:p.id,description:'Pasted multiline JD\nSkills: React & TypeScript'});assert(j.id,'JD saved');ids.push(j.id);}
const a=await save('applications',{candidateId:c.id,jdId:ids[0],status:'Interview'});assert(a.id,'application saved');
assert((await save('applications',{candidateId:c.id,jdId:ids[1],status:'Submitted'})).id,'second JD link saved');
assert((await save('applications',{candidateId:c.id,jdId:ids[0],status:'Submitted'})).status===409,'duplicate link rejected');
assert((await save('applications',{candidateId:c.id,jdId:'missing',status:'Submitted'})).status===400,'invalid reference rejected');
assert((await save('candidates',{name:'bad email',email:'invalid',status:'Available'})).status===400,'invalid email rejected');
assert((await save('applications',{candidateId:c.id,jdId:ids[0],status:'Joined',notes:'Updated'},a.id)).status===200,'stage updated');
const end=await get();assert(end.records.length===4&&end.applications.length===2,'persisted records');assert(end.applications.find(x=>x.id===a.id).status==='Joined','stage persisted');
r=await fetch(base,{headers:{cookie}});assert(r.ok&&(await r.text()).includes('VCS PEOPLE HUB'),'page rendered');
console.log('PASS: authentication, CRUD, pasted JD, multi-JD linking, uniqueness, validation, status updates, persistence and page rendering');
