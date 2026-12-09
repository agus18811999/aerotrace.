import {createDetailsProvider} from '../lib/details.mjs';
import {json, rejectMethod, errorResponse} from '../lib/http.mjs';
export const config = {runtime:'edge',regions:['sin1']};
const env = typeof process !== 'undefined' ? {
  ADSBDB_ENABLED:process.env.ADSBDB_ENABLED,
} : {};
export function createDetailsHandler(provider) {
  return async function handler(request) {
    if (request.method !== 'GET') return rejectMethod();
    const s = new URL(request.url).searchParams;
    const icao24 = s.get('icao24')?.trim().toLowerCase() || null;
    const callsign = s.get('callsign')?.trim().toUpperCase() || null;
    if ((!icao24 && !callsign) || (icao24 && !/^[a-f0-9]{6}$/.test(icao24)) ||
        (callsign && !/^[A-Z0-9]{2,8}$/.test(callsign)) ||
        s.getAll('icao24').length > 1 || s.getAll('callsign').length > 1)
      return json({error:'invalid_aircraft',message:'Gunakan ICAO24 enam digit heksadesimal atau callsign alfanumerik.'},400);
    try { return json(await provider.get({icao24,callsign})); }
    catch (e) { return errorResponse(e); }
  };
}
export default createDetailsHandler(createDetailsProvider({env}));
