/* Subway Exchange development live preview. Verified test-account trading only. */
window.SubwayLivePreview = {
  start() {
    const productionHost=location.hostname==='subwayexchange.com'||location.hostname==='www.subwayexchange.com';
    if (!productionHost && new URLSearchParams(location.search).get('practice') === '1') return false;
    // The test account is available only in local previews.
    const localTest=['localhost','127.0.0.1'].includes(location.hostname)&&new URLSearchParams(location.search).get('test')==='1';
    const main = document.getElementById('main');
    const url = 'https://jxymdjkzbjntfbbyjdfa.supabase.co';
    const key = 'sb_publishable_DA9X9DoNOhoBYFMdVGh7JQ_Rzk_xRPI';
    const safe = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const fmt = v => (Number(v)/10000).toLocaleString('en-US',{maximumFractionDigits:0})+'%';
    const time = v => new Date(v).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit',second:'2-digit'});
    const bullet = '<span class="roundel small" style="--bg:#00933C;--fg:white">6</span>';
    const restored=productionHost||new URLSearchParams(location.search).get('classic')!=='0';
    const state = {token:null, rows:[], player:null, offset:0, error:'', busy:false, generation:0, updated:null,tab:'lines',portfolioTab:'active',txRows:null,txFilter:'ALL',txBusy:false,txMore:false,txError:'',txEpoch:0,txExpanded:new Set(),txUpdated:0,tickets:null,portfolioError:'',portfolioBusy:false,purchase:null,purchaseBusy:false,notice:'',board:new Map(),toastTimer:null,settlementSeen:null,expandedTickets:new Set(),evidenceTickets:new Set(),rewards:null,avatarLine:"6",receipts:null,avatarBusy:false,rewardInfo:false,meBusy:false,meError:"",meDraft:null,accountEmail:"",rewardBusy:false,crewId:null,crewPeriod:"WEEKLY",rankPeriod:"WEEKLY",rankType:"players",socialBusy:false,socialEpoch:0,crews:[],crewRows:[],rankRows:[],inviteCode:"",socialError:"",crewSettings:false};
    const GOOGLE_ENABLED=true; // flip to true once Google sign-in is configured in Supabase
    document.title='Subway Exchange';
    document.querySelector('.demo-strip').textContent='BETA \u00b7 LIVE MTA DATA \u00b7 VIRTUAL TOKENS \u00b7 NO REAL MONEY';
    for (const sel of ['#alertsBtn','.sticky-nav','.foot','.side']) {
      const el=document.querySelector(sel); if(el)el.hidden=true;
    }
    const app=document.querySelector('.app'); if(app)app.style.gridTemplateColumns='minmax(0,1fr)';
    const box=document.querySelector('.tokenbox');
    if(box){
      box.title='Backend available Tokens (rounded for display)';
      box.innerHTML=tokenMark().replace('class="mini-token"','class="token-svg"')+'<strong id="headerBalance">&mdash;</strong>';
      const stack=document.createElement('div');stack.className='live-token-stack';
      box.parentNode.insertBefore(stack,box);stack.appendChild(box);
      const signOut=document.createElement('button');signOut.type='button';signOut.id='liveLogout';signOut.hidden=true;signOut.textContent='Sign Out';stack.appendChild(signOut);
      const style=document.createElement('style');style.textContent='.live-token-stack{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;line-height:1.15;flex-shrink:0}.live-token-stack #liveLogout{font:inherit;font-size:10px;line-height:1.15;color:var(--muted,#a7b6c8);text-decoration:underline;text-underline-offset:2px;background:none;border:0;padding:2px 3px;cursor:pointer}.live-token-stack #liveLogout[hidden]{display:none!important}.live-token-stack #liveLogout:focus-visible{outline:2px solid #FFCB23;outline-offset:2px}.live-token-stack[hidden],.tokenbox[hidden]{display:none!important}.live-signed-money{display:inline-flex;align-items:center;gap:3px;vertical-align:middle;white-space:nowrap}';document.head.appendChild(style);
      document.getElementById('liveLogout').onclick=()=>logout();
      stack.hidden=true; // logged-out visitors see no Token module
    }
    function redesignHeader(mode){
      if(!document.body.classList.contains('sx-live-redesign'))return;
      const top=document.querySelector('.top-inner'),actions=top?.querySelector('.top-actions');if(!top||!actions)return;
      top.querySelector('.lr-header-nav')?.remove();actions.querySelector('.lr-header-actions')?.remove();
      if(mode==='signed'){
        const nav=document.createElement('nav');nav.className='lr-header-nav';nav.setAttribute('aria-label','Main navigation');
        for(const [tab,label] of [['lines','Markets'],['portfolio','Portfolio'],['crew','Crew'],['ranks','Ranks'],['me','Me']]){
          const button=document.createElement('button');button.type='button';button.dataset.lrTab=tab;button.textContent=label;button.setAttribute('aria-current',tab===state.tab?'page':'false');button.onclick=()=>switchTab(tab);nav.append(button);
        }top.insertBefore(nav,actions);
      }else if(mode==='guest'){
        const nav=document.createElement('nav');nav.className='lr-header-nav';nav.setAttribute('aria-label','Main navigation');
        for(const [tab,label] of guestTabs){const button=document.createElement('button');button.type='button';button.dataset.guestTab=tab;button.textContent=label;button.onclick=()=>guestTab(tab,true);nav.append(button);}
        top.insertBefore(nav,actions);
        const group=document.createElement('div');group.className='lr-header-actions';const login=document.getElementById('guestLogin');if(login)group.append(login);
        const signup=document.createElement('button');signup.type='button';signup.className='btn';signup.textContent='Sign up';signup.onclick=()=>{guestStop();signInView('',true);};group.append(signup);actions.append(group);
      }
    }
    const setChrome=mode=>{main.removeAttribute('data-guest-crew');const stack=document.querySelector('.live-token-stack'),tb=document.querySelector('.tokenbox');if(!stack)return;stack.hidden=mode==='out';if(tb)tb.hidden=mode!=='in';redesignHeader(mode==='in'?'signed':'none');};
    document.getElementById('headerBalance').textContent='\u2014';
    // Persistent authentication uses the official Supabase client and a dedicated storage key.
    let authClient=null, authUserId=null, authStarting=false, authSigningOut=false, authReady=false;
    const authStorageKey='subway-exchange-live-auth-v1';
    // Beta capacity: get_beta_status and join_beta_waitlist are callable without a session.
    let beta={open:true,full:false,is_member:false};
    async function loadBeta(){
      try{const {data,error}=await authClient.rpc('get_beta_status');if(!error&&data&&typeof data==='object')beta={open:!!data.open,full:!!data.full,is_member:!!data.is_member};}catch{}
      return beta;
    }
    function betaFullView(signedIn=false){
      document.querySelector('.sticky-nav').hidden=true;setChrome(signedIn?'full':'out');
      const signOut=document.getElementById('liveLogout');if(signOut)signOut.hidden=!signedIn;
      main.innerHTML='<div class="pagehead"><h1>Train in Training</h1></div><div class="notice" role="status">The beta test has reached its limit. Enter your email below and we\u2019ll tell you when the full launch happens.</div><form id="liveWaitlist" class="shell-section"><label class="form-label" for="liveWaitEmail">Email</label><input class="field" id="liveWaitEmail" type="email" autocomplete="email" maxlength="254" required><button class="btn fill" style="margin-top:14px" type="submit">Tell Me When It Opens</button><p id="liveWaitStatus" role="status"></p></form><p class="fineprint">Virtual Tokens only. Independent of the MTA.</p>';
      document.getElementById('liveWaitlist').onsubmit=async e=>{
        e.preventDefault();const btn=e.currentTarget.querySelector('button'),status=document.getElementById('liveWaitStatus'),input=document.getElementById('liveWaitEmail');
        if(btn.disabled)return;btn.disabled=true;status.textContent='Saving...';
        try{
          const {data,error}=await authClient.rpc('join_beta_waitlist',{p_email:input.value.trim()});
          if(error)throw error;
          status.textContent=data?.ok?'You\u2019re on the list. We\u2019ll email you when the full launch happens.':data?.error==='invalid_email'?'That email address does not look right.':'Please try again in a minute.';
          if(data?.ok)input.disabled=true;else btn.disabled=false;
        }catch{status.textContent='Could not save your email. Please try again.';btn.disabled=false;}
      };
    }
    function openFeedback(kind='general_feedback',prefill=''){
      if(!state.token||document.getElementById('liveFeedback'))return;
      const host=document.createElement('div');host.id='liveFeedback';
      const types=[['bug','Bug'],['feature_request','Idea'],['market_request','Market request'],['confusing_experience','Confusing'],['general_feedback','Other']];
      let requestId=crypto.randomUUID(),busy=false;
      host.innerHTML='<div class="backdrop" data-fb-close></div><section class="modal" role="dialog" aria-modal="true" aria-label="Send feedback"><div class="modal-head"><h2>'+(kind==='bug'?'Report a Bug':'Send Feedback')+'</h2><button class="modal-close" data-fb-close aria-label="Close" type="button">&times;</button></div><p>Tell us what happened or what you would like to see. Please do not include passwords or personal details.</p><div class="feedback-choice" role="group" aria-label="Feedback type">'+types.map(t=>'<button type="button" data-fb-kind="'+t[0]+'" class="'+(t[0]===kind?'selected':'')+'">'+t[1]+'</button>').join('')+'</div><label class="form-label" for="liveFeedbackText">Your message</label><textarea class="field" id="liveFeedbackText" maxlength="2000" rows="5" required></textarea><button class="btn fill" id="liveFeedbackSend" type="button" style="margin-top:14px">Send</button><p id="liveFeedbackStatus" role="status"></p></section>';
      document.body.appendChild(host);document.body.classList.add('modal-open');
      const close=()=>{if(busy)return;host.remove();document.body.classList.remove('modal-open');};
      host.querySelectorAll('[data-fb-close]').forEach(b=>b.onclick=close);{const tx=host.querySelector('#liveFeedbackText');if(prefill&&tx){tx.value=prefill;setTimeout(()=>{tx.focus();tx.setSelectionRange(tx.value.length,tx.value.length);},50);}}
      host.querySelectorAll('[data-fb-kind]').forEach(b=>b.onclick=()=>{if(busy)return;kind=b.dataset.fbKind;host.querySelectorAll('[data-fb-kind]').forEach(x=>x.classList.toggle('selected',x===b));});
      const send=host.querySelector('#liveFeedbackSend'),status=host.querySelector('#liveFeedbackStatus'),text=host.querySelector('#liveFeedbackText');
      send.onclick=async()=>{
        const message=text.value.trim();if(!message){status.textContent='Please write a message first.';return;}
        const screen=['lines','portfolio','me','crew','ranks'].includes(state.tab)?state.tab:'other';
        busy=true;send.disabled=true;status.textContent='Sending...';
        try{
          await rpc('submit_my_feedback_v1',state.token,{p_request_id:requestId,p_kind:kind,p_message:(kind==='bug'?message+'\n\n[diag] '+diag.slice(-18).join(' | ').slice(0,700):message),p_screen:screen,p_app_version:'beta-1'});
          busy=false;host.remove();document.body.classList.remove('modal-open');showToast('Thanks! Feedback sent.');
        }catch(e){
          busy=false;send.disabled=false;
          status.textContent=/limit/i.test(e.detail||'')?'You have sent a lot of feedback today. Please try again tomorrow.':e.status===401?'Session unavailable. Please try again.':'Could not send. Please try again.';
        }
      };
      text.focus();
    }
    function purchaseFailureMessage(detail){
      const d=String(detail||'').toLowerCase();
      if(/live quote unauthorized|quote mismatch|market or quote not open|unknown quote/.test(d))return 'That price just expired. No Tokens deducted. A fresh price is loading.';
      if(/insufficient tokens/.test(d))return 'Not enough Tokens for that stake. No Tokens deducted.';
      if(/exposure exceeded|payout outside|participant cap/.test(d))return 'This market has reached its limit for now. No Tokens deducted. Try another market.';
      if(/purchases disabled/.test(d))return 'Predictions are paused right now. No Tokens deducted.';
      if(/stake/.test(d))return 'Stake must be a whole number from 10 to 250 Tokens. No Tokens deducted.';
      return 'Prediction not placed. No Tokens deducted. Waiting for a fresh quote.';
    }
    const verifiedUser=u=>!!u?.email_confirmed_at&&!u.is_anonymous;
    const invitePattern=/^(?:[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}|[a-f0-9]{32})$/i;
    const referralPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const pendingKeys={crew:'subway-alpha-pending-crew',ref:'subway-alpha-pending-ref'};
    const pending={crew:null,ref:null};
    for(const [kind,pattern] of [['crew',invitePattern],['ref',referralPattern]]){
      const incoming=new URLSearchParams(location.search).get(kind);
      try{pending[kind]=sessionStorage.getItem(pendingKeys[kind]);if(!pending[kind]&&incoming&&pattern.test(incoming)){pending[kind]=incoming;sessionStorage.setItem(pendingKeys[kind],incoming);}}catch{if(incoming&&pattern.test(incoming))pending[kind]=incoming;}
    }
    function clearPending(kind){pending[kind]=null;try{sessionStorage.removeItem(pendingKeys[kind]);}catch{}const u=new URL(location.href);u.searchParams.delete(kind);history.replaceState(history.state,'',u.href);}
    function shareURL(kind,value){const u=new URL(productionHost?'https://subwayexchange.com/':location.origin+location.pathname);if(!productionHost)u.searchParams.set('live','1');u.searchParams.set(kind,value);return u.href;}
    async function shareLink(message,link){
      if(navigator.share){try{await navigator.share({title:'Subway Exchange',text:message,url:link});return;}catch(e){if(e.name==='AbortError')return;}}
      try{await navigator.clipboard.writeText(link);showToast('Invitation link copied');}catch{window.prompt('Copy this invitation link:',link);}
    }
    async function processInvites(playerId){
      const gen=state.generation;
      if(pending.ref){try{if(pending.ref.toLowerCase()!==String(playerId).toLowerCase())await rpc('attribute_my_referral',state.token,{p_referrer_id:pending.ref});if(gen===state.generation)clearPending('ref');}catch(e){if(gen===state.generation){if(e.status===400)clearPending('ref');else showToast('Referral could not be confirmed. Refresh to retry.');}}}
      if(gen!==state.generation)return;
      if(pending.crew){try{const id=await rpc('join_crew',state.token,{p_code:pending.crew});if(gen!==state.generation)return;state.crewId=id;clearPending('crew');switchTab('crew');showToast('Welcome to your Crew!');}catch(e){if(gen===state.generation){if(e.status===400){clearPending('crew');showToast('Invitation invalid or expired.');}else showToast('Crew invitation not confirmed. Refresh to retry.');}}}
    }
    async function checkReferral(){try{if(await rpc('check_my_referral_reward',state.token))showToast('Referral reward: +100 Tokens');}catch{}}
    const redirectUrl=()=>{const target=new URL(productionHost?'https://subwayexchange.com/':location.origin+location.pathname);if(!productionHost)target.searchParams.set('live','1');for(const k of ['crew','ref'])if(pending[k])target.searchParams.set(k,pending[k]);if((linkedMarket||addressMarket()))target.searchParams.set('market',(linkedMarket||addressMarket()));return target.href;};
    const diag=[];const dlog=(k,v='')=>{diag.push((Math.round(performance.now()/100)/10)+' '+k+(v!==''?':'+v:''));if(diag.length>30)diag.shift();};
    async function rpc(name,token,body={}){
      const dbg=name==='purchase_my_prediction';if(dbg)dlog('rpc-start');
      const gen=state.generation,uid=authUserId;
      if(!authClient||!token||!state.token||!uid)throw Object.assign(new Error('Session unavailable'),{status:401});
      const {data,error}=await authClient.auth.getSession();
      if(error||!data.session||data.session.user.id!==uid||gen!==state.generation||uid!==authUserId)throw Object.assign(new Error('Session unavailable'),{status:401});
      if(dbg)dlog('session-ok');
      const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
      try{
        const result=await authClient.rpc(name,body).abortSignal(ctrl.signal);
        if(dbg)dlog('rpc-done');
        if(result.error)throw Object.assign(new Error('Request failed'),{status:result.status,detail:String(result.error.message||'')});
        if(gen!==state.generation)throw Error('Session changed');
        return result.data;
      }finally{clearTimeout(timer);}
    }
    function authErrorMessage(err,register=false){
      const code=String(err?.code||'');
      if(code==='email_not_confirmed')return 'Your email is not verified yet. Open the confirmation email or request a new link below.';
      if(code==='invalid_credentials')return 'Incorrect email or password. Check your details and try again.';
      if(code==='over_email_send_rate_limit'||code==='over_request_rate_limit'||err?.status===429)return 'Too many requests. Please wait a moment and try again.';
      if(code==='weak_password')return 'Choose a stronger password with at least 12 characters.';
      if(code==='user_already_exists')return 'If you already have an account, sign in or request a new confirmation link.';
      if(!navigator.onLine||err?.name==='AuthRetryableFetchError'||err?.name==='TypeError')return 'Connection unavailable. Check your internet connection and try again.';
      return register?'Account creation could not be confirmed. Check your email or try signing in.':'Sign-in could not be completed. Check your details and try again.';
    }
    function confirmationReturn(){
      const query=new URLSearchParams(location.search),hash=new URLSearchParams(location.hash.slice(1));
      const get=k=>hash.get(k)||query.get(k);
      const type=get('type');
      return {attempt:type==='signup'||type==='email'||query.has('code')||!!get('error_code')||!!get('error'),error:get('error_code')||get('error')||'',hasToken:!!get('access_token')||query.has('code')};
    }
    function clearConfirmationParameters(){
      const u=new URL(location.href);
      for(const k of ['code','error','error_code','error_description','type','access_token','refresh_token','expires_at','expires_in','token_type'])u.searchParams.delete(k);
      const h=new URLSearchParams(u.hash.slice(1));
      if(['access_token','refresh_token','error','error_code','type'].some(k=>h.has(k)))u.hash='';
      history.replaceState(history.state,'',u.href);
    }
    const confirmationMessage=code=>code==='otp_expired'||code==='access_denied'?'Confirmation link expired or already used. If you already verified your email, sign in. Otherwise request a new confirmation email below.':'We could not complete email confirmation. If your email is already verified, sign in; otherwise request a new link.';
    function signInView(message='',register=false){
      main.removeAttribute('data-account-page');
      if(register&&beta.full)return betaFullView(false);
      document.querySelector('.sticky-nav').hidden=true;setChrome('out');
      const signOut=document.getElementById('liveLogout');if(signOut)signOut.hidden=true;
      main.innerHTML=`<div class="pagehead"><h1>${register?'Create Account':'Sign In'}</h1></div><div class="notice">Virtual Tokens only, no real money. Verify your email to start playing.</div><form id="liveLogin" class="shell-section"><label class="form-label" for="liveEmail">Email</label><input class="field" id="liveEmail" type="email" autocomplete="email" required><label class="form-label" for="livePassword">Password</label><input class="field" id="livePassword" type="password" autocomplete="${register?'new-password':'current-password'}" ${register?'minlength="12"':''} required>${register?'<p class="fineprint">Use at least 12 characters. Verify your email before signing in.</p>':''}<button class="btn fill" id="liveSubmit" style="margin-top:14px" type="submit" ${register?'':'disabled'}>${register?'Create Account':'Sign In'}</button>${!register?'<button class="auth-link" type="button" id="liveResendConfirmation">Resend confirmation email</button>':''}<p id="liveLoginStatus" role="status">${safe(message)}</p></form>${GOOGLE_ENABLED?'<div class="auth-or" aria-hidden="true"><span>or</span></div><button class="btn secondary fill auth-google" id="liveGoogle" type="button"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Continue with Google</span></button>':''}${register?'<button class="auth-link" id="liveAuthToggle" type="button">Already have an account? Sign In</button>':'<button class="btn secondary fill" id="liveAuthToggle" type="button">Create Account</button>'}<p class="fineprint">Your session stays signed in on this browser until you sign out or it is invalidated.</p>`;
      document.getElementById('liveAuthToggle').onclick=()=>signInView('',!register);
      if(document.body.classList.contains('sx-live-redesign')&&!beta.full){const back=document.createElement('button');back.type='button';back.className='lr-back-markets';back.textContent='← Back to markets';back.onclick=()=>{if(!authStarting)guestView();};main.prepend(back);}
      const liveGoogle=document.getElementById('liveGoogle');if(liveGoogle)liveGoogle.onclick=async()=>{
        // Google sign-in: redirects to Google and back to this page; Supabase restores the session on return (detectSessionInUrl) and bootAuth() enters it.
        if(authStarting||authSigningOut||!authClient)return;
        const btn=document.getElementById('liveGoogle'),status=document.getElementById('liveLoginStatus');
        authStarting=true;btn.disabled=true;status.textContent='Opening Google...';
        try{
          const {error}=await authClient.auth.signInWithOAuth({provider:'google',options:{redirectTo:redirectUrl()}});
          if(error)throw error;
        }catch(err){authStarting=false;if(btn.isConnected)btn.disabled=false;if(status.isConnected)status.textContent='Google sign-in is unavailable right now. Try email instead.';}
      };
      if(!register){
        // Sign In enables only once both fields have input; Create Account is available until then.
        const em=document.getElementById('liveEmail'),pw=document.getElementById('livePassword'),go=document.getElementById('liveSubmit'),mk=document.getElementById('liveAuthToggle');
        const sync=()=>{const ready=!!em.value.trim()&&!!pw.value;if(!authStarting){go.disabled=!ready;mk.disabled=ready;}};
        window.__syncAuth=sync;
        em.addEventListener('input',sync);pw.addEventListener('input',sync);em.addEventListener('change',sync);pw.addEventListener('change',sync);
        setTimeout(sync,400);setTimeout(sync,1500); // browser autofill
      }
      const resend=document.getElementById('liveResendConfirmation');
      if(resend)resend.onclick=async()=>{
        if(authStarting||authSigningOut||!authClient)return;
        const input=document.getElementById('liveEmail'),status=document.getElementById('liveLoginStatus');
        if(!input.reportValidity())return;
        authStarting=true;resend.disabled=true;status.textContent='Requesting confirmation email...';
        try{
          const {error}=await authClient.auth.resend({type:'signup',email:input.value.trim(),options:{emailRedirectTo:redirectUrl()}});
          if(error)throw error;
          status.textContent='If your account needs verification, a new confirmation email has been requested. Check your inbox and spam folder.';
        }catch(err){status.textContent=authErrorMessage(err,true);}
        finally{authStarting=false;if(resend.isConnected)resend.disabled=false;}
      };
      document.getElementById('liveLogin').onsubmit=async e=>{
        e.preventDefault();if(authStarting||authSigningOut||!authClient)return;
        const form=e.currentTarget,btn=form.querySelector('button'),password=document.getElementById('livePassword'),email=document.getElementById('liveEmail').value.trim();
        if(btn.disabled)return;btn.disabled=true;authStarting=true;
        const toggle=document.getElementById('liveAuthToggle');toggle.disabled=true;
        document.getElementById('liveLoginStatus').textContent=register?'Creating account...':'Signing in...';
        try{
          if(register){
            const {data,error}=await authClient.auth.signUp({email,password:password.value,options:{emailRedirectTo:redirectUrl()}});if(error)throw error;
            if(data.session&&verifiedUser(data.user)){await enterSession(data.session);}
            else{if(data.session)await authClient.auth.signOut({scope:'local'});signInView('Check your email. Open the confirmation link to verify your account, then sign in if needed.');}
          }else{
            const {data,error}=await authClient.auth.signInWithPassword({email,password:password.value});if(error||!data.session)throw error||Error('No session');
            if(!verifiedUser(data.user)){await authClient.auth.signOut({scope:'local'});signInView('Please verify your email before signing in.');return;}
            await enterSession(data.session);
          }
        }catch(err){if(!state.token){const status=document.getElementById('liveLoginStatus');if(status)status.textContent=authErrorMessage(err,register);}else{showToast('Account setup unavailable. Refresh to retry.');}}
        finally{password.value='';authStarting=false;if(btn.isConnected)btn.disabled=false;if(toggle.isConnected)toggle.disabled=false;if(!register&&window.__syncAuth&&btn.isConnected)window.__syncAuth();}
      };
    }
    async function enterSession(session){
      if(!verifiedUser(session?.user))throw Error('Verified account required');
      if(state.token&&authUserId===session.user.id){state.token=session.access_token;return;}
      authUserId=session.user.id;state.token=session.access_token;state.generation++;state.accountEmail=session.user.email||'';
      const gen=state.generation;
      try{
        const playerId=await rpc('initialize_my_player',state.token);if(!playerId)throw Error('Player unavailable');
        if(gen!==state.generation)return;
        await loadBeta();if(gen!==state.generation)return;
        if(beta.full&&!beta.is_member){betaFullView(true);return;}
        renderShell();await processInvites(playerId);if(gen!==state.generation)return;await checkReferral();await collectRewards();await Promise.all([refresh(),refreshPortfolio()]);if(!restoreDraft())showIntro();(window.requestIdleCallback||setTimeout)(()=>{if(restored&&!document.querySelector('.train-overlay'))showClassicTrain('6',true);});
      }catch(err){if(gen===state.generation){state.token=null;authUserId=null;state.generation++;main.innerHTML='<div class="notice">Account setup could not be completed. Your session is retained.</div><button class="btn fill" id="retryAuth">Retry</button>';document.getElementById('retryAuth').onclick=()=>location.reload();}throw err;}
    }
    async function bootAuth(){
      const confirmation=confirmationReturn();
      main.innerHTML='<div class="notice" role="status">Restoring your session...</div>';
      try{
        if(localTest)document.querySelector('.demo-strip').textContent='LOCAL TEST ACCOUNT · LIVE MARKET QUOTES · SIMULATED ACCOUNT TOKENS';
        const {createClient}=await import(localTest?'./local-test.js?v=next-trains-2':'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/+esm');
        authClient=createClient(url,key,{auth:{storageKey:authStorageKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
        authClient.auth.onAuthStateChange((event,session)=>{
          // Do not await Supabase calls inside this callback (the SDK holds an auth lock).
          if(!authReady||authStarting||authSigningOut)return;
          if(event==='SIGNED_OUT'&&!session){setTimeout(()=>{if(state.token)clearLocalSession('Session ended. Sign in again.');},0);}
          else if(session&&session.user.id===authUserId){state.token=session.access_token;}
          else if(session&&session.user.id!==authUserId){setTimeout(()=>location.reload(),0);}
        });
        await loadBeta();
        const {data,error}=await authClient.auth.getSession();
        authReady=true;
        if(error){if(confirmation.attempt){clearConfirmationParameters();signInView(confirmationMessage(confirmation.error||error.code));return;}throw error;}
        if(data.session&&verifiedUser(data.session.user)){
          let confirmed=false;
          if(confirmation.attempt&&!confirmation.error&&confirmation.hasToken){
            try{const result=await authClient.auth.getUser();confirmed=!result.error&&verifiedUser(result.data?.user)&&result.data.user.id===data.session.user.id;}catch{}
          }
          if(confirmation.attempt)clearConfirmationParameters();
          await enterSession(data.session);
          if(confirmed||confirmation.error){
            const feedback=document.createElement('div');feedback.id='liveAuthFeedback';feedback.className=confirmed?'success':'error';feedback.setAttribute('role','status');
            feedback.textContent=confirmed?'Email confirmed! Your account is verified and ready to play.':'This confirmation link could not be used. You are signed in to an already verified account.';
            main.prepend(feedback);
          }
        }else{
          if(data.session)await authClient.auth.signOut({scope:'local'});
          if(confirmation.attempt)clearConfirmationParameters();
          if(guestEnabled&&!data.session&&!confirmation.attempt){guestView();return;}
          signInView(confirmation.attempt?confirmationMessage(confirmation.error):data.session?'Please verify your email before signing in.':'');
        }
      }catch(e){window.sxLog?.problem('request_failed','Sign-in could not start');main.innerHTML='<div class="notice" role="status">Unable to restore authentication. Check your connection and retry. Your saved session has not been deliberately cleared.</div><button class="btn fill" id="retryAuth">Retry</button>';document.getElementById('retryAuth').onclick=()=>location.reload();}
    }
    // --- Interstitials: first-visit welcome, first-login "how it works" ---
    const sxGet=k=>{try{return localStorage.getItem(k);}catch{return null;}};
    const sxSet=(k,v)=>{try{localStorage.setItem(k,v);}catch{}};
    function showWelcome(){
      if(sxGet('sx_welcomed_v1')||document.getElementById('sxWelcome'))return;
      const logo=document.querySelector('.approved-logo')?.getAttribute('src')||'';
      const el=document.createElement('div');el.id='sxWelcome';el.className='sx-welcome';el.setAttribute('role','dialog');el.setAttribute('aria-label','Welcome to Subway Exchange');
      el.innerHTML=(logo?'<img alt="Subway Exchange" src="'+logo+'">':'')+'<h1>Welcome to Subway Exchange!</h1><p>A fun, free way to compete with your friends and see who can predict the subway times the best.</p><small>Tap anywhere to continue</small>';
      document.body.appendChild(el);
      let done=false;const close=()=>{if(done)return;done=true;sxSet('sx_welcomed_v1','1');el.classList.add('out');setTimeout(()=>el.remove(),450);};
      el.onclick=close;setTimeout(close,4500);
    }
    function showIntro(force=false){
      const key='sx_intro_v1_'+(authUserId||'anon');
      if((!force&&sxGet(key))||document.getElementById('sxIntro'))return;
      const verb=isDesktop()?'Drag up':'Swipe up';
      const el=document.createElement('div');el.id='sxIntro';el.className='sx-intro';
      el.innerHTML='<div class="backdrop"></div><section class="modal" role="dialog" aria-modal="true" aria-labelledby="sxIntroTitle"><h2 id="sxIntroTitle">How Subway Exchange works</h2><p class="sx-lead">Predict the subway. Beat your friends. <strong>No real money, ever.</strong></p><ol class="sx-steps"><li><b>Pick a train.</b> Choose a line and a question, like “Will the 6 train arrive at 33 St by 9:31 AM?”</li><li><b>Say YES or NO</b> and choose how many Tokens to risk. The price shows what you could win.</li><li><b>'+verb+' to punch your ticket.</b> Live MTA data decides how it turns out.</li><li><b>Climb the ranks.</b> Join a Crew with friends and see who predicts best.</li></ol><div class="sx-nomoney"><strong>Tokens are free play money.</strong> They have no cash value and can’t be bought, sold or cashed out. No real money is involved.</div><button class="btn fill" id="sxIntroGo" type="button">Let’s ride</button></section>';
      document.body.appendChild(el);document.body.classList.add('modal-open');
      const close=()=>{sxSet(key,'1');el.remove();if(!document.getElementById('livePurchase')||document.getElementById('livePurchase').hidden)document.body.classList.remove('modal-open');};
      el.querySelector('#sxIntroGo').onclick=close;el.querySelector('.backdrop').onclick=close;
      el.addEventListener('keydown',e=>{if(e.key==='Escape')close();});el.querySelector('#sxIntroGo').focus();
    }
    function maybeFeedbackPrompt(){
      const n=Number(sxGet('sx_fbprompt_v1')||0);if(n>=2||state.fbPrompted)return;state.fbPrompted=true;sxSet('sx_fbprompt_v1',String(n+1));
      setTimeout(()=>{
        if(!state.token)return;const slot=document.getElementById('toastSlot');if(!slot)return;
        slot.innerHTML='<div class="toast sx-prompt" role="status">How was that? <button type="button" id="sxFbYes">Send feedback</button><button type="button" id="sxFbNo" aria-label="Dismiss">&times;</button></div>';
        const gone=()=>{slot.innerHTML='';};
        document.getElementById('sxFbYes').onclick=()=>{gone();openFeedback('general_feedback');};document.getElementById('sxFbNo').onclick=gone;
        clearTimeout(state.toastTimer);state.toastTimer=setTimeout(gone,9000);
      },3500);
    }
    const sxStyle=document.createElement('style');sxStyle.id='sxV3Style';sxStyle.textContent=`
      #swipeProgress{display:flex;align-items:center;justify-content:center;overflow:hidden}.sx-punching{font-weight:900;font-size:20px;color:#2a2000;letter-spacing:.2px;animation:sxPulse 1s ease-in-out infinite}@keyframes sxPulse{50%{opacity:.55}}
      .auth-link{display:block;margin:10px auto 0;background:none;border:0;color:var(--muted,#a7b6c8);font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:3px;cursor:pointer;padding:8px 10px}
      .auth-link:hover{color:#fff}
      .auth-or{display:flex;align-items:center;gap:12px;margin:14px 2px 4px;color:var(--muted,#a7b6c8);font-size:13px}.auth-or:before,.auth-or:after{content:'';flex:1;height:1px;background:rgba(255,255,255,.16)}
      .auth-google{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:10px}.auth-google svg{flex:none}.auth-link:focus-visible{outline:2px solid #FFCB23;outline-offset:2px}
      #liveLogin+#liveAuthToggle.btn{margin-top:10px}
      .train-overlay{animation:sxFade .18s ease-out both}.train-overlay.sx-warm{opacity:.01;pointer-events:none}
      .train-overlay .train{left:-390px!important;animation:sxRoll 2.6s linear forwards!important;will-change:transform;backface-visibility:hidden}
      @keyframes sxRoll{from{transform:translate3d(0,0,0)}to{transform:translate3d(var(--sx-run,1200px),0,0)}}
      @keyframes sxFade{from{opacity:0}to{opacity:1}}
      @media (prefers-reduced-motion:reduce){.train-overlay .train{animation-duration:.01s!important}}
      @media (max-width:760px){.toast{bottom:auto!important;top:max(12px,env(safe-area-inset-top))}}
      .toast.sx-prompt{display:flex;align-items:center;gap:10px}.toast.sx-prompt button{font:inherit;color:#FFCB23;background:none;border:0;text-decoration:underline;cursor:pointer;padding:2px 4px}.toast.sx-prompt button:last-child{text-decoration:none;font-size:18px;line-height:1}
      .sx-welcome{position:fixed;inset:0;z-index:600;background:#061423;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;color:#fff;cursor:pointer;animation:sxFade .35s ease-out both;transition:opacity .4s ease}
      .sx-welcome.out{opacity:0;pointer-events:none}.sx-welcome img{width:min(78vw,420px);height:auto;border-radius:10px}
      .sx-welcome h1{margin:6px 0 0;font-size:clamp(26px,6vw,40px);line-height:1.1}.sx-welcome p{margin:0;max-width:30em;font-size:clamp(16px,3.8vw,20px);color:#d5e0ec}.sx-welcome small{margin-top:14px;color:#7f93a8}
      .sx-intro{position:fixed;inset:0;z-index:500;display:flex;align-items:center;justify-content:center;padding:16px}
      .sx-intro .backdrop{position:absolute;inset:0;background:rgba(2,8,16,.78)}.sx-intro .modal{position:relative!important;inset:auto!important;transform:none!important;margin:0!important;max-height:90vh;overflow:auto;width:min(94vw,480px);background:#0b1a2b;border:1px solid #2a4a6b;border-radius:18px;padding:20px}
      .sx-intro h2{margin:0 0 6px}.sx-lead{margin:0 0 10px;font-size:16px}.sx-steps{margin:0 0 12px;padding-left:20px;display:grid;gap:8px;line-height:1.35}
      .sx-nomoney{border:1px solid #bb9b62;background:#342c24;color:#ffe6b5;border-radius:12px;padding:10px 12px;margin:0 0 14px;font-size:14px;line-height:1.35}`;
    document.head.appendChild(sxStyle);
    // Safety net: a yellow fill that is not being dragged, not finishing and not waiting on a purchase must never stay on screen.
    setInterval(()=>{const f=document.getElementById('swipeProgress'),w=window.__sxSwipe;if(!f||f.style.opacity!=='1')return;if(state.purchaseBusy||(w&&(w.active||Date.now()<w.until)))return;f.style.transition='height .18s ease,opacity .18s ease';f.style.opacity='0';f.style.height='0';f.innerHTML='';dlog('sweep');},700);
    showWelcome();
    function renderShell(){
      if(!state.rows.length){state.rows=rememberedMarkets();state.board=new Map(state.rows.map(r=>[r.market_id,r]));}
      main.removeAttribute('data-account-page');
      main.innerHTML='<div class="pagehead"><div><h1>Markets</h1><p id="liveUser"></p></div></div><div class="ticker"><span>\u25cf <strong>LIVE MTA DATA</strong> \u00b7 Virtual Tokens</span></div><section class="shell-section"><div class="section-label"><h2>Choose Your Line</h2><span class="dashes"></span></div><div class="routebar"><span class="roundel" style="--bg:#00933C;--fg:white">6</span></div><div class="chiprow"><span class="chip is-on">Next Train</span></div></section><section class="shell-section"><div class="section-label"><h2>Available Markets</h2><span class="dashes"></span><button id="liveRefresh" class="tiny-action">Refresh</button></div><p id="liveStatus" role="status">Loading live markets\u2026</p><div id="liveCards" class="cards"></div><p class="fineprint">Virtual Tokens only. Independent of the MTA. Arrival evidence is evaluated using provisional rules.</p></section>';
      setChrome('in');const signOut=document.getElementById('liveLogout');if(signOut)signOut.hidden=false;
      document.getElementById('liveRefresh').onclick=()=>refresh();
      const sections=[...main.querySelectorAll('section.shell-section')];
      sections.forEach(el=>el.dataset.liveLines='true');
      const portfolio=document.createElement('section');
      portfolio.id='livePortfolio';portfolio.className='shell-section';portfolio.hidden=true;
      main.appendChild(portfolio);
      const nav=document.querySelector('.sticky-nav');nav.hidden=false;
      document.getElementById('bottomNav').innerHTML='<button class="navitem is-on" id="liveLinesNav" aria-current="page"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v12H5ZM5 11h14M8 16h2m4 0h2M7 21l2-3m8 3-2-3"/></svg><span>Markets</span></button><button class="navitem" id="livePortfolioNav" aria-current="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M3 10h18m-12-4V4h6v2m-4 9h4"/></svg><span>Portfolio</span></button>';
      document.getElementById('liveLinesNav').onclick=()=>switchTab('lines');
      document.getElementById('livePortfolioNav').onclick=()=>switchTab('portfolio');
      const me=document.createElement('section');me.id='liveMe';me.hidden=true;main.appendChild(me);
      const meNav=document.createElement('button');meNav.className='navitem';meNav.id='liveMeNav';meNav.setAttribute('aria-current','false');meNav.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><span>Me</span>';meNav.onclick=()=>switchTab('me');document.getElementById('bottomNav').append(meNav);
      for(const [tab,label,path] of [['crew','Crew','<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/><path d="M16 3.2a4 4 0 0 1 0 7.6"/>'],['ranks','Ranks','<path d="M3 21h18M5 21V12h4v9M10 21V4h4v17M15 21V9h4v12"/>']]){
        const section=document.createElement('section');section.id='live'+(tab==='crew'?'Crew':'Ranks');section.hidden=true;main.append(section);
        const b=document.createElement('button');b.className='navitem';b.id=section.id+'Nav';b.setAttribute('aria-current','false');b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg><span>'+label+'</span>';b.onclick=()=>switchTab(tab);document.getElementById('bottomNav').insertBefore(b,meNav);
      }
      const socialStyle=document.createElement('style');socialStyle.id='liveSocialStyle';socialStyle.textContent='#liveMe,#liveCrew,#liveRanks{min-width:0;max-width:100%}#liveMe .profile-hero>div{flex:1;min-width:0;overflow-wrap:anywhere}#liveMe .profile-hero h2{overflow-wrap:anywhere;word-break:break-word}#liveMe .profile-hero .roundel{flex-shrink:0}#liveMe .inputrow,#liveCrew .inputrow{display:flex;gap:10px;min-width:0;align-items:center}#liveMe .inputrow .field,#liveCrew .inputrow .field{flex:1;width:0;min-width:0}#liveCrew .rank-row,#liveRanks .rank-row{min-width:0}#liveCrew .rank-row .name,#liveRanks .rank-row .name{min-width:0;overflow-wrap:anywhere;flex:1}#liveCrew .score,#liveRanks .score{white-space:nowrap}#liveCrew .field{max-width:100%}#liveCrew .live-member-actions{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 12px}#liveCrew .crew-title h2{overflow-wrap:anywhere;min-width:0}#liveCrew .live-social-form{margin-top:12px}#liveCrew .live-invite-code{overflow-wrap:anywhere;user-select:all}#liveCrew[hidden],#liveRanks[hidden],#liveMe[hidden]{display:none!important}#liveCrew .rank-row,#liveRanks .rank-row{grid-template-columns:30px 30px minmax(0,1fr) max-content;gap:8px;align-items:center;padding:10px 4px}#liveRanks .rank-row.crew-rank{grid-template-columns:30px minmax(0,1fr) max-content}#liveCrew .rank-row .name,#liveRanks .rank-row .name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal;font-size:14px}#liveCrew .rank-row .roundel,#liveRanks .rank-row .roundel{width:28px;height:28px;flex-shrink:0}#liveMe .avatar-grid{display:flex;flex-wrap:wrap;gap:7px}#liveMe .avatar-grid button{border:1px solid transparent;border-radius:50%;padding:4px;background:transparent;cursor:pointer}#liveMe .avatar-grid button[aria-pressed=true]{border-color:#FFCB23;background:#273a50}#liveMe .reward-row{display:grid;grid-template-columns:20px minmax(0,1fr) max-content;gap:9px;align-items:start;padding:9px 0}#liveMe .reward-check{font-size:19px;color:#83d6b2;line-height:1.2}#liveMe .reward-check.pending{color:#a7b6c8}#liveMe .reward-info{border:1px solid #59718a;border-radius:10px;padding:12px;margin:8px 0 12px}#liveMe .reward-info p{margin:8px 0}';document.head.append(socialStyle);
      state.tab='lines';
      const brand=document.querySelector('header .brand');if(brand){brand.style.cursor='pointer';brand.setAttribute('role','button');brand.tabIndex=0;brand.onclick=()=>{if(state.token)switchTab('lines');};brand.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(state.token)switchTab('lines');}};}
      const panel=document.createElement('div');panel.id='livePurchase';panel.hidden=true;(restored?document.getElementById('overlays'):main).appendChild(panel);
      if(restored)restoreLines();
      const fbBar=document.createElement('div');fbBar.id='liveFeedbackBar';fbBar.className='foot';fbBar.hidden=false;fbBar.style.display='block';fbBar.innerHTML='<button type="button" id="liveFbSend">Send Feedback</button> \u00b7 <button type="button" id="liveFbBug">Report an Issue</button> \u00b7 <button type="button" id="liveHowTo">How It Works</button>';main.appendChild(fbBar);
      fbBar.querySelector('#liveFbSend').onclick=()=>openFeedback('general_feedback');fbBar.querySelector('#liveFbBug').onclick=()=>openFeedback('bug');fbBar.querySelector('#liveHowTo').onclick=()=>showIntro(true);
      const notice=document.createElement('p');notice.id='liveTradeNotice';notice.setAttribute('role','status');main.insertBefore(notice,main.querySelector('.ticker'));
    }
    async function logout(message='Signed out.') {
      if(state.purchaseBusy||state.purchase?.uncertain||authSigningOut)return;
      authSigningOut=true;const button=document.getElementById('liveLogout');if(button)button.disabled=true;
      try{const {error}=await authClient.auth.signOut({scope:'local'});if(error)throw error;clearLocalSession(message);}
      catch(e){showToast('Sign out could not be confirmed. Please retry.');}
      finally{authSigningOut=false;if(button)button.disabled=false;}
    }
    function clearLocalSession(message){
      authUserId=null;lineConfig.clear();configSignature='';selectedRoute='ALL';selectedType='All Types';stationSearch?.reset();commutes=[];commuteStore=null;selectedCommute='';selectedStop='';commuteSignature='';stopCommuteMotion?.();stopCommuteMotion=null;document.getElementById('liveCommuteForm')?.remove();
      document.getElementById('livePurchase')?.remove();document.body.classList.remove('modal-open');
      const token=state.token;state.generation++;state.token=null;state.rows=[];state.board.clear();clearTimeout(state.toastTimer);const toastSlot=document.getElementById('toastSlot');if(toastSlot)toastSlot.innerHTML='';state.settlementSeen=null;state.expandedTickets.clear();state.evidenceTickets.clear();state.player=null;state.error='';state.updated=null;state.busy=false;state.tickets=null;state.portfolioError='';state.portfolioBusy=false;state.tab='lines';state.portfolioTab='active';state.txRows=null;state.txFilter='ALL';state.txBusy=false;state.txMore=false;state.txError='';state.txEpoch++;state.txExpanded.clear();state.txUpdated=0;state.purchase=null;state.purchaseBusy=false;state.notice='';state.rewards=null;state.referrals=null;state.avatarLine="6";state.receipts=null;state.avatarBusy=false;state.rewardInfo=false;state.meBusy=false;state.meError='';state.meDraft=null;state.accountEmail='';state.rewardBusy=false;state.socialEpoch++;state.socialBusy=false;state.crews=[];state.crewRows=[];state.rankRows=[];state.crewId=null;state.inviteCode='';state.crewSettings=false;state.socialError='';document.getElementById('liveSocialStyle')?.remove();document.getElementById('weeklyCelebrate')?.remove();
      document.getElementById('headerBalance').textContent='\u2014';signInView(message);


    }
    function visibleRows(){
      const now=Date.now()+state.offset;
      return state.error?[]:state.rows.filter(r=>lineConfig.get(r.route)?.enabled===true&&Date.parse(r.lock_at)>now&&r.quotes.YES&&r.quotes.NO&&['YES','NO'].every(side=>Date.parse(r.quotes[side].quote_expires_at)+30000>now));
    }
    const tradable=r=>['YES','NO'].every(side=>Date.parse(r.quotes[side].quote_expires_at)>Date.now()+state.offset);
    // Quotes are replaced in batches about every 30 s, with a few seconds between batches. Keep the last odds on the board
    // through that gap. Buying still needs an unexpired quote: the ticket checks that separately.
    const QUOTE_GAP_MS=15000;
    const steady=(r,now)=>r.current!==false||now-(r.seen||0)<QUOTE_GAP_MS;
    // The last markets seen in this tab. Opening a market shows these prices at once while the next ones load.
    const MARKET_CACHE='sx_last_markets_v1';
    function rememberMarkets(rows){try{sessionStorage.setItem(MARKET_CACHE,JSON.stringify({at:Date.now(),rows,lines:[...lineConfig.values()]}));}catch{}}
    function rememberedMarkets(){
      try{
        const saved=JSON.parse(sessionStorage.getItem(MARKET_CACHE));
        if(!saved||!Array.isArray(saved.rows)||!(Math.abs(Date.now()-saved.at)<45000))return [];
        if(!lineConfig.size)applyLineConfig({lines:saved.lines});
        return saved.rows.map(r=>({...r,current:false}));
      }catch{return [];}
    }
    function renderRows(){
      if(restored)return renderClassicRows();
      if(!state.token||!document.getElementById('liveCards')||state.tab!=='lines')return;
      const now=Date.now()+state.offset, rows=visibleRows();
      document.getElementById('liveStatus').textContent=state.error||(!state.updated?'Loading live markets...':rows.length?rows.length+' live markets | Updated '+time(state.updated)+' ET':'No fresh tradable markets right now. Checking again automatically.');
      document.getElementById('liveCards').innerHTML=rows.map((r,i)=>{
        const lock=Math.max(0,Math.ceil((Date.parse(r.lock_at)-now)/1000));
        return '<article class="market-card"><div class="card-flex"><div class="card-info"><div class="card-question">'+classicBullet(r.route,'small')+'<span class="card-title">'+safe(r.question)+'</span></div><div class="card-meta">'+safe(r.station)+' | '+safe(r.direction)+' | Locks in '+Math.floor(lock/60)+':'+String(lock%60).padStart(2,'0')+'</div></div><div class="card-side-buttons">'+['YES','NO'].map(side=>'<button class="pricebtn '+(side==='NO'?'no':'')+'" data-market="'+i+'" data-pick="'+side+'" '+(state.purchase?'disabled':'')+'>'+side+' <b>'+fmt(r.quotes[side].ask_ppm)+'</b></button>').join('')+'</div></div></article>';
      }).join('');
      document.getElementById('liveCards').querySelectorAll('[data-pick]').forEach(btn=>btn.onclick=()=>openPurchase(rows[Number(btn.dataset.market)],btn.dataset.pick));
      updatePurchase();
    }
    function groupMarkets(raw){
      const grouped=new Map(),invalid=new Set();
      for(const q of raw){
        const r=q.rule_snapshot||{};
        if(!['test','p5_beta','lt_beta'].includes(r.environment)||!Object.hasOwn(routeColors,r.route_id)||r.route_id==='ALL'||!r.research_market_id||!['YES','NO'].includes(q.side)||!Number.isInteger(q.ask_ppm)||q.ask_ppm<1||q.ask_ppm>999999||!q.quote_id||!q.market_id||!Number.isFinite(Date.parse(q.quote_expires_at))||!Number.isFinite(Date.parse(q.lock_at)))continue;
        const originalCode=r.market_type||'NEXT_TRAIN',currentCode=q.current_market_type??originalCode;
        if(currentCode!==originalCode&&!(originalCode==='UPCOMING_TRAIN'&&currentCode==='NEXT_TRAIN')){invalid.add(q.market_id);continue;}
        const next={market_id:q.market_id,question:r.question||q.market_name,station:r.station_name,direction:r.direction,route:r.route_id,stop:r.stop_id,type:typeLabel(currentCode),originalType:typeLabel(originalCode),lock_at:q.lock_at,outcome_deadline:q.outcome_deadline,quotes:{}};
        if(!grouped.has(q.market_id))grouped.set(q.market_id,next);
        const m=grouped.get(q.market_id);
        if(m.quotes[q.side]||['question','station','direction','route','stop','type','originalType','lock_at','outcome_deadline'].some(k=>m[k]!==next[k])){invalid.add(q.market_id);continue;}
        m.quotes[q.side]=q;
      }
      return [...grouped.values()].filter(r=>!invalid.has(r.market_id)&&r.quotes.YES&&r.quotes.NO);
    }
    function openPurchase(r,side){
      if(restored)return openClassic(r,side);
      if(!r||state.purchase||state.purchaseBusy)return;
      const q=r.quotes[side];if(!q)return;
      state.purchase={market:r,side,quote:q,stake:10,key:crypto.randomUUID(),uncertain:false};
      const el=document.getElementById('livePurchase');el.hidden=false;
      el.innerHTML='<section class="shell-section" style="border:2px solid #b89a50;padding:16px;margin:12px 0"><div class="section-label"><h2>Punch Your Ticket</h2><button class="tiny-action" id="liveCancel">Cancel</button></div><p>'+safe(r.question)+'</p><p><strong>'+side+' | '+fmt(q.ask_ppm)+'</strong></p><label for="liveStake">Stake (10-250 Tokens)</label><input class="field" type="number" id="liveStake" value="10" min="10" max="250" step="1" inputmode="numeric"><div class="chiprow">'+[10,25,50,100,250].map(n=>'<button class="chip" data-stake="'+n+'">'+n+' T</button>').join('')+'</div><p id="liveReturn"></p><p id="liveQuoteStatus" role="status"></p><label for="livePunch">Swipe to punch (slide all the way right)</label><input id="livePunch" type="range" min="0" max="100" value="0" style="width:100%;accent-color:#00933c;touch-action:pan-y"><button class="btn fill" id="liveConfirm" type="button">Confirm Prediction</button><button class="btn" id="liveRetry" hidden type="button">Retry same request</button><p class="fineprint">Virtual Tokens only. Your quoted price never changes silently. If it expires, select a fresh quote.</p></section>';
      const stake=document.getElementById('liveStake');stake.oninput=()=>{state.purchase.stake=Number(stake.value);updatePurchase();};
      el.querySelectorAll('[data-stake]').forEach(b=>b.onclick=()=>{stake.value=b.dataset.stake;stake.oninput();});
      document.getElementById('liveCancel').onclick=()=>closePurchase();
      document.getElementById('livePunch').onchange=e=>{if(Number(e.target.value)===100)submitPurchase();else e.target.value=0;};
      document.getElementById('liveConfirm').onclick=()=>submitPurchase();
      document.getElementById('liveRetry').onclick=()=>submitPurchase(true);
      updatePurchase();el.scrollIntoView({block:'nearest',behavior:'smooth'});
    }
    function closePurchase(){
      if(state.purchaseBusy||state.purchase?.uncertain)return;
      state.purchase=null;document.body.classList.remove('modal-open');const el=document.getElementById('livePurchase');if(el){el.hidden=true;el.innerHTML='';}clearMarketAddress();renderRows();
    }
    function purchaseValid(p){
      if(!p.quote)return false;
      const now=Date.now()+state.offset;
      const current=visibleRows().find(r=>r.market_id===p.market.market_id)?.quotes[p.side];
      return !state.error&&current?.quote_id===p.quote.quote_id&&Date.parse(p.quote.quote_expires_at)>now&&Number.isInteger(p.stake)&&p.stake>=10&&p.stake<=250&&p.stake*100<=Number(state.player?.available_minor);
    }
    // True while the player may carry on with a ticket, even for the few seconds when the last quote has expired and the
    // next has not arrived. Nothing is bought on an expired quote: punchTicket waits for the next one.
    function canPunch(p){
      if(!p.quote)return false;
      const row=visibleRows().find(r=>r.market_id===p.market.market_id);
      return !state.error&&!!row?.quotes[p.side]&&steady(row,Date.now()+state.offset)&&Number.isInteger(p.stake)&&p.stake>=10&&p.stake<=250&&p.stake*100<=Number(state.player?.available_minor);
    }
    const PUNCH_WAIT_MS=12000,PUNCH_POLL_MS=700;
    function punchTicket(p){
      if(state.purchase!==p||state.purchaseBusy||p.uncertain||p.failure||p.waiting||!canPunch(p))return;
      if(purchaseValid(p)){submitPurchase();return;}
      p.waiting={ask:p.quote.ask_ppm,until:Date.now()+PUNCH_WAIT_MS};
      // Nothing has been sent yet, so the yellow screen comes down and the ticket says what it is waiting for.
      resetFill();updateClassic();
      if(p.waiting)refresh();
    }
    function settlePunch(p,row){
      const q=row?.quotes[p.side],action=window.SubwayMarketUI.quoteAction(p.waiting.ask,q,Date.now()+state.offset);
      if(action==='wait'){
        if(Date.now()<p.waiting.until)return;
        p.waiting=null;resetFill();p.failure='No new price arrived. No Tokens deducted. Please try again.';
        setTimeout(()=>{if(state.purchase===p&&p.failure&&!state.purchaseBusy){p.failure='';updateClassic();}},2500);
        return;
      }
      const agreed=p.waiting.ask;p.waiting=null;
      if(action==='ask'){priceOffer(p,q);return;}
      p.improved=q.ask_ppm<agreed;p.quote=q;p.market=row;p.key=crypto.randomUUID();
      flashFill();submitPurchase();if(!state.purchaseBusy)resetFill();
    }
    function updatePurchase(){
      if(restored)return updateClassic();
      const p=state.purchase;if(!p||!document.getElementById('livePunch'))return;
      const valid=purchaseValid(p), gross=Math.floor(p.stake*100*1000000/p.quote.ask_ppm+0.5);
      document.getElementById('liveReturn').textContent=Number.isInteger(p.stake)&&p.stake>=10&&p.stake<=250?'Potential return: '+tokens(gross)+' | Potential profit: '+signed(gross-p.stake*100):'Enter a valid stake.';
      document.getElementById('liveQuoteStatus').textContent=state.purchaseBusy?'Submitting...':p.uncertain?'Result unknown. Retry the same request to avoid a duplicate ticket.':p.failure||(!valid?'Quote changed, expired, or stake unavailable. Cancel and choose a fresh quote.':'Quote expires '+time(p.quote.quote_expires_at)+' ET');
      for(const id of ['livePunch','liveConfirm'])document.getElementById(id).disabled=!valid||state.purchaseBusy||p.uncertain||!!p.failure;
      document.getElementById('liveCancel').disabled=state.purchaseBusy||p.uncertain;
      document.getElementById('liveRetry').hidden=!p.uncertain;document.getElementById('liveRetry').disabled=state.purchaseBusy;
      document.getElementById('liveStake').disabled=state.purchaseBusy||p.uncertain;
      document.getElementById('livePurchase').querySelectorAll('[data-stake]').forEach(b=>b.disabled=state.purchaseBusy||p.uncertain);
    }
    const ticketRef=id=>'#'+String(id||'').replace(/-/g,'').slice(0,8).toUpperCase();
    function setPunching(on){const f=document.getElementById('swipeProgress');if(!f)return;f.innerHTML=on?'<span class="sx-punching">Punching your ticket…</span>':'';}
    // The full yellow screen, for a ticket sent without a swipe because it had to wait for a price.
    function flashFill(){const f=document.getElementById('swipeProgress');if(f)Object.assign(f.style,{transition:'none',left:'0',bottom:'0',width:'100vw',height:'100dvh',borderRadius:'0',opacity:'1'});}
    function resetFill(){const f=document.getElementById('swipeProgress');if(f){f.style.opacity='0';f.style.height='0';f.innerHTML='';}}
    async function findPlacedTicket(p,since){
      try{const rows=await rpc('get_my_portfolio',state.token);
        const hit=(Array.isArray(rows)?rows:[]).find(t=>t.market_id===p.market.market_id&&t.side===p.side&&Date.parse(t.accepted_at)>=since-20000);
        return hit?hit.ticket_id:null;}catch{return null;}
    }
    function completePurchase(id,p,gen){
      state.purchaseBusy=false;p.uncertain=false;closePurchase();resetFill();if(restored)showClassicTrain(p.market.route);
      if(state.settlementSeen)state.settlementSeen.set(id,'OPEN');
      showToast('Ticket punched! '+p.side+(p.improved?' at a better price, '+fmt(p.quote.ask_ppm):'')+' | '+tokens(p.stake*100));
      // Update the Token count right away from what we know; do heavy re-renders after the train finishes.
      const prior=Number(state.player?.available_minor);
      if(Number.isFinite(prior))document.getElementById('headerBalance').textContent=((prior-p.stake*100)/100).toLocaleString('en-US',{maximumFractionDigits:0});
      state.player=null;state.portfolioTab='active';state.tickets=null;
      setTimeout(()=>{if(gen!==state.generation)return;switchTab('lines');refresh();refreshPortfolio();void checkReferral();},restored?2800:0);
      maybeFeedbackPrompt();
    }
    async function submitPurchase(retry=false){
      const p=state.purchase;if(!p||state.purchaseBusy||(!retry&&(!purchaseValid(p)||p.uncertain||p.failure))||(retry&&!p.uncertain))return;
      const gen=state.generation,startedAt=Date.now();dlog('submit');state.purchaseBusy=true;updatePurchase();setPunching(true);
      let wd;const watchdog=new Promise((_,rej)=>{wd=setTimeout(()=>rej(Object.assign(new Error('timeout'),{timeout:true})),12000);});
      try{
        const id=await Promise.race([rpc('purchase_my_prediction',state.token,{p_request_key:p.key,p_quote:p.quote.quote_id,p_stake_minor:p.stake*100}),watchdog]);
        clearTimeout(wd);
        if(gen!==state.generation&&state.purchase!==p)return;
        if(typeof id!=='string'||!id)throw Error('Unconfirmed purchase');
        completePurchase(id,p,state.generation);
      }catch(e){
        clearTimeout(wd);dlog('err',(e.status||'')+' '+String(e.detail||e.message||'').slice(0,40));
        if(gen!==state.generation&&state.purchase!==p)return;
        if(/beta membership required/i.test(e.detail||'')){state.purchaseBusy=false;p.uncertain=false;closePurchase();betaFullView(true);return;}
        if(e.status===400||e.status===409||e.status===422||e.status===403||e.status===500&&!!e.detail&&/^[A-Z]/.test(e.detail)&&e.detail.length<80){p.uncertain=false;p.failure=purchaseFailureMessage(e.detail);refresh();
          // Never leave the ticket stuck on a failure message: after a moment, allow another try with a fresh request.
          setTimeout(()=>{if(state.purchase===p&&p.failure&&!state.purchaseBusy){p.failure='';p.key=crypto.randomUUID();updateClassic();}},2500);}
        else{
          // Unknown result: check whether the ticket actually exists before asking the player to retry.
          p.uncertain=true;
          const found=await findPlacedTicket(p,startedAt);
          if(found&&state.purchase===p){completePurchase(found,p,state.generation);return;}
        }
      }finally{clearTimeout(wd);if(gen===state.generation||state.purchase===p){state.purchaseBusy=false;resetFill();updatePurchase();}}
    }
    async function refresh(){
      if(beta.full&&!beta.is_member)return;
      if(!state.token||state.busy||state.rewardBusy||document.hidden||state.tab!=='lines')return;
      syncCommutes();
      const gen=state.generation,token=state.token;state.busy=true;
      
      try{
        const [rows,players,config]=await Promise.all([rpc('get_open_markets',token),rpc('get_my_player',token),rpc('get_gameplay_line_config',token)]);
        if(gen!==state.generation)return;
        if(!Array.isArray(rows)||!Array.isArray(players)||players.length!==1)throw Error('Unexpected response');
        if(state.tab!=='lines')return;
        state.player=players[0];
        applyLineConfig(config);
        {const nowMs=Date.now()+state.offset,fresh=groupMarkets(rows),ids=new Set(fresh.map(r=>r.market_id));for(const r of fresh){r.seen=nowMs;r.current=true;}
          for(const r of state.rows)if(!ids.has(r.market_id)&&Date.parse(r.lock_at)>nowMs&&nowMs-(r.seen||0)<45000)fresh.push({...r,current:false});
          state.rows=fresh;rememberMarkets(fresh);window.sxLog?.board(true,fresh);}
        state.board=new Map(state.rows.map(r=>[r.market_id,r]));
        state.updated=new Date(Date.now()+state.offset).toISOString();state.error='';
        document.getElementById('liveUser').textContent=state.player.username+' \u00b7 Beta';
        document.getElementById('headerBalance').textContent=(Number(state.player.available_minor)/100).toLocaleString('en-US',{maximumFractionDigits:0});
      }catch(e){
        if(gen!==state.generation)return;
        window.sxLog?.board(false);
        if(e.status===401){state.error='Session temporarily unavailable. Reconnecting...';return;}
        state.error='Live data unavailable. Retrying automatically.';document.getElementById('headerBalance').textContent='\u2014';
      }finally{if(gen===state.generation){state.busy=false;renderRows();}}
    }
    const tokens=v=>v==null||!Number.isFinite(Number(v))?'\u2014':(Number(v)/100).toLocaleString('en-US',{maximumFractionDigits:0})+' T';
    const signed=v=>v==null||!Number.isFinite(Number(v))?'\u2014':(Number(v)>0?'+':'')+tokens(v);
    const tone=v=>v==null?'':Number(v)>0?'up':Number(v)<0?'down':'';
    const dateTime=v=>v?new Date(v).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET':'\u2014';
    const completed=t=>['WON','LOST','VOIDED','CASHED_OUT'].includes(t.status);
    function scrollTop(smooth=false){window.scrollTo({top:0,left:0,behavior:smooth?'smooth':'instant'});document.scrollingElement?.scrollTo({top:0,left:0,behavior:smooth?'smooth':'instant'});}
    function switchTab(tab){
      const same=tab===state.tab;
      if(tab!=='lines'&&state.purchase){if(state.purchaseBusy||state.purchase.uncertain)return;closePurchase();}
      if(tab!=='crew'){state.crewSettings=false;document.getElementById('liveCrewSettings')?.close();}
      state.tab=tab;
      main.toggleAttribute('data-account-page',tab!=='lines');
      document.querySelectorAll('[data-lr-tab]').forEach(button=>button.setAttribute('aria-current',button.dataset.lrTab===tab?'page':'false'));
      scrollTop(same);
      main.querySelector('.pagehead h1').textContent=({lines:'Markets',portfolio:'Portfolio',me:'Me',crew:'Crew',ranks:'Ranks'})[tab];
      main.querySelectorAll('[data-live-lines]').forEach(el=>el.hidden=tab!=='lines');
      main.querySelector('.ticker').hidden=tab!=='lines';
      document.getElementById('livePortfolio').hidden=tab!=='portfolio';document.getElementById('liveMe').hidden=tab!=='me';document.getElementById('liveCrew').hidden=tab!=='crew';document.getElementById('liveRanks').hidden=tab!=='ranks';
      for(const [id,name] of [['liveLinesNav','lines'],['livePortfolioNav','portfolio'],['liveMeNav','me'],['liveCrewNav','crew'],['liveRanksNav','ranks']]){
        const el=document.getElementById(id);el.classList.toggle('is-on',tab===name);el.setAttribute('aria-current',tab===name?'page':'false');
      }
      if(tab==='portfolio'){renderPortfolio();refreshPortfolio();if(state.portfolioTab==='transactions')loadTransactions();}else if(tab==='me'){renderMe();refreshMe();refreshPortfolio();}else if(tab==='crew'||tab==='ranks'){refreshSocial();}else{renderRows();refresh();}
    }
    const minor=v=>v==null||!Number.isFinite(Number(v))?NaN:Number(v);
    const signedCash=v=>Number.isFinite(minor(v))?`<span class="live-signed-money">${minor(v)!==0?'<span>'+(minor(v)>0?'+':'\u2212')+'</span>':''}${cash(Math.abs(minor(v)))}</span>`:'\u2014';
    function ticketEvidence(t){
      const e=t.evidence||{}, a=e.arrival_evidence||{};
      if(e.model_version==='p3-beta-v1-2026-12-01'){
        const descriptions={target_stop:'A train was seen stopped at the station before the deadline, so it made it on time.',downstream:'The train was seen past this station before the deadline, so it made it on time.',anchor_and_proof:'The train was still on its way before the deadline and was confirmed arriving afterward, so it was late.'};
        const voidReasons={no_anchor:'We did not see this train approaching the station before the deadline, so we could not tell if it made it in time.',no_later_proof:'We could not confirm what the train did after the deadline, so this one was too close to call.',raw_gap:'The MTA live feed had a gap while this train was moving, so we could not track it reliably.',snapshot_gap:'The MTA live feed paused for too long while this train was moving, so we could not track it reliably.',upstream_after_arrival:'The MTA data for this train did not line up, so we could not tell when it arrived.'};
        const reason=String(t.reason_code||''),parts=reason.split(',').map(x=>x.trim()).filter(Boolean);
        const knownVoid=t.outcome==='VOID'&&parts.length>0&&parts.every(x=>voidReasons[x]);
        const unknownVoid=t.outcome==='VOID'&&!knownVoid;
        const description=t.outcome==='VOID'?(knownVoid?voidReasons[parts[0]]:'Something went wrong with this one, so it was voided. Contact us and we can look into it.'):(descriptions[reason]||'The recorded evidence was evaluated using the versioned arrival rules.');
        const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})+' ET':null;
        const proof=stamp(e.proof_observed_at),decision=stamp(e.decision_at);
        return `<p>${safe(description)}${t.outcome==='VOID'?' Your Tokens were refunded.':''}</p>${unknownVoid?`<button type="button" class="auth-link" data-contact-ticket="${safe(t.ticket_id)}">Contact us about this ticket</button>`:''}<div class="rule"><strong>Outcome:</strong> ${safe(t.outcome||'Not supplied')}</div>${proof?`<div class="rule"><strong>Evidence observed:</strong> ${safe(proof)}</div>`:''}${decision?`<div class="rule"><strong>Decision recorded:</strong> ${safe(decision)}</div>`:''}<p class="fineprint">Source: MTA real-time observations. Evidence observation time is not necessarily the physical arrival time.</p>`;
      }
      if(!e.research_market_id)return '<p>This ticket was settled without live arrival evidence.</p>';
      const reason={WINDOW_BEFORE_DEADLINE:'The entire observed arrival window was at or before the prediction deadline.',WINDOW_AFTER_DEADLINE:'The entire observed arrival window was after the prediction deadline.',WINDOW_STRADDLES_DEADLINE:'The arrival window crossed the deadline, so the result was uncertain and the stake was refunded.',NO_STOPPED_EVIDENCE:'No qualifying stopped-train observation was available. The stake was refunded.',STOPPED_ONLY:'A stopped train was observed, but there was no qualifying preceding observation to establish arrival.',IDENTITY_CONFLICT:'The observations could not be confidently matched to the same train.',STOPPED_BEFORE_GENERATION:'The stopped observation predates market creation.'}[t.reason_code]||'The recorded evidence was evaluated using the versioned arrival rules.';
      return `<p>${safe(reason)}</p><div class="rule"><strong>Outcome:</strong> ${safe(t.outcome||'Not supplied')}</div>${a.window_start&&a.window_end?`<div class="rule"><strong>Observed arrival window:</strong> ${safe(dateTime(a.window_start))} to ${safe(dateTime(a.window_end))}</div>`:''}${a.estimated_arrival_at?`<div class="rule"><strong>Estimated arrival:</strong> ${safe(new Date(a.estimated_arrival_at).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit',second:'2-digit'}))} ET (estimate, not an exact verified arrival)</div>`:''}<p class="fineprint">Source: MTA real-time observations. Conservative rules; uncertain evidence is voided.</p>`;
    }
    const txKinds={OPENING_GRANT:['Welcome Bonus','+'],DAILY_GRANT:['Daily Reward','+'],WEEKLY_GRANT:['Weekly Reward','+'],REFERRAL_GRANT:['Referral Reward','+'],STAKE:['Prediction Placed','−'],WIN_PAYOUT:['Prediction Won','+'],VOID_REFUND:['Prediction Voided','↶'],CASH_OUT:['Cash Out','+'],CORRECTION:['Settlement Correction','•'],PROMOTIONAL_GRANT:['Promotional Reward','+']};
    function txDate(v){return new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date(v));}
    function transactionMarkup(card){
      const rows=state.txRows||[];let day='';
      const content=rows.map(t=>{
        const date=txDate(t.created_at),heading=date===day?'':`<h3 class="tx-date">${safe(date)}</h3>`;day=date;
        const [label,symbol]=txKinds[t.kind]||[String(t.kind||'Transaction').replace(/_/g,' '),'•'];
        const ticket=(state.tickets||[]).find(x=>x.ticket_id===t.ticket_id),expanded=state.txExpanded.has(t.transaction_id);
        const context=[t.station_name,t.prediction_side].filter(Boolean).join(' \u00b7 ');
        const timeLabel=new Date(t.created_at).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})+' ET';
        const icon=t.route_id&&t.ticket_id?classicBullet(t.route_id,'small'):`<span class="tx-symbol" aria-hidden="true">${safe(symbol)}</span>`;
        const amount=`<span class="${tone(t.delta_minor)}">${signedCash(t.delta_minor)}</span>`;
        return heading+`<div class="tx-entry"><button type="button" class="tx-row" ${t.ticket_id?`data-tx-detail="${safe(t.transaction_id)}" aria-expanded="${expanded}"`:'disabled'}>${icon}<span class="tx-description"><strong>${safe(label)}</strong><small>${(context?safe(context)+' &middot; ':'')+safe(timeLabel)}</small></span><span class="tx-amount"><strong>${amount}</strong><small class="tx-balance"><span>Balance:</span> ${cash(minor(t.balance_minor))}</small></span><span class="tx-chevron" aria-hidden="true">${t.ticket_id?`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#A7B6C8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${expanded?'M6 9l6 6 6-6':'M15 6l-6 6 6 6'}"/></svg>`:''}</span></button>${expanded&&t.ticket_id?`<div class="tx-detail">${ticket?card(ticket):`<p>${safe(t.market_name||'Prediction')} &middot; ${safe(context)}</p><p>Transaction recorded ${safe(dateTime(t.created_at))}</p>`}</div>`:''}</div>`;
      }).join('');
      return `<div class="tx-section"><div class="tx-heading"><h2>Token Activity</h2><select id="liveTxFilter" aria-label="Transaction filter" class="field tx-filter">${[['ALL','All Transactions'],['PREDICTIONS','Predictions'],['REWARDS','Rewards']].map(([v,l])=>`<option value="${v}" ${v===state.txFilter?'selected':''}>${l}</option>`).join('')}</select></div>${state.txError?`<p class="notice" role="status">${safe(state.txError)} <button class="tiny-action" id="liveTxRetry">Retry</button></p>`:''}${content||(!state.txBusy?'<div class="empty">No transactions yet.</div>':'')} ${state.txBusy?'<p class="fineprint" role="status">Loading transactions&hellip;</p>':state.txMore?'<button class="btn secondary fill" id="liveTxMore">Load More</button>':''}<button type="button" class="tiny-action" id="liveTxRefresh" ${state.txBusy?'disabled':''}>Refresh Transactions</button><p class="fineprint">All times Eastern. Balances reflect all transactions, including those hidden by filters. Token values are rounded for display.</p></div>`;
    }
    async function loadTransactions(append=false){
      if(!state.token||state.txBusy)return;
      const gen=state.generation,epoch=++state.txEpoch,filter=state.txFilter,tail=append?state.txRows?.at(-1):null;
      if(append&&!tail)return;
      state.txBusy=true;state.txError='';renderPortfolio();
      try{
        const page=await rpc('get_my_token_transactions',state.token,{p_filter:filter,p_limit:31,p_before_at:tail?.created_at??null,p_before_id:tail?.transaction_id??null});
        if(gen!==state.generation||epoch!==state.txEpoch)return;
        if(!Array.isArray(page))throw Error('Unexpected transaction response');
        const items=page.slice(0,30);state.txRows=append?[...state.txRows,...items.filter(t=>!state.txRows.some(x=>x.transaction_id===t.transaction_id))]:items;state.txMore=page.length>30;state.txUpdated=Date.now();
      }catch(e){if(gen===state.generation&&epoch===state.txEpoch)state.txError='Transaction history unavailable. Please retry.';}
      finally{if(gen===state.generation&&epoch===state.txEpoch){state.txBusy=false;renderPortfolio();}}
    }
    function openTransactions(){state.portfolioTab='transactions';if(state.tab==='portfolio'){renderPortfolio();loadTransactions();}else switchTab('portfolio');}
    const txStyle=document.createElement('style');txStyle.textContent=`#livePortfolio .segment.tx-tabs button{flex:1;min-width:0;padding:9px 4px;font-size:12px;white-space:normal} .tx-section{margin-top:18px}.tx-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.tx-heading h2{font-size:15px;margin:0;white-space:nowrap}.tx-filter{width:auto!important;min-width:0;font-size:12px;padding:7px 28px 7px 9px;appearance:none;-webkit-appearance:none;background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22m6 9 6 6 6-6%22 fill=%22none%22 stroke=%22%23dce7f0%22 stroke-width=%222.5%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22/%3E%3C/svg%3E');background-repeat:no-repeat;background-position:right 7px center;background-size:16px}.tx-date{font-size:12px;color:var(--muted,#a7b6c8);margin:16px 0 5px}.tx-entry{border-bottom:1px solid rgba(167,182,200,.18)}.tx-row{display:flex;width:100%;align-items:center;text-align:left;gap:9px;padding:12px 0;color:inherit;background:none;border:0;font:inherit}.tx-row:not(:disabled){cursor:pointer}.tx-row:disabled{opacity:1;cursor:default}.tx-symbol{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:rgba(167,182,200,.12);font-size:17px;flex:none}.tx-description{min-width:0;flex:1}.tx-description strong,.tx-amount strong{display:block;font-size:13px}.tx-description small,.tx-amount small{display:block;color:var(--muted,#a7b6c8);font-size:11px;margin-top:3px}.tx-amount{text-align:right;flex-shrink:0}.tx-amount .up{color:#4ade80}.tx-amount .down{color:#f87171}.tx-chevron{display:flex;align-items:center;justify-content:center;flex:0 0 16px;width:16px;color:#a7b6c8}.tx-detail{padding:0 0 10px}.tx-detail .ticket{margin-top:0}#liveTxMore{margin-top:12px}#liveTxRefresh{display:block;margin:12px auto 0}`;document.head.appendChild(txStyle);
    const portfolioStyle=document.createElement('style');
    portfolioStyle.textContent=`
      .app #main {min-width:0;max-width:100%;width:100%;box-sizing:border-box}
      #livePortfolio {width:100%;min-width:0;max-width:100%;box-sizing:border-box}
      #livePortfolio > *, #livePortfolio .ticket, #livePortfolio .tx-entry, #livePortfolio .tx-detail {min-width:0;max-width:100%;box-sizing:border-box}
      #livePortfolio .summary-grid {grid-template-columns:repeat(3,minmax(0,1fr));width:100%}
      #livePortfolio .summary-box {min-width:0;display:flex;flex-direction:column;justify-content:space-between}
      #livePortfolio .summary-box small {white-space:normal;overflow-wrap:anywhere}
      #livePortfolio .summary-box strong {min-width:0;white-space:normal;overflow-wrap:anywhere}
      #livePortfolio .summary-box .money-inline {max-width:100%;white-space:normal;justify-content:flex-start}
      #livePortfolio .summary-box .money-inline > span {min-width:0;overflow-wrap:anywhere}
      #livePortfolio .segment.tx-tabs {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));width:100%;overflow:visible}
      #livePortfolio .segment.tx-tabs button {width:100%;min-width:0;overflow-wrap:anywhere}
      #livePortfolio .ticket-top {display:grid;grid-template-columns:auto minmax(0,1fr) minmax(0,max-content);align-items:start}
      #livePortfolio .ticket-top .txt {min-width:0;overflow-wrap:anywhere}
      #livePortfolio .ticket-top .right {min-width:0;max-width:100%;text-align:right}
      #livePortfolio .ticket-top .right .badge {white-space:normal;overflow-wrap:anywhere}
      #livePortfolio .ticket-detail,#livePortfolio .history-explain {min-width:0;overflow-wrap:anywhere}
      #livePortfolio .detail-line {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
      #livePortfolio .detail-line strong {min-width:0;text-align:right;overflow-wrap:anywhere}
      #livePortfolio .tx-heading {min-width:0;flex-wrap:wrap}
      #livePortfolio .tx-filter {max-width:100%}
      #livePortfolio .tx-row {display:grid;grid-template-columns:30px minmax(0,1fr) minmax(0,max-content) 16px;gap:8px;box-sizing:border-box}
      #livePortfolio .tx-description {min-width:0;overflow-wrap:anywhere}
      #livePortfolio .tx-amount {min-width:0;max-width:100%;text-align:right;font-variant-numeric:tabular-nums}
      #livePortfolio .tx-amount .tx-balance {display:flex;align-items:center;justify-content:flex-end;gap:3px;flex-wrap:wrap}
      #livePortfolio .tx-chevron {width:16px;justify-self:end}
      #livePortfolio .tx-row > .roundel {width:30px;height:30px}
      @media(max-width:380px){#livePortfolio .summary-box{padding:8px 5px}#livePortfolio .summary-box strong{font-size:13px}#livePortfolio .tx-row{gap:5px}#livePortfolio .tx-amount strong{font-size:12px}}
      #liveAuthFeedback {margin:12px 0;padding:12px;border:1px solid #59718a;border-radius:10px;overflow-wrap:anywhere}
      #liveAuthFeedback.success {border-color:#49a678;color:#83d6b2}
      #liveAuthFeedback.error {border-color:#ad5364;color:#ffb5b5}
    `;document.head.appendChild(portfolioStyle);
    function renderPortfolio(){
      const el=document.getElementById('livePortfolio');if(!el||state.tab!=='portfolio')return;
      const all=state.tickets||[], history=all.filter(completed).sort((a,b)=>Date.parse(b.closed_at)-Date.parse(a.closed_at)), active=all.filter(t=>!completed(t));
      const ready=state.tickets!==null, risk=active.reduce((n,t)=>n+minor(t.stake_minor),0), balance=minor(state.player?.available_minor);
      const selected=state.portfolioTab==='active'?active:history;
      const detail=(label,value,cls='')=>`<div class="detail-line"><span>${safe(label)}</span><strong class="${cls}">${value}</strong></div>`;
      const card=t=>{
        const done=completed(t), id=safe(t.ticket_id), expanded=state.expandedTickets.has(t.ticket_id), ev=state.evidenceTickets.has(t.ticket_id);
        const status=done?t.status:['SUSPENDED','LOCKED','VERIFYING'].includes(t.market_status)?t.market_status:'AWAITING';
        const badge=t.status==='WON'?'win':t.status==='LOST'?'loss':done?'void':'pending';
        const question=safe(t.market_question||t.market_name||'Your prediction');
        const r=state.board.get(t.market_id), countdown=!done&&r&&status==='AWAITING'&&Date.parse(r.lock_at)>Date.now()?` \u00b7 Locks in ${lockText(r)}`:'';
        return `<div class="ticket" data-ticket="${id}"><div class="ticket-top">${classicBullet(t.route_id||'S','small')}<div class="txt"><h3>${question} \u00b7 <span class="pick-side">${safe(t.side)}</span></h3><p>${safe(t.station_name||'Subway market')} \u00b7 Risked ${cash(minor(t.stake_minor))}${countdown}</p></div><div class="right"><span class="badge ${badge}">${safe(status)}${t.status==='WON'?' <span style="color:#FFCB23">\u2605</span>':''}</span>${done?`<strong class="${tone(t.net_minor)}" style="margin-top:6px">${signedCash(t.net_minor)}</strong>`:''}</div></div><button class="ticket-expand" data-expand-ticket="${id}" aria-expanded="${expanded}">${expanded?'\u25be':'\u25b8'} Ticket Details</button>${expanded?`<div class="ticket-detail"><p>${question}</p>${detail('Your pick',safe(t.side)+' \u00b7 '+safe(fmt(t.ask_ppm)))}${detail('Risked',cash(minor(t.stake_minor)))}${detail(done?'Net':'Potential profit',signedCash(done?t.net_minor:minor(t.gross_win_minor)-minor(t.stake_minor)),done?tone(t.net_minor):'')}${detail(done?'Returned':'Potential return',cash(minor(done?t.returned_minor:t.gross_win_minor)))}${detail('Accepted',safe(dateTime(t.accepted_at)))}${done?detail('Closed',safe(dateTime(t.closed_at)))+`<details class="history-explain" data-evidence="${id}" ${ev?'open':''}><summary>How Was This Decided?</summary>${ticketEvidence(t)}</details>`:`<div class="notice">${status==='VERIFYING'?'Checking MTA arrival evidence.':status==='LOCKED'?'Market locked. Waiting for the result.':status==='SUSPENDED'?'Trading is temporarily paused. Your existing prediction remains active.':'Awaiting event lock.'} Results settle automatically when evidence is evaluated. Cash-out is not yet available.</div>`}${detail('Ticket #',safe(ticketRef(t.ticket_id)))}</div>`:''}</div>`;
      };
      const markup=`<div class="summary-grid"><div class="summary-box"><small>Portfolio Value*</small><strong>${ready?cash(balance+risk):'\u2014'}</strong></div><div class="summary-box"><small>Available</small><strong>${cash(balance)}</strong></div><div class="summary-box"><small>At Risk</small><strong>${ready?cash(risk):'\u2014'}</strong></div></div><p class="intro-note">*Unresolved tickets are valued at their original stake, not a cash-out quote.</p><div class="segment tx-tabs" style="margin-top:18px"><button id="liveActive" class="${state.portfolioTab==='active'?'is-on':''}" aria-pressed="${state.portfolioTab==='active'}">Open &amp; Waiting${ready?' ('+active.length+')':''}</button><button id="liveHistory" class="${state.portfolioTab==='history'?'is-on':''}" aria-pressed="${state.portfolioTab==='history'}">History${ready?' ('+history.length+')':''}</button><button id="liveTransactions" class="${state.portfolioTab==='transactions'?'is-on':''}" aria-pressed="${state.portfolioTab==='transactions'}">Transactions</button></div>${state.portfolioTab==='transactions'?transactionMarkup(card):''}${state.portfolioTab!=='transactions'&&state.portfolioError?'<p role="status" class="notice">Portfolio refresh unavailable. Displayed values may be stale.</p>':''}${state.portfolioTab==='transactions'?'':!ready?'<div class="empty" role="status">Loading tickets\u2026</div>':selected.length?selected.map(card).join(''):`<div class="empty"><h3>No Tickets on the Tracks</h3><p>${state.portfolioTab==='active'?'Your next prediction is waiting in Markets.':'Settled and voided tickets will show up here.'}</p><button class="btn" id="exploreMarkets">Explore Markets \u2192</button></div>`}<p class="fineprint">Virtual Tokens only \u00b7 No real money</p>`;
      if(el.dataset.rendered===markup)return;
      const focused=document.activeElement?.closest('[data-expand-ticket]');const focusedId=focused?.dataset.expandTicket;
      el.dataset.rendered=markup;el.innerHTML=markup;
      document.getElementById('liveActive').onclick=()=>{state.portfolioTab='active';renderPortfolio();};
      document.getElementById('liveHistory').onclick=()=>{state.portfolioTab='history';renderPortfolio();};
      document.getElementById('liveTransactions').onclick=openTransactions;
      el.querySelector('#liveTxFilter')?.addEventListener('change',e=>{state.txFilter=e.target.value;state.txEpoch++;state.txBusy=false;state.txRows=null;state.txMore=false;state.txExpanded.clear();loadTransactions();});
      el.querySelector('#liveTxMore')?.addEventListener('click',()=>loadTransactions(true));
      el.querySelector('#liveTxRetry')?.addEventListener('click',()=>loadTransactions());
      el.querySelector('#liveTxRefresh')?.addEventListener('click',()=>loadTransactions());
      el.querySelectorAll('[data-tx-detail]').forEach(b=>b.onclick=()=>{const id=b.dataset.txDetail,tx=state.txRows?.find(t=>t.transaction_id===id);if(state.txExpanded.has(id))state.txExpanded.delete(id);else{state.txExpanded.add(id);if(tx?.ticket_id)state.expandedTickets.add(tx.ticket_id);}renderPortfolio();});
      el.querySelector('#exploreMarkets')?.addEventListener('click',()=>switchTab('lines'));
      el.querySelectorAll('[data-contact-ticket]').forEach(b=>b.onclick=()=>openFeedback('bug','About ticket '+b.dataset.contactTicket+': '));
      el.querySelectorAll('[data-expand-ticket]').forEach(btn=>btn.onclick=()=>{const id=btn.dataset.expandTicket;if(state.expandedTickets.has(id))state.expandedTickets.delete(id);else state.expandedTickets.add(id);renderPortfolio();});
      if(focusedId){[...el.querySelectorAll('[data-expand-ticket]')].find(b=>b.dataset.expandTicket===focusedId)?.focus({preventScroll:true});}
      el.querySelectorAll('[data-evidence]').forEach(d=>d.addEventListener('toggle',()=>{if(!d.isConnected)return;if(d.open)state.evidenceTickets.add(d.dataset.evidence);else state.evidenceTickets.delete(d.dataset.evidence);}));
    }
    function observeSettlements(tickets){
      const previous=state.settlementSeen;state.settlementSeen=new Map(tickets.map(t=>[t.ticket_id,t.status]));
      if(!previous)return;
      const settled=tickets.filter(t=>completed(t)&&previous.has(t.ticket_id)&&!['WON','LOST','VOIDED','CASHED_OUT'].includes(previous.get(t.ticket_id)));
      if(!settled.length)return;
      const returned=settled.filter(t=>t.status==='WON'||t.status==='VOIDED').reduce((sum,t)=>sum+Math.max(0,Number(t.returned_minor)||0),0);
      if(returned>0)liveUI?.showReward('+'+tokens(returned)+' returned');
      if(settled.length>1){showToast(`${settled.length} tickets settled \u00b7 ${settled.filter(t=>t.status==='WON').length} won, ${settled.filter(t=>t.status==='LOST').length} lost, ${settled.filter(t=>t.status==='VOIDED').length} refunded`);return;}
      const t=settled[0];showToast(t.status==='WON'?'Your ticket won! '+signed(t.net_minor):t.status==='VOIDED'?'Ticket voided \u00b7 '+tokens(t.returned_minor)+' refunded':t.status==='LOST'?'Ticket settled \u00b7 '+signed(t.net_minor):'Ticket settled');
    }
    async function refreshPortfolio(){
      if(!state.token||state.portfolioBusy||state.rewardBusy||document.hidden)return;
      const gen=state.generation, startedTab=state.tab;state.portfolioBusy=true;
      try{
        const [tickets,players]=await Promise.all([rpc('get_my_portfolio',state.token),startedTab!=='lines'?rpc('get_my_player',state.token):Promise.resolve(null)]);
        if(gen!==state.generation)return;
        if(!Array.isArray(tickets)||(players&&(!Array.isArray(players)||players.length!==1)))throw Error('Unexpected portfolio response');
        observeSettlements(tickets);state.tickets=tickets;state.portfolioError='';
        if(players&&state.tab===startedTab){state.player=players[0];document.getElementById('headerBalance').textContent=(Number(state.player.available_minor)/100).toLocaleString('en-US',{maximumFractionDigits:0});}
      }catch(e){
        if(gen!==state.generation)return;
        if(e.status===401){state.error='Session temporarily unavailable. Reconnecting...';return;}
        state.portfolioError='Unavailable';
      }finally{if(gen===state.generation){state.portfolioBusy=false;renderPortfolio();renderMe();if(state.tab==='portfolio'&&state.portfolioTab==='transactions'&&!state.txBusy&&!state.txError&&(state.txRows?.length??0)<=30&&Date.now()-state.txUpdated>15000)loadTransactions();}}
    }


    const routeColors={ALL:'#3e526a','1':'#EE352E','2':'#EE352E','3':'#EE352E','4':'#00933C','5':'#00933C','6':'#00933C','7':'#B933AD',A:'#0039A6',C:'#0039A6',E:'#0039A6',B:'#FF6319',D:'#FF6319',F:'#FF6319',M:'#FF6319',G:'#6CBE45',J:'#996633',Z:'#996633',L:'#A7A9AC',N:'#FCCC0A',Q:'#FCCC0A',R:'#FCCC0A',W:'#FCCC0A',S:'#808183'};
    let selectedRoute='ALL',selectedType='All Types',lineConfig=new Map(),configSignature='',marketSearch='';
    const marketMatchesSearch=(market,query)=>!query||`${market.question} ${market.station} ${market.direction} ${market.route}`.toLowerCase().includes(query.toLowerCase().trim());
    const stationSearch=document.body.classList.contains('sx-live-redesign')&&window.SubwayCommuteStations?window.SubwayStationSearch?.create({data:window.SubwayCommuteStations,safe,badge:(line,size)=>classicBullet(line,size)}):null;
    const searchField=id=>stationSearch?'<div id="'+id+'"></div>':'<label class="sx-market-search"><span>Search markets</span><input type="search" id="'+id+'" class="field" placeholder="Find a station or train"></label>';
    const matchesSearch=(row,text)=>stationSearch?stationSearch.matches(row):marketMatchesSearch(row,text);
    function searchEmptyBoard(box,route,clear){
      const what=(route==='ALL'?'':'on the '+route+' ')+stationSearch.label(),signature='search '+what;if(box.dataset.signature===signature)return;box.dataset.signature=signature;
      box.innerHTML='<h3>Nothing open '+safe(what)+' right now</h3><p>New markets show up here automatically.</p><button type="button" class="btn secondary small">See all markets</button>';
      box.querySelector('button').onclick=clear;
    }
    const typeLabel=t=>t==='NEXT_TRAIN'?'Next Train':t==='UPCOMING_TRAIN'?'Upcoming Train':String(t).toLowerCase().replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
    function availableMarketRows(){
      // Use the latest successful snapshot; quote refreshes do not remove filters. Same 30 s window as the board
      // (visibleRows), so a line never drops out of the picker while its cards are still showing.
      const now=Date.now()+state.offset;
      return state.rows.filter(r=>lineConfig.get(r.route)?.enabled===true &&
        Date.parse(r.lock_at)>now && r.quotes.YES && r.quotes.NO &&
        ['YES','NO'].every(side=>Date.parse(r.quotes[side].quote_expires_at)+30000>now));
    }
    function availableTypes(){return new Set(['All Types',...availableMarketRows().filter(r=>selectedRoute==='ALL'||r.route===selectedRoute).map(r=>r.type)]);}
    function applyLineConfig(config){
      if(!Array.isArray(config?.lines))throw Error('Invalid line configuration');
      const next=new Map();for(const l of config.lines){if(!/^[A-Z0-9]{1,3}$/.test(l.route_id)||!Array.isArray(l.market_types))continue;next.set(l.route_id,l);if(/^#[0-9a-f]{6}$/i.test(l.color))routeColors[l.route_id]=l.color;}
      lineConfig=next;
    }
    function renderLineFilters(){
      const el=main.querySelector('[data-live-lines].filters-section');if(!el)return;
      const routes=new Set(availableMarketRows().map(r=>r.route));
      if(selectedRoute!=='ALL'&&!routes.has(selectedRoute))selectedRoute='ALL';
      const types=availableTypes();
      if(!types.has(selectedType))selectedType='All Types';
      const allTypes=[...new Set(['All Types','Next Train','Upcoming Train','Beat the MTA','Rush Hour','Line Wars',...types])];
      const orderedRoutes=['ALL',...Object.keys(routeColors).filter(r=>r!=='ALL'&&routes.has(r))];
      const signature=JSON.stringify([selectedRoute,selectedCommute,selectedType,orderedRoutes.map(r=>[r,routeColors[r]]),allTypes.map(t=>[t,types.has(t)])]);
      if(signature===configSignature&&el.querySelector('.routebar'))return;
      configSignature=signature;
      const routeScroll=el.querySelector('.routebar')?.scrollLeft||0,typeScroll=el.querySelector('.chiprow')?.scrollLeft||0;
      el.innerHTML=`<div class="section-label"><h2>Choose Your Line</h2><span class="dashes"></span></div><div class="routebar" role="group" aria-label="Filter markets by subway line">${orderedRoutes.map(r=>`<button type="button" class="route-filter ${r===selectedRoute&&!selectedCommute?'is-on':''}" data-route="${safe(r)}" aria-pressed="${r===selectedRoute&&!selectedCommute}" aria-label="${r==='ALL'?'All lines':'Line '+safe(r)}">${classicBullet(r,r==='ALL'?'all':'')}</button>`).join('')}</div><div class="chiprow" role="group" aria-label="Filter markets by category">${allTypes.map(t=>`<button class="chip ${t===selectedType?'is-on':''}" data-type="${safe(t)}" aria-pressed="${t===selectedType}" ${types.has(t)?'':'disabled'}>${safe(t)}</button>`).join('')}</div>`;
      el.querySelector('.routebar').scrollLeft=routeScroll;el.querySelector('.chiprow').scrollLeft=typeScroll;
      el.querySelectorAll('button:not(:disabled)').forEach(b=>b.onclick=()=>{
        if(b.dataset.route){selectedCommute='';selectedStop='';}
        if(b.dataset.route)selectedRoute=selectedRoute===b.dataset.route?'ALL':b.dataset.route;
        if(b.dataset.type)selectedType=selectedType===b.dataset.type?'All Types':b.dataset.type;
        renderLineFilters();renderClassicRows();
      });
    }
    const classicBullet=(r,size='')=>`<span class="roundel ${size}" style="--bg:${routeColors[r]||'#3e526a'};--fg:${['N','Q','R','W'].includes(r)?'#17253a':'#fff'}">${safe(r)}</span>`;
    // Accuracy percentages stay hidden unless the address has ?tags=1. See docs/accuracy-tags.md.
    const showAccuracy=new URLSearchParams(location.search).get('tags')==='1';
    // Guests open market pages too, so this doesn't need a signed-in session.
    const lineScores=showAccuracy?async line=>{const {data,error}=await authClient.rpc('get_line_accuracy',{p_line:line}).abortSignal(AbortSignal.timeout(8000));if(error)throw error;return data;}:null;
    const liveUI=document.body.classList.contains('sx-live-redesign')?window.SubwayMarketUI?.create({safe,fmt,badge:classicBullet,routeColors,time,lineScores}):null;
    const linkParams=new URLSearchParams(location.search);
    // A market named in the address, waiting for its row to load so its ticket can open over the board.
    let linkedMarket=liveUI&&restored?linkParams.get('market')||'':'';
    let linkedSide=['YES','NO'].includes(linkParams.get('side'))?linkParams.get('side'):null;
    function marketHref(id,side){
      const page=new URL(location.href);page.hash='';page.searchParams.delete('market');page.searchParams.delete('side');
      if(id)page.searchParams.set('market',id);
      if(id&&side)page.searchParams.set('side',side);
      return page.href;
    }
    // A market opens as a popup over the board. The address changes with it, so links, reload and the browser's Back
    // button work. history.state.sxBoard marks a market opened from the board.
    const ticketBusy=()=>state.purchaseBusy||!!state.purchase?.uncertain;
    const openTicket=()=>guest.on?guest.pick:state.purchase;
    const renderBoardRows=()=>{if(guest.on)guestRender();else renderRows();};
    const addressMarket=()=>new URLSearchParams(location.search).get('market')||'';
    function openMarket(id,side){
      if(ticketBusy()||openTicket())return;
      const row=(guest.on?guestRows():availableMarketRows()).find(r=>r.market_id===id);
      if(!row){showToast('That market just closed. Pick another.');return;}
      linkedMarket='';
      // The last market's Back step may still be on its way. Without this it would close the market opened here.
      if(closingAddress){closingAddress=false;reopening=()=>history.pushState({sxBoard:true},'',marketHref(id,side));}
      else if(addressMarket())history.replaceState(history.state,'',marketHref(id,side));
      else history.pushState({sxBoard:true},'',marketHref(id,side));
      if(guest.on)guestOpen(row,side);else openPurchase(row,side);
    }
    let closingAddress=false,reopening=null;
    function clearMarketAddress(){
      if(!liveUI||!restored||!addressMarket())return;
      if(reopening){reopening=null;closingAddress=true;return;} // its Back step is already on the way
      if(history.state?.sxBoard){if(!closingAddress){closingAddress=true;history.back();}}else history.replaceState(null,'',marketHref());
    }
    function openLinkedMarket(rows,loaded,error){
      if(!linkedMarket||openTicket())return;
      const row=rows.find(r=>r.market_id===linkedMarket);
      if(!row&&(!loaded||error||!rows.length))return;
      const side=linkedSide;linkedMarket='';linkedSide=null;
      if(!row){clearMarketAddress();showToast('That market just closed. Pick another.');return;}
      if(guest.on)guestOpen(row,side);else openPurchase(row,side);
    }
    window.addEventListener('popstate',()=>{
      if(!liveUI||!restored)return;
      closingAddress=false;
      if(reopening){const push=reopening;reopening=null;if(openTicket()){push();return;}}
      const id=addressMarket(),side=new URLSearchParams(location.search).get('side'),ticket=openTicket();
      if((ticket?.market.market_id||'')===id)return;
      if(ticketBusy()){history.pushState({sxBoard:true},'',marketHref(ticket.market.market_id));return;} // never drop a ticket mid-purchase
      linkedMarket=id;linkedSide=['YES','NO'].includes(side)?side:null;
      if(!guest.on&&!state.token)return;
      if(id){if(guest.on)guestTab('lines');else if(state.tab!=='lines')switchTab('lines');renderBoardRows();}
      else if(guest.on)guestClose();else closePurchase();
    });
    function tokenMark(){return '<svg class="mini-token" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18.5" fill="#FFCB23"/><circle cx="20" cy="20" r="13.5" fill="none" stroke="#B78308" stroke-width="2"/></svg>';}
    const cash=n=>Number.isFinite(n)?`<span class="money-inline">${tokenMark()}<span>${(n/100).toLocaleString('en-US',{maximumFractionDigits:0})}</span></span>`:'\u2014';
    const lockText=r=>{const n=Math.max(0,Math.ceil((Date.parse(r.lock_at)-Date.now()-state.offset)/1000));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');};
    function restoreLines(){
      const sections=main.querySelectorAll('[data-live-lines]');
      sections[0].classList.add('filters-section');
      setupCommutes(sections[0]);
      if(liveUI){const featured=document.createElement('section');featured.id='boardFeatured';featured.dataset.liveLines='true';featured.className='lr-featured';featured.hidden=true;sections[0].before(featured);}
      renderLineFilters();
      sections[1].innerHTML='<div class="sx-market-tools">'+searchField('liveMarketSearch')+'<button id="liveRefresh" class="tiny-action">Refresh</button></div><p id="liveStatus" class="fineprint" role="status"></p><div id="liveCards"></div><p class="intro-note">Live beta markets. Available lines and types update automatically.</p>';
      const search=document.getElementById('liveMarketSearch');
      if(stationSearch){
        const pick=route=>{selectedCommute='';selectedStop='';selectedRoute=route;selectedType='All Types';renderClassicRows();};
        stationSearch.mount(search,{rows:availableMarketRows,onStation:()=>pick('ALL'),onLine:pick,onChange:()=>renderClassicRows()});
      }else{search.value=marketSearch;search.oninput=()=>{marketSearch=search.value;renderClassicRows();};}
      document.getElementById('liveRefresh').onclick=()=>refresh();
      const style=document.createElement('style');style.textContent='[hidden]{display:none!important}.route-filter:disabled,.chip:disabled{opacity:.4;cursor:not-allowed}#livePurchase .rh-swipe{touch-action:none}#livePurchase .rh-swipe[aria-disabled="true"]{opacity:.5;pointer-events:none}.commute-chip{display:inline-flex;align-items:center;gap:7px;min-height:44px;font-size:13px}.commute-chip .roundel,.commute-leg-head .roundel{margin:0}.commute-chip b{opacity:.75}.commute-bullets{display:inline-flex;gap:3px}.commute-add{border-style:dashed}.commute-hint{margin:6px 0 9px;color:var(--muted);font-size:13px;line-height:1.45}.commute-map{margin-top:10px;border:1px solid #314960;border-radius:13px;background:#0e2338;padding:12px 0 4px}.commute-map>.commute-hint{margin-inline:14px}.commute-map-head{display:flex;align-items:center;gap:8px;padding:0 14px 10px;flex-wrap:wrap}.commute-map-head strong{flex:1 1 180px;font-size:15px;line-height:1.3}@media(max-width:600px){.commute-map-head strong{flex-basis:100%}}.commute-map .tiny-action,.commute-edit .tiny-action{min-height:36px;font-size:12px}.commute-strip{display:grid;gap:8px;padding:0 0 8px}.commute-change{color:var(--gold2);font-style:normal;font-weight:700}.commute-leg-head{display:flex;align-items:center;gap:4px;font-size:12px;font-weight:700;color:#c9d4df;min-height:28px;padding:0 14px;flex-wrap:wrap}.commute-leg-head span:last-child{margin-left:4px}.commute-leg-head em{font-style:normal;color:var(--gold2)}.commute-stops{display:flex;overflow-x:auto;padding:0 8px;scrollbar-width:thin;scrollbar-color:#58748d transparent;overscroll-behavior-x:contain}.commute-stop{position:relative;flex:1 0 80px;max-width:130px;padding:34px 4px 8px;border:0;border-radius:10px;background:none;color:#f6f2e7;font:inherit;font-size:12px;line-height:1.25;text-align:center;display:flex;flex-direction:column;align-items:center;gap:4px}.commute-stop:before{content:"";position:absolute;top:15px;left:0;right:0;height:6px;background:var(--train)}.commute-stop:first-child:before{left:50%}.commute-stop:last-child:before{right:50%}.commute-stop:only-child:before{display:none}.commute-stop i{position:absolute;top:11px;left:50%;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#0e2338;border:3px solid #f6f2e7;box-sizing:border-box}.commute-stop.is-end i{top:8px;width:20px;height:20px;margin-left:-10px;background:#f6f2e7;border-color:#0e2338;box-shadow:0 0 0 2px #f6f2e7}.commute-stop.is-end span{font-weight:800}.commute-stop span{overflow-wrap:anywhere}.commute-stop b{color:var(--gold2);font-size:12px;white-space:nowrap}.commute-stop:disabled{color:#a6b6c7;cursor:default;opacity:1}.commute-stop:not(:disabled):hover{background:#1b3650}.commute-stop.is-on{background:#27405a;box-shadow:inset 0 0 0 2px var(--gold)}.commute-stop:focus-visible{outline:2px solid var(--gold2);outline-offset:-2px}.commute-edit{position:relative;min-width:0;margin:0 0 12px;padding:10px 12px 12px 18px;border:1px solid #38536a;border-left:6px solid var(--train);border-radius:12px}.commute-edit legend{float:left;width:100%;padding:0 84px 0 0;font-size:15px;font-weight:800;line-height:1.35;min-height:40px;display:flex;align-items:center}.commute-edit legend~*{clear:both}.commute-edit .commute-drop{position:absolute;top:6px;right:8px}.commute-lines{display:flex;flex-wrap:wrap;gap:4px}.commute-lines .is-off .roundel{opacity:.5}.commute-picked{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;color:#c9d4df}.commute-picked span:not(.roundel){flex:1}#liveCommuteForm .field{min-height:46px}#liveCommuteForm #commuteError{color:#ffb5b5;min-height:20px;margin:8px 0;font-size:13px}#boardEmpty .btn{margin-top:4px}.app #main>:is(#livePortfolio,#liveCrew,#liveRanks,#liveMe){max-width:760px}@media(min-width:700px){.commute-stops{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));row-gap:10px;overflow:visible}.commute-stop{max-width:none}}@media(min-width:951px){#liveCards .cards{grid-template-columns:repeat(2,minmax(0,1fr))}}';document.head.appendChild(style);
    }
    // --- Saved commutes: rules and storage are in commutes.js; this is the UI on the Lines tab. ---
    const commuteApi=window.SubwayCommutes||null;
    let commutes=[],commuteStore=null,commuteCheckAt=0,selectedCommute='',selectedStop='',commuteSignature='',stopCommuteMotion=null;
    const subwayFeedBase='https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F';
    const subwayFeeds=new Map([
      ['gtfs',['1','2','3','4','5','6','7','S']],['gtfs-ace',['A','C','E','S']],['gtfs-bdfm',['B','D','F','M','S']],
      ['gtfs-g',['G']],['gtfs-jz',['J','Z']],['gtfs-l',['L']],['gtfs-nqrw',['N','Q','R','W']],
    ]);
    const trainFeeds=new Map(),trackedCommutes=new WeakMap();
    const nextTrainApi=window.SubwayNextTrains||null;
    const accuracyTags=nextTrainApi&&showAccuracy?nextTrainApi.createTagStore({call:args=>rpc('get_accuracy_tags',state.token,args)}):null;
    let gtfsDecoder;
    async function loadTrainPositions(feed){
      const control=new AbortController(),timer=setTimeout(()=>control.abort(),8000);
      try{
        gtfsDecoder??=import('https://cdn.jsdelivr.net/npm/gtfs-realtime-bindings@2.0.0/+esm')
          .then(module=>module.default.transit_realtime.FeedMessage)
          .catch(error=>{gtfsDecoder=null;throw error;});
        const [decoder,response]=await Promise.all([gtfsDecoder,fetch(subwayFeedBase+feed,{signal:control.signal,credentials:'omit'})]);
        if(!response.ok)return null;
        const bytes=new Uint8Array(await response.arrayBuffer()),message=decoder.decode(bytes);
        window.sxLog?.trains(feed,Number(message.header?.timestamp)*1000);
        return {positions:commuteApi.feedPositions(message),trips:nextTrainApi?.feedTrips(message,bytes)||null};
      }catch{return null;}
      finally{clearTimeout(timer);}
    }
    function refreshCommutePositions(commute,panel){
      const now=Date.now(),prior=trackedCommutes.get(panel);
      if(document.hidden)return;
      prior?.tick?.(); // called every second, so the minutes count down between feeds
      if(prior?.next>now)return;
      const tracking={next:now+20000,tick:prior?.tick};
      trackedCommutes.set(panel,tracking);
      const routes=commuteApi.routesOf(commute);
      const feeds=[...subwayFeeds].filter(([,services])=>services.some(route=>routes.includes(route)));
      Promise.all(feeds.map(async ([name,services])=>{
        let entry=trainFeeds.get(name);
        if(!entry||entry.until<=now){entry={until:now+18000,promise:loadTrainPositions(name)};trainFeeds.set(name,entry);}
        return {services,...await entry.promise};
      })).then(results=>{
        if(!panel.isConnected||trackedCommutes.get(panel)!==tracking)return;
        const legs=commute.legs.map(leg=>{
          const covered=results.filter(({services,positions})=>positions&&services.some(route=>leg.routes.includes(route)));
          return {trains:commuteApi.trainsOnLeg(leg,covered.flatMap(item=>item.positions)),available:!!covered.length};
        });
        liveUI.updateCommuteTrains(panel,legs);
        if(!nextTrainApi)return;
        const boarding=commute.legs.map(leg=>{
          const covered=results.filter(({services,trips})=>trips&&services.some(route=>leg.routes.includes(route)));
          return {leg,dir:commuteApi.legRide(leg).dir,available:!!covered.length,trips:covered.flatMap(item=>item.trips)};
        });
        tracking.tags=prior?.tags;
        tracking.tick=()=>{
          const now=Date.now();
          liveUI.moveCommuteTrains(panel);
          liveUI.updateNextTrains(panel,boarding.map(({leg,dir,available,trips})=>({available,...nextTrainApi.describe(nextTrainApi.nextTrains(leg,dir,trips,now),tracking.tags,now)})));
        };
        tracking.tick();
        // Tags load on their own, so slow or missing ones never hold up the trains.
        accuracyTags?.load(commute.legs.map(leg=>leg.from+commuteApi.legRide(leg).dir)).then(tags=>{
          tracking.tags=tags;
          if(panel.isConnected&&trackedCommutes.get(panel)===tracking)tracking.tick();
        });
      });
    }
    const activeCommute=()=>commutes.find(c=>c.id===selectedCommute)||null;
    const inGame=r=>lineConfig.get(r)?.enabled===true;
    const listWords=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
    const plural=(n,word)=>n+' '+word+(n===1?'':'s');
    // A stop's key is its leg number and stop ID, such as "0:631". A transfer is one stop on the map, so both of its platforms share a key.
    const stopKey=(c,leg,stop)=>{const next=c.legs[leg+1];return next&&stop===c.legs[leg].to?(leg+1)+':'+next.from:leg+':'+stop;};
    // selectedStop is '' for the whole commute, or one stop's key.
    const onCommute=(c,r)=>{const at=commuteApi.locate(c,r);return !!at&&(!selectedStop||selectedStop===stopKey(c,at.leg,at.stop));};
    // Saved commutes first, then today's quick trips. A quick trip has an `expires` time.
    let quickTrips=null;
    const allTrips=()=>[...commuteStore.list(),...quickTrips.list()];
    const keeperOf=(store,trip)=>trip?.expires?quickTrips:store;
    // A clock and the time a quick trip has left, such as "23h" or "40m".
    const leftWords=c=>{const minutes=Math.max(1,Math.ceil((c.expires-Date.now())/60000));return minutes>=60?Math.floor(minutes/60)+'h':minutes+'m';};
    const timeLeft=c=>'<span class="commute-left" data-trip="'+safe(c.id)+'" title="Disappears '+safe(dateTime(c.expires))+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>'+leftWords(c)+' left</span></span>';
    function setupCommutes(filters){
      if(!commuteApi)return;
      stopCommuteMotion?.();stopCommuteMotion=null;
      commuteStore=commuteApi.createStore({storage:localStorageSafe(),userId:authUserId,call:(name,args)=>rpc(name,state.token,args),newId:()=>crypto.randomUUID()});
      quickTrips=commuteApi.createQuickTrips({storage:localStorageSafe(),userId:authUserId});
      commuteCheckAt=0;commutes=allTrips();selectedCommute='';selectedStop='';commuteSignature='';
      const el=document.createElement('section');el.id='liveCommutes';el.className='shell-section';el.dataset.liveLines='true';
      el.innerHTML='<div class="section-label"><h2>My Commutes</h2><span class="dashes"></span><button type="button" class="chip commute-add" data-commute-key="add" aria-label="Add commute">+ Commute</button><button type="button" class="chip commute-add" data-commute-key="quick" aria-label="Add quick trip">+ Quick trip</button></div><p class="commute-hint">Save your trip to see markets at stops along the way.</p><div class="chiprow" role="group" aria-label="Saved commutes"></div><div data-commute-map></div>';
      el.onclick=handleCommuteClick;
      filters.before(el);renderCommutes();
    }
    function localStorageSafe(){try{return window.localStorage;}catch{return null;}}
    function showCommutes(){
      commutes=allTrips();
      if(selectedCommute&&!activeCommute()){selectedCommute='';selectedStop='';}
      if(selectedStop&&!commuteStops(activeCommute()).includes(selectedStop))selectedStop='';
      renderClassicRows();
    }
    const commuteStops=c=>c.legs.flatMap((l,i)=>commuteApi.legRide(l).stops.map(s=>stopKey(c,i,s)));
    // Loads the account's commutes, then looks for changes from other devices every few minutes while the Lines tab is open.
    async function syncCommutes(){
      const store=commuteStore;if(!store||Date.now()<commuteCheckAt)return;
      commuteCheckAt=Infinity;let wait=300000;
      try{
        const {left}=await store.sync();if(store!==commuteStore)return;
        if(left)showToast('Your account is full, so '+plural(left,'commute')+' from this browser could not be added.');
        showCommutes();
      }catch{wait=30000;}
      finally{if(store===commuteStore)commuteCheckAt=Date.now()+wait;}
    }
    // Runs one change and returns '' or what went wrong, in words for the player. Returns null if they signed out meanwhile.
    async function changeCommutes(run){
      const store=commuteStore;
      try{await run(store);return store===commuteStore?'':null;}
      catch(e){
        if(store!==commuteStore)return null;
        if(e.reason==='storage')return 'This browser is blocking storage, so the change could not be saved.';
        if(/limit reached/i.test(e.detail||'')){commuteCheckAt=0;syncCommutes();return 'Your account already has '+commuteApi.MAX+' commutes. Remove one first.';}
        return 'Could not save the change. Check your connection and try again.';
      }
    }
    const trainColor=l=>routeColors[l.routes[0]]||'#3e526a';
    function commuteMap(c){
      const first=c.legs[0],last=c.legs[c.legs.length-1],name=s=>safe(commuteApi.stationName(s));
      return '<div class="commute-map"><div class="commute-map-head"><strong>'+(first.to?name(first.from)+' to '+name(last.to):name(first.from))+(c.expires?' '+timeLeft(c):'')+'</strong><div class="commute-map-actions">'+
        (commuteApi.reverse(c)?'<button type="button" class="tiny-action" data-commute-key="reverse" aria-label="Switch direction" title="Switch direction">\u21c4</button>':'')+'<button type="button" class="tiny-action" data-commute-key="edit">Edit</button></div></div>'+
        '<div class="commute-foot"><a href="#liveCards"></a><button type="button" class="btn secondary small" data-commute-key="all">See all trains</button></div>'+
        '<div class="commute-selection" hidden><span></span><button type="button" class="tiny-action" data-commute-key="clear-stop">All stops</button></div>'+
        // One row per train, then one map for the whole trip that changes color at each transfer.
        '<div class="commute-rides">'+c.legs.map((l,i)=>{
          const trip=commuteApi.legRide(l),off=l.routes.filter(r=>!inGame(r));
          return '<div class="commute-ride"><div class="commute-leg-head">'+l.routes.map(r=>classicBullet(r,'small')).join('')+'<span><b>'+safe(commuteApi.directionLabel(l.from,trip.dir))+'</b> <span class="commute-from">from '+name(l.from)+'</span>'+
            (off.length?' \u00b7 <em>'+(off.length===l.routes.length?'':safe(off.join(', '))+' ')+'not in the game yet</em>':'')+'</span></div>'+(liveUI?(nextTrainApi?'<section class="commute-next-trains'+(l.routes.length>1?' has-lines':'')+'" data-station="'+name(l.from)+'"><h3 class="sr-only">Next trains at '+name(l.from)+'</h3>'+(accuracyTags?'<div class="commute-columns"><span>MTA estimate, and how often it is right within 2 min</span></div>':'')+'<ol></ol><p role="status">Checking arrival times…</p>'+(accuracyTags?'<p class="commute-why"></p>':'')+'<p class="commute-unconfirmed"></p></section>':''):'')+'</div>';
        }).join('')+'</div>'+
        (liveUI?'<p class="commute-count" hidden></p>':'')+'<div class="commute-strip" role="group" aria-label="Stations on this commute"><div class="commute-stops">'+
        (liveUI?'<svg class="commute-line" aria-hidden="true">'+c.legs.map(l=>'<path style="--train:'+trainColor(l)+'"/>').join('')+'</svg>':'')+
        c.legs.map((l,i)=>commuteApi.legRide(l).stops.slice(i?1:0).map(s=>{
          const next=s===l.to?c.legs[i+1]:null,other=next&&commuteApi.stationName(next.from)!==commuteApi.stationName(s);
          return '<button type="button" class="commute-stop'+(s===l.from||s===l.to?' is-end':'')+'" style="--train:'+trainColor(next||l)+'" data-leg="'+i+'" data-stops="'+safe(i+':'+s+(next?' '+(i+1)+':'+next.from:''))+'" data-commute-key="stop:'+safe(stopKey(c,i,s))+'"><i aria-hidden="true"></i><span>'+name(s)+'</span>'+
            (next?'<em class="commute-change">Transfer'+(other?' to '+name(next.from):'')+'</em>':'')+'<b hidden></b></button>';
        }).join('')).join('')+'</div></div>'+(accuracyTags&&liveUI?'<details class="commute-accuracy"><summary>More about these percentages</summary><p>They show how often the MTA\u2019s estimate was within 2 minutes of when the train really came. They change as a train gets closer. Trains further away are harder to predict, so lower numbers are normal.</p><p>There is no percentage for trains 20 minutes or more away, leaving their first station or not confirmed yet, or where we don\u2019t have enough data or aren\u2019t sure of the exact arrival time. Trains we couldn\u2019t follow to a real arrival aren\u2019t counted.</p><ul></ul></details>':'')+(first.to?'':'<p class="commute-hint">Edit this commute to add where you get off, and it will show every station on the way.</p>')+'</div>';
    }
    function renderCommutes(){
      const el=document.getElementById('liveCommutes');if(!el)return;
      const rows=state.error?[]:visibleRows().filter(r=>r.current!==false&&tradable(r));
      if(commutes.some(c=>c.expires<=Date.now())){commutes=allTrips();if(selectedCommute&&!activeCommute()){selectedCommute='';selectedStop='';}}
      const items=commutes.map(c=>({c,n:rows.filter(r=>commuteApi.matches(c,r)).length}));
      main.toggleAttribute('data-commute-open',!!activeCommute());
      const active=activeCommute(),chips=el.querySelector('.chiprow'),map=el.querySelector('[data-commute-map]');
      const signature=JSON.stringify(commutes.map(c=>[c,c.legs.map(l=>routeColors[l.routes[0]])]));
      if(signature!==commuteSignature){
        commuteSignature=signature;
        const focused=chips.contains(document.activeElement)?document.activeElement.dataset.commuteKey:null,scroll=chips.scrollLeft;
        el.querySelector(':scope > .commute-hint').hidden=!!commutes.length;
        chips.innerHTML=commutes.map(c=>'<button type="button" class="chip commute-chip" data-commute-key="'+safe(c.id)+'"><span class="commute-bullets" aria-hidden="true">'+c.legs.map(l=>classicBullet(l.routes[0],'small')).join('')+'</span><span>'+safe(c.name)+'</span>'+(c.expires?timeLeft(c):'')+'<svg class="commute-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>').join('');
        chips.hidden=!commutes.length;
        el.querySelector('[data-commute-key="add"]').hidden=commutes.filter(c=>!c.expires).length>=commuteApi.MAX;
        el.querySelector('[data-commute-key="quick"]').hidden=commutes.filter(c=>c.expires).length>=commuteApi.QUICK_MAX;
        chips.scrollLeft=scroll;
        if(focused)[...chips.children].find(b=>b.dataset.commuteKey===focused)?.focus({preventScroll:true});
      }
      items.forEach(({c,n},index)=>{
        const chip=chips.children[index],on=c.id===selectedCommute;
        if(chip.getAttribute('aria-expanded')!==String(on)){
          chip.classList.toggle('is-on',on);chip.setAttribute('aria-expanded',String(on));
          // Bring the open one into view sideways, without moving the page.
          if(on){const left=chip.offsetLeft-chips.offsetLeft,right=left+chip.offsetWidth;if(left<chips.scrollLeft||right>chips.scrollLeft+chips.clientWidth)chips.scrollLeft=Math.max(0,Math.min(left-24,right));}
        }
        const label=c.name+', '+commuteApi.describe(c)+', '+plural(n,'open market')+(c.expires?', quick trip, '+leftWords(c)+' left':'');
        if(chip.getAttribute('aria-label')!==label)chip.setAttribute('aria-label',label);
      });
      el.querySelectorAll('.commute-left').forEach(tag=>{const c=commutes.find(c=>c.id===tag.dataset.trip),words=c&&leftWords(c)+' left',label=tag.lastElementChild;if(c&&label.textContent!==words)label.textContent=words;});
      const tripKey=active?JSON.stringify([active.id,active.legs]):'';
      const mapKey=active?JSON.stringify([tripKey,commuteApi.routesOf(active).map(r=>[routeColors[r],inGame(r)])]):'';
      if(map.dataset.key!==mapKey){
        const focused=map.contains(document.activeElement)?document.activeElement.dataset.commuteKey:null;
        const reveal=map.dataset.trip!==tripKey;
        stopCommuteMotion?.();stopCommuteMotion=null;
        map.dataset.key=mapKey;
        map.dataset.trip=tripKey;
        const previous=map.firstElementChild;
        if(!active&&previous&&liveUI&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
          previous.inert=true;previous.style.overflow='hidden';
          previous.animate([{height:`${previous.offsetHeight}px`,opacity:getComputedStyle(previous).opacity},{height:'0px',marginTop:'0px',opacity:0}],{duration:220,easing:'ease-out',fill:'both'}).onfinish=()=>previous.remove();
        }else map.innerHTML=active?commuteMap(active):'';
        if(active){
          stopCommuteMotion=liveUI?.enhanceCommuteMap(map.firstElementChild,reveal);
        }
        if(focused)[...map.querySelectorAll('[data-commute-key]')].find(b=>b.dataset.commuteKey===focused)?.focus({preventScroll:true});
      }
      if(!active)return;
      const open=new Map();
      for(const row of rows){const at=commuteApi.locate(active,row);if(at){const key=stopKey(active,at.leg,at.stop);open.set(key,(open.get(key)||0)+1);}}
      for(const stop of map.querySelectorAll('.commute-stop')){
        const key=stop.dataset.commuteKey.slice(5),count=open.get(key)||0,on=selectedStop===key;
        if(stop.dataset.count===String(count)&&stop.getAttribute('aria-pressed')===String(on))continue;
        stop.dataset.count=count;
        stop.classList.toggle('is-on',on);
        stop.setAttribute('aria-pressed',String(on));
        stop.setAttribute('aria-label',[...stop.querySelectorAll('span,em')].map(part=>part.textContent).join(', ')+', '+plural(count,'open market'));
        stop.disabled=!count&&!on;
        const badge=stop.querySelector('b');badge.hidden=!count;badge.textContent=count?count+' open':'';
      }
      const total=[...open.values()].reduce((sum,n)=>sum+n,0),jump=map.querySelector('.commute-foot a'),says=total?'See '+plural(total,'market')+' on this trip \u2193':'No open markets on this trip';
      if(jump.textContent!==says){jump.textContent=says;jump.toggleAttribute('data-empty',!total);}
      const selection=map.querySelector('.commute-selection');
      selection.hidden=!selectedStop;
      if(selectedStop){
        const station=commuteApi.stationName(selectedStop.split(':')[1]);
        const label=selection.querySelector('span'),value=station+' · '+plural(open.get(selectedStop)||0,'open market');
        if(label.textContent!==value)label.textContent=value;
      }
      if(liveUI)refreshCommutePositions(active,map.firstElementChild);
    }
    function handleCommuteClick(event){
      const button=event.target.closest('button[data-commute-key]');
      if(!button||button.disabled)return;
      const key=button.dataset.commuteKey;
      if(key==='add'||key==='quick')return openCommuteForm(null,key==='quick');
      if(key==='all'){selectCommute('');document.getElementById('liveCommutes').scrollIntoView({block:'nearest'});return;}
      if(key==='edit')return openCommuteForm(activeCommute());
      if(key==='reverse'){
        const back=commuteApi.reverse(activeCommute());button.disabled=true;
        const trip=activeCommute();changeCommutes(store=>keeperOf(store,trip).put(back)).then(problem=>{if(problem===null)return;if(button.isConnected)button.disabled=false;if(problem){showToast(problem);return;}commutes=allTrips();if(selectedCommute===back.id)selectCommute(back.id);else renderClassicRows();});
        return;
      }
      if(key==='clear-stop'||key.startsWith('stop:')){
        const previous=selectedStop,stop=key.slice(5);selectedStop=key==='clear-stop'||selectedStop===stop?'':stop;
        renderClassicRows();
        if(key==='clear-stop'){
          const section=button.closest('#liveCommutes');
          const previousStop=[...section.querySelectorAll('.commute-stop')].find(item=>item.dataset.commuteKey==='stop:'+previous&&!item.disabled);
          (previousStop||section.querySelector('.commute-chip.is-on'))?.focus({preventScroll:true});
        }
        return;
      }
      selectCommute(selectedCommute===key?'':key);
      button.scrollIntoView({ block:'nearest',inline:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth' });
    }
    function selectCommute(id){if(id)stationSearch?.reset();selectedCommute=id;selectedStop='';selectedRoute='ALL';selectedType='All Types';renderClassicRows();}
    function renderEmptyBoard(box){
      const c=activeCommute(),stop=c&&selectedStop?commuteApi.stationName(selectedStop.split(':')[1]):'',routes=c?commuteApi.routesOf(c):[],off=routes.filter(r=>!inGame(r));
      const signature=JSON.stringify([c,stop,off,!!state.error,!!state.updated]);
      if(box.dataset.signature===signature)return;
      box.dataset.signature=signature;
      if(!c||state.error||!state.updated){box.innerHTML=classicBullet(c?routes[0]:'6')+'<h3>No Trains on This Track</h3><p>Checking for live markets...</p>';return;}
      box.innerHTML='<h3>Nothing open '+(stop?'at '+safe(stop):'for '+safe(c.name))+'</h3>'+(off.length?'<p>The '+safe(listWords(off))+(off.length===1?' train is':' trains are')+' not in the game yet.</p>':'')+(off.length<routes.length?'<p>New markets show up here automatically.</p>':'')+(stop?'<button type="button" class="btn secondary small">See the whole commute</button>':'');
      if(stop)box.querySelector('button').onclick=()=>selectCommute(c.id);
    }
    let quickForm=false;
    function closeCommuteForm(){const host=document.getElementById('liveCommuteForm');if(!host)return;host.remove();document.body.classList.remove('modal-open');document.querySelector('#liveCommutes [data-commute-key="'+(selectedCommute?'edit':quickForm?'quick':'add')+'"]')?.focus({preventScroll:true});}
    function openCommuteForm(existing=null,quick=!!existing?.expires){
      const what=quick?'quick trip':'commute';quickForm=quick;
      if(!state.token||state.purchase||document.getElementById('liveCommuteForm'))return;
      // The rider ticks every line they take, then where they get on and off. The trains and transfers are worked out.
      const picked=new Set(existing?commuteApi.routesOf(existing):commuteApi.lines.includes(selectedRoute)?[selectedRoute]:[]);
      let legs=existing?.legs.every(l=>l.to)?existing.legs:null;
      const id=existing?.id||crypto.randomUUID();
      const host=document.createElement('div');host.id='liveCommuteForm';
      host.innerHTML='<div class="backdrop" data-close></div><section class="modal" role="dialog" aria-modal="true" aria-labelledby="commuteTitle"><div class="modal-head"><h2 id="commuteTitle" tabindex="-1">'+(existing?'Edit '+what:'Add a '+what)+'</h2><button type="button" class="modal-close" data-close aria-label="Close">&times;</button></div><form novalidate>'+
        (quick&&!existing?'<p class="commute-hint">For a one-time trip. It disappears after 24 hours.</p>':'')+
        '<h3>Which trains '+(quick?'are you taking':'do you take')+'?</h3><p class="commute-hint">Tap every line you ride. Faded lines don\u2019t have markets yet, but you can still add them.</p>'+
        '<div class="commute-lines" role="group" aria-label="Lines you take">'+commuteApi.lines.map(r=>'<button type="button" class="route-filter'+(inGame(r)?'':' is-off')+'" data-line="'+safe(r)+'" aria-label="Line '+safe(r)+(inGame(r)?'':', no markets yet')+'">'+classicBullet(r)+'</button>').join('')+'</div>'+
        '<label class="form-label" for="commuteFrom">Get on at</label><select class="field" id="commuteFrom"></select>'+
        '<label class="form-label" for="commuteTo">Get off at</label><select class="field" id="commuteTo"></select>'+
        '<div id="commuteRoute" role="status"></div>'+
        (existing?'<label class="form-label" for="commuteName">Name</label><input class="field" id="commuteName" maxlength="'+commuteApi.NAME_MAX+'" autocomplete="off">':'')+
        '<p id="commuteError" role="alert"></p><button class="btn fill">'+(quick?'Save quick trip':'Save commute')+'</button>'+(existing?'<button type="button" class="auth-link" id="commuteDelete">Remove this '+what+'</button>':'')+
        (!quick&&commuteStore.place()==='browser'?'<p>Saved in this browser only, so it will not appear on your other devices.</p>':'')+'</form></section>';
      document.body.appendChild(host);document.body.classList.add('modal-open');
      const $=s=>host.querySelector(s),name=$('#commuteName'),error=$('#commuteError'),from=$('#commuteFrom'),to=$('#commuteTo'),route=$('#commuteRoute');
      if(name)name.value=existing.name;
      // The station menus are only rebuilt when the lines change. Rebuilding or focusing one right after a choice makes
      // phones open it again.
      const fillStations=(select,value)=>{
        const lines=[...picked].sort((a,b)=>commuteApi.lines.indexOf(a)-commuteApi.lines.indexOf(b)),groups=lines.map(r=>[r,commuteApi.stationsFor(r)]);
        const options=stops=>stops.map(s=>'<option value="'+safe(s.stop)+'">'+safe(s.label)+'</option>').join('');
        select.innerHTML='<option value="">'+(lines.length?'Choose a station':'Tap your lines first')+'</option>'+(groups.length===1?options(groups[0][1]):groups.map(([r,stops])=>'<optgroup label="'+safe(r)+' train">'+options(stops)+'</optgroup>').join(''));
        select.disabled=!lines.length;
        select.value=groups.some(([,stops])=>stops.some(s=>s.stop===value))?value:'';
      };
      const showLines=()=>host.querySelectorAll('[data-line]').forEach(b=>{const on=picked.has(b.dataset.line);b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});
      const showRoute=(unused=[])=>{
        if(!legs){route.innerHTML='';return;}
        route.innerHTML='<div class="commute-route"><strong>Your route</strong>'+legs.map((l,i)=>'<div>'+l.routes.map(r=>classicBullet(r,'small')).join('')+'<span>'+(i?'Transfer at '+safe(commuteApi.stationName(l.from)):safe(commuteApi.directionLabel(l.from,commuteApi.legRide(l).dir))+' from '+safe(commuteApi.stationName(l.from)))+'</span></div>').join('')+
          (unused.length?'<p>You don\u2019t need the '+safe(listWords(unused))+' for this trip.</p>':'')+'</div>';
      };
      const plan=()=>{
        legs=null;error.textContent='';
        if(!from.value||!to.value){showRoute();return;}
        const lines=[...picked],trip=commuteApi.planTrip(lines,from.value,to.value);
        legs=trip?.legs||null;showRoute(trip?.unused);
        if(trip)return;
        if(commuteApi.connects(from.value,to.value)){error.textContent='Choose two different stations.';return;}
        const missing=commuteApi.missingLines(lines,from.value,to.value).sort((a,b)=>inGame(b)-inGame(a)).slice(0,3);
        error.textContent='Those trains don\u2019t connect these stations.'+(missing.length?' Try adding the '+missing.join(' or ')+'.':' Add the line you transfer to.');
      };
      $('.commute-lines').onclick=e=>{
        const b=e.target.closest('[data-line]');if(!b)return;
        const line=b.dataset.line;if(!picked.delete(line))picked.add(line);
        const on=from.value,off=to.value;showLines();fillStations(from,on);fillStations(to,off);plan();
      };
      from.onchange=to.onchange=plan;
      host.querySelectorAll('[data-close]').forEach(b=>b.onclick=closeCommuteForm);
      host.onkeydown=e=>{
        if(e.key==='Escape'){closeCommuteForm();return;}
        if(e.key!=='Tab')return;
        const items=[...host.querySelectorAll('button:not(:disabled),select:not(:disabled),input')],first=items[0],last=items[items.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      };
      // Waits for the save before closing, so nothing typed is lost if it fails.
      const submit=async(button,run,done)=>{
        if(host.dataset.busy)return;
        const label=button.textContent;host.dataset.busy='1';button.disabled=true;button.textContent='Saving...';error.textContent='';
        const problem=await changeCommutes(run);
        delete host.dataset.busy;
        if(problem===null)return;
        commutes=allTrips();
        if(problem){button.disabled=false;button.textContent=label;if(host.isConnected)error.textContent=problem;else showToast(problem);return;}
        done();if(host.isConnected)closeCommuteForm();
      };
      $('form').onsubmit=e=>{
        e.preventDefault();
        if(!legs){if(!error.textContent)error.textContent=!picked.size?'Tap the lines you take.':'Choose where you get on and where you get off.';return;}
        // A name nobody changed follows the trip.
        const typed=name?.value.trim()||'',auto=existing&&typed===commuteApi.defaultName(existing);
        const result=commuteApi.upsert(commutes.filter(c=>!!c.expires===quick),{id,name:auto?'':typed,legs},quick?commuteApi.QUICK_MAX:commuteApi.MAX);
        if(result.error){error.textContent=result.error;return;}
        submit($('form .btn.fill:not([type])'),store=>(quick?quickTrips:store).put(result.list.find(c=>c.id===id)),()=>{selectCommute(id);showToast((quick?'Quick trip':'Commute')+(existing?' updated':' saved'));});
      };
      if(existing)$('#commuteDelete').onclick=e=>submit(e.currentTarget,store=>(quick?quickTrips:store).remove(id),()=>{selectCommute('');showToast((quick?'Quick trip':'Commute')+' removed');});
      showLines();fillStations(from,existing?.legs[0].from||'');fillStations(to,existing?.legs.at(-1).to||'');showRoute();
      $('#commuteTitle').focus({preventScroll:true});
    }
    function renderClassicRows(){
      if(!state.token||state.tab!=='lines'||!document.getElementById('liveCards'))return;
      openLinkedMarket(visibleRows(),!!state.updated,state.error);
      renderLineFilters();renderCommutes();
      const commute=activeCommute();
      const host=document.getElementById('liveCards');
      const inFilters=r=>(!commute||onCommute(commute,r))&&(selectedRoute==='ALL'||r.route===selectedRoute)&&(selectedType==='All Types'||r.type===selectedType);
      const matches=r=>inFilters(r)&&matchesSearch(r,marketSearch);
      const fresh=new Map(visibleRows().filter(matches).map(r=>[r.market_id,r]));
      if(liveUI){
        const now=Date.now()+state.offset,display=state.error?availableMarketRows().filter(matches):[...fresh.values()],canTrade=r=>!state.error&&steady(r,now);
        const station=commute&&selectedStop?commuteApi.stationName(selectedStop.split(':')[1]):'';
        const commuteLabels=commute?{next:station?'Next at '+station:'Next on your commute',more:station?'Also at this station':'Also on your commute',all:station?'Markets at '+station:'Markets on your commute'}:null;
        liveUI.renderBoard(host,document.getElementById('boardFeatured'),{rows:display,featuredRows:(state.error?availableMarketRows():visibleRows()).filter(inFilters),now,canTrade,commute:commuteLabels,open:openMarket});
        if(!display.length){const box=host.querySelector('#boardEmpty');if(stationSearch?.active()&&state.updated&&!state.error)searchEmptyBoard(box,selectedRoute,()=>{stationSearch.reset();selectCommute('');});else renderEmptyBoard(box);}
        const active=display.filter(canTrade).length;
        document.getElementById('liveStatus').textContent=state.error||(!state.updated?'Loading live markets...':active?active+' live markets'+(display.length>active?' · '+(display.length-active)+' updating odds':''):'Checking for fresh quotes...');updateClassic();return;
      }
      if(!host.querySelector('#boardMore'))host.innerHTML='<div id="boardFeaturedHead" class="section-label"><h2>Featured For You</h2><span class="dashes"></span></div><div class="cards" id="boardFeatured"></div><div id="boardMoreHead" class="section-label" style="margin-top:20px"><h2>More on the Board</h2><span class="dashes"></span></div><div class="cards" id="boardMore"></div><div id="boardEmpty" class="empty"></div>';
      const featured=host.querySelector('#boardFeatured'),more=host.querySelector('#boardMore');
      for(const el of host.querySelectorAll('[data-market]'))if(!fresh.has(el.dataset.market))el.remove();
      for(const [id,r] of fresh){
        let el=[...host.querySelectorAll('[data-market]')].find(x=>x.dataset.market===id);
        if(!el){
          el=document.createElement('article');el.className='market-card';el.dataset.market=id;el.setAttribute('role','button');
          el.innerHTML=`<div class="card-flex"><div class="card-info"><div class="card-question">${classicBullet(r.route,'small')}<span class="card-title"></span></div><div class="card-meta"><span data-market-type></span><span class="meta-lock"> &middot; <span data-lock></span></span></div></div><div class="card-side-buttons">${['YES','NO'].map(side=>`<button class="pricebtn ${side==='NO'?'no':''}" data-pick="${side}">${side} <b></b></button>`).join('')}</div></div>`;
          (featured.children.length?more:featured).append(el);
          if(!matchMedia('(prefers-reduced-motion: reduce)').matches)el.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:240});
          const open=side=>{const current=visibleRows().find(x=>x.market_id===id);if(current&&tradable(current))openPurchase(current,side);};
          el.onclick=e=>open(e.target.closest('[data-pick]')?.dataset.pick||null);el.onkeydown=e=>{if(e.target===el&&['Enter',' '].includes(e.key)){e.preventDefault();open(null);}};
        }
        el.querySelector('.card-title').textContent=r.question;
        el.querySelector('[data-market-type]').textContent=r.type;
        el.querySelector('[data-lock]').textContent='Locks in '+lockText(r);
        el.setAttribute('aria-label','Open '+r.question);el.setAttribute('aria-disabled','false');el.tabIndex=0;
        for(const b of el.querySelectorAll('[data-pick]')){b.disabled=!tradable(r);b.querySelector('b').textContent=tradable(r)?fmt(r.quotes[b.dataset.pick].ask_ppm):'\u2026';}
        el.setAttribute('aria-disabled',String(!tradable(r)));
      }
      if(!featured.children.length&&more.children.length)featured.append(more.firstElementChild);
      host.querySelector('#boardFeaturedHead h2').textContent=commute?(selectedStop?'Next at '+commuteApi.stationName(selectedStop.split(':')[1]):'Next on your commute'):'Featured For You';host.querySelector('#boardMoreHead h2').textContent=commute?(selectedStop?'Also at this station':'Also on your commute'):'More on the Board';renderEmptyBoard(host.querySelector('#boardEmpty'));
      host.querySelector('#boardFeaturedHead').hidden=!featured.children.length;host.querySelector('#boardMoreHead').hidden=!more.children.length;host.querySelector('#boardEmpty').hidden=!!(featured.children.length+more.children.length);
      document.getElementById('liveStatus').textContent=state.error||(!state.updated?'Loading live markets...':fresh.size?fresh.size+' live market'+(fresh.size===1?'':'s'):commute?'':'Checking for fresh quotes...');updateClassic();
    }
    function showToast(message){const slot=document.getElementById('toastSlot');if(!slot)return;slot.innerHTML='<div class="toast" role="status">'+safe(message)+'</div>';clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>slot.innerHTML='',3300);}
    function missedTrain(){const p=state.purchase,host=document.getElementById('livePurchase');if(!p||!host||p.stage==='missed')return;p.stage='missed';host.innerHTML='<div class="backdrop"></div><section class="modal" role="dialog" aria-modal="true" aria-label="Market locked"><div class="market-line">'+classicBullet(p.market.route)+'<h3>You Missed Your Train!</h3></div><p>This market has already locked. No Tokens were deducted. Catch the next one!</p><button class="btn fill" id="backToLines">Back to Lines</button></section>';host.querySelector('#backToLines').onclick=()=>{closePurchase();switchTab('lines');};}
    function priceOffer(p,q){const host=document.getElementById('livePurchase');dlog('offer');resetFill();p.stageBeforeOffer=p.stage==='offer'?p.stageBeforeOffer:p.stage;p.stage='offer';p.offered=q;
      const gain=x=>cash(Math.floor(p.stake*100*1000000/x.ask_ppm+.5)-p.stake*100);
      const sameRounded=fmt(p.quote.ask_ppm)===fmt(q.ask_ppm);
      const offerPrice=x=>sameRounded?(x/10000).toLocaleString('en-US',{maximumFractionDigits:4})+'%':fmt(x);
      host.innerHTML=`<div class="backdrop"></div><section class="modal" role="dialog" aria-modal="true" aria-label="Odds have changed"><h3>Odds Have Changed</h3><p>Your ${safe(p.side)} price has changed.${sameRounded?' Exact prices are shown because both round to the same whole number.':''}</p><div class="summary-grid"><div class="summary-box"><small>Previous price</small><strong>${offerPrice(p.quote.ask_ppm)}</strong><small>Profit ${gain(p.quote)}</small></div><div class="summary-box"><small>New price</small><strong>${offerPrice(q.ask_ppm)}</strong><small>Profit ${gain(q)}</small></div></div><p id="offerStatus" role="status"></p><button class="btn fill" id="acceptPrice">Accept New Price</button><button class="btn secondary fill" id="rejectPrice">Reject New Price</button></section>`;
      host.querySelector('#rejectPrice').onclick=()=>{closePurchase();switchTab('lines');};
      host.querySelector('#acceptPrice').onclick=()=>{const r=state.error?null:visibleRows().find(x=>x.market_id===p.market.market_id),latest=r?.quotes[p.side];if(!latest||latest.ask_ppm!==p.offered.ask_ppm){updateClassic();return;}p.quote=latest;p.market=r;p.stage=p.stageBeforeOffer;p.offered=null;p.failure='';p.key=crypto.randomUUID();renderClassicPurchase();};
    }
    function openClassic(r,side){
      if(!r||state.purchase||state.purchaseBusy)return;
      state.purchase={market:r,side,quote:side?r.quotes[side]:null,stake:25,key:crypto.randomUUID(),uncertain:false,stage:'detail',custom:false};renderClassicPurchase();
    }
    function renderClassicPurchase(){
      const p=state.purchase,host=document.getElementById('livePurchase');if(!p||!host)return;
      host.hidden=false;
      document.body.classList.add('modal-open');
      resetFill();const r=p.market;
      const close='<button class="modal-close" id="liveCancel" aria-label="Close">&times;</button>';
      const summaries=`<div class="summary-grid detail-summary"><div class="summary-box"><small>Risk</small><strong id="classicRisk"></strong></div><div class="summary-box"><small>Return</small><strong id="classicReturn"></strong></div><div class="summary-box"><small>Profit</small><strong id="classicProfit"></strong></div></div>`;
      if(p.stage==='detail')host.innerHTML=`<div class="backdrop" data-live-dismiss></div><section class="modal" role="dialog" aria-modal="true" aria-label="Market details"><div class="modal-head minimal-modal-head">${close}</div><div class="market-line">${classicBullet(r.route)}<div><div class="card-meta">${safe(r.originalType||r.type)} &middot; Locks in <span id="classicLock">${lockText(r)}</span></div><h3>${safe(r.question)}</h3></div></div><div class="deal-prices">${['YES','NO'].map(side=>`<button class="side-select ${side==='NO'?'no ':''}${p.side===side?'selected':''}" data-side="${side}">${side}<strong>${fmt(r.quotes[side].ask_ppm)}</strong></button>`).join('')}</div><div class="stats-booth"><div class="t">&#9734; Quick Stats</div><div class="statsgrid"><div><span>Market</span><strong>${safe(r.originalType||r.type)}</strong></div><div><span>YES price</span><strong>${fmt(r.quotes.YES.ask_ppm)}</strong></div><div><span>Station</span><strong>${safe(r.station)}</strong></div></div><details class="history-explain"><summary>Historical Explanation</summary><p>Live odds are provisional estimates from MTA data. Historical calibration is not yet available.</p></details></div><label class="form-label">Tokens to risk ${tokenMark()}</label><div class="stakes">${[10,25,50,100].map(n=>`<button class="stake ${!p.custom&&p.stake===n?'selected':''}" data-stake="${n}">${tokenMark()} ${n}</button>`).join('')}<button class="stake ${p.custom?'selected':''}" id="liveOther">Other</button></div>${p.custom?`<label class="form-label" for="liveStake">Custom stake</label><input class="field" id="liveStake" type="number" min="10" max="250" step="1" inputmode="numeric" value="${Number.isFinite(p.stake)?p.stake:''}">`:''}<p id="liveQuoteStatus" class="stake-error" role="status"></p>${summaries}<button class="btn fill" id="reviewPick">Review My Pick</button><details class="market-rules"><summary>Market Rules</summary><div class="rule"><strong>Observation:</strong> Selected ${safe(r.direction)} ${safe(r.route)} train at ${safe(r.station)}.</div><div class="rule"><strong>Settlement:</strong> Conservative arrival evidence; uncertain evidence causes VOID and full refund.</div><div class="rule"><strong>Source:</strong> Live MTA data, provisional rules. Virtual Tokens only.</div></details></section>`;
      else host.innerHTML=`<div class="backdrop" data-live-dismiss></div><section class="sheet rh-sheet" role="dialog" aria-modal="true" aria-label="Review ticket"><button class="slip-back" id="liveEdit">&#8249; Edit</button><div class="slip-sub">SUBWAY EXCHANGE &middot; LIVE TICKET</div><div class="slip-head">Review My Pick</div><div class="slip-stub"><div class="market-line" style="display:flex;align-items:center;gap:12px">${classicBullet(r.route)}<div><strong>${safe(r.originalType||r.type)}</strong><div class="muted" style="font-size:12px;margin-top:4px">${safe(r.question)}</div></div></div><div class="detail-line"><span>Your pick</span><strong>${safe(p.side)} &middot; ${fmt(p.quote.ask_ppm)}</strong></div><div class="detail-line"><span>Risk</span><strong>${cash(p.stake*100)}</strong></div><div class="detail-line"><span>Return if correct</span><strong>${cash(Math.floor(p.stake*100*1000000/p.quote.ask_ppm+.5))}</strong></div><div class="slip-total"><span>Profit if correct</span><strong>${signedCash(Math.floor(p.stake*100*1000000/p.quote.ask_ppm+.5)-p.stake*100)}</strong></div></div><p id="liveQuoteStatus" role="status"></p><div id="swipeZone" class="rh-swipe" role="button" tabindex="0" aria-label="Swipe or drag up to punch ticket. Press Enter to punch with the keyboard."><div class="swipe-glyph">&#8593;</div><div class="swipe-text">${isDesktop()?'Drag up to punch ticket':'Swipe up to punch ticket'}</div><div class="swipe-sub">${isDesktop()?'Drag until the ticket fills yellow, or press Enter':'Slide from here to submit'}</div></div><button class="btn fill" id="liveRetry" hidden>Retry same request</button><p class="slip-footnote">Live MTA data &middot; No real money</p></section><div id="swipeProgress" class="swipe-progress" aria-hidden="true"></div>`;
      host.querySelector('[data-live-dismiss]').onclick=()=>closePurchase();
      if(p.stage==='detail')liveUI?.decorateDetail(host,r);
      const cancel=document.getElementById('liveCancel');if(cancel)cancel.onclick=()=>closePurchase();
      host.querySelectorAll('[data-side]').forEach(b=>b.onclick=()=>{if(state.purchaseBusy||p.uncertain)return;const latest=state.error?null:visibleRows().find(x=>x.market_id===r.market_id);if(!latest)return;p.side=b.dataset.side;p.quote=latest.quotes[p.side];p.market=latest;p.failure='';if(liveUI){host.querySelectorAll('[data-side]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});updateClassic();}else renderClassicPurchase();});
      host.querySelectorAll('[data-stake]').forEach(b=>b.onclick=()=>{const wasCustom=p.custom;p.stake=Number(b.dataset.stake);p.custom=false;if(liveUI&&!wasCustom){host.querySelectorAll('[data-stake]').forEach(x=>x.classList.toggle('selected',x===b));updateClassic();}else renderClassicPurchase();});
      const other=document.getElementById('liveOther');if(other)other.onclick=()=>{p.custom=true;p.stake=NaN;renderClassicPurchase();document.getElementById('liveStake')?.focus();};
      const input=document.getElementById('liveStake');if(input)input.oninput=()=>{p.stake=input.value===''?NaN:Number(input.value);updateClassic();};
      const review=document.getElementById('reviewPick');if(review)review.onclick=()=>{if(canPunch(p)){p.stage='slip';renderClassicPurchase();}};
      const edit=document.getElementById('liveEdit');if(edit)edit.onclick=()=>{if(!state.purchaseBusy&&!p.uncertain){p.waiting=null;p.stage='detail';renderClassicPurchase();}};
      const retry=document.getElementById('liveRetry');if(retry)retry.onclick=()=>submitPurchase(true);
      if(p.stage==='slip')wireClassicSwipe();updateClassic();
    }
    function unavailableQuoteMessage(p){
      if(state.error)return 'Live data unavailable. Checking again automatically.';
      if(!state.rows.some(r=>r.market_id===p.market.market_id))return 'Market temporarily unavailable. Checking for fresh quotes.';
      return 'Updating odds...';
    }
    function updateClassic(){
      const p=state.purchase;if(!p||p.stage==='missed')return;
      if(!state.purchaseBusy&&!p.uncertain){
        if(Date.parse(p.market.lock_at)<=Date.now()+state.offset){if(p.waiting){p.waiting=null;resetFill();}missedTrain();return;}
        const r=state.error?null:visibleRows().find(x=>x.market_id===p.market.market_id),q=r?.quotes[p.side];
        if(p.waiting){settlePunch(p,r);if(state.purchase!==p||state.purchaseBusy||p.stage!=='slip')return;}
        else if(p.stage==='offer'){
          if(q&&q.ask_ppm!==p.offered.ask_ppm){priceOffer(p,q);return;}
          const b=document.getElementById('acceptPrice');if(b)b.disabled=!q;
          const msg=document.getElementById('offerStatus');if(msg)msg.textContent=q?'':unavailableQuoteMessage(p);return;
        }
        // Prices move freely until the player reviews a ticket. After that, a better price is taken and a worse one is asked about.
        if(!p.waiting&&q&&p.quote&&q.quote_id!==p.quote.quote_id){
          const moved=q.ask_ppm!==p.quote.ask_ppm,swipe=window.__sxSwipe;
          if(p.stage==='slip'&&moved&&swipe&&(swipe.active||Date.now()<swipe.until))return; // never swap the ticket mid-swipe
          if(p.stage==='slip'&&q.ask_ppm>p.quote.ask_ppm){priceOffer(p,q);return;}
          p.quote=q;p.market=r;p.key=crypto.randomUUID();p.failure='';
          if(p.stage==='slip'&&moved){renderClassicPurchase();return;}
        }
        if(r&&p.stage==='detail'){
          for(const b of document.querySelectorAll('#livePurchase [data-side]')){b.querySelector('strong').textContent=fmt(r.quotes[b.dataset.side].ask_ppm);}
          liveUI?.syncDetail(document.getElementById('livePurchase'),r);
        }
      }
      const status=document.getElementById('liveQuoteStatus');if(!status)return;
      const valid=canPunch(p),gross=valid?Math.floor(p.stake*100*1000000/p.quote.ask_ppm+.5):NaN;
      status.textContent=state.purchaseBusy?'Submitting...':p.uncertain?'Result unknown. Retry the same request.':p.failure||(!p.side?'Choose YES or NO.':!Number.isInteger(p.stake)||p.stake<10||p.stake>250?'Enter 10-250 whole Tokens.':!valid?(p.stake*100>Number(state.player?.available_minor)?'Insufficient Tokens.':unavailableQuoteMessage(p)):'');
      for(const [id,v] of [['classicRisk',p.stake*100],['classicReturn',gross],['classicProfit',gross-p.stake*100]]){const el=document.getElementById(id);if(el)el.innerHTML=cash(v);}
      const lock=document.getElementById('classicLock');if(lock)lock.textContent=lockText(p.market);
      for(const b of document.querySelectorAll('#livePurchase [data-side],#livePurchase [data-stake],#liveOther,#liveStake,#liveCancel'))b.disabled=state.purchaseBusy||p.uncertain;
      const review=document.getElementById('reviewPick');if(review)review.disabled=!valid||state.purchaseBusy||!!p.failure;
      const zone=document.getElementById('swipeZone');if(zone){zone.setAttribute('aria-disabled',String(!valid||state.purchaseBusy||!!p.waiting||p.uncertain||!!p.failure));zone.tabIndex=valid&&!p.waiting&&!p.uncertain&&!p.failure&&!state.purchaseBusy?0:-1;}
      if(zone){
        zone.classList.toggle('is-waiting',!!p.waiting);
        const text=zone.querySelector('.swipe-text'),label=p.waiting?'Getting the latest price\u2026':isDesktop()?'Drag up to punch ticket':'Swipe up to punch ticket';
        if(text&&text.textContent!==label)text.textContent=label;
        const sub=zone.querySelector('.swipe-sub'),hint=p.waiting?'Your ticket punches by itself. Tap Edit to stop.':isDesktop()?'Drag until the ticket fills yellow, or press Enter':'Slide from here to submit';
        if(sub&&sub.textContent!==hint)sub.textContent=hint;
      }
      const edit=document.getElementById('liveEdit');if(edit)edit.disabled=state.purchaseBusy||p.uncertain;
      const retry=document.getElementById('liveRetry');if(retry){retry.hidden=!p.uncertain;retry.disabled=state.purchaseBusy;}
    }
    const isDesktop=()=>matchMedia('(hover: hover) and (pointer: fine)').matches&&window.innerWidth>=720;
    function wireClassicSwipe(){
      const z=document.getElementById('swipeZone'),fill=document.getElementById('swipeProgress');if(!z||!fill)return;
      const sheet=z.closest('.rh-sheet')||z.closest('.sheet');
      let y=null,id=null,progress=0,base=null,box=null,start=0,finishing=false,desk=false;
      const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
      const allowed=()=>!finishing&&z.isConnected&&z.getAttribute('aria-disabled')!=='true'&&state.purchase?.stage==='slip';
      // Mobile: swipe far enough and the yellow floods the screen. Desktop: drag up until the yellow covers the ticket itself.
      const cap=()=>desk?Math.max(1,base.top-box.top):Infinity;
      const threshold=()=>desk?Math.max(110,cap()*.85):Math.min(280,Math.max(155,window.innerHeight*.3));
      const shape=d=>{progress=Math.max(0,Math.min(d,cap()));fill.style.left=base.left+'px';fill.style.width=base.width+'px';fill.style.bottom=(window.innerHeight-base.bottom)+'px';fill.style.height=(base.height+progress)+'px';fill.style.opacity='1';fill.style.borderRadius='14px';z.classList.toggle('ready',progress>=threshold());};
      const reset=()=>{if(!reduce())fill.style.transition='height .18s ease,opacity .18s ease';fill.style.opacity='0';fill.style.height='0';z.classList.remove('ready','dragging');};
      const finish=()=>{if(!allowed())return;finishing=true;if(window.__sxSwipe)window.__sxSwipe.until=Date.now()+900;const p=state.purchase;const sec=reduce()?'none':'height .28s ease,left .28s ease,width .28s ease,bottom .28s ease,border-radius .28s ease';fill.style.transition=sec;fill.style.opacity='1';
        if(desk&&box){fill.style.left=box.left+'px';fill.style.width=box.width+'px';fill.style.bottom=(window.innerHeight-box.bottom)+'px';fill.style.height=box.height+'px';fill.style.borderRadius=sheet?getComputedStyle(sheet).borderRadius:'14px';}
        else{fill.style.bottom='0';fill.style.left='0';fill.style.width='100vw';fill.style.height='100dvh';fill.style.borderRadius='0';}
        setTimeout(()=>{finishing=false;const ok=state.purchase===p&&allowed()&&canPunch(p);dlog('finish',ok?'submit':'abort');if(ok){punchTicket(p);if(!state.purchaseBusy&&!p.waiting)reset();}else reset();},reduce()?0:300);};
      // Drag handlers live on window while a drag is active, so a release is never missed (even outside the ticket or the window).
      const swipe=window.__sxSwipe=window.__sxSwipe||{active:false,until:0};
      const detach=()=>{window.removeEventListener('pointermove',mv,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);swipe.active=false;};
      const cancel=()=>{if(y===null)return;y=null;id=null;detach();dlog('cancel');reset();};
      const mv=e=>{if(y===null)return;if(e.pointerType==='mouse'&&e.buttons===0){up(e);return;}e.preventDefault();shape(y-e.clientY);};
      const up=e=>{if(y===null)return;const distance=Math.max(progress,Math.min(y-e.clientY,cap())),elapsed=Math.max(1,performance.now()-start),done=distance>=threshold()||(!desk&&distance>=45&&distance/elapsed>.65);y=null;id=null;detach();dlog('up','d='+Math.round(distance)+' thr='+Math.round(threshold())+' done='+done);if(done&&allowed()){swipe.until=Date.now()+900;finish();}else reset();};
      z.onpointerdown=e=>{dlog('down',allowed()?'ok':'blocked '+(state.purchase?.stage||'-')+' aria='+z.getAttribute('aria-disabled')+' busy='+state.purchaseBusy+' fail='+(state.purchase?.failure?1:0));if(!allowed())return;e.preventDefault();desk=isDesktop()&&!!sheet;start=performance.now();fill.style.transition='none';base=z.getBoundingClientRect();if(desk){const r=sheet.getBoundingClientRect();box={left:r.left,width:r.width,top:Math.max(0,r.top),bottom:Math.min(window.innerHeight,r.bottom),height:Math.min(window.innerHeight,r.bottom)-Math.max(0,r.top)};}y=e.clientY;id=e.pointerId;swipe.active=true;shape(0);try{z.setPointerCapture(id);}catch{}z.classList.add('dragging');
        window.addEventListener('pointermove',mv,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);};
      z.onpointercancel=cancel;
      z.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();if(allowed()){desk=isDesktop()&&!!sheet;if(desk){base=z.getBoundingClientRect();const r=sheet.getBoundingClientRect();box={left:r.left,width:r.width,top:Math.max(0,r.top),bottom:Math.min(window.innerHeight,r.bottom),height:Math.min(window.innerHeight,r.bottom)-Math.max(0,r.top)};}else base=z.getBoundingClientRect();finish();}}};
    }
    function showClassicTrain(route='6',warm=false){const el=document.createElement('div');el.className='train-overlay'+(warm?' sx-warm':'');el.innerHTML='<div class="train-stage"><div class="train"><div class="trainwindow"></div><div class="trainwindow"></div>'+classicBullet(route)+'<div class="trainwindow"></div></div></div><div class="train-label">TICKET PUNCHED</div>';document.body.appendChild(el);const stage=el.querySelector('.train-stage');el.style.setProperty('--sx-run',((stage?stage.offsetWidth:800)+430)+'px');setTimeout(()=>el.remove(),warm?150:2700);}




    // The backend is the sole authority for grants, username and balances.
    async function collectRewards(){
      if(!state.token||state.rewardBusy)return;
      const gen=state.generation,token=state.token;state.rewardBusy=true;
      let daily=false,weekly=false;
      try{
        const grants=await rpc('get_my_reward_status',token);
        if(gen!==state.generation)return;
        if(!Array.isArray(grants)||grants.length!==2)throw Error('Reward status unavailable');
        for(const kind of ['DAILY_GRANT','WEEKLY_GRANT']){
          if(gen!==state.generation)return;
          if(!grants.some(g=>g.reward_kind===kind&&g.available===true))continue;
          const awarded=await rpc('claim_my_reward',token,{p_kind:kind});
          if(gen!==state.generation)return;
          if(awarded===true){if(kind==='DAILY_GRANT')daily=true;else weekly=true;}
          else if(awarded!==false)throw Error('Unconfirmed grant');
        }
        state.meError='';
      }catch(e){if(gen===state.generation)state.meError='Reward check unavailable. You can retry safely from Me.';}
      finally{if(gen===state.generation){state.rewardBusy=false;if(weekly){const el=document.createElement('div');el.className='weekly-celebrate';el.id='weeklyCelebrate';el.innerHTML='<button class="celebrate-close" aria-label="Dismiss celebration">&times;</button><div class="nyc-coin"><span class="small-n">N</span><b>Y</b><span class="small-c">C</span></div><h2>Sunday payday!</h2><p>+1,000 Tokens</p><small>All aboard for another week.</small>';document.body.appendChild(el);el.onclick=()=>el.remove();setTimeout(()=>el.remove(),2800);if(daily)showToast('Daily Tokens collected: +50');}else if(daily)showToast('Daily Tokens collected: +50');renderMe();}}
    }
    async function refreshMe(){
      if(!state.token||state.meBusy||state.rewardBusy||state.tab!=='me')return;
      const gen=state.generation;state.meBusy=true;
      try{const [player,rewards,receipts,referrals]=await Promise.all([rpc('get_my_player',state.token),rpc('get_my_reward_status',state.token),rpc('get_my_reward_receipts',state.token),rpc('get_my_referral_status',state.token)]);if(gen!==state.generation)return;const avatars=player?.[0]?.player_id?await rpc('get_player_avatars',state.token,{p_ids:[player[0].player_id]}):[];if(gen!==state.generation)return;if(!Array.isArray(player)||player.length!==1||!Array.isArray(rewards))throw Error('Account unavailable');state.player=player[0];state.referrals=referrals?.[0]||null;state.rewards=rewards;state.receipts=Array.isArray(receipts)?receipts:null;state.avatarLine=avatars?.[0]?.avatar_line||'6';state.meError='';document.getElementById('headerBalance').textContent=(Number(state.player.available_minor)/100).toLocaleString('en-US',{maximumFractionDigits:0});}
      catch(e){if(gen===state.generation)state.meError='Account refresh unavailable. Try again.';}
      finally{if(gen===state.generation){state.meBusy=false;renderMe();}}
    }
    function weekStartNY(){
      const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const val=k=>Number(parts.find(p=>p.type===k).value);const d=new Date(Date.UTC(val('year'),val('month')-1,val('day')));d.setUTCDate(d.getUTCDate()-d.getUTCDay());return d.toISOString().slice(0,10);
    }
    const nyDay=v=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
    function renderMe(){
      const el=document.getElementById('liveMe');if(!el||state.tab!=='me')return;
      const player=state.player,all=state.tickets||[],ready=state.tickets!==null&&!state.portfolioError;
      const risk=all.filter(t=>!completed(t)).reduce((n,t)=>n+minor(t.stake_minor),0);
      const week=weekStartNY(),net=all.filter(t=>completed(t)&&t.closed_at&&nyDay(t.closed_at)>=week).reduce((n,t)=>n+minor(t.net_minor),0);
      const decisive=all.filter(t=>['WON','LOST'].includes(t.status));const win=decisive.length?Math.round(decisive.filter(t=>t.status==='WON').length/decisive.length*100):0;
      const draft=state.meDraft??(/^guest_/i.test(player?.username||'')?'':player?.username??'');
      const focused=document.activeElement?.id==='myName',cursor=focused?document.activeElement.selectionStart:null;
      const markup=`<button class="btn fill" id="liveMeFeedback" type="button" style="margin-bottom:14px">Send Feedback</button><div class="profile-hero">${classicBullet(state.avatarLine,'large')}<div><h2>${safe(/^guest_/i.test(player?.username||'')?'Guest Rider':player?.username||'Your profile')}</h2><p>Beta player</p><small class="muted">${safe(state.accountEmail||'Signed-in account')}</small></div></div><div class="summary-grid"><div class="summary-box"><small>Portfolio</small><strong>${ready?cash(minor(player?.available_minor)+risk):'&mdash;'}</strong></div><div class="summary-box"><small>Weekly P/L</small><strong class="${tone(net)}">${ready?signedCash(net):'&mdash;'}</strong></div><div class="summary-box"><small>Win Rate</small><strong>${ready?win+'%':'&mdash;'}</strong></div></div><p class="intro-note">Prediction statistics. Voids excluded from win rate.</p><section class="shell-section"><div class="section-label"><h2>My Profile</h2><span class="dashes"></span></div><label class="form-label" for="myName">Username</label><div class="inputrow"><input class="field" id="myName" placeholder="Choose a username" maxlength="40" autocomplete="off" value="${safe(draft)}" ${state.meBusy?'disabled':''}><button class="btn small" id="saveName" ${state.meBusy||!player||draft===player.username||!/^[A-Za-z0-9_]{3,40}$/.test(draft)||/^guest_/i.test(draft)?'disabled':''}>Save</button></div><p class="fineprint">3&ndash;40 letters, numbers or underscores.</p></section><section class="shell-section"><div class="section-label"><h2>My Avatar</h2><span class="dashes"></span></div><p class="intro-note">Pick the subway roundel shown by your username. Change it anytime.</p><div class="avatar-grid">${Object.keys(routeColors).filter(r=>r!=='ALL').map(r=>`<button type="button" data-avatar-line="${r}" aria-label="Select ${r} avatar" aria-pressed="${state.avatarLine===r}" ${state.avatarBusy||state.meBusy||!player?'disabled':''}>${classicBullet(r)}</button>`).join('')}</div></section><section class="shell-section"><div class="section-label"><h2>My Rewards</h2><button type="button" class="info-icon" id="liveRewardsInfo" aria-label="How rewards work" aria-expanded="${state.rewardInfo}">i</button><span class="dashes"></span></div>${state.rewardInfo?'<div class="reward-info" role="region" aria-label="How rewards work"><strong>How Rewards Work</strong><p>Daily Reward: Receive 50 Tokens when you sign in each day. Resets at midnight ET.</p><p>Weekly Reward: Receive 1,000 Tokens when you sign in each week. Resets every Sunday at midnight ET.</p><p>Rewards collect automatically, once per period. Unclaimed rewards do not accumulate.</p></div>':''}${['DAILY_GRANT','WEEKLY_GRANT'].map(kind=>{const g=state.rewards?.find(x=>x.reward_kind===kind),receipt=state.receipts?.find(x=>x.reward_kind===kind),done=g?.available===false;return `<div class="reward-row"><span class="reward-check ${done?'':'pending'}" role="img" aria-label="${done?'Received':g?'Not yet received':'Checking status'}">${done?'&#9745;':'&#9744;'}</span><span>${kind==='DAILY_GRANT'?'Daily Reward':'Weekly Reward'}<small class="muted" style="display:block">Last Received: ${receipt?.last_received_at?safe(dateTime(receipt.last_received_at)):state.receipts?'Never':'Checking...'}</small><small class="muted" style="display:block">Next Reset: ${g?safe(dateTime(g.next_reset_at)):'Checking...'}</small></span><strong>${cash(kind==='DAILY_GRANT'?5000:100000)}</strong></div>`}).join('')}${state.meError&&state.meError.includes('Reward')||state.rewards?.some(g=>g.available)?`<button class="btn secondary fill" id="liveClaim" ${state.rewardBusy||state.meBusy?'disabled':''}>Collect Available Rewards</button>`:''}<p class="fineprint">Rewards collect automatically on sign-in. Reset times follow New York time.</p><button class="btn secondary fill" id="liveMeTransactions">View Transaction History</button></section><section class="shell-section"><div class="section-label"><h2>Refer a Friend</h2><span class="dashes"></span></div><p class="intro-note">You both get 100 Tokens when your friend verifies their account and makes a genuine prediction.</p><p>Friends referred: ${safe(state.referrals?.total_referrals??"—")} &middot; Qualified: ${safe(state.referrals?.qualified_referrals??"—")}</p><p>Tokens earned: ${state.referrals?cash(state.referrals.earned_minor):"&mdash;"}</p><button class="btn secondary fill" id="liveShareReferral" ${!state.referrals?.referral_code?"disabled":""}>Share Referral Link</button></section><section class="shell-section"><div class="section-label"><h2>Station Services</h2><span class="dashes"></span></div><p class="intro-note">Your account is saved on the server.</p><button class="btn secondary fill" id="liveMeRefresh" ${state.meBusy?'disabled':''}>Refresh Account</button></section>${state.meError?`<p class="notice" role="status">${safe(state.meError)}</p>`:''}<p class="fineprint" style="text-align:center;margin:18px 0 6px"><a href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a></p>`;
      if(el.dataset.rendered===markup)return;el.dataset.rendered=markup;el.innerHTML=markup;
      const input=el.querySelector('#myName'),save=el.querySelector('#saveName');input.oninput=()=>{state.meDraft=input.value;save.disabled=state.meBusy||!player||input.value===player.username||!/^[A-Za-z0-9_]{3,40}$/.test(input.value)||/^guest_/i.test(input.value);};save.onclick=()=>saveUsername();if(focused&&!input.disabled){input.focus({preventScroll:true});if(cursor!==null)input.setSelectionRange(cursor,cursor);}
      el.querySelector('#liveRewardsInfo').onclick=()=>{state.rewardInfo=!state.rewardInfo;renderMe();};el.querySelectorAll('[data-avatar-line]').forEach(b=>b.onclick=()=>saveAvatar(b.dataset.avatarLine));
      el.querySelector('#liveShareReferral').onclick=()=>shareLink('Ride with me on Subway Exchange! Earn 100 Tokens when you verify your account and make your first prediction.',shareURL('ref',state.referrals.referral_code));
      el.querySelector('#liveMeTransactions').onclick=openTransactions;el.querySelector('#liveMeFeedback').onclick=()=>openFeedback('general_feedback');
      el.querySelector('#liveMeRefresh').onclick=()=>{refreshMe();refreshPortfolio();};const claim=el.querySelector('#liveClaim');if(claim)claim.onclick=async()=>{await collectRewards();if(state.token){await refreshMe();refreshPortfolio();}};
    }
    async function saveAvatar(line){
      if(!Object.hasOwn(routeColors,line)||line==='ALL'||!state.token||state.avatarBusy||state.meBusy)return;
      const gen=state.generation;state.avatarBusy=true;renderMe();
      try{await rpc('set_my_avatar',state.token,{p_line:line});if(gen!==state.generation)return;state.avatarLine=line;state.meError='';showToast('Avatar saved');}
      catch(e){if(gen===state.generation)state.meError='Unable to save avatar. Please try again.';}
      finally{if(gen===state.generation){state.avatarBusy=false;renderMe();}}
    }
    async function saveUsername(){
      const value=state.meDraft?.trim();if(!value||!/^[A-Za-z0-9_]{3,40}$/.test(value)||/^guest_/i.test(value)||state.meBusy||!state.token)return;
      const gen=state.generation;state.meBusy=true;renderMe();
      try{await rpc('update_my_username',state.token,{p_username:value});if(gen!==state.generation)return;state.meDraft=null;state.meError='';showToast('Username saved');}
      catch(e){if(gen===state.generation)state.meError='Unable to save username. It may be unavailable. Try another name.';}
      finally{if(gen===state.generation){state.meBusy=false;if(!state.meError)await refreshMe();else renderMe();}}
    }


    // Real Crew and ranking APIs. No mock standings or test scores.
    const socialTabs=(items,selected)=>'<div class="segment compact-segment">'+items.map(([v,l])=>`<button type="button" data-social-tab="${v}" class="${v===selected?'is-on':''}" ${state.socialBusy?'disabled':''}>${l}</button>`).join('')+'</div>';
    const riderName=v=>/^guest_/i.test(v||'')?'Guest Rider':v||'Rider';
    function socialRows(rows,crew=false){
      if(!rows.length)return '<div class="empty"><h3>No standings yet</h3><p>Only eligible completed predictions count toward official rankings.</p></div>';
      return '<div class="rank-list">'+rows.map(r=>`<div class="rank-row ${crew?'crew-rank':''}"><span class="position">${safe(r.rank)}</span>${crew?'':classicBullet(r.avatar_line||'6','small')}<span class="name" title="${safe(crew?r.crew_name:riderName(r.username))}">${safe(crew?r.crew_name:riderName(r.username))} ${r.is_me||r.is_my_crew?'<span class="badge">YOU</span>':''}${r.is_captain?' <small class="muted">Captain</small>':''}${crew?`<small class="muted" style="display:block">${safe(r.member_count)} members</small>`:''}</span><span class="score ${tone(crew?r.average_net_minor:r.net_minor)}">${signedCash(crew?r.average_net_minor:r.net_minor)}</span></div>`).join('')+'</div>';
    }
    function renderSocial(){
      const tab=state.tab;if(!['crew','ranks'].includes(tab))return;
      const el=document.getElementById(tab==='crew'?'liveCrew':'liveRanks');if(!el)return;
      el.querySelector('dialog[open]')?.close();
      const busy=state.socialBusy?'disabled':'', error=state.socialError?`<p class="notice" role="status">${safe(state.socialError)} <button class="tiny-action" data-social-action="refresh">Retry</button></p>`:'';
      const period=(value)=>`<select class="field" aria-label="Ranking period" id="liveRankPeriod" style="width:auto;min-width:0;padding:6px 28px 6px 10px;font-size:12px;appearance:none;-webkit-appearance:none;background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22m6 9 6 6 6-6%22 fill=%22none%22 stroke=%22%23dce7f0%22 stroke-width=%222.5%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22/%3E%3C/svg%3E');background-position:right 7px center;background-repeat:no-repeat;background-size:16px 16px" ${busy}><option value="WEEKLY" ${value==='WEEKLY'?'selected':''}>Weekly</option><option value="ALL_TIME" ${value==='ALL_TIME'?'selected':''}>All Time</option></select>`;
      const heading=(title,value)=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0"><h2 class="rank-title compact-rank-title" style="margin:0">${title}</h2>${period(value)}</div>`;
      if(tab==='ranks'){
        el.innerHTML=socialTabs([['players','Riders'],['crews','Crews']],state.rankType)+heading(state.rankType==='crews'?'Crew Standings':'Trading Profit',state.rankPeriod)+error+(state.socialBusy?'<p role="status">Loading standings...</p>':socialRows(state.rankRows,state.rankType==='crews'))+'<p class="fineprint">Beta: prediction P/L uses virtual Tokens only. Rewards excluded. Crew scores are averages per eligible member. Weeks reset Sunday, New York time.</p>';
      }else{
        const c=state.crews.find(x=>x.crew_id===state.crewId),captain=c?.is_captain;
        const gear='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';
        const members=state.crewRows.filter(r=>!r.is_me&&!r.is_captain);
        const memberSelect=(id)=>`<select class="field" id="${id}" required ${busy}><option value="">Select a member</option>${members.map(r=>`<option value="${safe(r.player_id)}">${safe(riderName(r.username))}</option>`).join('')}</select>`;
        el.innerHTML=`${error}${state.crews.length>1?`<label class="crew-chooser"><span>Your Crews</span><select class="field" id="liveCrewSelect" ${busy}>${state.crews.map(x=>`<option value="${safe(x.crew_id)}" ${x.crew_id===state.crewId?'selected':''}>${safe(x.crew_name)}</option>`).join('')}</select></label>`:''}${c?`<div class="crew-title"><h2>${safe(c.crew_name)}</h2><button class="icon-plain" data-social-action="settings" aria-label="Crew settings" ${busy}>${gear}</button></div><p class="intro-note">${safe(c.member_count)} members${captain?' &middot; You are captain':''}</p>${heading('Standings',state.crewPeriod)}${state.socialBusy?'<p role="status">Updating Crew...</p>':socialRows(state.crewRows)}${captain?`<button class="btn secondary fill" data-social-action="invite" ${busy}>Share Invite</button>${state.inviteCode?`<p class="live-invite-code">${safe(state.inviteCode)}</p><button class="btn secondary fill" data-social-action="copy" ${busy}>Share or Copy Link</button>`:''}`:''}`:'<div class="empty"><h3>Don&apos;t Ride Alone</h3><p>Create a Crew or join with an invitation code.</p></div>'}<section class="shell-section"><div class="section-label"><h2>Join or Create a Crew</h2><span class="dashes"></span></div><form id="liveJoinCrew" class="live-social-form"><label class="form-label" for="liveJoinCode">Join by Invitation Code</label><div class="inputrow"><input id="liveJoinCode" class="field" autocomplete="off" placeholder="Enter code" required maxlength="32" pattern="(?:[a-fA-F0-9]{32}|[23456789A-HJ-NP-Za-hj-np-z]{8})" ${busy}><button class="btn small" ${busy}>Join</button></div></form><form id="liveCreateCrew" class="live-social-form"><label class="form-label" for="liveNewCrew">Pick Your New Crew Name</label><div class="inputrow"><input id="liveNewCrew" class="field" required minlength="2" maxlength="80" placeholder="Name your Crew" ${busy}><button class="btn small" ${busy}>Create</button></div></form></section><p class="fineprint">Standings use virtual Tokens only.</p>`;
        if(c&&state.crewSettings){
          const d=document.createElement('dialog');d.id='liveCrewSettings';d.style.cssText='width:min(92vw,480px);max-height:85vh;overflow:auto;border:1px solid #637589;border-radius:16px;background:#112a45;color:white;padding:20px;box-sizing:border-box';
          d.innerHTML=`<div class="crew-title"><h2>Crew Settings</h2><button class="icon-plain" data-social-action="close-settings" aria-label="Close settings">&#10005;</button></div>${captain?`<form id="liveRenameCrew" class="live-social-form"><label class="form-label" for="liveCrewTitle">Change Crew Name</label><div class="inputrow"><input id="liveCrewTitle" class="field" minlength="2" maxlength="80" required value="${safe(c.crew_name)}" ${busy}><button class="btn small" ${busy}>Save</button></div></form><form id="liveRemoveMember" class="live-social-form"><label class="form-label" for="liveRemoveSelect">Remove Member</label><div class="inputrow">${memberSelect('liveRemoveSelect')}<button class="btn small secondary" ${busy||!members.length?'disabled':''}>Remove</button></div></form><form id="liveTransferMember" class="live-social-form"><label class="form-label" for="liveTransferSelect">Transfer Captaincy</label><div class="inputrow">${memberSelect('liveTransferSelect')}<button class="btn small secondary" ${busy||!members.length?'disabled':''}>Transfer</button></div><p class="fineprint">You will become a regular Crew member.</p></form>`:`<button class="btn secondary fill" data-social-action="leave" ${busy}>Leave Crew</button>`}`;
          el.appendChild(d);d.addEventListener('cancel',()=>{state.crewSettings=false;});d.showModal();
        }
        const sel=el.querySelector('#liveCrewSelect');if(sel)sel.onchange=()=>{state.crewId=sel.value;state.inviteCode='';state.crewSettings=false;refreshSocial();};
        for(const [id,fn] of [['liveJoinCrew',()=>socialMutation('join_crew',{p_code:el.querySelector('#liveJoinCode').value.trim().toLowerCase()})],['liveCreateCrew',()=>socialMutation('create_my_crew',{p_title:el.querySelector('#liveNewCrew').value.trim()})],['liveRenameCrew',()=>socialMutation('rename_crew',{p_crew:c.crew_id,p_title:el.querySelector('#liveCrewTitle').value.trim()})],['liveRemoveMember',()=>{const m=el.querySelector('#liveRemoveSelect').value;if(m&&confirm('Remove this member?'))socialMutation('remove_crew_member',{p_crew:c.crew_id,p_member:m});}],['liveTransferMember',()=>{const m=el.querySelector('#liveTransferSelect').value;if(m&&confirm('Transfer captaincy?'))socialMutation('transfer_crew_captain',{p_crew:c.crew_id,p_member:m});}]]){const f=el.querySelector('#'+id);if(f)f.onsubmit=e=>{e.preventDefault();fn();};}
      }
      const periodSelect=el.querySelector('#liveRankPeriod');if(periodSelect)periodSelect.onchange=()=>{if(tab==='crew')state.crewPeriod=periodSelect.value;else state.rankPeriod=periodSelect.value;refreshSocial();};
      el.querySelectorAll('[data-social-tab]').forEach(b=>b.onclick=()=>{state.rankType=b.dataset.socialTab;refreshSocial();});
      el.querySelectorAll('[data-social-action]').forEach(b=>b.onclick=async()=>{
        const a=b.dataset.socialAction,id=state.crewId;
        if(a==='settings'||a==='close-settings'){state.crewSettings=a==='settings';renderSocial();return;}
        if(a==='refresh')return refreshSocial();
        if(a==='copy'||(a==='invite'&&state.inviteCode)){const c=state.crews.find(x=>x.crew_id===id);return shareLink('Join my Crew - '+(c?.crew_name||'')+' - on Subway Exchange!',shareURL('crew',state.inviteCode));}
        if(a==='invite')return socialMutation('create_crew_invite',{p_crew:id});
        if(a==='leave'&&confirm('Leave this Crew?'))return socialMutation('leave_crew',{p_crew:id});
      });
    }
    async function attachAvatars(rows,token){
      const ids=[...new Set(rows.map(r=>r.player_id).filter(Boolean))],map=new Map();
      for(let i=0;i<ids.length;i+=100){const avatars=await rpc('get_player_avatars',token,{p_ids:ids.slice(i,i+100)});if(!Array.isArray(avatars))throw Error('Invalid avatars');for(const a of avatars)map.set(a.player_id,a.avatar_line);}
      return rows.map(r=>({...r,avatar_line:map.get(r.player_id)||'6'}));
    }
    async function refreshSocial(){
      const tab=state.tab;if(!state.token||!['crew','ranks'].includes(tab)||state.socialBusy)return;
      const gen=state.generation,epoch=++state.socialEpoch,token=state.token;state.socialBusy=true;state.socialError='';renderSocial();
      const current=()=>gen===state.generation&&epoch===state.socialEpoch;
      try{
        if(tab==='crew'){
          const crews=await rpc('get_my_crews',token);if(!current())return;if(!Array.isArray(crews))throw Error('Invalid crew response');state.crews=crews;
          if(!crews.some(c=>c.crew_id===state.crewId)){state.crewId=crews[0]?.crew_id||null;state.inviteCode='';}
          const rows=state.crewId?await rpc('get_crew_leaderboard',token,{p_crew:state.crewId,p_period:state.crewPeriod}):[];if(!current())return;if(!Array.isArray(rows))throw Error('Invalid standings');const enriched=await attachAvatars(rows,token);if(!current())return;state.crewRows=enriched;
        }else{const rows=await rpc(state.rankType==='crews'?'get_global_crew_leaderboard':'get_player_leaderboard',token,{p_period:state.rankPeriod});if(!current())return;if(!Array.isArray(rows))throw Error('Invalid rankings');const enriched=state.rankType==='crews'?rows:await attachAvatars(rows,token);if(!current())return;state.rankRows=enriched;}
      }catch(e){if(current()){state.socialError='Unable to load current data. Please retry.';if(tab==='crew'){state.crews=[];state.crewRows=[];}else state.rankRows=[];}}
      finally{if(current()){state.socialBusy=false;if(state.tab===tab)renderSocial();else if(['crew','ranks'].includes(state.tab))refreshSocial();}}
    }
    async function socialMutation(name,args){
      if(state.socialBusy||!state.token)return;const gen=state.generation,token=state.token;state.crewSettings=false;state.socialBusy=true;state.socialError='';renderSocial();let ok=false;
      try{const result=await rpc(name,token,args);if(gen!==state.generation)return;if(name==='create_crew_invite'){if(typeof result!=='string'||!invitePattern.test(result))throw Error('Invalid code');state.inviteCode=result;const c=state.crews.find(x=>x.crew_id===state.crewId);await shareLink('Join my Crew - '+(c?.crew_name||'')+' - on Subway Exchange!',shareURL('crew',result));}else if(['create_my_crew','join_crew'].includes(name)){if(typeof result!=='string')throw Error('Invalid Crew ID');state.crewId=result;state.inviteCode='';}else if(['leave_crew','transfer_crew_captain','revoke_crew_invites'].includes(name)){state.inviteCode='';}ok=true;showToast(name==='create_crew_invite'?'Invitation created':'Crew updated');}
      catch(e){if(gen===state.generation)state.socialError='Action could not be confirmed. Refresh before retrying; the request may have reached the server.';}
      finally{if(gen===state.generation){state.socialBusy=false;if(ok)refreshSocial();else renderSocial();}}
    }


    // Guest browsing and the separate live-market practice pass. Account trading still uses verified authentication.
    const GUEST_DEFAULT=true; // kill switch: set false, or use ?guest=0 to force it off for testing
    const guestParam=new URLSearchParams(location.search).get('guest');
    const guestEnabled=guestParam==='0'?false:(guestParam==='1'||GUEST_DEFAULT);
    const guest={on:false,rows:[],loaded:false,busy:false,error:'',fails:0,timer:null,tick:null,route:'ALL',type:'All Types',search:'',sig:'',pick:null,signature:''};
    const passAPI=liveUI?window.SubwayLiveGuest:null,localPreview=['localhost','127.0.0.1','::1'].includes(location.hostname);
    const guestPass={available:!!passAPI&&localPreview,resultService:false,checked:false,busy:false,polling:false,nextPoll:0,state:null};
    const passState=()=>passAPI?.load(localStorage);
    const withPassLock=fn=>navigator.locks?.request?navigator.locks.request(passAPI.KEY,fn):Promise.resolve().then(fn);
    const trainToken='<svg class="lr-pass-token" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#f2c44b" stroke="#c7962f" stroke-width="1.6"/><path fill="#17202c" d="M14.5 8.5h11a4 4 0 0 1 4 4V26a3.5 3.5 0 0 1-3.5 3.5H14a3.5 3.5 0 0 1-3.5-3.5V12.500a4 4 0 0 1 4-4Z"/><path fill="#f2c44b" d="M13.500 14h5.700v6.500h-5.700zM20.800 14h5.700v6.500h-5.700zM17 10.500h6v1.700h-6z"/><circle cx="14.800" cy="25" r="1.600" fill="#f2c44b"/><circle cx="25.200" cy="25" r="1.600" fill="#f2c44b"/><path fill="none" stroke="#17202c" stroke-width="2" stroke-linecap="round" d="m14.500 30.500-2 3.500m13-3.500 2 3.500"/></svg>';
    function renderGuestPass(){
      const slot=document.getElementById('guestPass');if(!slot||!guestPass.available)return;
      const p=guestPass.state=passState(),left=passAPI.remaining(p),signature=JSON.stringify([p,guestPass.checked,guestPass.resultService]);
      if(slot.dataset.signature===signature)return;
      const opened=slot.querySelector('details')?.open;slot.dataset.signature=signature;slot.hidden=false;
      slot.innerHTML=`<div class="lr-pass-bar">${trainToken}<div class="lr-pass-copy"><strong>${left?'Your guest pass':'Your two free picks are in'}</strong><span>${left?`${left} of 2 free predictions left`:'Create a free account to keep playing'}</span></div><div class="lr-pass-balance"><strong>${tokens(p.balance)}</strong><span>Practice balance</span></div><button class="btn lr-pass-signup" type="button">${left?'Sign up +1,000 T':'Unlock 1,000 T'}</button></div>${p.tickets.length?`<details class="lr-pass-history" ${opened?'open':''}><summary>Your practice predictions (${p.tickets.length})</summary>${p.tickets.map(t=>`<article class="lr-pass-ticket">${classicBullet(t.route,'small')}<div><strong>${safe(t.question)}</strong><span>${safe(t.side)} · ${fmt(t.askPpm)} · ${tokens(t.stakeMinor)}</span></div><span class="lr-pass-result ${safe(t.status)}">${t.status==='pending'?'Awaiting result':t.status==='void'?'Refunded':t.status==='won'?'Won '+tokens(t.payoutMinor):'Lost'}</span></article>`).join('')}</details>`:''}<p class="lr-pass-note">Practice Tokens only work in this browser.${guestPass.checked&&!guestPass.resultService?' Live outcome service is not enabled in this preview yet.':''}</p>`;
      slot.querySelector('.lr-pass-signup').onclick=()=>{guestStop();signInView('',true);};
    }
    async function checkGuestPass(){
      if(!passAPI||guestPass.checked)return;
      try{const {data,error}=await authClient.rpc('get_guest_market_outcomes',{p_market_ids:[]});guestPass.resultService=!error&&Array.isArray(data);}catch{}
      guestPass.checked=true;guestPass.available=guestPass.resultService||localPreview;
      if(guest.on){renderGuestPass();guestSheetSync();}
    }
    async function pollGuestResults(){
      if(!guestPass.available||!guestPass.resultService||guestPass.polling||Date.now()<guestPass.nextPoll)return;
      const pending=passState().tickets.filter(t=>t.status==='pending'&&Date.now()>=Date.parse(t.deadline||t.lockAt)).map(t=>t.marketId);
      if(!pending.length)return;guestPass.polling=true;guestPass.nextPoll=Date.now()+12000;
      try{const {data,error}=await authClient.rpc('get_guest_market_outcomes',{p_market_ids:[...new Set(pending)]});if(error||!Array.isArray(data))return;
        const completed=await withPassLock(()=>{const current=passState(),settled=passAPI.settle(current,data);if(settled.length)passAPI.save(localStorage,current);return settled;});
        if(completed.length){renderGuestPass();const returned=completed.reduce((sum,t)=>sum+t.payoutMinor,0);if(returned)liveUI.showReward('+'+tokens(returned)+' practice Tokens returned');else showToast('Your practice prediction settled.');}
      }catch{}finally{guestPass.polling=false;}
    }
    const draftKey='sx_draft_v1',draftTtl=30*60*1000;
    const track=(name,props={})=>{try{if(typeof window.sxTrack==='function')window.sxTrack(name,props);}catch{}};
    const guestStyle=document.createElement('style');
    guestStyle.textContent='.gsheet{position:fixed;left:0;right:0;bottom:0;z-index:40;margin:0 auto;max-width:520px;max-height:92dvh;overflow-y:auto;background:#0B223D;border:1px solid #5F7792;border-bottom:0;border-radius:18px 18px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -10px 40px #000a}.gsheet h3{font-family:var(--font);margin:0 0 4px;font-size:18px}.gsheet .fineprint{margin:8px 0 0}.gback{position:fixed;inset:0;z-index:39;background:#020815b8}.gbar{display:flex;align-items:center;justify-content:space-between;gap:10px}.gcode{letter-spacing:.4em;text-align:center;font-size:22px}.guest-login{min-height:36px;padding:6px 14px;font-size:13px;white-space:nowrap}';
    document.head.appendChild(guestStyle);
    function guestRows(){
      const now=Date.now();
      return guest.rows.filter(r=>lineConfig.get(r.route)?.enabled===true&&Date.parse(r.lock_at)>now&&r.quotes.YES&&r.quotes.NO&&['YES','NO'].every(s=>Date.parse(r.quotes[s].quote_expires_at)+30000>now));
    }
    function guestStop(){if(guest.on&&guest.pick&&!guest.pick.trialComplete&&addressMarket()){linkedMarket=guest.pick.market.market_id;linkedSide=guest.pick.side;}guest.on=false;clearInterval(guest.timer);clearInterval(guest.tick);guest.timer=guest.tick=null;document.getElementById('guestOverlay')?.remove();document.body.classList.remove('modal-open');}
    function guestExit(message=''){guestStop();signInView(message);}
    async function guestLoad(){
      if(!guest.on||guest.busy||document.hidden||!authClient)return;
      guest.busy=true;
      try{
        const ctrl=new AbortController(),t=setTimeout(()=>ctrl.abort(),12000);
        let m,c;try{[m,c]=await Promise.all([authClient.rpc('get_open_markets').abortSignal(ctrl.signal),authClient.rpc('get_gameplay_line_config').abortSignal(ctrl.signal)]);}finally{clearTimeout(t);}
        if(!guest.on)return;
        if(m.error||c.error||!Array.isArray(m.data))throw Error('bad response');
        applyLineConfig(c.data);
        const now=Date.now(),fresh=groupMarkets(m.data);
        if(liveUI){const ids=new Set(fresh.map(r=>r.market_id));for(const r of fresh){r.seen=now;r.current=true;}for(const r of guest.rows)if(!ids.has(r.market_id)&&Date.parse(r.lock_at)>now&&now-(r.seen||0)<45000)fresh.push({...r,current:false});}
        guest.rows=fresh;rememberMarkets(fresh);guest.error='';guest.fails=0;guest.loaded=true;guest.loadedAt=Date.now();window.sxLog?.board(true,fresh);
      }catch{
        window.sxLog?.board(false);
        guest.fails++;guest.error='Live data unavailable. Retrying automatically.';
        if(!guest.loaded&&guest.fails>=2){guest.busy=false;guestExit('');return;}
      }
      guest.busy=false;
      if(guest.on){guestRender();void pollGuestResults();}
    }
    function guestView(){
      main.removeAttribute('data-account-page');
      guest.on=true;guest.pick=null;if(!guest.rows.length)guest.rows=rememberedMarkets();guest.loaded=false;guest.fails=0;guest.error='';guest.sig='';guest.fsig='';
      document.querySelector('.sticky-nav').hidden=true;setChrome('out');
      const so=document.getElementById('liveLogout');if(so)so.hidden=true;
      main.innerHTML='<div class="pagehead"><div><h1>Markets</h1><p>Predict NYC subway arrivals. Always free to play.</p></div><button class="btn secondary guest-login" id="guestLogin" type="button">Log in</button></div><div class="ticker"><span>● <strong>LIVE MTA DATA</strong> · Virtual Tokens</span></div><section class="shell-section filters-section" id="guestFilters"></section><section class="shell-section"><div class="sx-market-tools">'+searchField('guestMarketSearch')+'</div><p id="guestStatus" class="fineprint" role="status">Loading live markets...</p><div class="cards" id="guestCards"></div><p class="intro-note">Free to play. Tokens have no cash value.</p></section>';
      document.getElementById('guestLogin').onclick=()=>guestExit('');
      if(liveUI)redesignHeader('guest');
      const brand=document.querySelector('header .brand');
      if(brand&&liveUI){
        const home=()=>{if(guest.on){guestTab('lines');scrollTop(true);}};
        brand.style.cursor='pointer';brand.setAttribute('role','button');brand.setAttribute('aria-label','Subway Exchange markets');brand.tabIndex=0;
        brand.onclick=home;brand.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();home();}};
      }
      if(passAPI){const pass=document.createElement('section');pass.id='guestPass';pass.className='lr-pass';pass.hidden=true;main.querySelector('.ticker').before(pass);renderGuestPass();void checkGuestPass();}
      if(liveUI)guestCrewTab();
      const search=document.getElementById('guestMarketSearch');
      if(stationSearch){
        const pick=route=>{guest.route=route;guest.type='All Types';guest.sig='';guestRender();};
        stationSearch.mount(search,{rows:guestRows,onStation:()=>pick('ALL'),onLine:pick,onChange:()=>{guest.sig='';guestRender();}});
      }else{search.value=guest.search;search.oninput=()=>{guest.search=search.value;guest.sig='';guestRender();};}
      track('landing_view');
      clearInterval(guest.timer);clearInterval(guest.tick);
      guest.timer=setInterval(guestLoad,6000);
      guest.tick=setInterval(()=>{if(!guest.on)return;if(liveUI)guestRender();else guestTickNow();
        // Check sooner while every quote has expired, as the signed-in board does.
        if(guest.loaded&&!guest.error&&Date.now()-guest.loadedAt>=1500&&guest.rows.every(r=>['YES','NO'].some(side=>Date.parse(r.quotes[side].quote_expires_at)<=Date.now())))guestLoad();},1000);
      guestLoad();
    }
    // Signed-out visitors get two tabs: the board, and a page that explains Crews.
    const guestTabs=[['lines','Markets','<path d="M5 18V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v12H5ZM5 11h14M8 16h2m4 0h2M7 21l2-3m8 3-2-3"/>'],['crew','Crew','<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/><path d="M16 3.2a4 4 0 0 1 0 7.6"/>']];
    function guestCrewTab(){
      const crew=document.createElement('section');crew.id='guestCrew';crew.className='lr-guest-crew';
      crew.innerHTML='<h1>Crew</h1><p>A Crew is your group of friends on Subway Exchange. See who calls the trains best.</p><ul><li><strong>Start or join one.</strong> Name your own Crew, or join a friend’s with their invite.</li><li><strong>Compete with each other.</strong> Every Crew has its own leaderboard.</li><li><strong>Take on other Crews.</strong> Your Crew is ranked against the rest.</li></ul><button class="btn" type="button">Sign up to start a Crew</button><p class="fineprint">Free to play. Tokens have no cash value.</p>';
      crew.querySelector('button').onclick=()=>{guestStop();signInView('',true);};main.append(crew);
      const bar=document.getElementById('bottomNav');bar.innerHTML='';
      for(const [tab,label,path] of guestTabs){
        const b=document.createElement('button');b.type='button';b.className='navitem';b.dataset.guestTab=tab;
        b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg><span>'+label+'</span>';
        b.onclick=()=>guestTab(tab,true);bar.append(b);
      }
      document.querySelector('.sticky-nav').hidden=false;guestTab('lines');
    }
    function guestTab(tab,scroll=false){
      main.toggleAttribute('data-guest-crew',tab==='crew');
      for(const b of document.querySelectorAll('[data-guest-tab]')){const on=b.dataset.guestTab===tab;b.classList.toggle('is-on',on);b.setAttribute('aria-current',on?'page':'false');}
      if(scroll)scrollTop();
    }
    function guestRender(){
      const host=document.getElementById('guestCards'),filt=document.getElementById('guestFilters');if(!host||!filt)return;
      openLinkedMarket(guestRows(),guest.loaded,guest.error);
      const rows=guestRows(),routes=new Set(rows.map(r=>r.route));
      if(guest.route!=='ALL'&&!routes.has(guest.route))guest.route='ALL';
      const types=new Set(['All Types',...rows.filter(r=>guest.route==='ALL'||r.route===guest.route).map(r=>r.type)]);
      if(!types.has(guest.type))guest.type='All Types';
      const orderedRoutes=['ALL',...Object.keys(routeColors).filter(r=>r!=='ALL'&&routes.has(r))];
      const allTypes=[...new Set(['All Types','Next Train','Upcoming Train','Beat the MTA','Rush Hour','Line Wars',...types])];
      const fsig=JSON.stringify([guest.route,guest.type,orderedRoutes,allTypes.map(t=>[t,types.has(t)])]);
      if(fsig!==guest.fsig){
        guest.fsig=fsig;const rs=filt.querySelector('.routebar')?.scrollLeft||0,ts=filt.querySelector('.chiprow')?.scrollLeft||0;
        filt.innerHTML=`<div class="section-label"><h2>Choose Your Line</h2><span class="dashes"></span></div><div class="routebar" role="group" aria-label="Filter markets by subway line">${orderedRoutes.map(r=>`<button type="button" class="route-filter ${r===guest.route?'is-on':''}" data-route="${safe(r)}" aria-pressed="${r===guest.route}" aria-label="${r==='ALL'?'All lines':'Line '+safe(r)}">${classicBullet(r,r==='ALL'?'all':'')}</button>`).join('')}</div><div class="chiprow" role="group" aria-label="Filter markets by category">${allTypes.map(t=>`<button class="chip ${t===guest.type?'is-on':''}" data-type="${safe(t)}" aria-pressed="${t===guest.type}" ${types.has(t)?'':'disabled'}>${safe(t)}</button>`).join('')}</div>`;
        filt.querySelector('.routebar').scrollLeft=rs;filt.querySelector('.chiprow').scrollLeft=ts;
        filt.querySelectorAll('button:not(:disabled)').forEach(b=>b.onclick=()=>{
          if(b.dataset.route)guest.route=guest.route===b.dataset.route?'ALL':b.dataset.route;
          if(b.dataset.type)guest.type=guest.type===b.dataset.type?'All Types':b.dataset.type;
          guest.fsig='';guest.sig='';guestRender();
        });
      }
      const inFilters=rows.filter(r=>(guest.route==='ALL'||r.route===guest.route)&&(guest.type==='All Types'||r.type===guest.type));
      const shown=inFilters.filter(r=>matchesSearch(r,guest.search));
      if(liveUI){
        const canTrade=r=>!guest.error&&steady(r,Date.now());
        liveUI.renderBoard(host,null,{rows:shown,featured:false,now:Date.now(),canTrade,open:openMarket});
        if(!shown.length){
          const box=host.querySelector('#boardEmpty');
          if(stationSearch?.active()&&guest.loaded&&!guest.error)searchEmptyBoard(box,guest.route,()=>{stationSearch.reset();guest.route='ALL';guest.type='All Types';guestRender();});
          else if(box.dataset.signature){delete box.dataset.signature;box.innerHTML='<h3>No Trains on This Track</h3><p>Checking for live markets...</p>';}
        }
        const active=shown.filter(canTrade).length,status=document.getElementById('guestStatus');if(status)status.textContent=guest.error||(active?active+' live markets'+(shown.length>active?' · '+(shown.length-active)+' updating odds':''):'Checking for fresh quotes...');renderGuestPass();guestSheetSync();return;
      }
      const sig=JSON.stringify(shown.map(r=>[r.market_id,r.quotes.YES.ask_ppm,r.quotes.NO.ask_ppm]));
      if(sig!==guest.sig){
        guest.sig=sig;
        host.innerHTML=shown.length?shown.map(r=>`<article class="market-card" data-gm="${safe(r.market_id)}" role="button" tabindex="0" aria-label="Open ${safe(r.question)}"><div class="card-flex"><div class="card-info"><div class="card-question">${classicBullet(r.route,'small')}<span class="card-title">${safe(r.question)}</span></div><div class="card-meta"><span>${safe(r.type)}</span><span class="meta-lock"> &middot; <span data-glock="${safe(r.market_id)}"></span></span></div></div><div class="card-side-buttons">${['YES','NO'].map(s=>`<button class="pricebtn ${s==='NO'?'no':''}" data-gpick="${s}">${s} <b>${fmt(r.quotes[s].ask_ppm)}</b></button>`).join('')}</div></div></article>`).join(''):`<div class="empty">${classicBullet('6')}<h3>No Trains on This Track</h3><p>Checking for live markets...</p></div>`;
        host.querySelectorAll('[data-gm]').forEach(el=>{
          const open=side=>{const r=guestRows().find(x=>x.market_id===el.dataset.gm);if(r)guestOpen(r,side);};
          el.onclick=e=>open(e.target.closest('[data-gpick]')?.dataset.gpick||null);
          el.onkeydown=e=>{if(e.target===el&&['Enter',' '].includes(e.key)){e.preventDefault();open(null);}};
        });
      }
      const st=document.getElementById('guestStatus');if(st)st.textContent=guest.error||(shown.length?shown.length+' live markets':'Checking for fresh quotes...');
      guestTickNow();guestSheetSync();
    }
    function guestTickNow(){for(const el of document.querySelectorAll('[data-glock]')){const r=guest.rows.find(x=>x.market_id===el.dataset.glock);if(r){const n=Math.max(0,Math.ceil((Date.parse(r.lock_at)-Date.now())/1000));el.textContent='Locks in '+Math.floor(n/60)+':'+String(n%60).padStart(2,'0');}}}
    // Ticket (signed out): choose side and stake, then "Create an Account to Play!"
    function guestOpen(r,side){
      guest.pick={market:r,side:side||'YES',stake:25,custom:false,stage:'detail',signupMode:'create',msg:''};
      track('market_opened',{line:r.route,market:r.market_id});guestSheet();
    }
    function guestClose(){
      if(liveUI&&guest.pick){try{const draft=JSON.parse(localStorage.getItem(draftKey)||'null');if(draft?.marketId===guest.pick.market.market_id)localStorage.removeItem(draftKey);}catch{}}
      guest.pick=null;document.getElementById('guestOverlay')?.remove();document.body.classList.remove('modal-open');clearMarketAddress();
    }
    const guestCurrent=()=>{const p=guest.pick;return p?guestRows().find(r=>r.market_id===p.market.market_id)||null:null;};
    const guestFresh=r=>r.current!==false&&['YES','NO'].every(side=>Date.parse(r.quotes[side].quote_expires_at)>Date.now());
    // Like punchTicket: wait out the gap between quotes, then take the same price or better.
    async function guestQuote(p,side,ask){
      const until=Date.now()+PUNCH_WAIT_MS;
      for(;;){
        if(guest.pick!==p||!guest.on)return 'closed';
        const r=guestCurrent(),action=window.SubwayMarketUI.quoteAction(ask,r&&!guest.error&&guestFresh(r)?r.quotes[side]:null,Date.now());
        if(action!=='wait')return action;
        if(!r||Date.now()>=until)return 'timeout';
        await new Promise(done=>setTimeout(done,250));
      }
    }
    function guestSheetSync(){
      const p=guest.pick;if(!p||p.stage!=='detail')return;
      const r=guestCurrent();
      if(r){p.market=r;for(const b of document.querySelectorAll('#guestOverlay [data-gside]'))b.querySelector('strong').textContent=fmt(r.quotes[b.dataset.gside].ask_ppm);}
      if(r)liveUI?.syncDetail(document.getElementById('guestOverlay'),r);
      const practice=guestPass.available&&passAPI.remaining(passState())>0,max=practice?passAPI.MAX_STAKE:250;
      const gross=Math.floor(p.stake*100*1000000/p.market.quotes[p.side].ask_ppm+.5),ok=Number.isInteger(p.stake)&&p.stake>=10&&p.stake<=max;
      for(const [id,v] of [['gRisk',p.stake*100],['gReturn',gross],['gProfit',gross-p.stake*100]]){const el=document.getElementById(id);if(el)el.innerHTML=ok?cash(v):'—';}
      const updating=!!r&&!guestFresh(r),offline=!!r&&(!!guest.error||!steady(r,Date.now()));
      const passError=practice&&r&&!updating?passAPI.validate(passState(),r,p.side,p.stake,Date.now()):'';
      const msg=document.getElementById('gMsg');if(msg)msg.textContent=!r?'This market just closed. Pick another.':offline?'Updating odds...':p.trialError||(!ok?`Enter 10–${max} whole Tokens.`:passError);
      const cta=document.getElementById('gCta');if(cta){cta.textContent=practice?(guestPass.busy?'Punching your ticket…':'Punch free prediction'):guestPass.available?'Create account +1,000 T':'Create an Account to Play!';cta.disabled=!r||!ok||offline||!!passError||guestPass.busy;}
      const custom=document.getElementById('gStake');if(custom)custom.max=String(max);
      const lock=document.getElementById('gLock');if(lock){const n=Math.max(0,Math.ceil((Date.parse(p.market.lock_at)-Date.now())/1000));lock.textContent=Math.floor(n/60)+':'+String(n%60).padStart(2,'0');}
    }
    function guestSheet(){
      const p=guest.pick;if(!p)return;
      let host=document.getElementById('guestOverlay');
      if(!host){host=document.createElement('div');host.id='guestOverlay';(document.getElementById('overlays')||document.body).appendChild(host);}
      document.body.classList.add('modal-open');
      const r=p.market;
      const prices=['YES','NO'].map(s=>`<button class="side-select ${s==='NO'?'no ':''}${p.side===s?'selected':''}" data-gside="${s}">${s}<strong>${fmt(r.quotes[s].ask_ppm)}</strong></button>`).join('');
      host.innerHTML=`<div class="backdrop" data-gdismiss></div><section class="modal" role="dialog" aria-modal="true" aria-label="Market details"><div class="modal-head minimal-modal-head"><button class="modal-close" id="gClose" aria-label="Close">&times;</button></div><div class="market-line">${classicBullet(r.route)}<div><div class="card-meta">${safe(r.originalType||r.type)} &middot; Locks in <span id="gLock"></span></div><h3>${safe(r.question)}</h3></div></div><div class="deal-prices">${prices}</div><label class="form-label">Tokens to risk ${tokenMark()}</label><div class="stakes">${[10,25,50,100].map(n=>`<button class="stake ${!p.custom&&p.stake===n?'selected':''}" data-gstake="${n}">${tokenMark()} ${n}</button>`).join('')}<button class="stake ${p.custom?'selected':''}" id="gOther">Other</button></div>${p.custom?`<label class="form-label" for="gStake">Custom stake</label><input class="field" id="gStake" type="number" min="10" max="250" step="1" inputmode="numeric" value="${Number.isFinite(p.stake)?p.stake:''}">`:''}<p id="gMsg" class="stake-error" role="status"></p><div class="summary-grid detail-summary"><div class="summary-box"><small>Risk</small><strong id="gRisk"></strong></div><div class="summary-box"><small>Return</small><strong id="gReturn"></strong></div><div class="summary-box"><small>Profit</small><strong id="gProfit"></strong></div></div><button class="btn fill" id="gCta" type="button">Create an Account to Play!</button><p class="fineprint" style="text-align:center">Free to play. Tokens have no cash value.</p></section>`;
      host.querySelector('[data-gdismiss]').onclick=guestClose;document.getElementById('gClose').onclick=guestClose;
      liveUI?.decorateDetail(host,r);
      host.querySelectorAll('[data-gside]').forEach(b=>b.onclick=()=>{p.side=b.dataset.gside;host.querySelectorAll('[data-gside]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});guestSheetSync();});
      host.querySelectorAll('[data-gstake]').forEach(b=>b.onclick=()=>{const wasCustom=p.custom;p.stake=Number(b.dataset.gstake);p.custom=false;if(liveUI&&!wasCustom){host.querySelectorAll('[data-gstake]').forEach(x=>x.classList.toggle('selected',x===b));guestSheetSync();}else guestSheet();});
      document.getElementById('gOther').onclick=()=>{p.custom=true;p.stake=NaN;guestSheet();document.getElementById('gStake')?.focus();};
      const inp=document.getElementById('gStake');if(inp)inp.oninput=()=>{p.stake=inp.value===''?NaN:Number(inp.value);guestSheetSync();};
      document.getElementById('gCta').onclick=()=>guestCta();
      guestSheetSync();
    }
    function guestSaveDraft(){
      const p=guest.pick;if(!p)return;
      if(p.trialComplete)return;
      try{localStorage.setItem(draftKey,JSON.stringify({v:1,marketId:p.market.market_id,side:p.side,stake:p.stake,quoteId:p.market.quotes[p.side].quote_id,askPpm:p.market.quotes[p.side].ask_ppm,savedAt:Date.now()}));}catch{}
    }
    async function guestCta(){
      const p=guest.pick;if(!p)return;
      if(guestPass.available&&passAPI.remaining(passState())>0){
        if(guestPass.busy)return;const side=p.side,stake=p.stake,ask=p.market.quotes[side].ask_ppm;guestPass.busy=true;p.trialError='';guestSheetSync();
        try{
          const ready=await guestQuote(p,side,ask);if(ready==='closed')return;
          if(ready!=='buy'){p.trialError=ready==='ask'?'The price went up. Review it and punch again.':'No new price arrived. Please try again.';return;}
          const result=await withPassLock(()=>{
            const r=guestCurrent(),current=passState();
            if(!r||guest.error||r.quotes[side].ask_ppm>ask)return {ok:false,error:'Odds updated. Review your current quote.'};
            const placed=passAPI.place(current,r,side,stake);if(placed.ok)passAPI.save(localStorage,current);return placed;
          });
          if(!result.ok){p.trialError=result.error;return;}
          p.trialComplete=true;renderGuestPass();showClassicTrain(p.market.route);showToast('Practice ticket punched · '+side+' · '+tokens(result.ticket.stakeMinor));
          if(passAPI.remaining(passState())>0){guestClose();return;}
          p.stage='signup';p.mode='create';p.msg='';
          setTimeout(()=>{if(guest.on&&guest.pick===p){if(beta.full){guestStop();betaFullView(false);}else guestSignupSheet();}},matchMedia('(prefers-reduced-motion: reduce)').matches?0:2700);
        }catch{p.trialError='Could not save your practice ticket. Please try again.';}
        finally{guestPass.busy=false;guestSheetSync();}
        return;
      }
      track('ticket_cta_tap');
      if(beta.full){track('beta_full_seen');guestStop();betaFullView(false);return;}
      guestSaveDraft();p.stage='signup';p.mode='create';p.msg='';guestSignupSheet();
    }
    function guestSignupSheet(){
      const p=guest.pick;if(!p)return;const host=document.getElementById('guestOverlay');if(!host)return;
      track('signup_sheet_open');
      let sheet=host.querySelector('.gsheet');if(sheet)sheet.remove();host.querySelector('.gback')?.remove();
      const back=document.createElement('div');back.className='gback';sheet=document.createElement('section');sheet.className='gsheet';sheet.setAttribute('role','dialog');sheet.setAttribute('aria-modal','true');sheet.setAttribute('aria-label','Create an account');
      const create=p.mode==='create';
      sheet.innerHTML=`<div class="gbar"><h3>${create?'Create your account':'Log in'}</h3><button class="modal-close" id="gsClose" aria-label="Close" style="position:static">&times;</button></div><p class="fineprint" style="margin:0 0 10px">Your ${safe(p.side)} pick is saved. Free to play, Tokens have no cash value.</p>${GOOGLE_ENABLED?'<button class="btn secondary fill auth-google" id="gsGoogle" type="button"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.5 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg><span>Continue with Google</span></button><div class="auth-or" aria-hidden="true"><span>or</span></div>':''}<form id="gsForm"><label class="form-label" for="gsEmail">Email</label><input class="field" id="gsEmail" type="email" autocomplete="email" required><label class="form-label" for="gsPw">Password</label><input class="field" id="gsPw" type="password" autocomplete="${create?'new-password':'current-password'}" ${create?'minlength="12"':''} required>${create?'<p class="fineprint">At least 12 characters.</p>':''}<button class="btn fill" id="gsGo" type="submit" style="margin-top:12px">${create?'Create account':'Log in'}</button></form><p id="gsMsg" class="fineprint" role="status">${safe(p.msg||'')}</p><button class="auth-link" id="gsToggle" type="button">${create?'Already have an account? Log in':'New here? Create an account'}</button>`;
      host.append(back,sheet);
      if(p.trialComplete){const note=sheet.querySelector('p.fineprint');if(note)note.textContent=create?'Your two free predictions are in. Create an account to receive 1,000 Tokens and keep playing. Practice Tokens remain in this browser.':'Log in to keep playing with your account balance.';}
      // After the last free pick there is no ticket to go back to, so close the whole popup.
      const close=()=>{if(p.trialComplete)return guestClose();back.remove();sheet.remove();p.stage='detail';};
      back.onclick=close;document.getElementById('gsClose').onclick=close;
      document.getElementById('gsToggle').onclick=()=>{p.mode=create?'login':'create';p.msg='';guestSignupSheet();};
      const gsGoogle=document.getElementById('gsGoogle');if(gsGoogle)gsGoogle.onclick=async()=>{
        if(authStarting||authSigningOut||!authClient)return;
        const btn=document.getElementById('gsGoogle'),msg=document.getElementById('gsMsg');
        track('signup_method',{method:'google'});guestSaveDraft();authStarting=true;btn.disabled=true;msg.textContent='Opening Google...';
        try{const {error}=await authClient.auth.signInWithOAuth({provider:'google',options:{redirectTo:redirectUrl()}});if(error)throw error;}
        catch{authStarting=false;if(btn.isConnected)btn.disabled=false;if(msg.isConnected)msg.textContent='Google sign-in is unavailable right now. Try email instead.';}
      };
      document.getElementById('gsForm').onsubmit=async e=>{
        e.preventDefault();if(authStarting||authSigningOut||!authClient)return;
        const email=document.getElementById('gsEmail').value.trim(),pw=document.getElementById('gsPw'),go=document.getElementById('gsGo'),msg=document.getElementById('gsMsg');
        authStarting=true;go.disabled=true;msg.textContent=create?'Creating account...':'Logging in...';track('signup_method',{method:'email'});
        try{
          if(create){
            const {data,error}=await authClient.auth.signUp({email,password:pw.value,options:{emailRedirectTo:redirectUrl()}});if(error)throw error;
            if(data.session&&verifiedUser(data.user)){track('signup_complete');guestStop();await enterSession(data.session);return;}
            if(data.session)await authClient.auth.signOut({scope:'local'});
            track('code_sent');guestCodeStep(sheet,email);
          }else{
            const {data,error}=await authClient.auth.signInWithPassword({email,password:pw.value});if(error||!data.session)throw error||Error('No session');
            if(!verifiedUser(data.user)){await authClient.auth.signOut({scope:'local'});msg.textContent='Please verify your email before logging in.';return;}
            guestStop();await enterSession(data.session);
          }
        }catch(err){if(msg.isConnected)msg.textContent=authErrorMessage(err,create);}
        finally{pw.value='';authStarting=false;if(go.isConnected)go.disabled=false;}
      };
    }
    function guestCodeStep(sheet,email){
      let cool=0,timer=null;
      sheet.innerHTML=`<div class="gbar"><h3>Check your email</h3><button class="modal-close" id="gcClose" aria-label="Close" style="position:static">&times;</button></div><p class="fineprint" style="margin:0 0 10px">We sent a 6-digit code to ${safe(email)}. Type it here to finish. You can also tap the link in the email instead.</p><form id="gcForm"><input class="field gcode" id="gcCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="------" aria-label="6-digit code" required><button class="btn fill" id="gcGo" type="submit" style="margin-top:12px">Verify and continue</button></form><p id="gcMsg" class="fineprint" role="status"></p><button class="auth-link" id="gcResend" type="button">Resend code</button>`;
      const msg=()=>document.getElementById('gcMsg');
      const setCool=()=>{const b=document.getElementById('gcResend');if(!b)return clearInterval(timer);b.disabled=cool>0;b.textContent=cool>0?'Resend code ('+cool+'s)':'Resend code';};
      const startCool=()=>{cool=30;clearInterval(timer);setCool();timer=setInterval(()=>{cool--;setCool();if(cool<=0)clearInterval(timer);},1000);};startCool();
      document.getElementById('gcClose').onclick=()=>{clearInterval(timer);if(guest.pick?.trialComplete)return guestClose();document.getElementById('guestOverlay')?.querySelector('.gback')?.remove();sheet.remove();if(guest.pick)guest.pick.stage='detail';};
      document.getElementById('gcResend').onclick=async()=>{
        if(cool>0||authStarting||!authClient)return;authStarting=true;
        try{const {error}=await authClient.auth.resend({type:'signup',email,options:{emailRedirectTo:redirectUrl()}});if(error)throw error;msg().textContent='New code sent. Check your inbox and spam folder.';startCool();}
        catch(err){msg().textContent=authErrorMessage(err,true);}finally{authStarting=false;}
      };
      document.getElementById('gcForm').onsubmit=async e=>{
        e.preventDefault();if(authStarting||!authClient)return;
        const token=document.getElementById('gcCode').value.replace(/\D/g,''),go=document.getElementById('gcGo');if(token.length!==6){msg().textContent='Enter the 6-digit code.';return;}
        authStarting=true;go.disabled=true;msg().textContent='Verifying...';
        try{
          const {data,error}=await authClient.auth.verifyOtp({email,token,type:'signup'});if(error||!data.session)throw error||Error('No session');
          if(!verifiedUser(data.user||data.session.user)){await authClient.auth.signOut({scope:'local'});throw Object.assign(Error('unverified'),{code:'email_not_confirmed'});}
          track('code_verified');track('signup_complete');clearInterval(timer);guestStop();await enterSession(data.session);return;
        }catch(err){track('code_failed');if(msg()){msg().textContent=err?.code==='email_not_confirmed'?authErrorMessage(err):'That code did not work. Check it and try again, or resend a new one.';}}
        finally{authStarting=false;if(go.isConnected)go.disabled=false;}
      };
    }
    // After sign-in: reopen the ticket the visitor was building (never auto-places).
    function restoreDraft(){
      let d=null;try{d=JSON.parse(localStorage.getItem(draftKey)||'null');localStorage.removeItem(draftKey);}catch{}
      if(!d||d.v!==1||!d.marketId||!['YES','NO'].includes(d.side)||Date.now()-Number(d.savedAt)>draftTtl)return false;
      const r=visibleRows().find(x=>x.market_id===d.marketId);
      if(!r||!tradable(r)){showToast('That market just closed. Pick another.');return true;}
      if(state.purchase?.market.market_id===r.market_id){state.purchase.side=d.side;state.purchase.quote=r.quotes[d.side];}
      else openPurchase(r,d.side);
      if(state.purchase){if(Number.isInteger(d.stake)&&d.stake>=10&&d.stake<=250){state.purchase.stake=d.stake;state.purchase.custom=![10,25,50,100].includes(d.stake);if(restored)renderClassicPurchase();}
        if(Number(d.askPpm)&&r.quotes[d.side].ask_ppm!==Number(d.askPpm))showToast('Price updated to '+fmt(r.quotes[d.side].ask_ppm));}
      track('ticket_restored',{price_changed:!!(Number(d.askPpm)&&r.quotes[d.side].ask_ppm!==Number(d.askPpm))});
      return true;
    }
    bootAuth();
    setInterval(()=>{if(state.token&&!document.hidden){if(state.tab==='portfolio')renderPortfolio();else if(state.tab==='lines')renderRows();}},1000);
    // Poll every 5 s normally, but every ~1.5 s while quotes have expired so fresh prices show up almost as soon as they exist.
    let lastBoardPoll=0,lastPortfolioPoll=0;
    setInterval(()=>{
      const t=Date.now(),now=t+state.offset;
      if(state.tab==='lines'&&state.token){const live=state.rows.filter(r=>Date.parse(r.lock_at)>now),dark=!!state.updated&&(!live.length||live.every(r=>!tradable(r)));
        if(t-lastBoardPoll>=(state.purchase?.waiting?PUNCH_POLL_MS:dark?1500:5000)){lastBoardPoll=t;refresh();}}
      if(t-lastPortfolioPoll>=5000){lastPortfolioPoll=t;refreshPortfolio();}
    },500);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(state.tab==='portfolio')refreshPortfolio();else if(state.tab==='me'){refreshMe();refreshPortfolio();}else if(['crew','ranks'].includes(state.tab)){refreshSocial();refreshPortfolio();}else{renderRows();refresh();refreshPortfolio();}}});
    return true;
  }
};
