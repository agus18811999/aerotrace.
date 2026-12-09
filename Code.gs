/**
 * AeroTrace provider gateway. Publish as a Web app; see README.md.
 * Set credentials in Script Properties, never in this source or in HTML.
 */
var AEROTRACE_TOKEN_URL = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
var AEROTRACE_STATES_URL = 'https://opensky-network.org/api/states/all?extended=1';
var AEROTRACE_STATUS_URL = 'https://api.aviationstack.com/v1/flights';

function doGet() {
  return aeroOutput_({version:1, status:405, error:'gas_post_required'});
}
function doPost(e) {
  var stage = '';
  try {
    var raw = e && e.postData && e.postData.contents;
    if (typeof raw !== 'string' || raw.length > 1000) return aeroOutput_({version:1,status:400,error:'gas_bad_request'});
    var q;
    try { q = JSON.parse(raw); } catch (_) { return aeroOutput_({version:1,status:400,error:'gas_bad_request'}); }
    if (!q || typeof q !== 'object' || Array.isArray(q)) return aeroOutput_({version:1,status:400,error:'gas_bad_request'});
    var props = PropertiesService.getScriptProperties();
    var gate = (props.getProperty('AEROTRACE_BRIDGE_SECRET') || '').trim();
    if (!/^[a-f0-9]{64}$/.test(gate)) return aeroOutput_({version:1,status:503,error:'gas_guard_not_configured'});
    if (!aeroEquals_(q.secret,gate)) return aeroOutput_({version:1,status:403,error:'gas_auth'});
    stage = q.action === 'opensky_states' ? 'opensky' : q.action === 'aviation_status' ? 'aviationstack' : '';
    if (!stage) return aeroOutput_({version:1,status:400,error:'gas_bad_request'});
    var value = stage === 'opensky' ? aeroStates_(props) : aeroStatus_(q,props);
    value.version = 1;
    return aeroOutput_(value);
  } catch (ex) {
    // Ignore exception text/stack: network messages may contain credential-bearing URLs.
    var safe = ex && ex.aero;
    return aeroOutput_({version:1,status:safe ? safe.status : 503,error:safe ? safe.code : 'gas_'+(stage || 'gateway')+'_unreachable',retryAfter:safe ? safe.retry : 60});
  }
}
function aeroOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function aeroFail_(status,code,retry) {
  var e = new Error('Provider request failed');
  e.aero = {status:status,code:code,retry:retry||0};
  throw e;
}
function aeroEquals_(input,expected) {
  if (typeof input !== 'string' || input.length !== expected.length) return false;
  var diff=0;
  for(var i=0;i<expected.length;i++) diff|=input.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
function aeroFetch_(url,opts,stage) {
  opts.muteHttpExceptions = true;
  opts.followRedirects = false; // never forward OAuth credentials/API keys to a redirected origin.
  opts.validateHttpsCertificates = true;
  try { return UrlFetchApp.fetch(url,opts); }
  catch (_) { aeroFail_(503,'gas_'+stage+'_unreachable',60); }
}
function aeroJson_(r,stage) {
  try { return JSON.parse(r.getContentText()); }
  catch (_) { aeroFail_(502,'gas_'+stage+'_response',60); }
}
function aeroRetry_(r,d) {
  var h=r.getAllHeaders(), k=Object.keys(h).find(function(name){return ['retry-after','x-rate-limit-retry-after-seconds'].indexOf(name.toLowerCase())>=0;});
  var v=k?String(h[k]):'';
  var sec=/^\d+$/.test(v)?Number(v):Math.ceil((Date.parse(v)-Date.now())/1000);
  return Number.isFinite(sec)?Math.min(86400,Math.max(30,sec)):d;
}
function aeroToken_(props,renew,rejectedToken) {
  var cache=CacheService.getScriptCache(), id=(props.getProperty('OPENSKY_CLIENT_ID')||'').trim(), secret=(props.getProperty('OPENSKY_CLIENT_SECRET')||'').trim();
  if(!id||!secret) aeroFail_(503,'gas_opensky_not_configured',60);
  var tokenKey='aero:token:v1:'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,id+'\n'+secret,Utilities.Charset.UTF_8));
  var existing=cache.get(tokenKey);
  if(existing&&(!renew||existing!==rejectedToken))return existing;
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(3500))aeroFail_(503,'gas_opensky_busy',10);
  try {
    existing=cache.get(tokenKey);if(existing&&(!renew||existing!==rejectedToken))return existing;
    var r=aeroFetch_(AEROTRACE_TOKEN_URL,{method:'post',contentType:'application/x-www-form-urlencoded',payload:'grant_type=client_credentials&client_id='+encodeURIComponent(id)+'&client_secret='+encodeURIComponent(secret)},'opensky_token');
    var code=r.getResponseCode();
    if(code===429)aeroFail_(429,'gas_opensky_rate',aeroRetry_(r,900));
    if(code===400||code===401||code===403)aeroFail_(503,'gas_opensky_auth',180);
    if(code!==200)aeroFail_(502,'gas_opensky_token_response',60);
    var body=aeroJson_(r,'opensky_token');
    if(!body||typeof body.access_token!=='string'||!body.access_token||body.access_token.length>16000)aeroFail_(502,'gas_opensky_token_response',60);
    cache.put(tokenKey,body.access_token,Math.min(1500,Math.max(1,(Number(body.expires_in)||1800)-45)));
    return body.access_token;
  } finally { lock.releaseLock(); }
}
function aeroStates_(props) {
  var cache=CacheService.getScriptCache();
  var memo=cache.get('aero:states-cooldown');
  if(memo)aeroFail_(429,'gas_opensky_rate',Math.max(30,Math.ceil((Number(memo)-Date.now())/1000)));
  var token=aeroToken_(props,false),get=function(t){return aeroFetch_(AEROTRACE_STATES_URL,{method:'get',headers:{Accept:'application/json',Authorization:'Bearer '+t}},'opensky_states');};
  var r=get(token), status=r.getResponseCode();
  if(status===401){r=get(aeroToken_(props,true,token));status=r.getResponseCode();}
  if(status===429){
    var sec=aeroRetry_(r,900);cache.put('aero:states-cooldown',String(Date.now()+1000*sec),Math.min(sec,21600));
    aeroFail_(429,'gas_opensky_rate',sec);
  }
  if(status!==200)aeroFail_(502,'gas_opensky_states_response',60);
  var data=aeroJson_(r,'opensky_states');
  if(!data || !Number.isInteger(data.time) || !(data.states===null||Array.isArray(data.states)))aeroFail_(502,'gas_opensky_states_response',60);
  return {status:200,data:{time:data.time,states:data.states}};
}
function aeroSide_(v) {
  v=v||{};return {airport:v.airport,iata:v.iata,icao:v.icao,scheduled:v.scheduled,estimated:v.estimated,actual:v.actual,delay:v.delay};
}
function aeroStatus_(q,props) {
  var key=(props.getProperty('AVIATIONSTACK_API_KEY')||'').trim();
  if(!key)aeroFail_(503,'gas_aviationstack_not_configured',60);
  var patterns={flight_iata:/^(?:[A-Z][A-Z0-9]|[0-9][A-Z])[0-9]{1,4}[A-Z]?$/,flight_icao:/^[A-Z]{3}[0-9]{1,4}[A-Z]?$/};
  if(!Object.prototype.hasOwnProperty.call(patterns,q.filter)||typeof q.flight!=='string'||!patterns[q.filter].test(q.flight))aeroFail_(400,'gas_bad_request',0);
  var cache=CacheService.getScriptCache();
  var pause=cache.get('aero:status-cooldown');
  if(pause)aeroFail_(429,'gas_aviationstack_rate',Math.max(30,Math.ceil((Number(pause)-Date.now())/1000)));
  var cacheKey='aero:flight:'+q.filter+':'+q.flight;
  var saved=cache.get(cacheKey);if(saved)return {status:200,data:JSON.parse(saved)};
  var u=AEROTRACE_STATUS_URL+'?access_key='+encodeURIComponent(key)+'&'+q.filter+'='+encodeURIComponent(q.flight)+'&limit=100';
  var r=aeroFetch_(u,{method:'get',headers:{Accept:'application/json'}},'aviationstack'), status=r.getResponseCode();
  var data=aeroJson_(r,'aviationstack');
  var code=data&&data.error?String(data.error.code||''):'';
  if(status===429||['usage_limit_reached','usage_limit_reached_monthly','rate_limit_reached','too_many_requests'].indexOf(code)>=0){
    var sec=aeroRetry_(r,900);cache.put('aero:status-cooldown',String(Date.now()+sec*1000),Math.min(sec,21600));aeroFail_(429,'gas_aviationstack_rate',sec);
  }
  if([401,403].indexOf(status)>=0||['invalid_access_key','missing_access_key','inactive_user','function_access_restricted','https_access_restricted'].indexOf(code)>=0)aeroFail_(503,'gas_aviationstack_access',180);
  if(status!==200||!data||!Array.isArray(data.data))aeroFail_(502,'gas_aviationstack_response',60);
  var rows=data.data.slice(0,100).filter(function(v){return !!v&&typeof v==='object';}).map(function(v){
    return {flight_date:v.flight_date,flight_status:v.flight_status,airline:{name:v.airline&&v.airline.name},flight:{iata:v.flight&&v.flight.iata,icao:v.flight&&v.flight.icao},departure:aeroSide_(v.departure),arrival:aeroSide_(v.arrival)};
  });
  var output={data:rows}, packed=JSON.stringify(output);
  if(packed.length<=30000)cache.put(cacheKey,packed,rows.length?120:45);
  return {status:200,data:output};
}
