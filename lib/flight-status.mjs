const FLIGHTS_ENDPOINT='https://api.aviationstack.com/v1/flights';
const STATUS=new Set(['scheduled','active','landed','cancelled','incident','diverted']);
const IATA=/^(?:[A-Z][A-Z0-9]|[0-9][A-Z])[0-9]{1,4}[A-Z]?$/;
const ICAO=/^[A-Z]{3}[0-9]{1,4}[A-Z]?$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const TIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const err=(status,error,message,retryAfterMs=0)=>Object.assign(new Error(message),{status,error,retryAfterMs});
function clean(v, n=120) {
  return typeof v==='string'? v.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,n)||null:null;
}
function exactDate(v) {
  if(typeof v!=='string'||!DATE.test(v))return null;
  const at=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(at) && new Date(at).toISOString().slice(0,10)===v ? v:null;
}
export function parseFlight(value,date) {
  const flight=typeof value==='string'?value.trim().toUpperCase():'';
  const filter=ICAO.test(flight)?'flight_icao':IATA.test(flight)?'flight_iata':null;
  if(!filter)throw err(400,'invalid_flight','Masukkan nomor penerbangan IATA atau ICAO, misalnya GA200 atau GIA200.');
  const validDate=date===null||date===undefined?null:exactDate(date);
  if(date!=null&&!validDate)throw err(400,'invalid_date','Gunakan tanggal valid dengan format YYYY-MM-DD.');
  return {flight,date:validDate,filter};
}
function exactTime(value) {
  return typeof value==='string' && TIME.test(value) && exactDate(value.slice(0,10)) && Number.isFinite(Date.parse(value)) ? value:null;
}
function side(value) {
  return {airport:clean(value?.airport),
    code:(clean(value?.iata,4)||clean(value?.icao,4))?.toUpperCase()??null,
    scheduled:exactTime(value?.scheduled),
    estimated:exactTime(value?.estimated),
    actual:exactTime(value?.actual),
    delayMinutes:Number.isInteger(value?.delay)&&Math.abs(value.delay)<=10080?value.delay:null};
}
function normalize(row) {
  if(!row||typeof row!=='object')return null;
  const number=clean(row.flight?.iata,12)?.toUpperCase()??null;
  const icao=clean(row.flight?.icao,12)?.toUpperCase()??null;
  const status=clean(row.flight_status,24)?.toLowerCase();
  return {number,icao,date:exactDate(row.flight_date),status:STATUS.has(status)?status:'unknown',
    airline:clean(row.airline?.name),departure:side(row.departure),arrival:side(row.arrival)};
}
function providerError(response,raw) {
  const code=clean(raw?.error?.code,64)?.toLowerCase();
  if(response.status===429 || ['usage_limit_reached','usage_limit_reached_monthly','rate_limit_reached','too_many_requests'].includes(code)) {
    const value=response.headers.get('retry-after');
    const seconds=/^\d+$/.test(value||'')?Number(value):600;
    return err(429,'status_provider_limit','Kuota Aviationstack sementara tidak tersedia.',Math.max(60000,Math.min(86400000,seconds*1000)));
  }
  if([401,403].includes(response.status)||['invalid_access_key','missing_access_key','inactive_user','function_access_restricted','https_access_restricted'].includes(code))
    return err(503,'status_provider_access','Kredensial atau paket Aviationstack tidak mengizinkan permintaan ini.',180000);
  if(!response.ok||raw?.error)return err(502,'status_provider_unavailable','Aviationstack tidak dapat memberikan informasi penerbangan.',60000);
  return null;
}

export function createFlightStatusProvider({fetcher=fetch,env={},now=Date.now,timeoutMs=5500}={}) {
  const key=typeof env.AVIATIONSTACK_API_KEY==='string'?env.AVIATIONSTACK_API_KEY.trim():'';
  // Scope is one warm Edge isolate. No background polling or unbounded storage.
  const cache=new Map(), pending=new Map(), recent=[];
  let cooldown=0, pausedError=null;
  async function retrieve(query) {
    const url=new URL(FLIGHTS_ENDPOINT);
    url.searchParams.set('access_key',key);
    url.searchParams.set(query.filter,query.flight);
    url.searchParams.set('limit','100');
    // Keep live-endpoint use compatible with basic/free plans. Date is filtered locally;
    // this neither queries nor implies a past/future timetable entitlement.
    let response, raw;
    const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),timeoutMs);
    try {
      response=await fetcher(url,{headers:{Accept:'application/json'},redirect:'error',signal:ctl.signal});
      raw=await response.json().catch(()=>null);
    } catch(e) {
      if(e?.gasBridge)throw e;
      throw err(503,'status_provider_unreachable','Aviationstack tidak terjangkau saat ini.',60000);
    } finally {clearTimeout(timer);}
    const issue=providerError(response,raw);
    if(issue)throw issue;
    if(!Array.isArray(raw?.data))throw err(502,'status_provider_response','Format respons Aviationstack tidak valid.',60000);
    const seen=new Set(), flights=[];
    for(const rawRow of raw.data.slice(0,100)){
      const row=normalize(rawRow);
      if(!row || (query.filter==='flight_iata'?row.number:row.icao)!==query.flight)continue;
      const unique=JSON.stringify(row);
      if(seen.has(unique))continue;
      seen.add(unique); flights.push(row);
    }
    return {source:'aviationstack',checkedAt:new Date(now()).toISOString(),flights};
  }
  return {async get(flight,date=null){
    const query=parseFlight(flight,date);
    if(!key)throw err(503,'not_configured','API status belum diaktifkan. Tambahkan AVIATIONSTACK_API_KEY di konfigurasi server.');
    // Date filters do not produce distinct upstream calls.
    const id=query.filter+':'+query.flight;
    const filtrate = value => query.date ? {...value,flights:value.flights.filter(row=>row.date===query.date)} : value;
    const time=now();
    const hit=cache.get(id);
    if(hit&&hit.expires>time)return filtrate(hit.value);
    if(pending.has(id))return filtrate(await pending.get(id));
    if(cooldown>time)throw err(pausedError.status,pausedError.error,pausedError.message,cooldown-time);
    while(recent.length&&time-recent[0]>=60000)recent.shift();
    if(recent.length>=12||pending.size>=4)throw err(429,'status_busy','Pencarian status sedang sibuk. Coba lagi sebentar.',recent.length>=12?Math.max(1000,60000-time+recent[0]):5000);
    recent.push(time);
    const current=retrieve(query).then(value=>{
      if(cache.size>=160 && !cache.has(id))cache.delete(cache.keys().next().value);
      cache.set(id,{value,expires:now()+(value.flights.length?120000:45000)});
      return value;
    }).catch(error=>{
      if(error.retryAfterMs) {
        cooldown=Math.max(cooldown,now()+error.retryAfterMs);
        pausedError=error;
      }
      throw error;
    }).finally(()=>pending.delete(id));
    pending.set(id,current);
    return filtrate(await current);
  }};
}
