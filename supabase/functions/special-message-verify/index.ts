/* Private, authenticated pre-publication validation. No image or path logs. */
import type { FunctionEnv } from '../_shared/auth.ts';
import { HttpError } from '../_shared/errors.ts';
import { bearerToken, corsHeaders, errorResponse, jsonResponse, optionsResponse, readJson } from '../_shared/http.ts';
import { checkRateLimit } from '../_shared/limits.ts';
import { userClient, serviceClient } from '../_shared/cv/data.ts';
import { UUID_RE } from '../_shared/cv/constants.ts';
import { validSpecialImage } from '../_shared/special-image.ts';

Deno.serve(async (request) => {
  const env=Deno.env.toObject() as FunctionEnv;
  const cors=corsHeaders(env.PORTAL_URL);
  if(request.method==='OPTIONS')return optionsResponse(cors);
  if(request.method!=='POST')return errorResponse(new HttpError(405,'invalid_request'),cors);
  try {
    const token=bearerToken(request);
    if(!token)throw new HttpError(401,'unauthorized');
    const client=userClient(env,token);
    const auth=await client.auth.getUser(token);
    const actor=auth.data.user?.id;
    if(auth.error||!actor)throw new HttpError(401,'unauthorized');
    checkRateLimit('special-message-verify:'+actor,12,60_000);
    const raw=await readJson(request);
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new HttpError(400,'invalid_request');
    const id=(raw as {messageId?:unknown}).messageId;
    if(typeof id!=='string'||!UUID_RE.test(id))throw new HttpError(400,'invalid_request');
    // All message and object reads run under the caller JWT and existing RLS.
    const msg=await client.from('special_messages').select('id,sender_id,state').eq('id',id).maybeSingle();
    if(msg.error||!msg.data||msg.data.sender_id!==actor||msg.data.state!=='draft')throw new HttpError(403,'forbidden');
    const result=await client.from('special_message_images').select('id,storage_path').eq('message_id',id).order('slot');
    if(result.error||!Array.isArray(result.data)||result.data.length>6)throw new HttpError(409,'conflict');
    const imageIds:string[]=[];
    for(const row of result.data){
      if(!UUID_RE.test(row.id)||row.storage_path!==id+'/'+row.id)throw new HttpError(409,'conflict');
      const downloaded=await client.storage.from('special-message-images').download(row.storage_path);
      if(downloaded.error||!downloaded.data||downloaded.data.size>5*1024*1024)throw new HttpError(422,'invalid_special_image');
      const bytes=new Uint8Array(await downloaded.data.arrayBuffer());
      if(!validSpecialImage(bytes,downloaded.data.type))throw new HttpError(422,'invalid_special_image');
      imageIds.push(row.id);
    }
    // The RPC rechecks active sender, enabled pair, draft state and exact
    // immutable image set under a message lock before marking verification.
    const marked=await serviceClient(env).rpc('special_message_verify_images',{
      p_actor:actor,p_message_id:id,p_image_ids:imageIds
    });
    if(marked.error||marked.data!==true)throw new HttpError(409,'conflict');
    return jsonResponse({ok:true},200,cors);
  }catch(error){return errorResponse(error,cors);}
});
