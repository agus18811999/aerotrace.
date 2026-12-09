import {createProvider} from '../lib/provider.mjs';
import {json, rejectMethod} from '../lib/http.mjs';
export const config = {runtime:'edge',regions:['sin1']};
const env = typeof process !== 'undefined' ? {
  OPENSKY_CLIENT_ID:process.env.OPENSKY_CLIENT_ID,
  OPENSKY_CLIENT_SECRET:process.env.OPENSKY_CLIENT_SECRET,
  OPENSKY_REFRESH_SECONDS:process.env.OPENSKY_REFRESH_SECONDS,
} : {};
const provider = createProvider({env});
export default function handler(request) {
  return request.method === 'GET' ? json(provider.health()) : rejectMethod();
}
