const crypto=require("node:crypto");

class PaymobError extends Error{
 constructor(status,message){
  super(message);
  this.status=status;
 }
}

function getPaymobConfig(env=process.env){
 const {PAYMOB_SECRET_KEY,PAYMOB_PUBLIC_KEY,PAYMOB_INTEGRATION_ID,PAYMOB_HMAC_SECRET}=env;
 if(!PAYMOB_SECRET_KEY||!PAYMOB_PUBLIC_KEY||!PAYMOB_INTEGRATION_ID||!PAYMOB_HMAC_SECRET||!env.PAYMOB_NOTIFICATION_URL){
  throw new PaymobError(503,"Paymob test checkout is not configured.");
 }
 if(!/^(?:egy_)?sk_test_/.test(PAYMOB_SECRET_KEY)||!/^(?:egy_)?pk_test_/.test(PAYMOB_PUBLIC_KEY)){
  throw new PaymobError(503,"Paymob live credentials are disabled. Configure test keys only.");
 }
 const baseUrl=env.PAYMOB_BASE_URL||"https://accept.paymob.com";
 let base;
 let notification;
 try{
  base=new URL(baseUrl);
  notification=new URL(env.PAYMOB_NOTIFICATION_URL);
 }catch{
  throw new PaymobError(503,"Paymob test checkout configuration is invalid.");
 }
 if(base.protocol!=="https:"||base.hostname!=="accept.paymob.com"||base.pathname!=="/"||base.search||base.hash){
  throw new PaymobError(503,"Paymob test checkout must use the Egypt Accept endpoint.");
 }
 if(notification.protocol!=="https:"||["localhost","localhost.localdomain","127.0.0.1","::1","[::1]"].includes(notification.hostname)){
  throw new PaymobError(503,"Paymob requires a public HTTPS notification URL.");
 }
 const integrationId=Number(PAYMOB_INTEGRATION_ID);
 if(!Number.isSafeInteger(integrationId)||integrationId<=0){
  throw new PaymobError(503,"Paymob test integration ID is invalid.");
 }
 const clientUrl=(env.CLIENT_URL||"http://localhost:5173").split(",")[0].trim();
 let clientOrigin;
 try{
  clientOrigin=new URL(clientUrl).origin;
 }catch{
  throw new PaymobError(503,"The checkout return URL is invalid.");
 }
 return {
  baseUrl:base.origin,
  secretKey:PAYMOB_SECRET_KEY,
  publicKey:PAYMOB_PUBLIC_KEY,
  integrationId,
  hmacSecret:PAYMOB_HMAC_SECRET,
  notificationUrl:notification.toString(),
  clientOrigin,
 };
}

function amountToCents(amount){
 const match=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount));
 if(!match)throw new PaymobError(400,"The order total is invalid for card payment.");
 const cents=BigInt(match[1])*100n+BigInt((match[2]||"").padEnd(2,"0"));
 if(cents<=0n||cents>BigInt(Number.MAX_SAFE_INTEGER)){
  throw new PaymobError(400,"Card payments require a positive supported order total.");
 }
 return Number(cents);
}

function checkoutUrl(baseUrl,publicKey,clientSecret){
 const url=new URL("/unifiedcheckout/",baseUrl);
 url.searchParams.set("publicKey",publicKey);
 url.searchParams.set("clientSecret",clientSecret);
 return url.toString();
}

async function createIntention(config,order,phoneNumber,fetchImpl=fetch){
 const amount=amountToCents(order.total);
 const name=order.user.name.trim().split(/\s+/);
 const firstName=name.shift()||"Customer";
 const lastName=name.join(" ")||firstName;
 const city=order.address?.city||"Cairo";
 const redirectionUrl=new URL("/orders",config.clientOrigin);
 redirectionUrl.searchParams.set("paymentOrderId",order.id);
 const body={
  amount,
  currency:"EGP",
  payment_methods:[config.integrationId],
  items:[{name:`Fork & Flame order ${order.orderNumber}`,amount,quantity:1}],
  billing_data:{
   first_name:firstName,
   last_name:lastName,
   phone_number:phoneNumber,
   email:order.user.email,
   street:order.address?.street||"NA",
   building:"NA",
   floor:"NA",
   apartment:"NA",
   shipping_method:"NA",
   postal_code:"00000",
   city,
   state:city,
   country:"EGY",
  },
  customer:{first_name:firstName,last_name:lastName,email:order.user.email},
  special_reference:order.orderNumber,
  extras:{merchant_order_id:order.orderNumber,internal_order_id:order.id},
  notification_url:config.notificationUrl,
  redirection_url:redirectionUrl.toString(),
 };
 let response;
 try{
  response=await fetchImpl(`${config.baseUrl}/v1/intention/`,{
   method:"POST",
   headers:{Authorization:`Token ${config.secretKey}`,"Content-Type":"application/json"},
   body:JSON.stringify(body),
   signal:AbortSignal.timeout(10000),
  });
 }catch(error){
  console.error("Paymob intention request failed",{name:error.name});
  throw new PaymobError(502,"Paymob could not start the test checkout. Please try again.");
 }
 let result;
 try{
  result=await response.json();
 }catch{
  console.error("Paymob intention returned invalid JSON",{status:response.status});
  throw new PaymobError(502,"Paymob returned an invalid checkout response.");
 }
 if(!response.ok){
  console.error("Paymob intention request was rejected",{status:response.status});
  throw new PaymobError(502,"Paymob rejected the test checkout request. Check the test integration settings.");
 }
 if(typeof result.client_secret!=="string"||!result.client_secret||result.id==null||result.intention_order_id==null){
  console.error("Paymob intention response is incomplete");
  throw new PaymobError(502,"Paymob returned an incomplete checkout response.");
 }
 return {
  intentionId:String(result.id),
  paymobOrderId:String(result.intention_order_id),
  clientSecret:result.client_secret,
  checkoutUrl:checkoutUrl(config.baseUrl,config.publicKey,result.client_secret),
 };
}

const hmacPaths=[
 ["amount_cents"],
 ["created_at"],
 ["currency"],
 ["error_occured"],
 ["has_parent_transaction"],
 ["id"],
 ["integration_id"],
 ["is_3d_secure"],
 ["is_auth"],
 ["is_capture"],
 ["is_refunded"],
 ["is_standalone_payment"],
 ["is_voided"],
 ["order","id"],
 ["owner"],
 ["pending"],
 ["source_data","pan"],
 ["source_data","sub_type"],
 ["source_data","type"],
 ["success"],
];

function transactionHmac(obj,secret){
 if(!obj||typeof obj!=="object"||!secret)return null;
 const values=[];
 for(const path of hmacPaths){
  let value=obj;
  for(const key of path)value=value?.[key];
  if(value===null||value===undefined||!["string","number","boolean"].includes(typeof value))return null;
  if(typeof value==="number"&&!Number.isFinite(value))return null;
  values.push(String(value));
 }
 return crypto.createHmac("sha512",secret).update(values.join("")).digest("hex");
}

function verifyTransactionHmac(obj,received,secret){
 const expected=transactionHmac(obj,secret);
 if(!expected||typeof received!=="string"||!/^[a-f\d]{128}$/i.test(received))return false;
 const expectedBuffer=Buffer.from(expected,"hex");
 const receivedBuffer=Buffer.from(received,"hex");
 return expectedBuffer.length===receivedBuffer.length&&crypto.timingSafeEqual(expectedBuffer,receivedBuffer);
}

module.exports={PaymobError,getPaymobConfig,amountToCents,createIntention,transactionHmac,verifyTransactionHmac};
