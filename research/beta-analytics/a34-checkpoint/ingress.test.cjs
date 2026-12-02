/* Run the actual patched TypeScript handler in Node with mocked backend fetches. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const {patch}=require('./patch-ingress.cjs');
const read=n=>fs.readFileSync(__dirname+'/'+n,'utf8');
const source=read('ingress-v2.ts');
assert.equal(patch(read('ingress-v1.ts')),source);
const uid='fb240b7b-44d3-43da-b562-1852e6d13672',proof='1439d390-b61d-41e0-b5c7-66bd5def8d1d',token='Bearer fake-test-token-1234567890';
let handler,gate='ok',userStatus=200,claimStatus='linked',broken=false,calls=[];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const context={Deno:{env:{get:k=>({SUPABASE_URL:'https://backend.example.test',SUPABASE_SERVICE_ROLE_KEY:'server-only',SUPABASE_ANON_KEY:'public-only'})[k]},serve:fn=>{handler=fn}},Response,Request,TextDecoder,Uint8Array,AbortSignal,fetch:async(u,o)=>{
 const path=new URL(u).pathname;const body=o.body?JSON.parse(o.body):null;calls.push({path,body,headers:o.headers});
 if(broken)throw Error('private details');
 if(path==='/auth/v1/user')return json({id:uid},userStatus);
 if(path.endsWith('reserve_beta_analytics_request_v1'))return json(gate);
 if(path.endsWith('claim_analytics_receipt_v1'))return json(claimStatus);
 if(path.endsWith('ingest_analytics_with_receipt_v1'))return json({status:'ok',inserted:1});
 throw Error('unexpected backend route');
}};
vm.runInNewContext(stripTypeScriptTypes(source),context);
async function send(body,{method='POST',origin='http://localhost:3000',auth,extra={}}={}){
 calls=[];let headers={Origin:origin,'Content-Type':'application/json',...extra};if(auth)headers.Authorization=auth;
 const req=new Request('https://edge.example.test',{method,headers,...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
 const res=await handler(req);return {status:res.status,body:res.status===204?null:await res.json(),headers:res.headers};
}
(async()=>{
 let r;
 r=await send({events:[{}]},{origin:'https://unapproved.example'});assert.equal(r.status,403);assert.equal(calls.length,0);
 r=await send(null,{method:'OPTIONS'});assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),'http://localhost:3000');
 r=await send(null,{method:'GET'});assert.equal(r.status,405);
 r=await send({events:[{}]},{extra:{'Sec-GPC':'1'}});assert.equal(r.body.status,'disabled');assert.equal(calls.length,0);
 r=await send({events:[{}]},{extra:{DNT:'1'}});assert.equal(r.body.status,'disabled');assert.equal(calls.length,0);
 r=await send({events:[{}]},{extra:{'Content-Type':'text/plain'}});assert.equal(r.status,415);
 r=await send('a'.repeat(32769));assert.equal(r.status,413);
 r=await send('not json');assert.equal(r.status,400);
 r=await send({events:[]});assert.equal(r.status,400);
 r=await send({events:Array(21).fill({})});assert.equal(r.status,400);
 r=await send({claim_receipt:proof,p_auth_user_id:uid},{auth:token});assert.equal(r.status,400);assert.equal(calls.length,0);
 r=await send({claim_receipt:'bad'},{auth:token});assert.equal(r.status,400);
 gate='disabled';r=await send({claim_receipt:proof},{auth:token});assert.equal(r.body.status,'disabled');assert.equal(calls.length,1);gate='ok';
 gate='limited';r=await send({events:[{}]});assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');gate='ok';
 r=await send({claim_receipt:proof});assert.equal(r.status,401);assert.equal(calls.length,1);
 r=await send({claim_receipt:proof},{auth:'Bearer bad'});assert.equal(r.status,401);assert.equal(calls.length,1);
 userStatus=401;r=await send({claim_receipt:proof},{auth:token});assert.equal(r.status,401);assert.equal(calls.length,2);userStatus=200;
 r=await send({claim_receipt:proof},{auth:token});assert.equal(r.body.status,'linked');assert.equal(calls.length,3);assert.equal(calls[1].headers.Authorization,token);assert.deepEqual(calls[2].body,{p_proof:proof,p_environment:'development',p_auth_user_id:uid});assert.equal(calls[2].headers.Authorization,'Bearer server-only');
 claimStatus='not_linked';r=await send({claim_receipt:proof},{auth:token});assert.equal(r.body.status,'not_linked');
 r=await send({events:[{event_name:'registration_submitted'}]});assert.equal(r.body.status,'ok');assert.equal(calls[1].body.p_auth_user_id,null);assert.equal(calls[1].body.p_environment,'development');
 r=await send({events:[{}]},{auth:token});assert.equal(r.body.status,'ok');assert.equal(calls[2].body.p_auth_user_id,uid);
 broken=true;r=await send({events:[{}]});assert.equal(r.status,503);assert.deepEqual(r.body,{status:'unavailable'});
 console.log('PASS: 22 endpoint handler scenarios; backend calls mocked, no live HTTP validation');
})().catch(e=>{console.error(e);process.exitCode=1});
