const ADSB_ORIGIN='https://api.adsb.lol';
export const RADIUS_NM=150;
const MIN_POLL=240000, MAX_STALE=900000, ERROR_WAIT=120000, MAX_REQUESTS_DAY=450;
export const AREAS=Object.freeze({
 id:{label:'Jakarta & sekitar CGK',lat:-6.125,lon:106.655},
 asia:{label:'Singapura & sekitarnya',lat:1.364,lon:103.991},
 eur:{label:'Frankfurt & sekitarnya',lat:50.037,lon:8.562},
 na:{label:'New York & sekitarnya',lat:40.641,lon:-73.778},
 oce:{label:'Sydney & sekitarnya',lat:-33.946,lon:151.177},
 sa:{label:'São Paulo & sekitarnya',lat:-23.435,lon:-46.473},
 afr:{label:'Johannesburg & sekitarnya',lat:-26.139,lon:28.246}
});
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const str=(v,l=48)=>typeof v==='string'?v.trim().slice(0,l)||null:null;
const from=(v,f)=>number(v)===null?null:v*f;
const problem=(status,error,message,retryAfterMs=0)=>Object.assign(new Error(message),{status,error,retryAfterMs});
const RAD=Math.PI/180;
function withinRadius(lat,lon,area){
 const x=Math.sin((lat-area.lat)*RAD/2)**2+Math.cos(lat*RAD)*Math.cos(area.lat*RAD)*Math.sin((lon-area.lon)*RAD/2)**2;
 return 3440.065*2*Math.asin(Math.sqrt(Math.min(1,x)))<=RADIUS_NM+1;
}
export function normalizeRegional(raw, timestamp,area){
 const out=new Map();
 for(const a of raw){
  if(!a||typeof a!=='object')continue;
  const h=str(a.hex,12)?.toLowerCase(),lat=number(a.lat),lon=number(a.lon),seen=number(a.seen),seenPos=number(a.seen_pos);
  if(!/^[a-f0-9]{6}$/.test(h??'')||lat===null||lon===null||Math.abs(lat)>90||Math.abs(lon)>180||!withinRadius(lat,lon,area))continue;
  if(seenPos===null||seenPos<0||seenPos>120)continue;
  const ground=a.alt_baro==='ground'?true:number(a.alt_baro)!==null?false:null;
  const ps={'adsb_icao':0,'asterix':1,'mlat':2,'adsr_icao':3,'tisb_icao':3}[a.type]??null;
  const v={icao24:h,callsign:str(a.flight,12),country:null,lat,lon,altitudeM:from(a.alt_baro,.3048),geoAltitudeM:from(a.alt_geom,.3048),speedMps:from(a.gs,1852/3600),heading:number(a.track),verticalRateMps:from(a.baro_rate,.3048/60),onGround:ground,lastContact:seen!==null&&seen>=0?Math.floor(timestamp/1000-seen):null,positionTime:Math.floor(timestamp/1000-seenPos),category:null,squawk:str(a.squawk,8),positionSource:ps,model:str(a.t,16),registration:str(a.r,28)};
  if(!out.has(h)||out.get(h).positionTime<v.positionTime)out.set(h,v);
 }
 return [...out.values()].sort((a,b)=>b.positionTime-a.positionTime||a.icao24.localeCompare(b.icao24));
}
function reportedRetry(headers,now){
 const s=headers.get('retry-after');
 const n=Number(s),at=Date.parse(s??'');
 return Math.min(86400000,Math.max(MIN_POLL,n>0&&Number.isFinite(n)?n*1000:Number.isFinite(at)?at-now:900000));
}
export function createRegionalProvider({fetcher=fetch,now=Date.now,env={}}={}){
 const apiKey=typeof env.ADSBLOL_API_KEY==='string'?env.ADSBLOL_API_KEY.trim():'';
 const cache=new Map(),inflight=new Map(),recent=[];
 let cooldownUntil=0,globalError=null,nextNewRequest=0;
 function remaining(error,retry){return problem(error.status,error.error,error.message,Math.max(1000,retry));}
 function payload(row,scope,stale=false,retry=MIN_POLL){
  const t=now(),ageSeconds=Math.max(0,Math.floor((t-row.at)/1000));
  return {source:'adsblol',scope,coverage:{...AREAS[scope],radiusNm:RADIUS_NM},fetchedAt:new Date(row.at).toISOString(),receivedAt:new Date(row.received).toISOString(),stale:stale||ageSeconds>Math.ceil(MIN_POLL/1000)+10,ageSeconds,total:row.aircraft.length,truncated:false,nextPollMs:Math.max(10000,Math.min(86400000,retry)),quotaRemaining:null,aircraft:row.aircraft};
 }
 async function load(scope){
  const a=AREAS[scope],u=new URL('/v2/lat/'+a.lat+'/lon/'+a.lon+'/dist/'+RADIUS_NM,ADSB_ORIGIN);
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),8000);
  try{
   const res=await fetcher(u,{headers:{Accept:'application/json',...(apiKey?{'x-api-key':apiKey}:{})},redirect:'error',signal:c.signal});
   if(res.status===429)throw problem(429,'regional_quota','Kuota ADSB.lol tercapai. Pembaruan dijeda.',reportedRetry(res.headers,now()));
   if(!res.ok)throw problem(503,'regional_http','ADSB.lol belum dapat menyajikan snapshot wilayah ini.',ERROR_WAIT);
   const data=await res.json(),received=now();
   let at=number(data?.now);
   if(at!==null&&at<1e12)at*=1000;
   if(at===null||at<received-MAX_STALE||at>received+60000||!Array.isArray(data?.ac))throw problem(502,'regional_payload','Snapshot ADSB.lol tidak tersedia atau sudah terlalu lama.',ERROR_WAIT);
   const row={at,received,aircraft:normalizeRegional(data.ac,at,a)};cache.set(scope,row);
   return row;
  }catch(e){
   throw e?.status ? e : problem(503,c.signal.aborted?'regional_timeout':'regional_unreachable','Backend belum berhasil mengambil snapshot dari ADSB.lol.',ERROR_WAIT);
  }finally{clearTimeout(timer);}
 }
 return {
  async get(scope){
   if(!Object.hasOwn(AREAS,scope))throw problem(400,'invalid_scope','Pilih salah satu area radar yang tersedia.');
   const t=now(),prior=cache.get(scope);
   if(prior&&t-prior.received<MIN_POLL)return payload(prior,scope,false,prior.received+MIN_POLL-t);
   if(inflight.has(scope)){try{return payload(await inflight.get(scope),scope);}catch(e){if(prior&&t-prior.at<MAX_STALE)return payload(prior,scope,true,e.retryAfterMs);throw e;}}
   if(t<cooldownUntil){
    if(prior&&t-prior.at<MAX_STALE)return payload(prior,scope,true,cooldownUntil-t);
    throw remaining(globalError,cooldownUntil-t);
   }
   while(recent.length&&recent[0]<=t-86400000)recent.shift();
   if(recent.length>=MAX_REQUESTS_DAY){
    const wait=recent[0]+86400000-t;
    if(prior&&t-prior.at<MAX_STALE)return payload(prior,scope,true,wait);
    throw problem(429,'regional_local_budget','Batas pemakaian harian radar regional tercapai.',wait);
   }
   if(t<nextNewRequest){
    // Stop rapid provider requests when switching across presets or opening many tabs.
    if(prior&&t-prior.at<MAX_STALE)return payload(prior,scope,true,nextNewRequest-t);
    throw problem(429,'regional_cooldown','Berpindah area terlalu cepat. Tunggu sebentar lalu coba lagi.',nextNewRequest-t);
   }
   recent.push(t);nextNewRequest=t+12000;
   const p=load(scope);inflight.set(scope,p);
   try{return payload(await p,scope);}
   catch(e){globalError=e;cooldownUntil=now()+e.retryAfterMs;if(prior&&now()-prior.at<MAX_STALE)return payload(prior,scope,true,e.retryAfterMs);throw e;}
   finally{inflight.delete(scope);}
  }
 };
}
