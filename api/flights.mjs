import {createGasBridge} from '../lib/gas-bridge.mjs';
import {createProvider, parseBounds} from '../lib/provider.mjs';
import {createRegionalProvider, AREAS} from '../lib/regional.mjs';
import {json, rejectMethod, errorResponse} from '../lib/http.mjs';
export const config = {runtime:'edge',regions:['fra1']};
const env = typeof process !== 'undefined' ? {
  OPENSKY_REFRESH_SECONDS:process.env.OPENSKY_REFRESH_SECONDS,
  OPENSKY_TIMEOUT_MS:process.env.OPENSKY_TIMEOUT_MS,
  OPENSKY_MAX_AIRCRAFT:process.env.OPENSKY_MAX_AIRCRAFT,
  ADSBLOL_API_KEY:process.env.ADSBLOL_API_KEY,
} : {};
export function createFlightsHandler(provider,regional=createRegionalProvider({env})) {
 return async function handler(request) {
  if (request.method !== 'GET') return rejectMethod();
  const s=new URL(request.url).searchParams;
  if(s.getAll('bbox').length>1||s.getAll('source').length>1||s.getAll('scope').length>1)
   return json({error:'duplicate_parameters',message:'Gunakan satu nilai untuk setiap parameter.'},400);
  // Non-regional queries stay compatible with the existing OpenSky API and older dashboard versions.
  const source=s.get('source')??'opensky';
  try{
   if(source==='opensky')return json(await provider.get(parseBounds(s.get('bbox'))));
   if(source!=='adsblol')return json({error:'invalid_source',message:'Sumber radar tidak dikenal.'},400);
   const scope=s.get('scope')??'id';
   if(!Object.hasOwn(AREAS,scope)||s.has('bbox')||[...s.keys()].some(k=>k!=='source'&&k!=='scope'))
    return json({error:'invalid_scope',message:'Pilih area regional yang tersedia.'},400);
   const result=await regional.get(scope);
   const seconds=Math.max(0,Math.min(240,Math.floor(result.nextPollMs/1000)-1));
   const headers=result.stale||!seconds?{}:{'Vercel-CDN-Cache-Control':'public, s-maxage='+seconds};
   return json(result,200,headers);
  }catch(e){return errorResponse(e);}
 };
}
const bridge=createGasBridge();
export default createFlightsHandler(createProvider({env,fetcher:bridge.states,remoteAuth:true}));
