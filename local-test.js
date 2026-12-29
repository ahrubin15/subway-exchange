/* Local test mode: http://localhost:8000/?live=1&test=1
   live-preview.js loads this in place of the Supabase client, and only when the page is served from localhost.
   Markets, prices and line settings are real and read-only. The account, Tokens, tickets, crews and results
   are pretend and stay in this browser. It gives no access to any real account. */
const READS=new Set(['get_open_markets','get_gameplay_line_config']);
const STORE='sx_local_test_v1',ME='local-test-player',CREW='local-test-crew';
const user={id:'local-test',email:'local test account',email_confirmed_at:'2026-01-01T00:00:00Z',is_anonymous:false};
const session={user,access_token:'local-test'};
const now=()=>new Date().toISOString();
const transferExample={commute_id:'b30755ae-e749-4ac3-958b-bcb93cd44d46',commute_name:'Flushing to Chambers',legs:[{routes:['7'],from:'701',to:'725'},{routes:['2','1','3'],from:'127',to:'137'}]};
const downtownExample={commute_id:'a1fbf050-ac50-45cd-ab51-b0d4636f94d4',commute_name:'Downtown commute',legs:[{routes:['4'],from:'621',to:'419'}]};
const start=()=>({balance:100000,username:'Test_Rider',avatar:'6',tickets:[],commutes:[transferExample,downtownExample],transferExampleAdded:true,tx:[{transaction_id:'t0',created_at:now(),kind:'OPENING_GRANT',delta_minor:100000,balance_minor:100000}],crews:[{crew_id:CREW,crew_name:'Sample Crew',is_captain:true,members:[['Priya',32000],['Sam',14500],['Jordan',6000],['Kim',-2500]]}]});
let data=start();
try{const saved=JSON.parse(localStorage.getItem(STORE));if(saved&&Array.isArray(saved.tickets)&&Array.isArray(saved.tx)&&Array.isArray(saved.crews))data=saved;}catch{}
const keep=()=>{try{localStorage.setItem(STORE,JSON.stringify(data));}catch{}};
if(!data.transferExampleAdded){
  const commutes=data.commutes||[];
  if(commutes.length<6&&!commutes.some(c=>c.commute_id===transferExample.commute_id))data.commutes=[...commutes,transferExample];
  data.transferExampleAdded=true;
  keep();
}
const quotes=new Map(); // every real quote seen, so a pretend purchase uses the real price
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};

function move(kind,delta,ticket){
  data.balance+=delta;
  data.tx.unshift({transaction_id:crypto.randomUUID(),created_at:now(),kind,delta_minor:delta,balance_minor:data.balance,ticket_id:ticket?.ticket_id??null,route_id:ticket?.route_id??null,station_name:ticket?.station_name??null,prediction_side:ticket?.side??null,market_name:ticket?.market_name??null});
}
// Real results need a signed-in account, so a pretend one is drawn after the deadline: YES is as likely as its price suggests.
function settle(){
  let changed=false;
  for(const t of data.tickets){
    if(t.status!=='OPEN')continue;
    if(Date.now()<Date.parse(t.deadline)+5000){t.market_status=Date.now()>=Date.parse(t.lock_at)?'LOCKED':'OPEN';continue;}
    const yes=Math.random()*1e6<(t.side==='YES'?t.ask_ppm:1e6-t.ask_ppm);
    t.outcome=yes?'YES':'NO';t.status=t.outcome===t.side?'WON':'LOST';t.market_status='RESOLVED';t.closed_at=now();
    t.returned_minor=t.status==='WON'?t.gross_win_minor:0;t.net_minor=t.returned_minor-t.stake_minor;
    if(t.returned_minor)move('WIN_PAYOUT',t.returned_minor,t);
    changed=true;
  }
  if(changed)keep();
}
const net=()=>data.tickets.reduce((n,t)=>n+(['WON','LOST'].includes(t.status)?t.net_minor:0),0);
const rank=rows=>rows.sort((a,b)=>b.net_minor-a.net_minor).map((r,i)=>({...r,rank:i+1}));
const mine=captain=>({player_id:ME,username:data.username,net_minor:net(),is_me:true,is_captain:captain});
const crewOf=id=>data.crews.find(c=>c.crew_id===id)||fail('Unknown crew');
const others=list=>list.map(([username,net_minor])=>({player_id:'sample-'+username,username,net_minor,is_me:false,is_captain:false}));

