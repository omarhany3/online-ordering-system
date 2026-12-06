process.env.JWT_ACCESS_SECRET="test-secret";process.env.JWT_REFRESH_SECRET="test-refresh";
process.env.TRUST_PROXY_HOPS="1";
process.env.PAYMOB_SECRET_KEY="sk_test_unit";
process.env.PAYMOB_PUBLIC_KEY="pk_test_unit";
process.env.PAYMOB_INTEGRATION_ID="123456";
process.env.PAYMOB_HMAC_SECRET="unit-test-hmac-secret";
process.env.PAYMOB_NOTIFICATION_URL="https://payments.example.test/api/v1/paymob/webhook";
const test=require("node:test"),assert=require("node:assert/strict"),request=require("supertest"),bcrypt=require("bcryptjs"),app=require("../src/app"),db=require("../src/db"),{sign,hash}=require("../src/auth");
const bearer=role=>`Bearer ${sign({id:`test-${role.toLowerCase()}`,role,email:`${role.toLowerCase()}@example.test`})}`;
test("health returns status ok",async()=>{const r=await request(app).get("/api/health");assert.equal(r.status,200);assert.equal(r.body.status,"ok")});
test("API accepts forwarded client IPs from its configured reverse proxy",async()=>{
 const response=await request(app).get("/api/health").set("X-Forwarded-For","203.0.113.10");
 assert.equal(response.status,200);
});
test("contact form validates required fields before database access",async()=>{
 const r=await request(app).post("/api/v1/contact").send({name:"A",email:"bad",subject:"Hi",message:"Too short"});
 assert.equal(r.status,400);
 assert.equal(r.body.message,"Validation failed");
});
test("contact form rejects unexpected fields",async()=>{
 const r=await request(app).post("/api/v1/contact").send({name:"Alex Morgan",email:"alex@example.com",subject:"Order question",message:"I have a question about my order.",role:"ADMIN"});
 assert.equal(r.status,400);
 assert.equal(r.body.message,"Validation failed");
});
test("unknown route returns 404",async()=>assert.equal((await request(app).get("/bad")).status,404));
test("orders requires authentication",async()=>assert.equal((await request(app).get("/api/v1/orders/mine")).status,401));
test("cash and card order creation both require a phone number before database access",async()=>{
 const order={
  items:[{productId:"8f12450c-b269-4a2c-b44a-968caa1a22d1",quantity:1}],
  deliveryZoneId:"8f12450c-b269-4a2c-b44a-968caa1a22d1",
  address:{street:"10 Test Street",city:"Cairo"},
 };
 for(const paymentMethod of ["CASH","CARD"]){
  const response=await request(app).post("/api/v1/orders")
   .set("Authorization",bearer("CUSTOMER"))
   .send({...order,paymentMethod});
  assert.equal(response.status,400);
  assert.equal(response.body.message,"Validation failed");
  assert.ok(response.body.errors.some(issue=>issue.path.includes("phoneNumber")));
 }
});
test("staff orders requires authentication",async()=>assert.equal((await request(app).get("/api/v1/orders")).status,401));
test("admin dashboard requires authentication",async()=>assert.equal((await request(app).get("/api/v1/dashboard/summary")).status,401));
test("notifications requires authentication",async()=>assert.equal((await request(app).get("/api/v1/notifications")).status,401));
test("product admin routes require authentication",async()=>{
 assert.equal((await request(app).post("/api/v1/products").send({})).status,401);
 assert.equal((await request(app).delete("/api/v1/products/8f12450c-b269-4a2c-b44a-968caa1a22d1")).status,401);
 for(const role of ["CUSTOMER","STAFF"]){
  assert.equal((await request(app).delete("/api/v1/products/8f12450c-b269-4a2c-b44a-968caa1a22d1")
   .set("Authorization",bearer(role))).status,403);
 }
});
test("category admin route requires authentication",async()=>assert.equal((await request(app).post("/api/v1/categories").send({})).status,401));
test("delivery area and coupon admin routes require authentication",async()=>{
 assert.equal((await request(app).post("/api/v1/delivery-zones").send({})).status,401);
 assert.equal((await request(app).post("/api/v1/coupons").send({})).status,401);
});
test("add-on management requires administrator authorization",async()=>{
 assert.equal((await request(app).get("/api/v1/addons/all")).status,401);
 assert.equal((await request(app).post("/api/v1/addons").send({})).status,401);
 assert.equal((await request(app).patch("/api/v1/addons/settings").send({enabled:true})).status,401);
 for(const role of ["CUSTOMER","STAFF"]){
  assert.equal((await request(app).get("/api/v1/addons/all").set("Authorization",bearer(role))).status,403);
  assert.equal((await request(app).post("/api/v1/addons").set("Authorization",bearer(role)).send({})).status,403);
  assert.equal((await request(app).patch("/api/v1/addons/settings").set("Authorization",bearer(role)).send({enabled:true})).status,403);
  assert.equal((await request(app).patch("/api/v1/addons/8f12450c-b269-4a2c-b44a-968caa1a22d1").set("Authorization",bearer(role)).send({active:false})).status,403);
  assert.equal((await request(app).delete("/api/v1/addons/8f12450c-b269-4a2c-b44a-968caa1a22d1").set("Authorization",bearer(role))).status,403);
 }
});
test("Extra management requires administrator authorization",async()=>{
 const extraId="8f12450c-b269-4a2c-b44a-968caa1a22d1";
 const protectedRoutes=[
  ["get","/api/v1/extras/all"],
  ["post","/api/v1/extras"],
  ["patch","/api/v1/extras/settings"],
  ["patch",`/api/v1/extras/${extraId}`],
  ["delete",`/api/v1/extras/${extraId}`],
 ];
 for(const[method,path]of protectedRoutes){
  assert.equal((await request(app)[method](path)).status,401,`${method.toUpperCase()} ${path}`);
  for(const role of ["CUSTOMER","STAFF"]){
   assert.equal((await request(app)[method](path).set("Authorization",bearer(role))).status,403,`${role} ${method.toUpperCase()} ${path}`);
  }
 }
});
test("advanced feature management and customer tools enforce their roles",async()=>{
 const groupId="8f12450c-b269-4a2c-b44a-968caa1a22d1";
 const protectedRoutes=[
  ["get","/api/v1/features/settings"],
  ["get","/api/v1/options/groups/all"],
  ["get","/api/v1/reviews/all"],
  ["get","/api/v1/favorites"],
  ["get","/api/v1/loyalty/balance"],
  ["get",`/api/v1/orders/${groupId}/tracking`],
  ["post",`/api/v1/orders/${groupId}/reorder`],
  ["post","/api/v1/reviews"],
  ["put",`/api/v1/reviews/${groupId}`],
  ["delete",`/api/v1/reviews/${groupId}`],
 ];
 for(const[method,path]of protectedRoutes)assert.equal((await request(app)[method](path)).status,401,`${method.toUpperCase()} ${path}`);
 assert.equal((await request(app).get("/api/v1/features/settings").set("Authorization",bearer("CUSTOMER"))).status,403);
 assert.equal((await request(app).get("/api/v1/options/groups/all").set("Authorization",bearer("STAFF"))).status,403);
 assert.equal((await request(app).post("/api/v1/options/groups").set("Authorization",bearer("CUSTOMER")).send({})).status,403);
 assert.equal((await request(app).get("/api/v1/reviews/all").set("Authorization",bearer("STAFF"))).status,403);
});
test("customers can edit and delete only their own reviews when review settings allow it",async()=>{
 const id="8f12450c-b269-4a2c-b44a-968caa1a22d1";
 const originals={
  setting:db.featureSetting.findUnique,
  find:db.productReview.findFirst,
  update:db.productReview.update,
  deleteMany:db.productReview.deleteMany,
 };
 const saved=[],lookupFilters=[];
 const review={id,userId:"test-customer",rating:4,comment:"Good",status:"PUBLISHED",adminResponse:"Thanks"};
 db.featureSetting.findUnique=async()=>({enabled:true,config:{allowEdit:true,allowDelete:true,allowRatings:true,allowComments:true,minimumCommentLength:0,maximumCommentLength:2000,requireApproval:true}});
 db.productReview.findFirst=async({where})=>{lookupFilters.push(where);return where.userId===review.userId?review:null};
 db.productReview.update=async({where,data})=>{saved.push({where,data});return{...review,...data}};
 db.productReview.deleteMany=async({where})=>({count:where.userId===review.userId?1:0});
 try{
  const edited=await request(app).put(`/api/v1/reviews/${id}`)
   .set("Authorization",bearer("CUSTOMER")).send({rating:5,comment:"Excellent"});
  assert.equal(edited.status,200,JSON.stringify(edited.body));
  assert.equal(edited.body.review.status,"PENDING");
  assert.equal(edited.body.review.adminResponse,null);
  assert.deepEqual(lookupFilters[0],{id,userId:"test-customer"});
  assert.equal(saved[0].data.status,"PENDING");
  assert.equal(saved[0].data.adminResponse,null);
  const notOwned=await request(app).put(`/api/v1/reviews/${id}`)
   .set("Authorization",`Bearer ${sign({id:"someone-else",role:"CUSTOMER"})}`).send({rating:5});
  assert.equal(notOwned.status,404);
  assert.equal((await request(app).delete(`/api/v1/reviews/${id}`).set("Authorization",bearer("CUSTOMER"))).status,204);
  assert.equal((await request(app).delete(`/api/v1/reviews/${id}`).set("Authorization",`Bearer ${sign({id:"someone-else",role:"CUSTOMER"})}`)).status,404);
 }finally{
  db.featureSetting.findUnique=originals.setting;
  db.productReview.findFirst=originals.find;
  db.productReview.update=originals.update;
  db.productReview.deleteMany=originals.deleteMany;
 }
});
test("rating-only reviews ignore comment-length settings when comments are disabled",async()=>{
 const originals={setting:db.featureSetting.findUnique,order:db.order.findFirst,create:db.productReview.create};
 let created;
 db.featureSetting.findUnique=async()=>({enabled:true,config:{
  requireApproval:true,allowRatings:true,allowComments:false,allowEdit:false,allowDelete:false,
  minimumCommentLength:20,maximumCommentLength:2000,eligibleStatuses:["DELIVERED"],
 }});
 db.order.findFirst=async()=>({id:"order"});
 db.productReview.create=async({data})=>{created=data;return{id:"review",...data}};
 try{
  const response=await request(app).post("/api/v1/reviews").set("Authorization",bearer("CUSTOMER"))
   .send({orderId:"8f12450c-b269-4a2c-b44a-968caa1a22d1",productId:"8f12450c-b269-4a2c-b44a-968caa1a22d1",rating:5});
  assert.equal(response.status,201,JSON.stringify(response.body));
  assert.equal(created.comment,null);
  assert.equal(created.status,"PENDING");
 }finally{
  db.featureSetting.findUnique=originals.setting;
  db.order.findFirst=originals.order;
  db.productReview.create=originals.create;
 }
});
test("feature settings reject unsupported keys and malformed configuration",async()=>{
 const response=await request(app).patch("/api/v1/features/settings/not-a-feature")
  .set("Authorization",bearer("ADMIN")).send({enabled:true});
 assert.equal(response.status,400);
});
test("option group choices validate optional image URLs",async()=>{
 const response=await request(app).post("/api/v1/options/groups")
  .set("Authorization",bearer("ADMIN"))
  .send({
   kind:"VARIANT",nameEn:"Size",nameAr:"الحجم",selectionType:"SINGLE",
   scope:"SELECTED_PRODUCTS",required:true,minSelections:1,maxSelections:1,
   displayOrder:0,active:true,productIds:["8f12450c-b269-4a2c-b44a-968caa1a22d1"],categoryIds:[],
   options:[{nameEn:"Single",nameAr:"مفرد",imageUrl:"not a URL",price:0,displayOrder:0}],
  });
 assert.equal(response.status,400);
 assert.ok(response.body.errors.some(issue=>issue.path.includes("imageUrl")));
});
test("administrator can persist the global add-on availability setting",async()=>{
 const original=db.addonSettings.upsert;
 const saved=[];
 db.addonSettings.upsert=async({where,create,update})=>{
  assert.equal(where.id,"global");
  assert.equal(create.id,"global");
  saved.push(update.enabled);
  return {enabled:update.enabled};
 };
 try{
  for(const enabled of [true,false]){
   const response=await request(app).patch("/api/v1/addons/settings")
    .set("Authorization",bearer("ADMIN")).send({enabled});
   assert.equal(response.status,200,JSON.stringify(response.body));
   assert.equal(response.body.enabled,enabled);
  }
  assert.deepEqual(saved,[true,false]);
  assert.equal((await request(app).patch("/api/v1/addons/settings")
   .set("Authorization",bearer("ADMIN")).send({enabled:"yes"})).status,400);
 }finally{db.addonSettings.upsert=original}
});
test("administrator can persist the global Extras availability setting",async()=>{
 const original=db.extraSettings.upsert;
 const saved=[];
 db.extraSettings.upsert=async({where,create,update})=>{
  assert.equal(where.id,"global");
  assert.equal(create.id,"global");
  saved.push(update.enabled);
  return {enabled:update.enabled};
 };
 try{
  for(const enabled of [true,false]){
   const response=await request(app).patch("/api/v1/extras/settings")
    .set("Authorization",bearer("ADMIN")).send({enabled});
   assert.equal(response.status,200,JSON.stringify(response.body));
   assert.equal(response.body.enabled,enabled);
  }
  assert.deepEqual(saved,[true,false]);
  assert.equal((await request(app).patch("/api/v1/extras/settings")
   .set("Authorization",bearer("ADMIN")).send({enabled:"yes"})).status,400);
 }finally{db.extraSettings.upsert=original}
});
test("add-on management defaults to disabled when no global setting exists",async()=>{
 const originalFindMany=db.addon.findMany,originalSettingsFindUnique=db.addonSettings.findUnique;
 db.addon.findMany=async()=>[];
 db.addonSettings.findUnique=async()=>null;
 try{
  const response=await request(app).get("/api/v1/addons/all").set("Authorization",bearer("ADMIN"));
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.deepEqual(response.body,{items:[],enabled:false});
 }finally{
  db.addon.findMany=originalFindMany;
  db.addonSettings.findUnique=originalSettingsFindUnique;
 }
});
test("administrator can create one add-on assigned to multiple products",async()=>{
 const productIds=["3b1f3297-f2d5-4c62-9aa4-b781c064ed42","d0c125c3-85b5-48ac-bbad-dce5e88f98de"];
 const addonId="4d439f50-3a4c-4c3b-9bb4-2b9ec173dca1";
 const original=db.$transaction;
 let createCount=0,createdData;
 const tx={
  product:{findMany:async({where})=>where.id.in.map(id=>({id}))},
  addon:{create:async({data})=>{
   createCount++;createdData=data;
   return {id:addonId,...data,productAssignments:data.productAssignments.create.map(({productId})=>({productId}))};
  }},
 };
 db.$transaction=async callback=>callback(tx);
 try{
  const response=await request(app).post("/api/v1/addons").set("Authorization",bearer("ADMIN")).send({
   name:"Extra Cheese",description:"Cheddar",price:25,availableForAll:false,productIds,
  });
  assert.equal(response.status,201,JSON.stringify(response.body));
  assert.equal(createCount,1);
  assert.equal(createdData.productAssignments.create.length,2);
   assert.equal(createdData.inventoryMode,"ALWAYS_AVAILABLE");
   assert.equal(createdData.stock,0);
  assert.equal(response.body.addon.id,addonId);
  assert.equal(response.body.addon.productAssignments.length,2);
 }finally{db.$transaction=original}
});
 test("add-on stock requires tracked inventory and a nonnegative integer",async()=>{
  const original=db.$transaction;
  let transactionCount=0;
  db.$transaction=async()=>{transactionCount++;throw new Error("Invalid stock input must not reach the database")};
  try{
   const base={name:"Limited cheese",price:25,availableForAll:true,productIds:[]};
   for(const stock of [-1,1.5]){
    const response=await request(app).post("/api/v1/addons").set("Authorization",bearer("ADMIN"))
     .send({...base,inventoryMode:"TRACK_STOCK",stock});
    assert.equal(response.status,400);
   }
   const unlimited=await request(app).post("/api/v1/addons").set("Authorization",bearer("ADMIN"))
    .send({...base,inventoryMode:"ALWAYS_AVAILABLE",stock:1});
   assert.equal(unlimited.status,400);
   assert.equal(transactionCount,0);
  }finally{db.$transaction=original}
 });
