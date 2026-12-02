// Development-only analytics ingress. No gameplay dependencies.
const MAX=32768;
const allowed=new Set(["http://localhost:3000","http://localhost:5173","http://localhost:8000","http://127.0.0.1:3000","http://127.0.0.1:5173","http://127.0.0.1:8000"]);
const url=Deno.env.get("SUPABASE_URL")||"";
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const anon=Deno.env.get("SUPABASE_ANON_KEY")||"";
async function rpc(name:string,body:unknown) {
  const r=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(4000)});
  if(!r.ok) throw Error("backend");
  return await r.json();
}
Deno.serve(async(req)=>{
  const origin=req.headers.get("origin")||"";
  const headers:Record<string,string>={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
  const respond=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
  if(!allowed.has(origin)) return respond(403,{status:"origin_denied"});
  headers["Access-Control-Allow-Origin"]=origin;
  headers["Access-Control-Allow-Methods"]="POST, OPTIONS";
  headers["Access-Control-Allow-Headers"]="authorization, apikey, content-type";
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return respond(405,{status:"method_denied"});
  if(req.headers.get('sec-gpc')==='1'||req.headers.get('dnt')==='1')return respond(200,{status:'disabled'});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return respond(415,{status:"content_type"});
  const length=Number(req.headers.get("content-length")||0);
  if(length>MAX)return respond(413,{status:"too_large"});
  if(!req.body)return respond(400,{status:"invalid_batch"});
  try{
    const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){void reader.cancel();return respond(413,{status:"too_large"});}chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    let body;try{body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{return respond(400,{status:"invalid_batch"});}
    const claim=body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&typeof body.claim_receipt==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.claim_receipt);
    if(!claim&&(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>k!=="events")||!Array.isArray(body.events)||body.events.length<1||body.events.length>20))return respond(400,{status:"invalid_batch"});
    if(!url||!key||!anon)return respond(503,{status:"unavailable"});
    const gate=await rpc("reserve_beta_analytics_request_v1",{});
    if(gate==="disabled")return respond(200,{status:"disabled"});
    if(gate==="limited"){headers["Retry-After"]="60";return respond(429,{status:"limited"});}
    if(gate!=="ok")return respond(503,{status:"unavailable"});
    let uid:null|string=null;
    const auth=req.headers.get("authorization");
    if(auth){
      if(!/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(auth))return respond(401,{status:"invalid_auth"});
      const user=await fetch(url+"/auth/v1/user",{headers:{apikey:anon,Authorization:auth},signal:AbortSignal.timeout(4000)});
      if(!user.ok)return respond(user.status>=500?503:401,{status:"invalid_auth"});
      const u=await user.json();
      if(typeof u.id!=="string")return respond(401,{status:"invalid_auth"});
      uid=u.id;
    }
    if(claim){if(!uid)return respond(401,{status:'invalid_auth'});const status=await rpc('claim_analytics_receipt_v1',{p_proof:body.claim_receipt,p_environment:'development',p_auth_user_id:uid});return respond(200,{status});}
    const result=await rpc("ingest_analytics_with_receipt_v1",{p_events:body.events,p_environment:"development",p_auth_user_id:uid});
    return respond(200,result);
  }catch{return respond(503,{status:"unavailable"});}
});
