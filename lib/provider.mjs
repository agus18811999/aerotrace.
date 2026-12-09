const STATES_URL = 'https://opensky-network.org/api/states/all?extended=1';
const TOKEN_URL = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const num = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const str = (value, length = 80) => typeof value === 'string' ? value.trim().slice(0,length) || null : null;
const int = (value, fallback, min, max) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};
const err = (status, error, message, retryAfterMs = 0) => Object.assign(new Error(message), {status,error,retryAfterMs});

export function parseBounds(raw) {
  if (raw === null) return null;
  const a = raw.split(',');
  const valid = a.length === 4 && a.every(v => /^[-+]?\d+(?:\.\d+)?$/.test(v.trim()));
  const [west,south,east,north] = valid ? a.map(Number) : [NaN,NaN,NaN,NaN];
  if (!(west >= -180 && west <= 180 && east >= -180 && east <= 180 &&
        south >= -90 && north <= 90 && south < north && west !== east))
    throw err(400,'invalid_bbox','BBox harus berupa west,south,east,north dalam derajat.');
  return {west,south,east,north};
}

export function normalizeStates(rows, metadata = new Map()) {
  const states = new Map();
  for (const a of rows ?? []) {
    if (!Array.isArray(a)) continue;
    const id = typeof a[0] === 'string' ? a[0].toLowerCase() : '';
    const lat = num(a[6]), lon = num(a[5]);
    if (!/^[\da-f]{6}$/.test(id) || lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const record = metadata.get(id);
    const v = {
      icao24:id, callsign:str(a[1], 12), country:str(a[2]), lat, lon,
      altitudeM:num(a[7]), speedMps:num(a[9]), heading:num(a[10]), verticalRateMps:num(a[11]),
      onGround:typeof a[8] === 'boolean' ? a[8] : null, lastContact:num(a[4]), positionTime:num(a[3]),
      category:num(a[17]), squawk:str(a[14], 8), geoAltitudeM:num(a[13]), positionSource:num(a[16]),
      model:str(record?.model), registration:str(record?.registration, 28)
    };
    const prior = states.get(id);
    if (!prior || (v.lastContact ?? 0) >= (prior.lastContact ?? 0)) states.set(id,v);
  }
  return [...states.values()].sort((a,b) => (b.lastContact ?? 0) - (a.lastContact ?? 0) || a.icao24.localeCompare(b.icao24));
}

// Emit only fixed categories; never expose an error message or request object.
const transportFamilies = {
  ENOTFOUND:'dns', EAI_AGAIN:'dns', EAI_FAIL:'dns',
  CERT_HAS_EXPIRED:'tls', CERT_NOT_YET_VALID:'tls', CERT_REJECTED:'tls',
  UNABLE_TO_GET_ISSUER_CERT:'tls', UNABLE_TO_GET_ISSUER_CERT_LOCALLY:'tls',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:'tls', DEPTH_ZERO_SELF_SIGNED_CERT:'tls',
  SELF_SIGNED_CERT_IN_CHAIN:'tls', ERR_TLS_CERT_ALTNAME_INVALID:'tls',
  EHOSTUNREACH:'network', ENETUNREACH:'network', ENETDOWN:'network',
  ECONNREFUSED:'refused', ECONNRESET:'reset', EPIPE:'reset', UND_ERR_SOCKET:'reset',
  ETIMEDOUT:'timeout', UND_ERR_CONNECT_TIMEOUT:'timeout', UND_ERR_HEADERS_TIMEOUT:'timeout',
  UND_ERR_BODY_TIMEOUT:'timeout', ABORT_ERR:'timeout', ERR_ACCESS_DENIED:'blocked',
};
function classifyTransport(error){
  const pending=[error], checked=new Set();
  while(pending.length&&checked.size<8){
    const e=pending.shift();
    if(!e||typeof e!=='object'||checked.has(e))continue;
    checked.add(e);
    if(typeof e.code==='string'&&Object.hasOwn(transportFamilies,e.code))return transportFamilies[e.code];
    if(e.name==='TimeoutError')return 'timeout';
    pending.push(e.cause);
    if(Array.isArray(e.errors))pending.push(...e.errors.slice(0,4));
  }
  return 'unreachable';
}

export function createProvider({fetcher=fetch, env={}, now=Date.now, metadata=new Map(), remoteAuth=false} = {}) {
  const id = env.OPENSKY_CLIENT_ID?.trim() ?? '';
  const secret = env.OPENSKY_CLIENT_SECRET?.trim() ?? '';
  const auth = !!(id && secret);
  const incomplete = !!id !== !!secret;
  // Global snapshots cost 4 credits: 15 min anonymous ≈ 384 credits/day;
  // 120 s standard OAuth ≈ 2880 credits/day, before failure/retry overhead.
  const ttl = int(env.OPENSKY_REFRESH_SECONDS, (auth||remoteAuth) ? 120 : 900, (auth||remoteAuth) ? 90 : 900, 3600) * 1000;
  const staleLimit = 60 * 60 * 1000;
  const timeout = int(env.OPENSKY_TIMEOUT_MS, remoteAuth ? 25000 : 8500, 1000, 30000);
  const cap = int(env.OPENSKY_MAX_AIRCRAFT, 20000, 100, 35000);
  let token = null, snapshot = null, pending = null, retryAt = 0, previousError = null, quota = null;

  async function upstream(stage, url, options) {
    // Keep the timeout compatible with runtimes that lack AbortSignal.timeout.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),timeout);
    const start = Date.now();
    try {
      const response = await fetcher(url,{...options,redirect:'manual',signal:controller.signal});
      if([301,302,303,307,308].includes(response.status)||response.type==='opaqueredirect'){
        await response.body?.cancel().catch(()=>{});
        throw err(503,'opensky_'+stage+'_redirect','OpenSky mengalihkan koneksi. AeroTrace tidak meneruskan kredensial melalui pengalihan.',60000);
      }
      return response;
    } catch(cause) {
      if(cause?.gasBridge||cause?.error==='opensky_'+stage+'_redirect')throw cause;
      const failure = controller.signal.aborted ? 'timeout' : classifyTransport(cause);
      const code = 'opensky_'+stage+'_'+failure;
      // Fixed names only. Do not log request data, secrets, tokens or response bodies.
      console.warn('[AeroTrace OpenSky]',code,Date.now()-start+'ms');
      const label = stage === 'token' ? 'server token OAuth OpenSky' : 'feed posisi OpenSky';
      const message = failure === 'timeout' ? 'Waktu tunggu ke '+label+' habis.' : 'Vercel tidak dapat terhubung ke '+label+'. Kategori: '+failure+'.';
      throw err(503,code,message,60000);
    } finally {
      clearTimeout(timer);
    }
  }
  function rateError(res) {
    const h = res.headers;
    const sec = Number(h.get('x-rate-limit-retry-after-seconds') || h.get('retry-after'));
    const date = Date.parse(h.get('retry-after') || '');
    const ms = Number.isFinite(sec) && sec > 0 ? sec*1000 : Number.isFinite(date) && date > now() ? date-now() : ttl;
    return err(429,'provider_limit','Kuota OpenSky sementara habis.',Math.max(30000,Math.min(ms,86400000)));
  }
  async function getToken() {
    if (token && token.expiresAt > now()) return token.value;
    const response = await upstream('token',TOKEN_URL,{
      method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
      body:new URLSearchParams({grant_type:'client_credentials',client_id:id,client_secret:secret})
    });
    if (response.status === 429) throw rateError(response);
    if (!response.ok) throw err(503,'provider_auth','Kredensial OpenSky tidak dapat digunakan. Periksa konfigurasi server.',180000);
    const data = await response.json().catch(() => null);
    if (typeof data?.access_token !== 'string' || !data.access_token) throw err(502,'provider_auth','Respons autentikasi OpenSky tidak valid.',180000);
    token = {value:data.access_token,expiresAt:now()+Math.max(1,(num(data.expires_in) ?? 1800)-30)*1000};
    return token.value;
  }
  async function getStates(authToken) {
    return upstream('states',STATES_URL,{headers:{Accept:'application/json',...(authToken ? {Authorization:'Bearer '+authToken} : {})}});
  }
  async function refresh() {
    try {
      let response = await getStates(auth ? await getToken() : null);
      if (auth && response.status === 401) {
        token = null;
        await response.body?.cancel().catch(()=>{});
        response = await getStates(await getToken());
      }
      if (response.status === 429) throw rateError(response);
      if (!response.ok) throw err(503, response.status === 401 || response.status === 403 ? 'provider_access' : 'provider_unavailable',
        'OpenSky tidak dapat memberikan snapshot saat ini.',60000);
      const data = await response.json().catch(() => null);
      if (!data || !Number.isInteger(data.time) || data.time < 1 || data.time > Math.floor(now()/1000)+3600 ||
          !(data.states === null || Array.isArray(data.states)))
        throw err(502,'invalid_upstream','Format respons OpenSky tidak valid.',60000);
      const rawQuota = response.headers.get('x-rate-limit-remaining');
      quota = rawQuota !== null && /^\d+$/.test(rawQuota) ? Number(rawQuota) : null;
      snapshot = {receivedAt:now(), snapshotAt:data.time*1000, aircraft:normalizeStates(data.states,metadata)};
      retryAt = 0;
      previousError = null;
      return snapshot;
    } catch (cause) {
      previousError = cause?.status ? cause : err(503,'provider_unavailable','Data OpenSky sementara tidak tersedia.',60000);
      retryAt = now()+previousError.retryAfterMs;
      if (snapshot && now()-snapshot.snapshotAt <= staleLimit) return snapshot;
      throw previousError;
    }
  }
  return {
    health() {
      return {ok:!incomplete,source:'opensky', mode:incomplete?'invalid-config':remoteAuth?'apps-script':auth?'oauth':'anonymous', nextPollMs:ttl};
    },
    async get(bounds) {
      if (incomplete) throw err(503,'incomplete_config','Isi kedua kredensial OpenSky atau kosongkan keduanya.');
      if (snapshot && now()-snapshot.receivedAt < ttl) {
        // Fresh cache hits avoid spending additional API credits.
      } else if (now() < retryAt) {
        if (!snapshot || now()-snapshot.snapshotAt > staleLimit)
          throw err(previousError.status,previousError.error,previousError.message,retryAt-now());
      } else {
        pending ??= refresh().finally(() => { pending = null; });
        await pending;
      }
      const at = now();
      const rescan = snapshot.receivedAt + ttl;
      const freshUntil = Math.max(rescan,retryAt);
      const ageSeconds = Math.max(0,Math.floor((at-snapshot.snapshotAt)/1000));
      const aircraft = bounds ? snapshot.aircraft.filter(v => v.lat >= bounds.south && v.lat <= bounds.north &&
        (bounds.west <= bounds.east ? v.lon >= bounds.west && v.lon <= bounds.east : v.lon >= bounds.west || v.lon <= bounds.east)) : snapshot.aircraft;
      return {source:'opensky', fetchedAt:new Date(snapshot.snapshotAt).toISOString(), receivedAt:new Date(snapshot.receivedAt).toISOString(),
        stale:!!previousError || ageSeconds>120, ageSeconds, total:aircraft.length, truncated:aircraft.length>cap,
        nextPollMs:Math.max(5000,freshUntil-at), quotaRemaining:quota, aircraft:aircraft.slice(0,cap)};
    }
  };
}