const local={
  get_beta_status:()=>({open:true,full:false,is_member:true}),
  initialize_my_player:()=>ME,
  get_my_player:()=>{settle();return [{player_id:ME,username:data.username,available_minor:data.balance}];},
  get_my_portfolio:()=>{settle();return data.tickets.map(t=>({...t}));},
  purchase_my_prediction({p_quote,p_stake_minor}){
    const q=quotes.get(p_quote);
    if(!q||Date.parse(q.quote_expires_at)<=Date.now()||Date.parse(q.lock_at)<=Date.now())fail('Unknown quote');
    if(!Number.isInteger(p_stake_minor)||p_stake_minor<1000||p_stake_minor>25000)fail('Invalid stake');
    if(p_stake_minor>data.balance)fail('Insufficient tokens');
    const r=q.rule_snapshot,t={ticket_id:crypto.randomUUID(),market_id:q.market_id,side:q.side,stake_minor:p_stake_minor,ask_ppm:q.ask_ppm,gross_win_minor:Math.floor(p_stake_minor*1e6/q.ask_ppm+.5),status:'OPEN',market_status:'OPEN',accepted_at:now(),lock_at:q.lock_at,deadline:r.deadline||new Date(Date.parse(q.lock_at)+120000).toISOString(),route_id:r.route_id,station_name:r.station_name,market_question:r.question,market_name:q.market_name,evidence:{}};
    data.tickets.unshift(t);move('STAKE',-p_stake_minor,t);keep();return t.ticket_id;
  },
  get_my_token_transactions:({p_filter})=>data.tx.filter(t=>p_filter==='ALL'||(p_filter==='PREDICTIONS')===!!t.ticket_id).slice(0,30),
  get_my_reward_status:()=>['DAILY_GRANT','WEEKLY_GRANT'].map(reward_kind=>({reward_kind,available:false})),
  get_my_reward_receipts:()=>[],
  get_my_referral_status:()=>[{referral_code:'00000000-0000-0000-0000-000000000000'}],
  check_my_referral_reward:()=>false,
  get_player_avatars:({p_ids})=>p_ids.map((player_id,i)=>({player_id,avatar_line:player_id===ME?data.avatar:['1','4','7','A','L','N'][i%6]})),
  set_my_avatar({p_line}){data.avatar=p_line;keep();return null;},
  update_my_username({p_username}){data.username=p_username;keep();return null;},
  submit_my_feedback_v1:()=>null,
  get_my_commutes:()=>(data.commutes||[]).map(c=>({...c})),
  save_my_commute({p_commute_id,p_name,p_legs}){const list=data.commutes||=[],c={commute_id:p_commute_id,commute_name:p_name,legs:p_legs},i=list.findIndex(x=>x.commute_id===p_commute_id);if(i<0&&list.length>=6)fail('Commute limit reached');if(i<0)list.push(c);else list[i]=c;keep();return p_commute_id;},
  delete_my_commute({p_commute_id}){const n=(data.commutes||[]).length;data.commutes=(data.commutes||[]).filter(c=>c.commute_id!==p_commute_id);keep();return data.commutes.length<n;},
  // Pretend numbers, to check the layout. Real ones will come from the accuracy_tags table.
  get_accuracy_tags({p_stops}){
    const ago=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10),rows=[];
    ['0-2','2-5','5-10','10-15','15-20'].forEach((minutes_away,i)=>{for(const line of '1234567'){
      const add=(scope,stop_id,percent,days)=>rows.push({scope,line,stop_id,minutes_away,pct_within_2_min:percent-6*i,first_day:ago(days),last_day:ago(1)});
      for(const stop of p_stops){add('ALL',stop,98,25);add('WEEK',stop,96,7);}
      add('YESTERDAY','',97,1);
    }});
    return rows;
  },
  get_line_accuracy({p_line}){const day=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10),last=day(1);return [{pct_within_2_min:80+p_line.charCodeAt(0)%15,first_day:last.slice(0,8)+'01',last_day:last}];},
  get_my_crews:()=>data.crews.map(c=>({crew_id:c.crew_id,crew_name:c.crew_name,is_captain:c.is_captain,member_count:c.members.length+1})),
  get_crew_leaderboard({p_crew}){const c=crewOf(p_crew),rows=others(c.members);if(!c.is_captain&&rows[0])rows[0].is_captain=true;return rank([mine(c.is_captain),...rows]);},
  get_player_leaderboard:()=>rank([mine(false),...others([['sample_maya',342000],['sample_dre',298000],['sample_nadia',124000],['sample_lou',98000],['sample_theo',-12000]])]),
  get_global_crew_leaderboard:()=>[...data.crews.map(c=>({crew_name:c.crew_name,member_count:c.members.length+1,average_net_minor:Math.round((c.members.reduce((n,m)=>n+m[1],0)+net())/(c.members.length+1)),is_my_crew:true})),{crew_name:'Sample Express',member_count:6,average_net_minor:21000},{crew_name:'Sample Local',member_count:4,average_net_minor:-3000}].sort((a,b)=>b.average_net_minor-a.average_net_minor).map((c,i)=>({...c,rank:i+1})),
  create_my_crew({p_title}){const id=crypto.randomUUID();data.crews.push({crew_id:id,crew_name:p_title,is_captain:true,members:[]});keep();return id;},
  join_crew(){const id=crypto.randomUUID();data.crews.push({crew_id:id,crew_name:'Joined Sample Crew',is_captain:false,members:[['Alex',9000],['Rae',1000]]});keep();return id;},
  create_crew_invite:()=>'TESTCREW'.replace(/[^23456789A-HJ-NP-Z]/g,'2'),
  rename_crew({p_crew,p_title}){crewOf(p_crew).crew_name=p_title;keep();return null;},
  remove_crew_member({p_crew,p_member}){const c=crewOf(p_crew);c.members=c.members.filter(m=>'sample-'+m[0]!==p_member);keep();return null;},
  transfer_crew_captain({p_crew}){crewOf(p_crew).is_captain=false;keep();return null;},
  leave_crew({p_crew}){data.crews=data.crews.filter(c=>c.crew_id!==p_crew);keep();return null;},
};

