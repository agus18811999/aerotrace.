import {createGasBridge} from '../lib/gas-bridge.mjs';
import {json,rejectMethod} from '../lib/http.mjs';
export const config={runtime:'edge',regions:['fra1']};
const bridge=createGasBridge();
export default function handler(request){
  return request.method==='GET'?json({ok:bridge.configured,source:'opensky',mode:'apps-script',bridgeConfigured:bridge.configured,upstreamVerified:false}):rejectMethod();
}
