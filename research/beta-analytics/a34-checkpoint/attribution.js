/* Registration receipt client. Explicit link only; no implicit link on login. */
(function(root){
'use strict';
const KEY='sx.analytics.registration-receipt.v1';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
let attempt=null,account=null,receipt=null,verified=null,token=null,config=null,busy=false,epoch=0;
function clear(){epoch++;attempt=account=receipt=null;try{root.sessionStorage.removeItem(KEY);}catch{}}
function load(){try{const x=JSON.parse(root.sessionStorage.getItem(KEY)||'null');if(x&&uuid(x.attempt)&&uuid(x.receipt)&&uuid(x.account)&&Number.isFinite(x.expires)&&x.expires>Date.now()){attempt=x.attempt;receipt=x.receipt;account=x.account;}}catch{}}
function save(){try{if(attempt&&receipt&&account)root.sessionStorage.setItem(KEY,JSON.stringify({attempt,receipt,account,expires:Date.now()+48*3600000}));}catch{}}
function configure(c){config=c;load();}
function start(id){clear();if(root.SubwayAnalytics?.isEnabled()&&uuid(id))attempt=id;}
function accept(result,batch){if(!root.SubwayAnalytics?.isEnabled()||!attempt||!uuid(result?.registration_receipt)||!uuid(result?.attempt_event_id))return;
  if(batch.some(e=>e.event_id===result.attempt_event_id&&e.event_name==='registration_submitted'&&e.properties?.attempt_id===attempt)){receipt=result.registration_receipt;save();}}
function signupMetadata(){try{return attempt&&root.SubwayAnalytics?.isEnabled()?{sx_analytics_attempt:attempt}:{};}catch{return {};}}
function signupResult(id){if(attempt&&uuid(id)&&root.SubwayAnalytics?.isEnabled()){account=id;save();}}
function auth(id,access){verified=id||null;token=access||null;if(verified&&account&&verified!==account)clear();}
function available(){return !!(root.SubwayAnalytics?.isEnabled()&&receipt&&account&&verified===account&&token&&config?.endpoint);}
async function claim(){if(busy||!available())return 'not_linked';busy=true;const e=epoch;try{const r=await root.fetch(config.endpoint,{method:'POST',headers:{'Content-Type':'application/json',apikey:config.apiKey,Authorization:'Bearer '+token},body:JSON.stringify({claim_receipt:receipt}),credentials:'omit',signal:AbortSignal.timeout(5000)});if(e!==epoch)return 'not_linked';if(!r.ok)return 'unavailable';const result=await r.json();if(e!==epoch)return 'not_linked';if(['linked','not_linked'].includes(result.status))clear();return result.status==='linked'?'linked':'not_linked';}catch{return 'unavailable';}finally{busy=false;}}
root.SubwayAttribution=Object.freeze({configure,start,accept,signupMetadata,signupResult,auth,available,claim,clear});
})(window);
