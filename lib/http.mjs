const common = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'};
export function json(body,status=200,headers={}) {
  return Response.json(body,{status,headers:{...common,...headers}});
}
export function rejectMethod() {
  return json({error:'method_not_allowed',message:'Gunakan GET.'},405,{Allow:'GET'});
}
export function errorResponse(error) {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
  const retryAfterMs = Number.isFinite(error?.retryAfterMs) && error.retryAfterMs > 0 ? error.retryAfterMs : 0;
  const body = {error:status===500?'server_error':error.error||'request_failed',
    message:status===500?'Server tidak dapat memproses permintaan.':error.message||'Permintaan tidak dapat diproses.',
    ...(retryAfterMs ? {retryAfterMs} : {})};
  return json(body,status,retryAfterMs ? {'Retry-After':String(Math.ceil(retryAfterMs/1000))} : {});
}
