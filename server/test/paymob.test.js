const test=require("node:test");
const assert=require("node:assert/strict");
const {getPaymobConfig,amountToCents,createIntention,transactionHmac,verifyTransactionHmac}=require("../src/paymob");

const testEnv={
 PAYMOB_SECRET_KEY:"sk_test_unit",
 PAYMOB_PUBLIC_KEY:"pk_test_unit",
 PAYMOB_INTEGRATION_ID:"123456",
 PAYMOB_HMAC_SECRET:"unit-test-hmac-secret",
 PAYMOB_BASE_URL:"https://accept.paymob.com",
 PAYMOB_NOTIFICATION_URL:"https://payments.example.test/api/v1/paymob/webhook",
 CLIENT_URL:"http://localhost:5173",
};

function transaction(){
 return {
  amount_cents:100,
  created_at:"2020-03-25T18:39:44.719228",
  currency:"EGP",
  error_occured:false,
  has_parent_transaction:false,
  id:25567066741,
  integration_id:47782394705,
  is_3d_secure:true,
  is_auth:false,
  is_capture:false,
  is_refunded:false,
  is_standalone_payment:true,
  is_voided:false,
  order:{id:47782394705},
  owner:47782394705,
  pending:false,
  source_data:{pan:"2346",sub_type:"MasterCard",type:"card"},
  success:true,
 };
}

test("Paymob configuration accepts only test keys and a public HTTPS callback",()=>{
 const config=getPaymobConfig(testEnv);
 assert.equal(config.integrationId,123456);
 assert.equal(config.baseUrl,"https://accept.paymob.com");
 assert.doesNotThrow(()=>getPaymobConfig({
  ...testEnv,
  PAYMOB_SECRET_KEY:"egy_sk_test_unit",
  PAYMOB_PUBLIC_KEY:"egy_pk_test_unit",
 }));
 for(const overrides of [
  {PAYMOB_SECRET_KEY:"sk_live_unit"},
  {PAYMOB_PUBLIC_KEY:"pk_live_unit"},
  {PAYMOB_SECRET_KEY:"egy_sk_live_unit"},
  {PAYMOB_PUBLIC_KEY:"egy_pk_live_unit"},
  {PAYMOB_NOTIFICATION_URL:"http://payments.example.test/hook"},
  {PAYMOB_NOTIFICATION_URL:"https://localhost/hook"},
 ]){
  assert.throws(()=>getPaymobConfig({...testEnv,...overrides}),/test keys|public HTTPS/i);
 }
});

test("amount conversion uses exact EGP cents and rejects invalid or non-positive totals",()=>{
 assert.equal(amountToCents("125.30"),12530);
 assert.equal(amountToCents("7"),700);
 for(const amount of ["0","-1","1.001","1.2.3","not-money"])assert.throws(()=>amountToCents(amount));
});

test("Paymob HMAC uses the documented SHA-512 field order and rejects tampering",()=>{
 const event=transaction();
 const signature="8c083d798fa48614fa76cc2a2102df916021a731d349ad842f4aabb0bd0dc1a9d05d4438a309c9df51d45dfa83050ee2325672f265e27cc39ae83962d56b4716";
 assert.equal(transactionHmac(event,testEnv.PAYMOB_HMAC_SECRET),signature);
 assert.equal(verifyTransactionHmac(event,signature,testEnv.PAYMOB_HMAC_SECRET),true);
 assert.equal(verifyTransactionHmac({...event,success:false},signature,testEnv.PAYMOB_HMAC_SECRET),false);
 assert.equal(verifyTransactionHmac(event,"invalid",testEnv.PAYMOB_HMAC_SECRET),false);
});

test("intention uses the trusted total and returns only checkout data",async()=>{
 const config=getPaymobConfig(testEnv);
 let requestUrl,requestOptions;
 const checkout=await createIntention(config,{
  total:"125.30",
  orderNumber:"FF-TEST-1",
  id:"internal-order-id",
  user:{name:"Test Customer",email:"customer@example.test"},
  address:{street:"Test Street",city:"Cairo"},
 },"+201000000000",async(url,options)=>{
  requestUrl=url;
  requestOptions=options;
  return {ok:true,status:201,json:async()=>({id:"intention-1",intention_order_id:"paymob-order-1",client_secret:"checkout-secret"})};
 });
 assert.equal(requestUrl,"https://accept.paymob.com/v1/intention/");
 assert.equal(requestOptions.headers.Authorization,"Token sk_test_unit");
 const body=JSON.parse(requestOptions.body);
 assert.equal(body.amount,12530);
 assert.deepEqual(body.payment_methods,[123456]);
 assert.equal(body.billing_data.phone_number,"+201000000000");
 assert.equal(body.special_reference,"FF-TEST-1");
 assert.equal(new URL(body.redirection_url).searchParams.get("paymentOrderId"),"internal-order-id");
 assert.deepEqual(Object.keys(checkout).sort(),["checkoutUrl","clientSecret","intentionId","paymobOrderId"]);
 assert.match(checkout.checkoutUrl,/unifiedcheckout/);
});
