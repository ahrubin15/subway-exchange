/* Staging only: apply against deployed v1 index.ts source, never auto-deploy. */
const fs=require('node:fs');
function once(s,a,b){if(s.split(a).length!==2)throw Error('Unexpected ingress anchor: '+a.slice(0,80));return s.replace(a,()=>b);}
function patch(s){
 s=once(s,'if(req.method!=="POST")return respond(405,{status:"method_denied"});',`if(req.method!=="POST")return respond(405,{status:"method_denied"});
  if(req.headers.get('sec-gpc')==='1'||req.headers.get('dnt')==='1')return respond(200,{status:'disabled'});`);
 s=once(s,'if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>k!=="events")||!Array.isArray(body.events)||body.events.length<1||body.events.length>20)return respond(400,{status:"invalid_batch"});',`const claim=body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&typeof body.claim_receipt==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.claim_receipt);
    if(!claim&&(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>k!=="events")||!Array.isArray(body.events)||body.events.length<1||body.events.length>20))return respond(400,{status:"invalid_batch"});`);
 s=once(s,'const result=await rpc("ingest_beta_analytics_v1",{p_events:body.events,p_environment:"development",p_auth_user_id:uid});',`if(claim){if(!uid)return respond(401,{status:'invalid_auth'});const status=await rpc('claim_analytics_receipt_v1',{p_proof:body.claim_receipt,p_environment:'development',p_auth_user_id:uid});return respond(200,{status});}
    const result=await rpc("ingest_analytics_with_receipt_v1",{p_events:body.events,p_environment:"development",p_auth_user_id:uid});`);
 return s;
}
module.exports={patch};
if(require.main===module){const f=process.argv[2];if(!f)throw Error('Provide downloaded v1 index.ts');fs.writeFileSync(f+'.analytics-staged',patch(fs.readFileSync(f,'utf8')));}
