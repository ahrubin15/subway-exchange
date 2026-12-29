/* Saved commutes: routes, storage, validation and market matching. No DOM and no network, so it can be tested in Node.
   A commute is {id, name, legs}. A leg is one train ride: {routes, from, to}, where routes lists every line the rider
   would take for it. Direction is worked out from the stations. Commutes saved before transfers existed hold one station
   and become a leg with {routes, from, dir} and no "to".
   createStore() keeps them in the player's account, with a copy in this browser so they show at once. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./commute-stations.js'));
  else root.SubwayCommutes=factory(root.SubwayCommuteStations);
})(typeof self!=='undefined'?self:this,function(data){
  'use strict';
  const QUICK_MAX=3,QUICK_MS=24*3600000;
  const MAX=6,MAX_LEGS=4,NAME_MAX=24;
  const BOROUGHS={M:'Manhattan',Bk:'Brooklyn',Q:'Queens',Bx:'Bronx',SI:'Staten Island'};
  // The 5 has two stops called Gun Hill Rd and two called Pelham Pkwy, all in the Bronx, so those use the branch.
  const BRANCHES={208:'White Plains Rd',211:'White Plains Rd',503:'Dyre Av',504:'Dyre Av'};
  const storageKey=userId=>'sx_commutes_v1_'+userId;
  const norm=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const lines=Object.keys(data.patterns),isLine=r=>typeof r==='string'&&Object.hasOwn(data.patterns,r);
  const runs={};for(const r of lines){runs[r]={};for(const d of ['N','S'])runs[r][d]=data.patterns[r][d].map(p=>p.split(' '));}
  const hub=new Map();for(const g of data.transfers){const ids=g.split(' ');for(const s of ids)hub.set(s,ids);}
  const stationName=stop=>data.stops[stop]?.[0]||'';

  // Joins several runs into one list, slotting branch or local-only stops in after the stop they follow.
  function merge(lists){
    const out=[];
    for(const list of lists){let at=-1;for(const s of list){const i=out.indexOf(s);if(i<0)out.splice(++at,0,s);else at=i;}}
    return out;
  }
  const order=Object.fromEntries(lines.map(r=>[r,merge([...runs[r].S,...runs[r].N.map(p=>[...p].reverse())])]));
  // Repeated names (the R has two 36 St stops) also get their borough.
  function labelled(route,stops){
    const count=new Map();for(const s of order[route])count.set(stationName(s),(count.get(stationName(s))||0)+1);
    return stops.map(stop=>({stop,label:count.get(stationName(stop))>1?stationName(stop)+' ('+(BRANCHES[stop]||BOROUGHS[data.stops[stop][1]])+')':stationName(stop)}));
  }
  const stationsFor=route=>isLine(route)?labelled(route,order[route]):[];
  function directionLabel(stop,dir){
    const label=data.stops[stop]?.[dir==='N'?2:3];
    if(!label)return dir==='N'?'Northbound':'Southbound';
    return /^last stop$/i.test(label)?'Arriving here (last stop)':label;
  }
  // Where a rider can get off after boarding at this station, grouped by direction and in stop order.
  function destinationsFor(route,from){
    if(!isLine(route))return [];
    return ['N','S'].map(dir=>({dir,label:directionLabel(from,dir),stops:labelled(route,merge(runs[route][dir].filter(p=>p.includes(from)).map(p=>p.slice(p.indexOf(from)+1))))})).filter(g=>g.stops.length);
  }
  // One line's ride between two stations: {dir, stops} including both ends, or null when it does not run that way.
  const rides=new Map();
  function ride(route,from,to){
    const key=route+' '+from+' '+to;
    if(!rides.has(key)){
      let found=null;
      if(isLine(route)&&from!==to)for(const dir of ['N','S'])for(const p of runs[route][dir]){const a=p.indexOf(from),b=p.indexOf(to);if(!found&&a>=0&&b>a)found={dir,stops:p.slice(a,b+1)};}
      rides.set(key,found);
    }
    return rides.get(key);
  }
  // The whole leg. Stops come from the line that makes the most of them, so a local and an express share one list.
  function legRide(leg){
    if(!leg.to)return {dir:leg.dir,stops:[leg.from]};
    const all=leg.routes.map(r=>ride(r,leg.from,leg.to)).filter(Boolean).sort((a,b)=>b.stops.length-a.stops.length);
    return all.length?{dir:all[0].dir,stops:all[0].stops}:null;
  }

  function feedPositions(feed,now=Date.now()){
    const timestamp=Number(feed?.header?.timestamp)*1000;
    if(!Number.isFinite(timestamp)||timestamp<now-150000||timestamp>now+30000)return null;
    const positions=[],ahead=new Map(),known=id=>typeof id==='string'?id.replace('H19','H04'):''; // the site uses one ID for Broad Channel
    for(const {tripUpdate} of feed.entity||[])if(tripUpdate?.trip?.tripId)ahead.set(tripUpdate.trip.tripId,(tripUpdate.stopTimeUpdate||[]).map(({stopId,arrival,departure})=>({id:known(stopId),due:(Number(arrival?.time)||Number(departure?.time)||0)*1000})));
    for(const {vehicle} of feed.entity||[]){
      const service=vehicle?.trip?.routeId,trip=vehicle?.trip?.tripId,last=known(vehicle?.stopId),observed=Number(vehicle?.timestamp)*1000||0;
      // The lettered feeds list trips up to an hour before they leave: no stop count yet, and a time that is still to come.
      if(!(vehicle?.currentStopSequence>0)&&observed>timestamp+30000)continue;
      // They also keep a train "stopped" at its last station until it reaches the next one. Once that station is off the
      // trip's list the train has left, so it is on its way to the first one still listed.
      const stops=ahead.get(trip)||[],left=vehicle?.currentStatus===1&&stops.length>0&&!stops.some(stop=>stop.id===last);
      const stopId=left?stops[0].id:last,due=stops.find(stop=>stop.id===stopId)?.due||0;
      if(!service||!trip||!/[NS]$/.test(stopId))continue;
      const route=/^[67]X$/.test(service)?service[0]:['GS','FS','H'].includes(service)?'S':service;
      const stop=stopId.slice(0,-1),direction=stopId.at(-1),status=left?2:vehicle.currentStatus??2;
      if(!isLine(route)||!stationName(stop)||![0,1,2].includes(status))continue;
      // A moving train can go a while without an update, so it only counts as old once it is also overdue.
      const older=observed>0&&timestamp-observed>90000&&(status===1||due<timestamp-60000);
      positions.push({id:`${service}/${vehicle.trip.startDate||''}/${trip}`,service,route,stop,direction,status,older,from:left?last.slice(0,-1):'',seen:observed,due});
    }
    return positions;
  }

  // Every train on this leg right now, from the boarding station onward.
  function trainsOnLeg(leg,positions){
    const {dir,stops}=legRide(leg),seen=new Set();
    return positions.filter(({id,direction,route,stop})=>direction===dir&&leg.routes.includes(route)&&stops.includes(stop)&&!seen.has(id)&&seen.add(id))
      .sort((a,b)=>stops.indexOf(a.stop)-stops.indexOf(b.stop)||a.id.localeCompare(b.id));
  }
  const within=(a,b)=>a.stops.every(s=>b.stops.includes(s));
  // Other lines that make the same trip on the same tracks, such as the 4 and 5 next to the 6.
  function alsoFor(route,from,to){
    const mine=ride(route,from,to);
    if(!mine)return [];
    return lines.filter(r=>{const x=r!==route&&ride(r,from,to);return x&&x.dir===mine.dir&&(within(x,mine)||within(mine,x));});
  }
  // Boarding choices at a station, through free transfers: [{route, from}].
  function transfersAt(stop){
    return lines.flatMap(route=>(hub.get(stop)||[stop]).filter(s=>order[route].includes(s)).slice(0,1).map(from=>({route,from})));
  }
  const connects=(a,b)=>a===b||!!hub.get(a)?.includes(b);

  /* Works out the trains for a trip from the lines a rider ticked: {legs, unused}, or null when those lines don't connect
     the two stations. The fewest trains win, then the most ticked lines used, then the fewest stops. */
  function planTrip(chosen,from,to){
    const allowed=lines.filter(r=>chosen.includes(r));
    if(!allowed.length||!stationName(from)||!stationName(to)||connects(from,to))return null;
    const together=l=>[l.route,...alsoFor(l.route,l.from,l.to).filter(r=>allowed.includes(r))];
    let layer=transfersAt(from).filter(t=>allowed.includes(t.route)).map(t=>({...t,legs:[],stops:0}));
    for(let depth=1;depth<=MAX_LEGS&&layer.length;depth++){
      const done=[],next=new Map();
      for(const at of layer)for(const stop of order[at.route]){
        const trip=ride(at.route,at.from,stop);if(!trip)continue;
        const legs=[...at.legs,{route:at.route,from:at.from,to:stop}],stops=at.stops+trip.stops.length-1;
        if(connects(stop,to)){done.push({legs,stops});continue;}
        for(const t of transfersAt(stop)){
          const key=t.route+' '+t.from;
          if(allowed.includes(t.route)&&!legs.some(l=>l.route===t.route)&&!(next.get(key)?.stops<=stops))next.set(key,{...t,legs,stops});
        }
      }
      if(done.length){
        const plans=done.map(d=>{const legs=d.legs.map(l=>({routes:together(l),from:l.from,to:l.to})),used=new Set(legs.flatMap(l=>l.routes));return {legs,stops:d.stops,unused:allowed.filter(r=>!used.has(r))};});
        const best=plans.sort((a,b)=>a.unused.length-b.unused.length||a.stops-b.stops)[0];
        return {legs:best.legs,unused:best.unused};
      }
      layer=[...next.values()];
    }
    return null;
  }
  // Lines that would complete the trip if one of them were ticked too.
  const missingLines=(chosen,from,to)=>lines.filter(r=>!chosen.includes(r)&&planTrip([...chosen,r],from,to));

  function validLeg(leg){
    if(!leg||typeof leg!=='object'||!Array.isArray(leg.routes)||!leg.routes.length||!leg.routes.every(isLine)||new Set(leg.routes).size!==leg.routes.length)return false;
    if(!leg.to)return leg.routes.length===1&&order[leg.routes[0]].includes(leg.from)&&(leg.dir==='N'||leg.dir==='S');
    const also=alsoFor(leg.routes[0],leg.from,leg.to);
    return !!ride(leg.routes[0],leg.from,leg.to)&&leg.routes.slice(1).every(r=>also.includes(r));
  }
  function isValid(c){
    return !!c&&typeof c==='object'&&typeof c.id==='string'&&!!c.id&&typeof c.name==='string'&&!!c.name.trim()&&c.name.length<=NAME_MAX
      &&Array.isArray(c.legs)&&c.legs.length>0&&c.legs.length<=MAX_LEGS&&c.legs.every(validLeg)&&(c.legs.length===1||c.legs.every(l=>l.to))
      &&c.legs.every((l,i)=>!i||connects(c.legs[i-1].to,l.from));
  }
  const cleanLeg=l=>l.to?{routes:[...l.routes],from:l.from,to:l.to}:{routes:[...l.routes],from:l.from,dir:l.dir};
  const upgrade=c=>c&&typeof c==='object'&&!c.legs&&c.route?{id:c.id,name:c.name,legs:[{routes:[c.route],from:c.stop,dir:c.dir}]}:c;
  const same=(a,b)=>JSON.stringify(a.legs.map(l=>[[...l.routes].sort(),l.from,l.to||l.dir]))===JSON.stringify(b.legs.map(l=>[[...l.routes].sort(),l.from,l.to||l.dir]));
  function defaultName(c){const l=c.legs[c.legs.length-1];return ((l.to?'To ':'')+stationName(l.to||l.from)).slice(0,NAME_MAX).trim()||'My commute';}
  function describe(c){
    return c.legs.map(l=>l.routes.join('/')+' train '+(l.to?'from '+stationName(l.from)+' to '+stationName(l.to):'at '+stationName(l.from)+', '+directionLabel(l.from,l.dir))).join(', then ');
  }
  const routesOf=c=>[...new Set(c.legs.flatMap(l=>l.routes))];

  function load(storage,userId){
    try{
      const raw=JSON.parse(storage.getItem(storageKey(userId))||'[]');
      return Array.isArray(raw)?raw.map(upgrade).filter(isValid).slice(0,MAX).map(c=>({id:c.id,name:c.name,legs:c.legs.map(cleanLeg)})):[];
    }catch{return [];}
  }
  // Returns false when the browser refuses to store (private mode, full storage) so the UI can say so.
  function save(storage,userId,list){
    try{storage.setItem(storageKey(userId),JSON.stringify(list));return true;}catch{return false;}
  }
  // Adds or replaces (same id) a commute. Returns {list} or {error}.
  function upsert(list,commute,max=MAX){
    const legs=Array.isArray(commute.legs)?commute.legs:[];
    const gap=legs.findIndex(l=>!l.routes?.length||!l.from||!l.to);
    if(!legs.length||gap>=0)return {error:(legs.length>1?'Train '+(gap+1)+': ':'')+'Choose a line, where you get on and where you get off.'};
    const c={id:commute.id,legs:legs.map(cleanLeg)};
    c.name=String(commute.name||'').trim().slice(0,NAME_MAX).trim()||defaultName(c);
    if(!isValid(c))return {error:'Those trains do not connect. Check your stations.'};
    if(list.some(x=>x.id!==c.id&&same(x,c)))return {error:'You already saved this trip.'};
    const exists=list.some(x=>x.id===c.id);
    if(!exists&&list.length>=max)return {error:'You can save up to '+max+(max===MAX?' commutes':' quick trips')+'. Remove one first.'};
    return {list:exists?list.map(x=>x.id===c.id?c:x):[...list,c]};
  }
  // The trip home: same trains, other way. Null when a line does not run back between those stations.
  function reverse(c){
    if(!c.legs.every(l=>l.to))return null;
    const legs=[...c.legs].reverse().map(l=>({routes:l.routes.filter(r=>ride(r,l.to,l.from)),from:l.to,to:l.from}));
    const back={id:c.id,name:c.name,legs};
    if(!isValid(back))return null;
    if(c.name===defaultName(c))back.name=defaultName(back);
    return back;
  }
  // Where a market sits on a commute: {leg, stop}, or null. MTA stop IDs end in N or S for direction, such as 633N.
  // Names are only a fallback for markets without one.
  function locate(c,market){
    if(!c||!market)return null;
    for(let i=0;i<c.legs.length;i++){
      const l=c.legs[i];
      if(!l.routes.includes(market.route))continue;
      const trip=l.to?ride(market.route,l.from,l.to):legRide(l);
      if(!trip)continue;
      const stop=trip.stops.find(s=>{
        if(typeof market.stop==='string'&&/[NS]$/.test(market.stop))return market.stop===s+trip.dir;
        const dir=norm(market.direction),words=trip.dir==='N'?['uptown','northbound']:['downtown','southbound'];
        return norm(market.station)===norm(stationName(s))&&!!dir&&(words.includes(dir)||dir===norm(directionLabel(s,trip.dir)));
      });
      if(stop)return {leg:i,stop};
    }
    return null;
  }
  const matches=(c,market)=>!!locate(c,market);

  // Trips for today: the same shape as a commute, kept in this browser only and dropped after 24 hours.
  function createQuickTrips({storage,userId,now=Date.now}){
    const key='sx_quick_trips_v1_'+userId;
    const read=()=>{
      try{const raw=JSON.parse(storage.getItem(key)||'[]');return Array.isArray(raw)?raw.filter(c=>isValid(c)&&c.expires>now()&&c.expires<=now()+QUICK_MS).slice(0,QUICK_MAX):[];}
      catch{return [];}
    };
    const write=list=>{try{storage.setItem(key,JSON.stringify(list));}catch{throw Object.assign(Error('storage'),{reason:'storage'});}};
    return {
      list:()=>read().map(c=>({id:c.id,name:c.name,legs:c.legs.map(cleanLeg),expires:c.expires})),
      // A change to a trip keeps the time it was going to end.
      put(c){const list=read(),old=list.find(x=>x.id===c.id),trip={id:c.id,name:c.name,legs:c.legs,expires:old?.expires||now()+QUICK_MS};write(old?list.map(x=>x===old?trip:x):[...list,trip]);},
      remove(id){write(read().filter(c=>c.id!==id));},
    };
  }

  /* Keeps a player's commutes. call(name,args) runs a backend function and throws an error with .status when it fails.
     The account is the real copy; the browser holds a copy to show before it loads. While the backend functions do not
     exist (status 404), everything stays in the browser. Operations run one at a time, so a slow reply to an earlier
     one cannot undo a later one. */
  const UUID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  function createStore({storage,userId,call,newId}){
    const uploadedKey='sx_commutes_uploaded_v1_'+userId;
    let list=load(storage,userId),place='unknown',queue=Promise.resolve();
    const read=k=>{try{return storage.getItem(k);}catch{return null;}},write=(k,v)=>{try{storage.setItem(k,v);}catch{}};
    const inOrder=fn=>{const run=queue.then(fn);queue=run.catch(()=>{});return run;};
    const missing=e=>e?.status===404;
    const upload=c=>call('save_my_commute',{p_commute_id:c.id,p_name:c.name,p_legs:c.legs});
    const saveHere=next=>{if(!save(storage,userId,next))throw Object.assign(new Error('Storage blocked'),{reason:'storage'});list=next;};
    const keep=next=>{list=next;save(storage,userId,next);};
    async function change(next,request){
      if(place!=='browser')try{await request();place='account';keep(next());return;}catch(e){if(!missing(e))throw e;place='browser';}
      saveHere(next());
    }
    return {
      list:()=>list,
      place:()=>place,
      // Loads the account's commutes, first uploading the ones saved in this browser before accounts had them.
      sync:()=>inOrder(async()=>{
        let rows,left=0,used;
        try{rows=await call('get_my_commutes',{});}catch(e){if(!missing(e))throw e;place='browser';return {left};}
        if(!Array.isArray(rows))throw Error('Unexpected response');
        const found=rows.map(r=>({id:r.commute_id,name:r.commute_name,legs:r.legs})).filter(isValid).map(c=>({id:c.id,name:c.name,legs:c.legs.map(cleanLeg)}));
        used=rows.length;
        if(!read(uploadedKey)){
          for(const old of list){
            if(found.some(c=>c.id===old.id||same(c,old)))continue;
            if(used>=MAX){left++;continue;}
            const c=UUID.test(old.id)?old:{...old,id:newId()};
            await upload(c);found.push(c);used++;
          }
          write(uploadedKey,'1');
        }
        place='account';keep(found);
        return {left};
      }),
      put:c=>inOrder(()=>change(()=>list.some(x=>x.id===c.id)?list.map(x=>x.id===c.id?c:x):[...list,c],()=>upload(c))),
      remove:id=>inOrder(()=>change(()=>list.filter(c=>c.id!==id),()=>call('delete_my_commute',{p_commute_id:id})))
    };
  }
  return {QUICK_MAX,createQuickTrips,MAX,MAX_LEGS,NAME_MAX,lines,storageKey,stationName,stationsFor,destinationsFor,directionLabel,ride,legRide,feedPositions,trainsOnLeg,alsoFor,transfersAt,connects,planTrip,missingLines,routesOf,isValid,defaultName,describe,load,save,upsert,reverse,locate,matches,createStore};
});
