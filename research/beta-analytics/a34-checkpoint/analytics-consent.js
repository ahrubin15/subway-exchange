/* Optional analytics preference; opt-in or notice and opt-out. */
(function(root){
'use strict';
function mount({enabled=false,privacyMode="opt-in",onChange}={}){
  if(!enabled||!root.document?.body||root.document.getElementById('sx-analytics-preferences'))return false;
  const d=root.document, panel=d.createElement('aside');panel.id='sx-analytics-preferences';panel.setAttribute('aria-label','Analytics preferences');
  const text=d.createElement('p');text.textContent='Optional usage analytics help improve Subway Exchange. We record game interactions, not email addresses or passwords. You can change this preference at any time.';
  const status=d.createElement('p');status.setAttribute('role','status');
  const yes=d.createElement('button'),no=d.createElement('button');yes.type=no.type='button';yes.textContent='Allow analytics';no.textContent='Decline analytics';
  const update=()=>{const c=root.SubwayAnalytics?.consent();status.textContent=c==='yes'?'Analytics allowed':c==='no'?'Analytics declined':'Analytics off until you choose';yes.setAttribute('aria-pressed',String(c==='yes'));no.setAttribute('aria-pressed',String(c==='no'));};
  yes.onclick=()=>{try{onChange?.(true);}finally{update();}};no.onclick=()=>{try{onChange?.(false);}finally{update();}};
  const link=d.createElement('button');link.type='button';link.textContent='Link this registration visit to my account';link.onclick=async()=>{if(!root.SubwayAttribution?.available()){status.textContent='No verified registration receipt is available in this browser tab.';return;}link.disabled=true;try{const result=await root.SubwayAttribution.claim();status.textContent=result==='linked'?'Registration visit linked.':'Registration visit could not be linked.';}finally{link.disabled=false;}};panel.append(text,status,yes,no,link);if(privacyMode==='opt-out'){const details=d.createElement('details'),summary=d.createElement('summary');summary.textContent='Privacy settings';details.append(summary,panel);d.body.append(details);update();return true;}d.body.append(panel);update();return true;
}
root.SubwayAnalyticsConsent=Object.freeze({mount});
})(window);
