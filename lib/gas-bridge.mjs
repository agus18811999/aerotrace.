const errors=Object.freeze({
 gas_not_configured:'Atur GAS_WEB_APP_URL dan AEROTRACE_BRIDGE_SECRET di Vercel.',
 gas_guard_not_configured:'Atur AEROTRACE_BRIDGE_SECRET di Script Properties Apps Script.',
 gas_auth:'Kunci penghubung Vercel dan Apps Script tidak cocok.',
 gas_access:'Web app Apps Script tidak bisa diakses. Periksa akses deployment dan URL /exec.',
 gas_gateway_unreachable:'Vercel belum dapat terhubung ke web app Apps Script.',
 gas_gateway_timeout:'Waktu tunggu ke Google Apps Script habis.',
 gas_gateway_response:'Respons Apps Script tidak cocok. Periksa versi deployment.',
 gas_opensky_not_configured:'Tambahkan OPENSKY_CLIENT_ID dan OPENSKY_CLIENT_SECRET di Script Properties.',
 gas_opensky_auth:'OpenSky menolak kredensial di Script Properties.',
 gas_opensky_rate:'Kuota OpenSky sementara tidak tersedia.',
 gas_opensky_busy:'Autentikasi OpenSky sedang diproses; coba sebentar lagi.',
 gas_opensky_token_unreachable:'Apps Script tidak dapat menjangkau server token OpenSky.',
 gas_opensky_token_response:'Apps Script mendapat respons token OpenSky yang tidak bisa digunakan.',
 gas_opensky_states_unreachable:'Apps Script tidak dapat menjangkau feed posisi OpenSky.',
 gas_opensky_states_response:'Apps Script belum mendapatkan snapshot yang valid dari OpenSky.',
 gas_aviationstack_not_configured:'Tambahkan AVIATIONSTACK_API_KEY di Script Properties Apps Script.',
 gas_aviationstack_rate:'Kuota Aviationstack sementara tidak tersedia.',
 gas_aviationstack_access:'Aviationstack menolak key atau paket ini.',
 gas_aviationstack_unreachable:'Apps Script tidak dapat menjangkau Aviationstack.',
 gas_aviationstack_response:'Apps Script belum mendapat respons Jadwal yang valid dari Aviationstack.',
 gas_bad_request:'Permintaan ke penghubung Apps Script tidak valid.'
});
export function gasSettings() {
 if(typeof process==='undefined')return {};
 return {url:process.env.GAS_WEB_APP_URL,secret:process.env.AEROTRACE_BRIDGE_SECRET};
}
function fail(code,status=503,delay=60) {
 const safe=Object.hasOwn(errors,code)?code:'gas_gateway_response';
 return Object.assign(new Error(errors[safe]),{status,error:safe,retryAfterMs:delay*1000,gasBridge:true});
}
export function createGasBridge({settings=gasSettings(),fetcher=fetch}={}){
 const secret=String(settings.secret||'').trim();
 const url=String(settings.url||'').trim();
 const configured=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{12,250}\/exec$/.test(url)&&/^[a-f0-9]{64}$/.test(secret);
 async function call(payload, options) {
  if(!configured)throw fail('gas_not_configured',503,0);
  const signal=options?.signal;
  let r;
  try{
   r=await fetcher(url,{method:'POST',body:JSON.stringify({...payload,secret}),headers:{'Content-Type':'application/json',Accept:'application/json'},redirect:'manual',signal,cache:'no-store'});
   if([301,302,303,307,308].includes(r.status)){
    const loc=r.headers.get('location');
    let dest;try{dest=new URL(loc||'',url)}catch{}
    if(!dest||dest.origin!=='https://script.googleusercontent.com'||dest.username||dest.password||!dest.pathname.startsWith('/macros/'))throw fail('gas_access',503,60);
    // ContentService redirects only its output. The POST body/secret never follows the redirect.
    r=await fetcher(dest,{method:'GET',headers:{Accept:'application/json'},redirect:'error',signal,cache:'no-store'});
   }
  }catch(e){if(e?.gasBridge)throw e;throw fail(signal?.aborted?'gas_gateway_timeout':'gas_gateway_unreachable');}
  if([401,403,404].includes(r.status))throw fail('gas_access');
  if(!r.ok)throw fail('gas_gateway_response');
  let x;try{x=await r.json();}catch{throw fail('gas_gateway_response');}
  if(x?.version!==1)throw fail('gas_gateway_response');
  if(x.status!==200){
   const status=[400,429,502,503].includes(x.status)?x.status:503;
   const sec=Number.isFinite(x.retryAfter)?Math.min(86400,Math.max(0,x.retryAfter)):60;
   throw fail(x.error,status,sec);
  }
  if(!x.data||typeof x.data!=='object')throw fail('gas_gateway_response');
  return Response.json(x.data);
 }
 return {
   configured,
   states:(_url,opts)=>call({action:'opensky_states'},opts),
   schedule:(upstream,opts)=>{
     const u=new URL(upstream); const filter=['flight_iata','flight_icao'].find(f=>u.searchParams.has(f));
     return call({action:'aviation_status',filter,flight:filter?u.searchParams.get(filter):null},opts);
   }
 };
}