export function createClient(url,key){
  async function read(name,signal){
    const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,'content-type':'application/json'},body:'{}',signal});
    if(!r.ok)fail('Request failed',r.status);
    const body=await r.json();
    if(name==='get_open_markets'&&Array.isArray(body))for(const q of body)quotes.set(q.quote_id,q);
    return body;
  }
  // Same shape as the Supabase client: await it directly, or call .abortSignal() first. Anything unlisted fails; it never reaches the network.
  function rpc(name,args={}){
    let signal,run;
    const go=()=>run??=(async()=>{
      try{return {data:READS.has(name)?await read(name,signal):Object.hasOwn(local,name)?local[name](args):fail('Not available in local test mode'),error:null,status:200};}
      catch(e){return {data:null,error:{message:e.message},status:e.status||0};}
    })();
    return {abortSignal(s){signal=s;return this;},then(a,b){return go().then(a,b);}};
  }
  const signedIn=async()=>({data:{session,user},error:null}),no=async()=>({data:{},error:{message:'Not available in local test mode',code:'local_test'}});
  return {rpc,auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};},getSession:signedIn,getUser:signedIn,signInWithPassword:signedIn,signOut:async()=>({error:null}),signUp:no,resend:no,verifyOtp:no,signInWithOAuth:no}};
}
