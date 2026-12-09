import {createGasBridge} from '../lib/gas-bridge.mjs';
import {createFlightStatusProvider} from '../lib/flight-status.mjs';
import {json,rejectMethod,errorResponse} from '../lib/http.mjs';
export const config={runtime:'edge',regions:['sin1']};
const bridge=createGasBridge();
export function createStatusHandler(provider){
 return async function handler(request){
   if(request.method!=='GET')return rejectMethod();
   const s=new URL(request.url).searchParams;
   if(s.getAll('flight').length!==1||s.getAll('date').length>1)
     return json({error:'invalid_flight',message:'Gunakan satu nomor penerbangan dan, bila diperlukan, satu tanggal.'},400);
   try{return json(await provider.get(s.get('flight'),s.get('date')));}
   catch(e){return errorResponse(e);}
 };
}
export default createStatusHandler(createFlightStatusProvider({fetcher:bridge.schedule,timeoutMs:22000,env:{AVIATIONSTACK_API_KEY:'apps-script'}}));
