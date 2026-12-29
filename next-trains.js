/* Next trains at a commute's boarding station, whether each one is confirmed, and how accurate its estimate usually is.
   No DOM and no network, so it can be tested in Node. Accuracy tags: docs/accuracy-tags.md */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.SubwayNextTrains=factory();
})(typeof self!=='undefined'?self:this,function(){
  'use strict';
  const RANGES=[['0-2',120],['2-5',300],['5-10',600],['10-15',900],['15-20',1200]];
  // Seconds. Further away than this, having no train assigned yet is normal. Lettered lines and first stations get their
  // train later, and it nearly always comes. The counts are in docs/accuracy-tags.md.
  const unconfirmedUnder=(route,departs)=>departs||/^[A-Z]/.test(route)?180:600;
  const lineOf=service=>/^[5-7F]X$/.test(service)?service[0]:['GS','FS','H'].includes(service)?'S':service;

  // Yields [field number, value] for one protobuf message.
  function* fields(bytes){
    let i=0;
    const varint=()=>{let value=0,scale=1,byte;do{if(i>=bytes.length)throw Error('Truncated feed');byte=bytes[i++];value+=(byte&127)*scale;scale*=128;}while(byte>127);return value;};
    while(i<bytes.length){
      const tag=varint(),field=Math.floor(tag/8),wire=tag%8;
      if(wire===0){yield [field,varint()];continue;}
      const size=wire===2?varint():wire===1?8:wire===5?4:-1;
      if(size<0||i+size>bytes.length)throw Error('Unreadable feed');
      yield [field,bytes.subarray(i,i+=size)];
    }
  }
  /* The standard decoder drops the MTA's own fields, so this reads one of them from the raw feed: has a train been
     assigned to the trip? One answer per feed entity, in order: true, false, or null when the feed doesn't say. */
  function readAssigned(bytes){
    const answers=[];
    try{
      for(const [field,entity] of fields(bytes)){
        if(field!==2)continue;
        let answer=null;
        for(const [part,update] of fields(entity))if(part===3)
          for(const [item,trip] of fields(update))if(item===1)
            for(const [key,extra] of fields(trip))if(key===1001){
              answer=false;
              for(const [name,value] of fields(extra))if(name===2)answer=value===1;
            }
        answers.push(answer);
      }
      return answers;
    }catch{return [];} // unreadable: say nothing instead of guessing
  }

  // Every trip in the feed with its remaining stops, or null when the feed is stale. Same age limits as commutes.js.
  function feedTrips(feed,bytes,now=Date.now()){
    const timestamp=Number(feed?.header?.timestamp)*1000;
    if(!Number.isFinite(timestamp)||timestamp<now-150000||timestamp>now+30000)return null;
    const assigned=readAssigned(bytes),trips=[];
    (feed.entity||[]).forEach(({tripUpdate},index)=>{
      const service=tripUpdate?.trip?.routeId;
      if(!service||tripUpdate.trip.scheduleRelationship===3)return; // 3: canceled
      const stops=[];
      for(const stop of tripUpdate.stopTimeUpdate||[]){
        if(typeof stop.stopId!=='string'||stop.scheduleRelationship===1)continue; // 1: skipped
        const arrival=Number(stop.arrival?.time)||0,departure=Number(stop.departure?.time)||0;
        // The Rockaway shuttle has its own ID for Broad Channel. The site uses one.
        stops.push({id:stop.stopId.replace('H19','H04'),at:(arrival||departure)*1000,departs:!arrival}); // a trip's first station only has a departure
      }
      trips.push({route:lineOf(service),assigned:assigned[index]??null,stops});
    });
    return trips;
  }

  // The next trains a rider could board for this leg. `dir` is the leg's direction, N or S.
  function nextTrains(leg,dir,trips,now=Date.now(),limit=3){
    const found=[];
    for(const {route,assigned,stops} of trips){
      if(!leg.routes.includes(route))continue;
      const from=stops.findIndex(stop=>stop.id===leg.from+dir),stop=stops[from];
      if(!stop?.at||stop.at<now-30000)continue;
      if(leg.to&&!stops.slice(from+1).some(next=>next.id===leg.to+dir))continue; // doesn't go where the rider gets off
      const seconds=Math.max(0,(stop.at-now)/1000);
      found.push({route,stop:stop.id,seconds,departs:stop.departs,
        unconfirmed:assigned===false&&seconds<unconfirmedUnder(route,stop.departs)});
    }
    return found.sort((a,b)=>a.seconds-b.seconds).slice(0,limit);
  }

  const rangeOf=seconds=>RANGES.find(([,end])=>seconds<end)?.[0]||'';
  const tagKey=(scope,line,stop,range)=>[scope,line,stop,range].join('|');
  const isDay=value=>/^\d{4}-\d\d-\d\d$/.test(value);
  function indexTags(rows){
    const tags=new Map();
    for(const row of Array.isArray(rows)?rows:[]){
      const percent=row?.pct_within_2_min;
      if(typeof percent!=='number'||!(percent>=0&&percent<=100)||!isDay(row.first_day)||!isDay(row.last_day))continue;
      tags.set(tagKey(row.scope,row.line,row.stop_id,row.minutes_away),{percent,first:row.first_day,last:row.last_day});
    }
    return tags;
  }
  /* Loads tags once an hour per set of stations. It never fails: with no table, no connection or a slow answer, there
     are simply no tags, and it tries again five minutes later. */
  function createTagStore({call,now=Date.now}){
    const cache=new Map();
    return {load(stops){
      const wanted=[...new Set(stops)].filter(stop=>/^[0-9A-Z]\d{2}[NS]$/.test(stop)).sort(),key=wanted.join();
      if(!wanted.length)return Promise.resolve(new Map());
      const saved=cache.get(key);
      if(saved?.until>now())return saved.tags;
      const entry={until:now()+3600000};
      entry.tags=Promise.resolve().then(()=>call({p_stops:wanted})).then(indexTags).catch(()=>{entry.until=now()+300000;return new Map();});
      cache.set(key,entry);
      return entry.tags;
    }};
  }

  const dayName=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const day=value=>dayName.format(new Date(value+'T12:00:00Z'));
  const span=(first,last)=>first===last?day(last):first.slice(0,7)===last.slice(0,7)?day(first)+'–'+Number(last.slice(8)):day(first)+'–'+day(last);
  const percent=tag=>Math.round(tag.percent)+'%';

  /* Words for one leg, in parts so the page can lay them out. Each train has a label ("Next train"), a value and unit ("6",
     "min") and a percent. `why` explains the first percent in plain words, `dates` is the days the percentages cover, and
     `lately` has the newer numbers. */
  function describe(trains,tags=new Map(),now=Date.now()){
    const recent=tag=>tag&&now-Date.parse(tag.last+'T12:00:00Z')<7*86400000,dates=new Set();
    let why=null,lately=null;
    const rows=trains.map((train,index)=>{
      const minutes=Math.floor(train.seconds/60),range=rangeOf(train.seconds);
      const away=range==='0-2'?'under 2 min':range.replace('-','–')+' min';
      // The numbers come from arrivals of trains that ran, so they don't fit departures or unconfirmed trains.
      const find=(scope,stop)=>train.departs||train.unconfirmed?null:tags.get(tagKey(scope,train.route,stop,range));
      const all=find('ALL',train.stop),week=find('WEEK',train.stop),line=find('YESTERDAY','');
      if(all)dates.add(span(all.first,all.last));
      if(all&&!why)why={percent:percent(all),text:`when the MTA said the ${train.route} train was ${away} away from here, it came within 2 minutes of that time ${Math.round(all.percent)} times out of 100.`};
      if(!lately&&(recent(week)||recent(line)))lately={route:train.route,away,
        station:recent(week)?{percent:percent(week),dates:span(week.first,week.last)}:null,
        line:recent(line)?{percent:percent(line),dates:day(line.last)}:null};
      return {route:train.route,unconfirmed:train.unconfirmed,
        label:['','2nd train','3rd train'][index]||(train.departs?(minutes?'Leaves in':'Leaving'):minutes?'Next train':'Arriving'),
        value:minutes?String(minutes):'Now',unit:minutes?'min':'',percent:all?percent(all):''};
    });
    return {rows,why,dates:[...dates].join(' and '),lately};
  }
  return {readAssigned,feedTrips,nextTrains,rangeOf,indexTags,createTagStore,describe};
});
