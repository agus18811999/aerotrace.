import {createProvider, parseBounds} from '../lib/provider.mjs';
import {json, rejectMethod, errorResponse} from '../lib/http.mjs';
export const config = {runtime:'edge',regions:['sin1']};
const env = typeof process !== 'undefined' ? {
  OPENSKY_CLIENT_ID:process.env.OPENSKY_CLIENT_ID,
  OPENSKY_CLIENT_SECRET:process.env.OPENSKY_CLIENT_SECRET,
  OPENSKY_REFRESH_SECONDS:process.env.OPENSKY_REFRESH_SECONDS,
  OPENSKY_TIMEOUT_MS:process.env.OPENSKY_TIMEOUT_MS,
  OPENSKY_MAX_AIRCRAFT:process.env.OPENSKY_MAX_AIRCRAFT,
} : {};
export function createFlightsHandler(provider) {
  return async function handler(request) {
    if (request.method !== 'GET') return rejectMethod();
    const s = new URL(request.url).searchParams;
    if (s.getAll('bbox').length > 1)
      return json({error:'invalid_bbox',message:'Gunakan satu parameter bbox.'},400);
    try { return json(await provider.get(parseBounds(s.get('bbox')))); }
    catch (e) { return errorResponse(e); }
  };
}
export default createFlightsHandler(createProvider({env}));
