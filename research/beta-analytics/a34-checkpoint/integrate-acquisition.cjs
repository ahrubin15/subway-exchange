/* Run from repository root: node path/to/integrate-acquisition.cjs. Staging only. */
const fs=require('node:fs');
function once(s,a,b){if(s.split(a).length!==2)throw Error('Missing or ambiguous anchor: '+a.slice(0,100));return s.replace(a,()=>b);}
function patchLive(s){
 s=once(s,"    const safe = v =>",`    // Analytics remains OFF until the approved beta launch gate.
    const acquisition=window.SubwayAcquisition;
    const analyticsPrivacyMode="opt-in"; // change to opt-out only after approved US beta privacy review
    const analyticsEnabled=false; // launch gate: do not enable before validation
    try{const cfg={enabled:analyticsEnabled,privacyMode:analyticsPrivacyMode,endpoint:url+'/functions/v1/beta-analytics-ingest',apiKey:key};window.SubwayAnalytics?.configure(cfg);window.SubwayAttribution?.configure(cfg);}catch{}
    const observe=(method,...args)=>{try{acquisition?.[method](...args);}catch{}};
    const safe = v =>`);
 s=once(s,'    function clearPending(kind)',`    const externalAnalytics=(()=>{try{return !!document.referrer&&new URL(document.referrer).origin!==location.origin;}catch{return false;}})();
    const deviceAnalytics=(()=>{try{return navigator.userAgentData?.mobile===true||matchMedia('(pointer: coarse)').matches?'mobile':'desktop';}catch{return 'unknown';}})();
    observe('arrival',!!pending.ref,!!pending.crew,externalAnalytics,deviceAnalytics);
    try{window.SubwayAnalyticsConsent?.mount({enabled:analyticsEnabled,privacyMode:analyticsPrivacyMode,onChange:yes=>observe('consentChanged',yes)});}catch{}
    function clearPending(kind)`);
 s=once(s,"    function signInView(message='',register=false){", "    function signInView(message='',register=false){\n      observe('view',register?'register':'login');");
 s=once(s,"        const toggle=document.getElementById('liveAuthToggle');toggle.disabled=true;","        const toggle=document.getElementById('liveAuthToggle');toggle.disabled=true;\n        observe('submit',register);");
 s=once(s,"const {data,error}=await authClient.auth.signUp({email,password:password.value,options:{emailRedirectTo:redirectUrl()}});if(error)throw error;","const signupMetadata=(()=>{try{return window.SubwayAttribution?.signupMetadata()||{};}catch{return {};}})();const {data,error}=await authClient.auth.signUp({email,password:password.value,options:{emailRedirectTo:redirectUrl(),...(Object.keys(signupMetadata).length?{data:signupMetadata}:{})}});if(error)throw error;try{window.SubwayAttribution?.signupResult(data.user?.id);}catch{}");
 s=once(s,"}catch(err){if(!state.token){const status=document.getElementById('liveLoginStatus');", "}catch(err){observe('failure',register?'signup':'login',err);if(!state.token){const status=document.getElementById('liveLoginStatus');");
 s=once(s,"if(!verifiedUser(data.user)){await authClient.auth.signOut", "if(!verifiedUser(data.user)){observe('failure','login',{code:'email_not_confirmed'});await authClient.auth.signOut");
 s=once(s,"if(state.token&&authUserId===session.user.id){state.token=session.access_token;return;}","if(state.token&&authUserId===session.user.id){state.token=session.access_token;observe('auth',authUserId,state.token);return;}");
 s=once(s,"        renderShell();await processInvites(playerId);","        observe('auth',authUserId,state.token);renderShell();observe('view','lines');await processInvites(playerId);");
 s=once(s,"else if(session&&session.user.id===authUserId){state.token=session.access_token;}","else if(session&&session.user.id===authUserId){state.token=session.access_token;observe('auth',authUserId,state.token);}");
 s=once(s,"    function clearLocalSession(message){","    function clearLocalSession(message){\n      observe('logout');");
 return s;
}
function patchIndex(s){const matches=s.match(/<script src="\.\/live-preview\.js[^"\n]*"><\/script>/g)||[];if(matches.length!==1)throw Error('Unexpected script tag');return once(s,matches[0],'<script src="./attribution.js?v=a34"></script>\n<script src="./analytics.js?v=a34"></script>\n<script src="./acquisition.js?v=a34"></script>\n<script src="./analytics-consent.js?v=a34"></script>\n'+matches[0].replace(/\?v=[^"]*/, '?v=a34-disabled'));}
module.exports={patchLive,patchIndex};
if(require.main===module){const live=patchLive(fs.readFileSync('live-preview.js','utf8'));const index=patchIndex(fs.readFileSync('index.html','utf8'));for(const [name,content] of [['live-preview.js',live],['index.html',index]])fs.writeFileSync(name+'.analytics-staged',content);console.log('Created staged copies only; inspect before replacing originals.');}
