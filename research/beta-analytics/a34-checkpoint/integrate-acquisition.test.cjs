const assert=require('node:assert/strict');const {patchLive,patchIndex}=require('./integrate-acquisition.cjs');
const fixture=`    const safe = v => v;
    function clearPending(kind){}
    function signInView(message='',register=false){
        const toggle=document.getElementById('liveAuthToggle');toggle.disabled=true;
try{const {data,error}=await authClient.auth.signUp({email,password:password.value,options:{emailRedirectTo:redirectUrl()}});if(error)throw error;}catch(err){if(!state.token){const status=document.getElementById('liveLoginStatus');}}
if(!verifiedUser(data.user)){await authClient.auth.signOut();}}
async function enterSession(session){if(state.token&&authUserId===session.user.id){state.token=session.access_token;return;}
        renderShell();await processInvites(playerId);}
async function callback(){if(false){}else if(session&&session.user.id===authUserId){state.token=session.access_token;}}
    function clearLocalSession(message){}
`;
const patched=patchLive(fixture);for(const marker of ["analyticsEnabled=false","observe('arrival',!!pending.ref,!!pending.crew,externalAnalytics,deviceAnalytics)","observe('view',register?'register':'login')","observe('submit',register)","observe('failure',register?'signup':'login',err)","observe('failure','login',{code:'email_not_confirmed'})","observe('auth',authUserId,state.token)","observe('view','lines')","observe('logout')"])assert.ok(patched.includes(marker),marker);assert.ok(patched.includes('SubwayAttribution?.signupMetadata()'));assert.ok(patched.includes('Object.keys(signupMetadata).length?{data:signupMetadata}:{}'));assert.throws(()=>patchLive(patched));assert.throws(()=>patchLive(''));const html=patchIndex('<script src="./live-preview.js?v=p5fg-20261201"></script>');assert.ok(html.indexOf('analytics.js')<html.indexOf('acquisition.js'));assert.ok(html.indexOf('acquisition.js')<html.indexOf('live-preview.js'));assert.throws(()=>patchIndex(''));console.log('PASS: 16 integration fixture assertions');