test("partial add-on stock updates preserve the current inventory mode",async()=>{
 const id="a9634cb7-72a3-4f90-b2d8-04ff5ff1c7ce";
 const original=db.$transaction;
 let updated;
 const addon={id,availableForAll:true,inventoryMode:"TRACK_STOCK",stock:5,productAssignments:[]};
 const tx={
  $queryRaw:async()=>[{id}],
  addon:{
   findUnique:async()=>addon,
   update:async({data})=>{updated=data;return {...addon,...data}},
  },
  orderItemAddon:{aggregate:async()=>({_sum:{quantity:2}})},
 };
 db.$transaction=async callback=>callback(tx);
 try{
  const response=await request(app).patch(`/api/v1/addons/${id}`).set("Authorization",bearer("ADMIN")).send({stock:5});
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.equal(updated.stock,5);
  assert.equal(updated.inventoryMode,undefined);
 }finally{db.$transaction=original}
});
test("administrator can create an Extra assigned to multiple products",async()=>{
 const productIds=["3b1f3297-f2d5-4c62-9aa4-b781c064ed42","d0c125c3-85b5-48ac-bbad-dce5e88f98de"];
 const extraId="4d439f50-3a4c-4c3b-9bb4-2b9ec173dca1";
 const original=db.$transaction;
 let createdData;
 const tx={
  product:{findMany:async({where})=>where.id.in.map(id=>({id}))},
  extra:{create:async({data})=>{
   createdData=data;
   return {id:extraId,...data,productAssignments:data.productAssignments.create.map(({productId})=>({productId})),categoryAssignments:[]};
  }},
 };
 db.$transaction=async callback=>callback(tx);
 try{
  const response=await request(app).post("/api/v1/extras").set("Authorization",bearer("ADMIN")).send({
   nameEn:"Ranch",nameAr:"رانش",descriptionEn:null,descriptionAr:null,
   categoryNameEn:"Sauces",categoryNameAr:"صلصات",price:12.5,imageUrl:null,
   scope:"SELECTED_PRODUCTS",active:true,available:true,
   inventoryMode:"ALWAYS_AVAILABLE",stock:0,displayOrder:0,productIds,categoryIds:[],
  });
  assert.equal(response.status,201,JSON.stringify(response.body));
  assert.equal(createdData.productAssignments.create.length,2);
  assert.equal(response.body.extra.id,extraId);
  assert.equal(response.body.extra.productAssignments.length,2);
 }finally{db.$transaction=original}
});
test("changing an Extra to global scope clears previous product assignments",async()=>{
 const extraId="4d439f50-3a4c-4c3b-9bb4-2b9ec173dca1";
 const productId="3b1f3297-f2d5-4c62-9aa4-b781c064ed42";
 const original=db.$transaction;
 let updatedData;
 const current={id:extraId,scope:"SELECTED_PRODUCTS",productAssignments:[{productId}],categoryAssignments:[]};
 const tx={
  extra:{
   findUnique:async()=>current,
   update:async({data})=>{updatedData=data;return {...current,...data,productAssignments:[],categoryAssignments:[]}},
  },
 };
 db.$transaction=async callback=>callback(tx);
 try{
  const response=await request(app).patch(`/api/v1/extras/${extraId}`)
   .set("Authorization",bearer("ADMIN")).send({scope:"ALL_PRODUCTS"});
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.deepEqual(updatedData.productAssignments,{deleteMany:{}});
  assert.deepEqual(updatedData.categoryAssignments,{deleteMany:{}});
 }finally{db.$transaction=original}
});
test("order creation requires authentication",async()=>assert.equal((await request(app).post("/api/v1/orders").send({})).status,401));
test("public Paymob webhook rejects an invalid signature",async()=>{
 const response=await request(app).post("/api/v1/paymob/webhook?hmac=invalid").send({obj:{}});
 assert.equal(response.status,401);
 assert.equal(response.body.message,"Invalid Paymob webhook signature");
});
test("card checkout rejects an unconfigured Paymob test environment before creating an order",async()=>{
 const secret=process.env.PAYMOB_SECRET_KEY;
 delete process.env.PAYMOB_SECRET_KEY;
 try{
  const response=await request(app).post("/api/v1/orders").set("Authorization",bearer("CUSTOMER")).send({
   items:[{productId:"8f12450c-b269-4a2c-b44a-968caa1a22d1",quantity:1}],
   deliveryZoneId:"8f12450c-b269-4a2c-b44a-968caa1a22d1",
   address:{street:"10 Test Street",city:"Cairo"},
   paymentMethod:"CARD",
   phoneNumber:"+201000000000",
  });
  assert.equal(response.status,503);
  assert.equal(response.body.message,"Paymob test checkout is not configured.");
 }finally{process.env.PAYMOB_SECRET_KEY=secret}
});
test("upload-like protected resources are not public",async()=>assert.equal((await request(app).patch("/api/v1/orders/x/status").send({status:"READY"})).status,401));
test("login validates email",async()=>assert.equal((await request(app).post("/api/v1/auth/login").send({email:"bad",password:"x"})).status,400));
test("account profile and password routes require authentication",async()=>{
 assert.equal((await request(app).get("/api/v1/auth/me")).status,401);
 assert.equal((await request(app).patch("/api/v1/auth/profile").send({})).status,401);
 assert.equal((await request(app).patch("/api/v1/auth/password").send({})).status,401);
});
test("account profile and password inputs are validated before database access",async()=>{
 const authorization=bearer("CUSTOMER");
 const profile=await request(app).patch("/api/v1/auth/profile").set("Authorization",authorization)
  .send({name:"A",email:"not-an-email",phone:12});
 assert.equal(profile.status,400);
 const password=await request(app).patch("/api/v1/auth/password").set("Authorization",authorization)
  .send({currentPassword:"",newPassword:"short"});
 assert.equal(password.status,400);
});
test("profile changes protect email updates and return only public account fields",async()=>{
 const original={findUnique:db.user.findUnique,update:db.user.update};
 const account={id:"profile-customer",name:"Profile Customer",email:"profile@example.test",phone:null,role:"CUSTOMER",passwordHash:await bcrypt.hash("correct-password",4)};
 const authorization=`Bearer ${sign(account)}`;
 db.user.findUnique=async()=>({email:account.email,passwordHash:account.passwordHash});
 db.user.update=async({data})=>{
  Object.assign(account,data);
  const {passwordHash,...user}=account;
  return user;
 };
 try{
  const unauthorizedChange=await request(app).patch("/api/v1/auth/profile").set("Authorization",authorization).send({
   name:"Profile Customer",email:"changed@example.test",phone:null,
  });
  assert.equal(unauthorizedChange.status,403);
  const details=await request(app).patch("/api/v1/auth/profile").set("Authorization",authorization).send({
   name:"Updated Customer",email:account.email,phone:"+201000000123",
  });
  assert.equal(details.status,200,JSON.stringify(details.body));
  assert.equal(details.body.user.name,"Updated Customer");
  assert.equal(details.body.user.phone,"+201000000123");
  assert.equal(Object.hasOwn(details.body.user,"passwordHash"),false);
  const wrongPassword=await request(app).patch("/api/v1/auth/profile").set("Authorization",authorization).send({
   name:"Updated Customer",email:"changed@example.test",phone:"+201000000123",currentPassword:"wrong-password",
  });
  assert.equal(wrongPassword.status,403);
  const changed=await request(app).patch("/api/v1/auth/profile").set("Authorization",authorization).send({
   name:"Updated Customer",email:"changed@example.test",phone:"+201000000123",currentPassword:"correct-password",
  });
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  assert.equal(changed.body.user.email,"changed@example.test");
 }finally{
  db.user.findUnique=original.findUnique;
  db.user.update=original.update;
 }
});
test("password changes verify credentials and replace refresh sessions",async()=>{
 const original={findUnique:db.user.findUnique,transaction:db.$transaction};
 const account={id:"password-customer",name:"Password Customer",email:"password@example.test",phone:null,role:"CUSTOMER",passwordHash:await bcrypt.hash("old-password",4)};
 const authorization=`Bearer ${sign(account)}`;
 let revokedAt=null,createdTokenHash=null;
 const tx={
  user:{update:async({data})=>{
   account.passwordHash=data.passwordHash;
   const {passwordHash,...user}=account;
   return user;
  }},
  refreshToken:{
   updateMany:async({data})=>{revokedAt=data.revokedAt;return{count:1}},
   create:async({data})=>{createdTokenHash=data.tokenHash;return data},
  },
 };
 db.user.findUnique=async()=>({id:account.id,passwordHash:account.passwordHash});
 db.$transaction=async callback=>callback(tx);
 try{
  const wrong=await request(app).patch("/api/v1/auth/password").set("Authorization",authorization).send({
   currentPassword:"wrong-password",newPassword:"new-password-123",
  });
  assert.equal(wrong.status,403);
  assert.equal(revokedAt,null);
  const changed=await request(app).patch("/api/v1/auth/password").set("Authorization",authorization).send({
   currentPassword:"old-password",newPassword:"new-password-123",
  });
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  assert.equal(await bcrypt.compare("new-password-123",account.passwordHash),true);
  assert.ok(revokedAt instanceof Date);
  assert.equal(createdTokenHash,hash(changed.body.refreshToken));
  assert.equal(Object.hasOwn(changed.body.user,"passwordHash"),false);
 }finally{
  db.user.findUnique=original.findUnique;
  db.$transaction=original.transaction;
 }
});
test("register validates password length",async()=>assert.equal((await request(app).post("/api/v1/auth/register").send({name:"A User",email:"a@example.com",password:"123"})).status,400));
test("logout endpoint returns success",async()=>assert.equal((await request(app).post("/api/v1/auth/logout").send({})).status,200));
test("refresh requires a stored token",async()=>assert.equal((await request(app).post("/api/v1/auth/refresh").send({})).status,400));
test("refresh rejects an invalid token before database access",async()=>assert.equal((await request(app).post("/api/v1/auth/refresh").send({refreshToken:"invalid"})).status,401));
test("malformed authorization headers are rejected",async()=>assert.equal((await request(app).get("/api/v1/orders/mine").set("Authorization","Bearer bad token")).status,401));
test("customers cannot create products",async()=>assert.equal((await request(app).post("/api/v1/products").set("Authorization",bearer("CUSTOMER")).send({})).status,403));
test("customers cannot create categories",async()=>assert.equal((await request(app).post("/api/v1/categories").set("Authorization",bearer("CUSTOMER")).send({})).status,403));
test("customers cannot create delivery areas or coupons",async()=>{
 assert.equal((await request(app).post("/api/v1/delivery-zones").set("Authorization",bearer("CUSTOMER")).send({})).status,403);
 assert.equal((await request(app).post("/api/v1/coupons").set("Authorization",bearer("CUSTOMER")).send({})).status,403);
});
test("staff cannot access the administrator dashboard",async()=>assert.equal((await request(app).get("/api/v1/dashboard/summary").set("Authorization",bearer("STAFF"))).status,403));
test("administrator product input rejects missing fields before database access",async()=>assert.equal((await request(app).post("/api/v1/products").set("Authorization",bearer("ADMIN")).send({})).status,400));
test("administrator product input rejects invalid inventory modes and negative stock",async()=>{
 const base={name:"Test item",price:10,categoryId:"8f12450c-b269-4a2c-b44a-968caa1a22d1"};
 const invalid=[{...base,inventoryMode:"UNLIMITED"},{...base,inventoryMode:"TRACK_STOCK",stock:-1}];
 for(const body of invalid)assert.equal((await request(app).post("/api/v1/products").set("Authorization",bearer("ADMIN")).send(body)).status,400);
});
test("administrator category input rejects malformed slugs",async()=>assert.equal((await request(app).post("/api/v1/categories").set("Authorization",bearer("ADMIN")).send({name:"Main Course",slug:"Main Course"})).status,400));
test("delivery area input rejects negative fees before database access",async()=>{
 const response=await request(app).post("/api/v1/delivery-zones").set("Authorization",bearer("ADMIN")).send({
  name:"Test area",threshold:500,feeBelowThreshold:-1,feeAtOrAboveThreshold:0,
 });
 assert.equal(response.status,400);
});
test("coupon input rejects excessive percentages and expired validity dates before database access",async()=>{
 const endpoint=()=>request(app).post("/api/v1/coupons").set("Authorization",bearer("ADMIN"));
 const base={code:"SAVE2026",discountType:"PERCENTAGE",expiresAt:new Date(Date.now()+86400000).toISOString(),maxUses:null};
 assert.equal((await endpoint().send({...base,discountValue:101})).status,400);
 assert.equal((await endpoint().send({...base,code:"OLD2026",discountValue:10,expiresAt:new Date(Date.now()-86400000).toISOString()})).status,400);
});
test("administrator product updates reject invalid IDs",async()=>assert.equal((await request(app).patch("/api/v1/products/not-a-uuid").set("Authorization",bearer("ADMIN")).send({available:false})).status,400));
test("public product details reject invalid IDs",async()=>assert.equal((await request(app).get("/api/v1/products/not-a-uuid")).status,400));
test("product listing validates pagination and category filters",async()=>{
 assert.equal((await request(app).get("/api/v1/products?page=abc")).status,400);
 assert.equal((await request(app).get("/api/v1/products?categoryId=not-a-uuid")).status,400);
 assert.equal((await request(app).get("/api/v1/products?sortBy=popular")).status,400);
});
test("most-ordered product listing uses aggregate order ranking and preserves its order",async()=>{
 const popular={id:"popular",name:"Popular dish",description:null,price:"40.00",imageUrl:null,available:true,stock:0,inventoryMode:"ALWAYS_AVAILABLE",category:null,createdAt:new Date()};
 const recent={...popular,id:"recent",name:"Recently added"};
 const original={query:db.$queryRaw,findMany:db.product.findMany,count:db.product.count,featureSettings:db.featureSetting.findMany,reviewSetting:db.featureSetting.findUnique,optionGroups:db.productOptionGroup.findMany};
 let queryCount=0;
 db.$queryRaw=async parts=>{
  queryCount++;
  const sql=parts.join("?");
  assert.match(sql,/SUM\(oi\."quantity"\)/);
  assert.match(sql,/'CANCELLED'/);
  assert.match(sql,/CASE WHEN popularity\."unitsOrdered" IS NULL THEN p\."createdAt" END ASC/);
  return[{id:popular.id},{id:recent.id}];
 };
 db.product.findMany=async()=>[recent,popular];
 db.product.count=async()=>2;
 db.featureSetting.findMany=async()=>[];
 db.featureSetting.findUnique=async()=>({enabled:false});
 db.productOptionGroup.findMany=async()=>[];
 try{
  const response=await request(app).get("/api/v1/products?sortBy=most_ordered");
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.deepEqual(response.body.items.map(item=>item.id),[popular.id,recent.id]);
  assert.equal(queryCount,1);
 }finally{
  db.$queryRaw=original.query;
  db.product.findMany=original.findMany;
  db.product.count=original.count;
  db.featureSetting.findMany=original.featureSettings;
  db.featureSetting.findUnique=original.reviewSetting;
  db.productOptionGroup.findMany=original.optionGroups;
 }
});
test("staff order listing validates status filters before database access",async()=>assert.equal((await request(app).get("/api/v1/orders?status=UNKNOWN").set("Authorization",bearer("STAFF"))).status,400));
test("checkout rejects an empty cart before database access",async()=>assert.equal((await request(app).post("/api/v1/orders").set("Authorization",bearer("CUSTOMER")).send({items:[],address:{street:"10 Test Street",city:"Cairo"},paymentMethod:"CASH"})).status,400));
test("order quote validates empty carts before database access",async()=>assert.equal((await request(app).post("/api/v1/orders/quote").send({items:[]})).status,400));
test("order items reject client-supplied prices and duplicate add-on or Extra selections before database access",async()=>{
 const productId="8f12450c-b269-4a2c-b44a-968caa1a22d1";
 const addonIds=["37d0f9f0-d8d1-4a80-81eb-2c2cb75cd7e4","3d07c66e-3c72-43f3-a38e-d636035bc182"];
 const quote=items=>request(app).post("/api/v1/orders/quote").send({
  items,deliveryZoneId:"36d20521-b6c1-4a37-9f7d-1a44e4505aa4",
 });
 assert.equal((await quote([{productId,quantity:1,price:0,addonIds:[]}])).status,400);
 assert.equal((await quote([{productId,quantity:1,addonIds:["not-a-uuid"]}])).status,400);
 assert.equal((await quote([{productId,quantity:1,addonIds:[addonIds[0],addonIds[0]]}])).status,400);
 const extraId="50b5df55-6b26-49ca-a9a3-4f4a8f4a7c7d";
 assert.equal((await quote([{productId,quantity:1,extraIds:[extraId],extraPrice:0}])).status,400);
 assert.equal((await quote([{productId,quantity:1,extraIds:["not-a-uuid"]}])).status,400);
 assert.equal((await quote([{productId,quantity:1,extraIds:[extraId,extraId]}])).status,400);
 const optionId="cff6f2e3-c55d-4952-92b4-9f1fb1238daf";
 assert.equal((await quote([{productId,quantity:1,optionIds:[optionId],optionPrice:0}])).status,400);
 assert.equal((await quote([{productId,quantity:1,optionIds:[optionId,optionId]}])).status,400);
 assert.equal((await quote([
  {productId,quantity:1,addonIds},
  {productId,quantity:1,addonIds:[...addonIds].reverse()},
 ])).status,400);
});
