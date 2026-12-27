// Run the Family handler against an in-memory mailbox and synthetic site login.
// No live Supabase, WhatsApp or email connection.
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { createHash, randomUUID, webcrypto as crypto } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

export const owner = randomUUID(), email = "viewer@example.invalid";
export function familyFixture(rpc) {
  const messages = [];
  let handle;
  const mockFetch = async (url, options) => {
    const path = new URL(url);
    if (path.pathname === "/auth/v1/user") {
      if (new Headers(options.headers).get("authorization")!=="Bearer fixture") return Response.json({}, {status:401});
      return Response.json({id:owner,email,email_confirmed_at:new Date().toISOString()});
    }
    if (path.hostname === "api.resend.com" || path.hostname === "messenger.invalid") {
      messages.push(JSON.parse(options.body));
      return Response.json({id:randomUUID()});
    }
    assert.equal(path.hostname,"example.invalid");
    assert.equal(path.pathname,"/rest/v1/rpc/nova_family_contact");
    assert.equal(new Headers(options.headers).get("authorization"),"Bearer server");
    const args = JSON.parse(options.body);
    assert.equal(args.account,owner);
    return Response.json(await rpc(args));
  };
  const env={SUPABASE_URL:"https://example.invalid",SUPABASE_ANON_KEY:"anon",SUPABASE_SERVICE_ROLE_KEY:"server",
    RESEND_API_KEY:"fixture",EVOLUTION_API_URL:"https://messenger.invalid",EVOLUTION_API_KEY:"fake",EVOLUTION_INSTANCE:"test"};
  const source=readFileSync(new URL("../supabase/functions/family-contact-otp/index.ts",import.meta.url),"utf8");
  const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  vm.runInNewContext(outputText,{
    Response,TextEncoder,crypto,AbortSignal,fetch:mockFetch,exports:{},
    require:()=>({createClient:(url,key,opts)=>createClient(url,key,{...opts,global:{fetch:mockFetch}})}),
    Deno:{env:{get:k=>env[k]},serve:fn=>{handle=fn;}},
  });
  return {messages,invoke:async(payload,bearer="fixture")=>handle(new Request("https://example.invalid",{
    method:"POST",headers:{authorization:"Bearer "+bearer},body:JSON.stringify(payload)
  }))};
}

const entry={mobile:"9000000001",email:"relative@example.invalid",full_name:"Example Relative",relation:"other"};
for(const [purpose,delivery] of [["phone_reports","mobile"],["reports","email"],["booking","mobile"],["booking","email"]]){
  const approval=purpose!=="booking";
  let stored;
  const {messages,invoke}=familyFixture(args=>{
    stored=args.entry.authorization.consent_ticket;
    return {state:"send",[delivery]:entry[delivery],requester:approval?email:undefined};
  });
  const request={op:"start",entry:{...entry,purpose,delivery}};
  assert.equal((await invoke(request,"bad")).status,401);
  assert.equal(messages.length,0);
  const result=await (await invoke(request)).json();
  assert.equal(result.state,"pending");
  assert.deepEqual(Object.keys(result).sort(),["challenge","email","mobile","state"]);
  assert.equal(messages.length,1);
  const msg=messages[0];
  if(delivery==="mobile"){assert.equal(msg.number,"91"+entry.mobile);assert.equal(msg.linkPreview,false);}
  else assert.deepEqual(msg.to,[entry.email]);
  assert.match(msg.text,/\b\d{6}\b/);
  if(approval) {
    assert(msg.text.includes(email));
    assert.match(msg.text,/past and future released reports/);
    const token=msg.text.match(/share\/#([0-9a-f]{64})/)[1];
    assert.equal(createHash("sha256").update(token).digest("hex"),stored);
    assert(!JSON.stringify(result).includes(token));
  } else {
    assert.equal(stored,null);
    assert.doesNotMatch(msg.text,/share\/#/);
    assert.match(msg.text,/does not share reports/);
  }
}
console.log("PASS consent and booking-only messages by WhatsApp and email, private revocation token and authentication");
