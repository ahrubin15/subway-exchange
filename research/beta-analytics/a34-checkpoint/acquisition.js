/* Acquisition hooks: only bounded categories, never auth credentials in events. */
(function(root){
'use strict';
let screen=null,recorded=null,registrationRecorded=false,refSeen=false,refArrival=false;
const track=(name,props)=>{try{return root.SubwayAnalytics?.track(name,props)===true;}catch{return false;}};
function view(next){if(!['login','register','lines'].includes(next))return;if(next!==screen){screen=next;recorded=null;registrationRecorded=false;}root.SubwayAnalytics?.setContext?.({screen:next});if(recorded!==next&&track('screen_viewed',{screen:next}))recorded=next;if(next==='register'&&!registrationRecorded)registrationRecorded=track('registration_started',{screen:next});}
function arrival(ref,crew=false,external=false,device='unknown'){refArrival=!!ref;root.SubwayAnalytics?.setContext?.({screen:screen||'landing',source:ref?'referral':crew?'crew':external?'external':'direct',device});if(refArrival&&!refSeen){refSeen=track('referral_landed',{});}}
function consentChanged(yes){root.SubwayAnalytics?.setConsent(yes);if(!yes){recorded=null;registrationRecorded=false;refSeen=false;return;}if(screen)view(screen);if(refArrival&&!refSeen)refSeen=track('referral_landed',{});}
function submit(register){if(register){try{const id=root.crypto.randomUUID();root.SubwayAttribution?.start(id);track('registration_submitted',{attempt_id:id});void root.SubwayAnalytics?.flush?.();}catch{}}}
function failure(operation,err){const code=err?.code;const reason=code==='invalid_credentials'||code==='email_not_confirmed'?'unauthorized':code==='weak_password'?'invalid':err?.status===429?'rejected':err?.name==='AuthRetryableFetchError'||err?.name==='TypeError'?'network':'unknown';track('auth_failed',{operation,reason});}
function auth(user,token){try{root.SubwayAnalytics?.setAuth(user,token);root.SubwayAttribution?.auth(user,token);}catch{}}
function logout(){root.SubwayAttribution?.clear();auth(null,null);screen=null;recorded=null;registrationRecorded=false;refSeen=false;refArrival=false;}
root.SubwayAcquisition=Object.freeze({view,arrival,submit,failure,auth,logout,consentChanged});
})(window);
