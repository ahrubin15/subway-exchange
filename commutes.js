/* Saved commutes: storage, validation and market matching. No DOM and no network, so it can be tested in Node.
   Commutes live in this browser only. To sync them later, replace load() and save() with backend calls. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./commute-stations.js'));
  else root.SubwayCommutes=factory(root.SubwayCommuteStations);
})(typeof self!=='undefined'?self:this,function(data){
  'use strict';
  const MAX=6,NAME_MAX=24;
  const BOROUGHS={M:'Manhattan',Bk:'Brooklyn',Q:'Queens',Bx:'Bronx',SI:'Staten Island'};
  // The 5 has two stops called Gun Hill Rd and two called Pelham Pkwy, all in the Bronx, so those use the branch.
  const BRANCHES={208:'White Plains Rd',211:'White Plains Rd',503:'Dyre Av',504:'Dyre Av'};
  const storageKey=userId=>'sx_commutes_v1_'+userId;
  const norm=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

  // Stations on one line, A to Z. Repeated names (the R has two 36 St stops) also get their borough.
  function stationsFor(route){
    const list=(data.lines[route]||[]).map(stop=>({stop,name:data.stops[stop][0],borough:data.stops[stop][1]}));
    const count=new Map();for(const s of list)count.set(s.name,(count.get(s.name)||0)+1);
    return list.map(s=>({stop:s.stop,label:count.get(s.name)>1?s.name+' ('+(BRANCHES[s.stop]||BOROUGHS[s.borough]||s.borough)+')':s.name}))
      .sort((a,b)=>a.label.localeCompare(b.label,'en',{numeric:true}));
  }
  function directionLabel(stop,dir){
    const label=data.stops[stop]?.[dir==='N'?2:3];
    if(!label)return dir==='N'?'Northbound':'Southbound';
    return /^last stop$/i.test(label)?'Arriving here (last stop)':label;
  }
  function isValid(c){
    return !!c&&typeof c==='object'&&typeof c.id==='string'&&!!c.id&&typeof c.name==='string'&&!!c.name.trim()&&c.name.length<=NAME_MAX
      &&Object.hasOwn(data.lines,c.route)&&data.lines[c.route].includes(c.stop)&&(c.dir==='N'||c.dir==='S');
  }
  const same=(a,b)=>a.route===b.route&&a.stop===b.stop&&a.dir===b.dir;
  function defaultName(c){return (data.stops[c.stop]?.[0]||'My commute').slice(0,NAME_MAX).trim();}
  function describe(c){return c.route+' train \u00b7 '+data.stops[c.stop][0]+' \u00b7 '+directionLabel(c.stop,c.dir);}

  function load(storage,userId){
    try{
      const raw=JSON.parse(storage.getItem(storageKey(userId))||'[]');
      return Array.isArray(raw)?raw.filter(isValid).slice(0,MAX).map(({id,name,route,stop,dir})=>({id,name,route,stop,dir})):[];
    }catch{return [];}
  }
  // Returns false when the browser refuses to store (private mode, full storage) so the UI can say so.
  function save(storage,userId,list){
    try{storage.setItem(storageKey(userId),JSON.stringify(list));return true;}catch{return false;}
  }
  // Adds or replaces (same id) a commute. Returns {list} or {error}.
  function upsert(list,commute){
    const c={...commute,name:String(commute.name||'').trim().slice(0,NAME_MAX).trim()||defaultName(commute)};
    if(!isValid(c))return {error:'Choose a line, station and direction.'};
    if(list.some(x=>x.id!==c.id&&same(x,c)))return {error:'You already saved this commute.'};
    const exists=list.some(x=>x.id===c.id);
    if(!exists&&list.length>=MAX)return {error:'You can save up to '+MAX+' commutes. Remove one first.'};
    return {list:exists?list.map(x=>x.id===c.id?c:x):[...list,c]};
  }
  // MTA stop IDs end in N or S for direction, such as 633N. Names are only a fallback for markets without one.
  function matches(c,market){
    if(!c||!market||c.route!==market.route)return false;
    if(typeof market.stop==='string'&&/[NS]$/.test(market.stop))return market.stop===c.stop+c.dir;
    const dir=norm(market.direction),words=c.dir==='N'?['uptown','northbound']:['downtown','southbound'];
    return norm(market.station)===norm(data.stops[c.stop]?.[0])&&!!dir&&(words.includes(dir)||dir===norm(directionLabel(c.stop,c.dir)));
  }
  return {MAX,NAME_MAX,lines:Object.keys(data.lines),storageKey,stationsFor,directionLabel,isValid,describe,load,save,upsert,matches};
});
