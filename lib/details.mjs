const BASE = 'https://api.adsbdb.com/v0/';
const HEX = /^[a-f0-9]{6}$/i;
const CALLSIGN = /^[a-z0-9]{2,8}$/i;
const source = 'adsbdb';
const safeText = (value, max = 96) => typeof value === 'string'
  ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) || null : null;
function airport(value) {
  if (!value || typeof value !== 'object') return null;
  const code = safeText(value.iata_code, 4) || safeText(value.icao_code, 4);
  const name = safeText(value.name);
  return code || name ? {code, name} : null;
}
// ADSBDB's Airport-Data thumbnails and original raster photo paths.
// Reject arbitrary provider URLs rather than exposing a browser-side redirect or tracker.
const AIRCRAFT_PHOTO = /^https:\/\/(?:www\.)?airport-data\.com\/images\/aircraft\/(?:thumbnails\/)?\d{3}\/\d{3}\/\d+\.(?:jpe?g|png|webp)$/i;
function safePhoto(value) {
  return typeof value === 'string' && value.length <= 160 && !/\s/.test(value) && AIRCRAFT_PHOTO.test(value) ? value : null;
}
function normalizeAircraft(value) {
  if (!value || typeof value !== 'object') return null;
  const out = {model:safeText(value.type) || safeText(value.icao_type, 12),
    registration:safeText(value.registration, 18), manufacturer:safeText(value.manufacturer)};
  const photoUrl = safePhoto(value.url_photo_thumbnail) || safePhoto(value.url_photo);
  if (photoUrl) Object.assign(out,{photoUrl,photoCredit:'Airport-Data.com'});
  return Object.values(out).some(Boolean) ? out : null;
}
function normalizeRoute(value) {
  if (!value || typeof value !== 'object') return null;
  const origin = airport(value.origin), destination = airport(value.destination);
  return origin || destination ? {airline:safeText(value.airline?.name), origin, destination} : null;
}

export function createDetailsProvider({fetcher = fetch, env = {}, now = Date.now} = {}) {
  const disabled = /^(0|false|no|off)$/i.test(env.ADSBDB_ENABLED || '');
  const cache = new Map(), inflight = new Map();
  let minuteStart = 0, budget = 0, cooldown = 0;
  async function call(kind, id) {
    if (!id || disabled) return {value:null, status: disabled ? 'disabled' : 'missing'};
    const key = kind + '/' + id;
    const found = cache.get(key), time = now();
    if (found && time < found.expires) return found.result;
    if (inflight.has(key)) return inflight.get(key);
    if (time - minuteStart >= 60_000 || time < minuteStart) {minuteStart=time;budget=0;}
    if (time < cooldown || budget >= 24 || inflight.size >= 6) return {value:null,status:'limited'};
    budget++;
    const promise = (async () => {
      let result = {value:null,status:'unavailable'};
      let ttl = 15_000;
      try {
        const res = await fetcher(new URL(key,BASE),{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(4500)});
        if (res.ok) {
          const raw = (await res.json())?.response;
          const value = kind==='aircraft' ? normalizeAircraft(raw?.aircraft) : normalizeRoute(raw?.flightroute);
          result = {value, status:value?'found':'missing'};
          ttl = value ? 15*60_000 : 2*60_000;
        } else if (res.status === 404) {
          result = {value:null,status:'missing'}; ttl = 2*60_000;
        } else if (res.status === 429) {
          const sec=Number(res.headers.get('retry-after'));
          cooldown=now()+Math.min(900_000,Math.max(60_000,Number.isFinite(sec)?sec*1000:60_000));
          result = {value:null,status:'limited'};
        }
      } catch {/* An enrichment outage does not affect flight positions. */}
      if(cache.size>=256)cache.delete(cache.keys().next().value);
      cache.set(key,{result,expires:now()+ttl});
      return result;
    })();
    inflight.set(key,promise);
    try {return await promise;} finally {inflight.delete(key);}
  }
  return { async get({icao24,callsign}={}) {
    const hex=typeof icao24==='string'&&HEX.test(icao24)?icao24.toLowerCase():null;
    const callSign=typeof callsign==='string'&&CALLSIGN.test(callsign)?callsign.toUpperCase():null;
    const [aircraft,route] = await Promise.all([call('aircraft',hex),call('callsign',callSign)]);
    return {source, aircraft:aircraft.value, route:route.value, aircraftStatus:aircraft.status, routeStatus:route.status,
      routeIsReference:true};
  }};
}

