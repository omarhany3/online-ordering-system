const {before, after, test} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  test("PostgreSQL checkout and cancellation", {skip:"Set TEST_DATABASE_URL for a dedicated local test database"}, () => {});
} else {
  const target = new URL(url);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) &&
    /^\/[a-z0-9_]+_test$/i.test(target.pathname), "Use a dedicated local database ending in _test");
  process.env.DATABASE_URL = url;
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.PAYMOB_SECRET_KEY = "sk_test_integration";
  process.env.PAYMOB_PUBLIC_KEY = "pk_test_integration";
  process.env.PAYMOB_INTEGRATION_ID = "123456";
  process.env.PAYMOB_HMAC_SECRET = "unit-test-hmac-secret";
  process.env.PAYMOB_NOTIFICATION_URL = "https://payments.example.test/api/v1/paymob/webhook";
  const request = require("supertest");
  const bcrypt = require("bcryptjs");
  const app = require("../src/app");
  const db = require("../src/db");
  const {sign, refresh, hash} = require("../src/auth");
  const {transactionHmac} = require("../src/paymob");
  const run = randomUUID();
  const products = [];
  const addons = [];
  const extras = [];
  const coupons = [];
  const extraZones = [];
  const contactMessages = [];
  const webhookTransactions = [];
  const users = [];
  const extraCategories = [];
  const optionGroups = [];
  let originalAddonSettings, originalExtraSettings, originalLoyaltySetting;
  let originalVariantSetting;
  let originalReviewSetting;
  let category, zone;
  let alice, bob, admin;
  const api = request(app);

  before(async () => {
    originalAddonSettings = await db.addonSettings.findUnique({where:{id:"global"}});
    originalExtraSettings = await db.extraSettings.findUnique({where:{id:"global"}});
    originalLoyaltySetting = await db.featureSetting.findUnique({where:{key:"loyalty_points"}});
    originalVariantSetting = await db.featureSetting.findUnique({where:{key:"product_variants"}});
    originalReviewSetting = await db.featureSetting.findUnique({where:{key:"customer_reviews"}});
    await db.addonSettings.deleteMany({where:{id:"global"}});
    await db.extraSettings.deleteMany({where:{id:"global"}});
    for (const role of ["CUSTOMER", "CUSTOMER", "ADMIN"]) {
      users.push(await db.user.create({data:{
        role, name:"Order test", email:`${randomUUID()}@example.test`, passwordHash:"unused",
      }}));
    }
    [alice, bob, admin] = users;
    category = await db.category.create({data:{name:run, slug:run}});
    zone = await db.deliveryZone.create({data:{
      name:`Test area ${run}`,threshold:500,feeBelowThreshold:25,feeAtOrAboveThreshold:0,
    }});
  });

  after(async () => {
    try {
      if (webhookTransactions.length) await db.paymobWebhookEvent.deleteMany({where:{transactionId:{in:webhookTransactions}}});
      if (contactMessages.length) await db.contactMessage.deleteMany({where:{id:{in:contactMessages}}});
      const userId = {in:users.map(user => user.id)};
      if (users.length) {
        await db.order.deleteMany({where:{userId}});
        await db.user.deleteMany({where:{id:userId}});
      }
      if (optionGroups.length) await db.productOptionGroup.deleteMany({where:{id:{in:optionGroups}}});
      if(originalLoyaltySetting){
        await db.featureSetting.update({where:{key:"loyalty_points"},data:{
          enabled:originalLoyaltySetting.enabled,config:originalLoyaltySetting.config,
        }});
      }else{
        await db.featureSetting.deleteMany({where:{key:"loyalty_points"}});
      }
      if(originalVariantSetting){
        await db.featureSetting.update({where:{key:"product_variants"},data:{
          enabled:originalVariantSetting.enabled,config:originalVariantSetting.config,
        }});
      }else{
        await db.featureSetting.deleteMany({where:{key:"product_variants"}});
      }
      if(originalReviewSetting){
        await db.featureSetting.upsert({
          where:{key:"customer_reviews"},
          create:originalReviewSetting,
          update:{
            enabled:originalReviewSetting.enabled,titleEn:originalReviewSetting.titleEn,
            titleAr:originalReviewSetting.titleAr,descriptionEn:originalReviewSetting.descriptionEn,
            descriptionAr:originalReviewSetting.descriptionAr,config:originalReviewSetting.config,
          },
        });
      }else{
        await db.featureSetting.deleteMany({where:{key:"customer_reviews"}});
      }
      if (addons.length) await db.addon.deleteMany({where:{id:{in:addons}}});
      if (extras.length) await db.extra.deleteMany({where:{id:{in:extras}}});
      if (coupons.length) await db.coupon.deleteMany({where:{id:{in:coupons}}});
      if (extraZones.length) await db.deliveryZone.deleteMany({where:{id:{in:extraZones}}});
      if (products.length) await db.product.deleteMany({where:{id:{in:products}}});
      if (extraCategories.length) await db.category.deleteMany({where:{id:{in:extraCategories}}});
      if (category) await db.category.delete({where:{id:category.id}});
      if (zone) await db.deliveryZone.delete({where:{id:zone.id}});
      if (originalAddonSettings) {
        await db.addonSettings.upsert({
          where:{id:"global"},
          create:originalAddonSettings,
          update:{enabled:originalAddonSettings.enabled},
        });
      } else {
        await db.addonSettings.deleteMany({where:{id:"global"}});
      }
      if (originalExtraSettings) {
        await db.extraSettings.upsert({
          where:{id:"global"},
          create:originalExtraSettings,
          update:{enabled:originalExtraSettings.enabled},
        });
      } else {
        await db.extraSettings.deleteMany({where:{id:"global"}});
      }
    } finally {
      await db.$disconnect();
    }
  });

  async function product(stock, id = randomUUID(), available = true, inventoryMode = "TRACK_STOCK", price = "100.15", name = "Test dish", categoryId = category.id) {
    const value = await db.product.create({data:{id, name, price, stock, available, inventoryMode, categoryId}});
    products.push(id);
    return value;
  }
  const stock = async ({id}) => (await db.product.findUniqueOrThrow({where:{id}})).stock;
  const line = (p, quantity = 1) => ({productId:p.id, quantity});
  const buy = (user, items, extra = {}) => api.post("/api/v1/orders")
    .set("Authorization", `Bearer ${sign(user)}`)
    .send({items, deliveryZoneId:zone.id, address:{street:"10 Test Street", city:zone.name}, paymentMethod:"CASH", phoneNumber:"+201000000000", ...extra});
  const createCardOrder = async (p,extra={}) => {
    const response=await buy(alice,[line(p)],{paymentMethod:"CARD",phoneNumber:"+201000000000",...extra});
    assert.equal(response.status,201,JSON.stringify(response.body));
    const order=response.body.order;
    const paymobOrderId=`paymob-${order.orderNumber}`;
    await db.payment.update({where:{orderId:order.id},data:{paymobOrderId}});
    return {...order,paymobOrderId};
  };
  const paymobEvent = (order, options={}) => ({
    amount_cents:Math.round(Number(order.total)*100),
    created_at:"2026-12-06T12:00:00.000000",
    currency:"EGP",
    error_occured:options.errorOccured??false,
    has_parent_transaction:false,
    id:options.transactionId||`transaction-${randomUUID()}`,
    integration_id:123456,
    is_3d_secure:true,
    is_auth:false,
    is_capture:false,
    is_refunded:options.isRefunded??false,
    is_standalone_payment:true,
    is_voided:false,
    order:{id:order.paymobOrderId,merchant_order_id:order.orderNumber},
    owner:123456,
    pending:options.pending??false,
    source_data:{pan:"2346",sub_type:"MasterCard",type:"card"},
    success:options.success??true,
  });
  const sendPaymobEvent = event => {
    webhookTransactions.push(String(event.id));
    return api.post("/api/v1/paymob/webhook")
      .query({hmac:transactionHmac(event,process.env.PAYMOB_HMAC_SECRET)})
      .send({obj:event});
  };
  const quote = (items, extra = {}) => api.post("/api/v1/orders/quote")
    .send({items,deliveryZoneId:zone.id,...extra});
  const change = (user, id, status = "CANCELLED") => api.patch(`/api/v1/orders/${id}/status`)
    .set("Authorization", `Bearer ${sign(user)}`).send({status});
  const createProduct = data => api.post("/api/v1/products")
    .set("Authorization", `Bearer ${sign(admin)}`).send(data);
  const createZone = data => api.post("/api/v1/delivery-zones")
    .set("Authorization", `Bearer ${sign(admin)}`).send(data);
  const editProduct = (id, data) => api.patch(`/api/v1/products/${id}`)
    .set("Authorization", `Bearer ${sign(admin)}`).send(data);
  const createAddon = data => api.post("/api/v1/addons")
    .set("Authorization", `Bearer ${sign(admin)}`).send(data);
  const editAddon = (id, data) => api.patch(`/api/v1/addons/${id}`)
    .set("Authorization", `Bearer ${sign(admin)}`).send(data);
  const deleteAddon = id => api.delete(`/api/v1/addons/${id}`)
    .set("Authorization", `Bearer ${sign(admin)}`);
  const setAddonFeatureEnabled = enabled => api.patch("/api/v1/addons/settings")
    .set("Authorization", `Bearer ${sign(admin)}`).send({enabled});
  const createExtra = data => api.post("/api/v1/extras")
    .set("Authorization",`Bearer ${sign(admin)}`)
    .send({
      nameEn:`Test Extra ${run}`,nameAr:`إضافة ${run}`,
      descriptionEn:null,descriptionAr:null,
      categoryNameEn:"Sauces",categoryNameAr:"صلصات",
      price:"7.50",imageUrl:null,scope:"ALL_PRODUCTS",
      active:true,available:true,inventoryMode:"ALWAYS_AVAILABLE",stock:0,displayOrder:0,
      productIds:[],categoryIds:[],...data,
    });
  const editExtra = (id,data) => api.patch(`/api/v1/extras/${id}`)
    .set("Authorization",`Bearer ${sign(admin)}`).send(data);
  const deleteExtra = id => api.delete(`/api/v1/extras/${id}`)
    .set("Authorization",`Bearer ${sign(admin)}`);
  const setExtrasFeatureEnabled = enabled => api.patch("/api/v1/extras/settings")
    .set("Authorization",`Bearer ${sign(admin)}`).send({enabled});
  const setFeatureEnabled = (key,enabled) => api.patch(`/api/v1/features/settings/${key}`)
    .set("Authorization",`Bearer ${sign(admin)}`).send({enabled});
  async function createCoupon({code=`TEST${randomUUID().replaceAll("-","").slice(0,12)}`,discountType="PERCENTAGE",discountValue=10,expiresAt=new Date(Date.now()+86400000),maxUses=null,active=true}={}) {
    const coupon=await db.coupon.create({data:{code:code.toUpperCase(),discountType,discountValue,expiresAt,maxUses,active}});
    coupons.push(coupon.id);
    return coupon;
  }
  async function place(p, quantity = 1) {
    const response = await buy(alice, [line(p, quantity)]);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.order;
  }

  test("customers can update personal details and must verify email changes",async()=>{
    const oldPassword="profile-old-password";
    const account=await db.user.create({data:{
      role:"CUSTOMER",name:"Profile Customer",email:`profile-${run}@example.test`,
      passwordHash:await bcrypt.hash(oldPassword,8),
    }});
    users.push(account);
    const authorization=`Bearer ${sign(account)}`;

    const details=await api.patch("/api/v1/auth/profile").set("Authorization",authorization).send({
      name:"Updated Customer",email:account.email,phone:"+201000000123",
    });
    assert.equal(details.status,200,JSON.stringify(details.body));
    assert.equal(details.body.user.name,"Updated Customer");
    assert.equal(details.body.user.phone,"+201000000123");
    assert.equal(Object.hasOwn(details.body.user,"passwordHash"),false);

    const rejected=await api.patch("/api/v1/auth/profile").set("Authorization",authorization).send({
      name:"Updated Customer",email:`changed-${run}@example.test`,phone:"+201000000123",currentPassword:"wrong-password",
    });
    assert.equal(rejected.status,403);

    const changed=await api.patch("/api/v1/auth/profile").set("Authorization",authorization).send({
      name:"Updated Customer",email:`changed-${run}@example.test`,phone:"+201000000123",currentPassword:oldPassword,
    });
    assert.equal(changed.status,200,JSON.stringify(changed.body));
    assert.equal(changed.body.user.email,`changed-${run}@example.test`);

    const duplicate=await api.patch("/api/v1/auth/profile").set("Authorization",authorization).send({
      name:"Updated Customer",email:bob.email,phone:"+201000000123",currentPassword:oldPassword,
    });
    assert.equal(duplicate.status,409);

    const current=await api.get("/api/v1/auth/me").set("Authorization",authorization);
    assert.equal(current.status,200,JSON.stringify(current.body));
    assert.equal(current.body.user.email,`changed-${run}@example.test`);
    assert.equal(current.body.user.phone,"+201000000123");
    assert.equal(Object.hasOwn(current.body.user,"passwordHash"),false);
  });

  test("password changes verify the current password and rotate refresh sessions",async()=>{
    const oldPassword="password-before-change";
    const account=await db.user.create({data:{
      role:"CUSTOMER",name:"Password Customer",email:`password-${run}@example.test`,
      passwordHash:await bcrypt.hash(oldPassword,8),
    }});
    users.push(account);
    const authorization=`Bearer ${sign(account)}`;
    const oldRefresh=refresh(account);
    const oldTokenRecord=await db.refreshToken.create({data:{
      tokenHash:hash(oldRefresh),userId:account.id,expiresAt:new Date(Date.now()+604800000),
    }});

    const rejected=await api.patch("/api/v1/auth/password").set("Authorization",authorization).send({
      currentPassword:"wrong-password",newPassword:"a-better-password",
    });
    assert.equal(rejected.status,403);
    assert.equal((await db.refreshToken.findUnique({where:{id:oldTokenRecord.id}})).revokedAt,null);

    const changed=await api.patch("/api/v1/auth/password").set("Authorization",authorization).send({
      currentPassword:oldPassword,newPassword:"a-better-password",
    });
    assert.equal(changed.status,200,JSON.stringify(changed.body));
    assert.ok(changed.body.accessToken);
    assert.ok(changed.body.refreshToken);
    assert.equal(Object.hasOwn(changed.body.user,"passwordHash"),false);
    const saved=await db.user.findUnique({where:{id:account.id}});
    assert.equal(await bcrypt.compare("a-better-password",saved.passwordHash),true);
    assert.ok((await db.refreshToken.findUnique({where:{id:oldTokenRecord.id}})).revokedAt);
    assert.ok(await db.refreshToken.findUnique({where:{tokenHash:hash(changed.body.refreshToken)}}));
    assert.equal((await api.post("/api/v1/auth/refresh").send({refreshToken:oldRefresh})).status,401);
  });

  test("admins can deliver confirmed orders directly and published reviews appear in product results", async()=>{
    const enabled=await setFeatureEnabled("customer_reviews",true);
    assert.equal(enabled.status,200,JSON.stringify(enabled.body));
    const p=await product(5,randomUUID(),true,"ALWAYS_AVAILABLE","100.15",`Review test ${run}`);
    const order=await place(p);
    const reviewInput={orderId:order.id,productId:p.id,rating:5,comment:"Fresh and delicious"};
    const early=await api.post("/api/v1/reviews").set("Authorization",`Bearer ${sign(alice)}`).send(reviewInput);
    assert.equal(early.status,409);
    assert.equal((await change(admin,order.id,"DELIVERED")).status,409);
    assert.equal((await change(admin,order.id,"CONFIRMED")).status,200);
    const delivered=await change(admin,order.id,"DELIVERED");
    assert.equal(delivered.status,200,JSON.stringify(delivered.body));
    assert.deepEqual(delivered.body.order.statusHistory.map(item=>item.status),["PENDING","CONFIRMED","DELIVERED"]);

    const submitted=await api.post("/api/v1/reviews")
      .set("Authorization",`Bearer ${sign(alice)}`).send(reviewInput);
    assert.equal(submitted.status,201,JSON.stringify(submitted.body));
    assert.equal(submitted.body.review.status,"PENDING");
    assert.equal((await api.get(`/api/v1/reviews/products/${p.id}`)).body.items.length,0);
    const published=await api.patch(`/api/v1/reviews/${submitted.body.review.id}`)
      .set("Authorization",`Bearer ${sign(admin)}`).send({status:"PUBLISHED"});
    assert.equal(published.status,200,JSON.stringify(published.body));

    const details=await api.get(`/api/v1/products/${p.id}`);
    assert.equal(details.body.product.reviewCount,1);
    assert.equal(details.body.product.averageRating,5);
    const listing=await api.get(`/api/v1/products?search=${encodeURIComponent(p.name)}&limit=50`);
    const listedProduct=listing.body.items.find(item=>item.id===p.id);
    assert.equal(listedProduct.reviewCount,1);
    assert.equal(listedProduct.averageRating,5);
  });

  test("add-ons are hidden and rejected until administrators enable the feature", async()=>{
    const manager=await api.get("/api/v1/addons/all").set("Authorization",`Bearer ${sign(admin)}`);
    assert.equal(manager.status,200,JSON.stringify(manager.body));
    assert.equal(manager.body.enabled,false);

    const p=await product(5);
    const created=await createAddon({name:`Feature toggle extra ${run}`,price:10,availableForAll:true,productIds:[]});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const addon=created.body.addon;
    addons.push(addon.id);
    const details=async()=>(await api.get(`/api/v1/products/${p.id}`)).body.product.addons;
    assert.deepEqual(await details(),[]);

    const blocked=await buy(alice,[{...line(p),addonIds:[addon.id]}],{phoneNumber:"+201000000000"});
    assert.equal(blocked.status,409);
    assert.equal(blocked.body.message,"Add-ons are currently unavailable.");

    try {
      const enabled=await setAddonFeatureEnabled(true);
      assert.equal(enabled.status,200,JSON.stringify(enabled.body));
      assert.equal(enabled.body.enabled,true);
      assert.ok((await details()).some(item=>item.id===addon.id));
      const priced=await quote([{...line(p),addonIds:[addon.id]}]);
      assert.equal(priced.status,200,JSON.stringify(priced.body));

      const disabled=await setAddonFeatureEnabled(false);
      assert.equal(disabled.status,200,JSON.stringify(disabled.body));
      assert.equal(disabled.body.enabled,false);
      assert.deepEqual(await details(),[]);
      const rejected=await quote([{...line(p),addonIds:[addon.id]}]);
      assert.equal(rejected.status,409);
      assert.equal(rejected.body.message,"Add-ons are currently unavailable.");
    } finally {
      await setAddonFeatureEnabled(true);
    }
  });

  test("option images persist through management and product details",async()=>{
    const p=await product(5);
    try{
      const enabled=await setFeatureEnabled("product_variants",true);
      assert.equal(enabled.status,200,JSON.stringify(enabled.body));
      const created=await api.post("/api/v1/options/groups")
        .set("Authorization",`Bearer ${sign(admin)}`)
        .send({
          kind:"VARIANT",nameEn:"Size",nameAr:"الحجم",selectionType:"SINGLE",
          scope:"SELECTED_PRODUCTS",required:true,minSelections:1,maxSelections:1,
          displayOrder:0,active:true,productIds:[p.id],categoryIds:[],
          options:[
            {nameEn:"Single",nameAr:"مفرد",imageUrl:"https://images.example.test/sizes/single.jpg",price:0,displayOrder:0},
            {nameEn:"Double",nameAr:"مزدوج",imageUrl:"https://images.example.test/sizes/double.jpg",price:50,displayOrder:1},
            {nameEn:"Triple",nameAr:"ثلاثي",imageUrl:"https://images.example.test/sizes/triple.jpg",price:100,displayOrder:2},
          ],
        });
      assert.equal(created.status,201,JSON.stringify(created.body));
      const group=created.body.group;
      optionGroups.push(group.id);
      const details=await api.get(`/api/v1/products/${p.id}`);
      const visibleGroup=details.body.product.optionGroups.find(item=>item.id===group.id);
      assert.deepEqual(visibleGroup.options.map(option=>option.imageUrl),[
        "https://images.example.test/sizes/single.jpg",
        "https://images.example.test/sizes/double.jpg",
        "https://images.example.test/sizes/triple.jpg",
      ]);

      const updated=await api.put(`/api/v1/options/groups/${group.id}`)
        .set("Authorization",`Bearer ${sign(admin)}`)
        .send({
          kind:"VARIANT",nameEn:"Size",nameAr:"الحجم",selectionType:"SINGLE",
          scope:"SELECTED_PRODUCTS",required:true,minSelections:1,maxSelections:1,
          displayOrder:0,active:true,productIds:[p.id],categoryIds:[],
          options:group.options.map(option=>({
            nameEn:option.nameEn,nameAr:option.nameAr,
            imageUrl:option.nameEn==="Double"?"https://images.example.test/sizes/double-updated.jpg":option.imageUrl,
            price:Number(option.price),isDefault:option.isDefault,active:option.active,displayOrder:option.displayOrder,
          })),
        });
      assert.equal(updated.status,200,JSON.stringify(updated.body));
      const updatedDetails=await api.get(`/api/v1/products/${p.id}`);
      const updatedGroup=updatedDetails.body.product.optionGroups.find(item=>item.id===group.id);
      assert.equal(updatedGroup.options.find(option=>option.nameEn==="Double").imageUrl,"https://images.example.test/sizes/double-updated.jpg");
    }finally{
      if(originalVariantSetting){
        await db.featureSetting.update({where:{key:"product_variants"},data:{
          enabled:originalVariantSetting.enabled,config:originalVariantSetting.config,
        }});
      }else{
        await db.featureSetting.deleteMany({where:{key:"product_variants"}});
      }
    }
  });

  test("contact submissions are stored with normalized email addresses", async () => {
    const email = `Contact-${randomUUID()}@Example.test`;
    const response = await api.post("/api/v1/contact").send({
      name:"Alex Morgan", email, subject:"Order question",
      message:"I have a question about a recent order.",
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.message, "Your message was submitted.");
    const stored = await db.contactMessage.findFirstOrThrow({where:{email:email.toLowerCase()}});
    contactMessages.push(stored.id);
    assert.equal(stored.name, "Alex Morgan");
    assert.equal(stored.subject, "Order question");
    assert.equal(stored.message, "I have a question about a recent order.");
  });

  test("public product listing sorts by price and non-cancelled order quantities", async () => {
    const listingCategory = await db.category.create({data:{name:`Listing ${run}`,slug:`listing-${run}`}});
    extraCategories.push(listingCategory.id);
    const cheapest = await product(100, randomUUID(), true, "TRACK_STOCK", "20.00", "Cheapest dish", listingCategory.id);
    const middle = await product(100, randomUUID(), true, "TRACK_STOCK", "30.00", "Middle dish", listingCategory.id);
    const popular = await product(100, randomUUID(), true, "TRACK_STOCK", "40.00", "Popular dish", listingCategory.id);
    assert.equal((await buy(alice, [line(popular, 4)], {phoneNumber:"+201000000000"})).status, 201);
    assert.equal((await buy(bob, [line(middle, 2)], {phoneNumber:"+201000000001"})).status, 201);
    const cancelled = await buy(alice, [line(cheapest, 8)], {phoneNumber:"+201000000000"});
    assert.equal(cancelled.status, 201, JSON.stringify(cancelled.body));
    await db.order.update({where:{id:cancelled.body.order.id},data:{status:"CANCELLED"}});

    const listing = sortBy => api.get("/api/v1/products").query({categoryId:listingCategory.id,limit:50,sortBy});
    const cheapestFirst = await listing("price_asc");
    assert.equal(cheapestFirst.status, 200);
    assert.deepEqual(cheapestFirst.body.items.slice(0, 3).map(item => item.id), [cheapest.id, middle.id, popular.id]);

    const mostExpensiveFirst = await listing("price_desc");
    assert.equal(mostExpensiveFirst.status, 200);
    assert.deepEqual(mostExpensiveFirst.body.items.slice(0, 3).map(item => item.id), [popular.id, middle.id, cheapest.id]);

    const newUnordered = await product(100, randomUUID(), true, "TRACK_STOCK", "25.00", "New dish", listingCategory.id);
    const mostOrdered = await listing("most_ordered");
    assert.equal(mostOrdered.status, 200);
    assert.deepEqual(mostOrdered.body.items.slice(0, 4).map(item => item.id), [popular.id, middle.id, cheapest.id, newUnordered.id]);
  });

  test("admins can permanently delete products without orders", async()=>{
    const p=await product(5);
    const response=await api.delete(`/api/v1/products/${p.id}`)
      .set("Authorization",`Bearer ${sign(admin)}`);
    assert.equal(response.status,204,JSON.stringify(response.body));
    assert.equal(await db.product.findUnique({where:{id:p.id}}),null);
  });

  test("products with order history are hidden instead of deleted", async()=>{
    const p=await product(5);
    const placed=await buy(alice,[line(p)]);
    assert.equal(placed.status,201,JSON.stringify(placed.body));
    const response=await api.delete(`/api/v1/products/${p.id}`)
      .set("Authorization",`Bearer ${sign(admin)}`);
    assert.equal(response.status,200,JSON.stringify(response.body));
    assert.equal(response.body.archived,true);
    const archived=await db.product.findUniqueOrThrow({where:{id:p.id}});
    assert.equal(archived.available,false);
    assert.equal(await db.orderItem.count({where:{productId:p.id}}),1);
    assert.ok(await db.order.findUnique({where:{id:placed.body.order.id}}));
  });

  test("administrators create global add-ons that also appear on products created later", async()=>{
    const response=await createAddon({
      name:`Global extra ${run}`,price:"25.00",availableForAll:true,productIds:[],
    });
    assert.equal(response.status,201,JSON.stringify(response.body));
    const addon=response.body.addon;
    addons.push(addon.id);
    const existing=await product(5);
    const future=await product(5);
    for(const item of [existing,future]){
      const details=await api.get(`/api/v1/products/${item.id}`);
      assert.equal(details.status,200,JSON.stringify(details.body));
      assert.ok(details.body.product.addons.some(candidate=>candidate.id===addon.id));
    }
  });

  test("product-specific add-ons only appear on assigned products and assignments can change", async()=>{
    const selected=await product(5),other=await product(5),unassigned=await product(5);
    const response=await createAddon({
      name:`Selected extra ${run}`,price:"12.50",availableForAll:false,productIds:[selected.id,other.id],
    });
    assert.equal(response.status,201,JSON.stringify(response.body));
    const addon=response.body.addon;
    addons.push(addon.id);
    assert.equal(addon.productAssignments.length,2);
    const details=async p=>(await api.get(`/api/v1/products/${p.id}`)).body.product.addons;
    assert.ok((await details(selected)).some(item=>item.id===addon.id));
    assert.ok((await details(other)).some(item=>item.id===addon.id));
    assert.ok(!(await details(unassigned)).some(item=>item.id===addon.id));

    const updated=await editAddon(addon.id,{availableForAll:false,productIds:[other.id]});
    assert.equal(updated.status,200,JSON.stringify(updated.body));
    assert.ok(!(await details(selected)).some(item=>item.id===addon.id));
    assert.ok((await details(other)).some(item=>item.id===addon.id));
    const rejected=await buy(alice,[{...line(selected),addonIds:[addon.id]}]);
    assert.equal(rejected.status,409);
    assert.equal(rejected.body.message,"A selected add-on is not available for this product.");
  });

  test("inactive add-ons are hidden and rejected during order pricing", async()=>{
    const p=await product(5);
    const created=await createAddon({name:`Inactive extra ${run}`,price:10,availableForAll:true,productIds:[]});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const addon=created.body.addon;
    addons.push(addon.id);
    assert.equal((await editAddon(addon.id,{active:false})).status,200);
    const details=await api.get(`/api/v1/products/${p.id}`);
    assert.ok(!details.body.product.addons.some(item=>item.id===addon.id));
    const response=await buy(alice,[{...line(p),addonIds:[addon.id]}]);
    assert.equal(response.status,409);
    assert.equal(response.body.message,"A selected add-on is no longer available.");
  });

  test("selected add-ons are validated from the database, snapshotted, and included in order totals", async()=>{
    const p=await product(5);
    const created=await createAddon({name:`Cheese ${run}`,price:"25.00",availableForAll:true,productIds:[]});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const addon=created.body.addon;
    addons.push(addon.id);
    const selected=[{...line(p),addonIds:[addon.id]}];
    const priced=await quote(selected);
    assert.equal(priced.status,200,JSON.stringify(priced.body));
    assert.equal(Number(priced.body.quote.subtotal),125.15);
    const response=await buy(alice,selected);
    assert.equal(response.status,201,JSON.stringify(response.body));
    const item=response.body.order.items[0];
    assert.equal(Number(item.unitPrice),100.15);
    assert.equal(Number(item.lineTotal),125.15);
    assert.equal(item.addons.length,1);
    assert.equal(item.addons[0].name,addon.name);
    assert.equal(Number(item.addons[0].price),25);
    assert.equal(Number(response.body.order.subtotal),125.15);
    assert.equal(Number(response.body.order.total),150.15);
  });

  test("different add-on selections remain separate cart lines and share product stock limits", async()=>{
    const first=await createAddon({name:`First extra ${run}`,price:25,availableForAll:true,productIds:[]});
    const second=await createAddon({name:`Second extra ${run}`,price:15,availableForAll:true,productIds:[]});
    assert.equal(first.status,201,JSON.stringify(first.body));
    assert.equal(second.status,201,JSON.stringify(second.body));
    addons.push(first.body.addon.id,second.body.addon.id);
    const p=await product(5);
    const items=[
      {productId:p.id,quantity:2,addonIds:[first.body.addon.id]},
      {productId:p.id,quantity:3,addonIds:[second.body.addon.id]},
    ];
    const placed=await buy(alice,items);
    assert.equal(placed.status,201,JSON.stringify(placed.body));
    assert.equal(placed.body.order.items.length,2);
    assert.notEqual(placed.body.order.items[0].addons[0].addonId,placed.body.order.items[1].addons[0].addonId);

    const limited=await product(5);
    const overLimit=await buy(bob,[
      {productId:limited.id,quantity:3,addonIds:[first.body.addon.id]},
      {productId:limited.id,quantity:3,addonIds:[second.body.addon.id]},
    ]);
    assert.equal(overLimit.status,409);
    assert.equal(await stock(limited),5);
  });

  test("historical add-on snapshots survive edits and deletion", async()=>{
    const p=await product(5);
    const created=await createAddon({name:`Original extra ${run}`,price:"18.00",availableForAll:true,productIds:[]});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const addon=created.body.addon;
    addons.push(addon.id);
    const placed=await buy(alice,[{...line(p),addonIds:[addon.id]}]);
    assert.equal(placed.status,201,JSON.stringify(placed.body));
    const orderItemId=placed.body.order.items[0].id;
    const changed=await editAddon(addon.id,{name:`Updated extra ${run}`,price:30});
    assert.equal(changed.status,200,JSON.stringify(changed.body));
    let snapshot=await db.orderItemAddon.findFirstOrThrow({where:{orderItemId}});
    assert.equal(snapshot.name,addon.name);
    assert.equal(Number(snapshot.price),18);
    assert.equal((await deleteAddon(addon.id)).status,200);
    snapshot=await db.orderItemAddon.findFirstOrThrow({where:{orderItemId}});
    assert.equal(snapshot.addonId,null);
    assert.equal(snapshot.name,addon.name);
    assert.equal(Number(snapshot.price),18);
  });

  test("Extras are gated separately, globally available, database-priced, and historically snapshotted",async()=>{
    const manager=await api.get("/api/v1/extras/all").set("Authorization",`Bearer ${sign(admin)}`);
    assert.equal(manager.status,200,JSON.stringify(manager.body));
    assert.equal(manager.body.enabled,false);

    const p=await product(5);
    const created=await createExtra({nameEn:`BBQ ${run}`,nameAr:`باربكيو ${run}`});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const extra=created.body.extra;
    extras.push(extra.id);
    const details=async productId=>(await api.get(`/api/v1/products/${productId}`)).body.product.extras;
    assert.ok(!(await details(p.id)).some(item=>item.id===extra.id));
    const blocked=await buy(alice,[{...line(p),extraIds:[extra.id]}]);
    assert.equal(blocked.status,409);
    assert.equal(blocked.body.message,"Extras are currently unavailable.");

    try {
      const enabled=await setExtrasFeatureEnabled(true);
      assert.equal(enabled.status,200,JSON.stringify(enabled.body));
      assert.equal(enabled.body.enabled,true);
      assert.ok((await details(p.id)).some(item=>item.id===extra.id));
      const future=await product(5);
      assert.ok((await details(future.id)).some(item=>item.id===extra.id));

      const selected=[{...line(p),extraIds:[extra.id]}];
      const quoteResponse=await quote(selected);
      assert.equal(quoteResponse.status,200,JSON.stringify(quoteResponse.body));
      assert.equal(Number(quoteResponse.body.quote.subtotal),107.65);
      const placed=await buy(alice,selected);
      assert.equal(placed.status,201,JSON.stringify(placed.body));
      const item=placed.body.order.items[0];
      assert.equal(Number(item.lineTotal),107.65);
      assert.equal(item.extraSnapshots.length,1);
      assert.equal(item.extraSnapshots[0].nameEn,extra.nameEn);
      assert.equal(Number(item.extraSnapshots[0].price),7.5);

      const edited=await editExtra(extra.id,{nameEn:`Changed ${run}`,price:"99.00"});
      assert.equal(edited.status,200,JSON.stringify(edited.body));
      let snapshot=await db.orderItemExtraSnapshot.findFirstOrThrow({where:{orderItemId:item.id}});
      assert.equal(snapshot.nameEn,extra.nameEn);
      assert.equal(Number(snapshot.price),7.5);
      const deleted=await deleteExtra(extra.id);
      assert.equal(deleted.status,200,JSON.stringify(deleted.body));
      assert.equal(deleted.body.archived,true);
      snapshot=await db.orderItemExtraSnapshot.findFirstOrThrow({where:{orderItemId:item.id}});
      assert.equal(snapshot.nameEn,extra.nameEn);
      assert.equal(Number(snapshot.price),7.5);

      const disabled=await setExtrasFeatureEnabled(false);
      assert.equal(disabled.status,200,JSON.stringify(disabled.body));
      assert.equal((await quote(selected)).body.message,"Extras are currently unavailable.");
    } finally {
      await setExtrasFeatureEnabled(false);
    }
  });

  test("product and category Extra assignments are enforced for display and checkout",async()=>{
    const enabled=await setExtrasFeatureEnabled(true);
    assert.equal(enabled.status,200,JSON.stringify(enabled.body));
    try {
      const selected=await product(5);
      const unassigned=await product(5);
      const otherCategory=await db.category.create({data:{name:`Other ${run}`,slug:`other-${run}`}});
      extraCategories.push(otherCategory.id);
      const categoryProduct=await product(5,randomUUID(),true,"TRACK_STOCK","100.15","Category dish",otherCategory.id);
      const productExtra=await createExtra({
        nameEn:`Product only ${run}`,scope:"SELECTED_PRODUCTS",productIds:[selected.id],
      });
      const categoryExtra=await createExtra({
        nameEn:`Category only ${run}`,scope:"SELECTED_CATEGORIES",productIds:[],categoryIds:[otherCategory.id],
      });
      assert.equal(productExtra.status,201,JSON.stringify(productExtra.body));
      assert.equal(categoryExtra.status,201,JSON.stringify(categoryExtra.body));
      extras.push(productExtra.body.extra.id,categoryExtra.body.extra.id);

      const details=async productId=>(await api.get(`/api/v1/products/${productId}`)).body.product.extras;
      assert.ok((await details(selected.id)).some(item=>item.id===productExtra.body.extra.id));
      assert.ok(!(await details(unassigned.id)).some(item=>item.id===productExtra.body.extra.id));
      assert.ok((await details(categoryProduct.id)).some(item=>item.id===categoryExtra.body.extra.id));
      const rejected=await buy(alice,[{...line(unassigned),extraIds:[productExtra.body.extra.id]}]);
      assert.equal(rejected.status,409);
      assert.equal(rejected.body.message,"A selected Extra is not available for this product.");
    } finally {
      await setExtrasFeatureEnabled(false);
    }
  });

  test("tracked Extra stock is reserved for pending orders, deducted on confirmation, and restored on cancellation",async()=>{
    const enabled=await setExtrasFeatureEnabled(true);
    assert.equal(enabled.status,200,JSON.stringify(enabled.body));
    try {
      const p=await product(5);
      const created=await createExtra({nameEn:`Limited sauce ${run}`,inventoryMode:"TRACK_STOCK",stock:2});
      assert.equal(created.status,201,JSON.stringify(created.body));
      const extra=created.body.extra;
      extras.push(extra.id);
      const placed=await buy(alice,[{...line(p,2),extraIds:[extra.id]}]);
      assert.equal(placed.status,201,JSON.stringify(placed.body));
      assert.equal((await db.extra.findUniqueOrThrow({where:{id:extra.id}})).stock,2);
      const unavailable=await quote([{...line(p),extraIds:[extra.id]}]);
      assert.equal(unavailable.status,409);
      assert.equal(unavailable.body.message,"An Extra has insufficient stock. Review your basket and try again.");

      const confirmed=await change(admin,placed.body.order.id,"CONFIRMED");
      assert.equal(confirmed.status,200,JSON.stringify(confirmed.body));
      assert.equal((await db.extra.findUniqueOrThrow({where:{id:extra.id}})).stock,0);
      const cancelled=await change(admin,placed.body.order.id,"CANCELLED");
      assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
      assert.equal((await db.extra.findUniqueOrThrow({where:{id:extra.id}})).stock,2);
    } finally {
      await setExtrasFeatureEnabled(false);
    }
  });

  test("tracked Add-on stock is reserved, deducted on confirmation, and restored on cancellation",async()=>{
    await setAddonFeatureEnabled(true);
    try{
      const p=await product(5);
      const created=await createAddon({
        name:`Limited cheese ${run}`,price:10,availableForAll:true,productIds:[],
        inventoryMode:"TRACK_STOCK",stock:2,
      });
      assert.equal(created.status,201,JSON.stringify(created.body));
      const addon=created.body.addon;
      addons.push(addon.id);

      const placed=await buy(alice,[{...line(p,2),addonIds:[addon.id]}]);
      assert.equal(placed.status,201,JSON.stringify(placed.body));
      let snapshot=await db.orderItemAddon.findFirstOrThrow({
        where:{orderItemId:placed.body.order.items[0].id},
      });
      assert.equal(snapshot.quantity,2);
      assert.equal(snapshot.stockDeducted,false);
      assert.equal((await db.addon.findUniqueOrThrow({where:{id:addon.id}})).stock,2);
      const details=await api.get(`/api/v1/products/${p.id}`);
      assert.ok(!details.body.product.addons.some(item=>item.id===addon.id));
      const unavailable=await quote([{...line(p),addonIds:[addon.id]}]);
      assert.equal(unavailable.status,409);
      assert.equal(unavailable.body.message,"An add-on has insufficient stock. Review your basket and try again.");
      assert.equal((await editAddon(addon.id,{stock:1})).status,409);

      const confirmed=await change(admin,placed.body.order.id,"CONFIRMED");
      assert.equal(confirmed.status,200,JSON.stringify(confirmed.body));
      assert.equal((await db.addon.findUniqueOrThrow({where:{id:addon.id}})).stock,0);
      snapshot=await db.orderItemAddon.findFirstOrThrow({where:{id:snapshot.id}});
      assert.equal(snapshot.stockDeducted,true);

      const cancelled=await change(admin,placed.body.order.id,"CANCELLED");
      assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
      assert.equal((await db.addon.findUniqueOrThrow({where:{id:addon.id}})).stock,2);
      snapshot=await db.orderItemAddon.findFirstOrThrow({where:{id:snapshot.id}});
      assert.equal(snapshot.stockDeducted,false);
    }finally{
      await setAddonFeatureEnabled(false);
    }
  });

  test("products without add-ons keep their original price and order behavior", async()=>{
    const p=await product(2);
    const response=await buy(alice,[line(p)]);
    assert.equal(response.status,201,JSON.stringify(response.body));
    assert.deepEqual(response.body.order.items[0].addons,[]);
    assert.equal(Number(response.body.order.subtotal),100.15);
  });

  test("checkout persists the order and reserves stock without deducting it before confirmation", async () => {
    const p = await product(5);
    const order = await place(p, 2);
    const saved = await db.order.findUniqueOrThrow({where:{id:order.id}, include:{items:true, payment:true}});
    assert.equal(saved.userId, alice.id);
    assert.equal(saved.items.length, 1);
    assert.equal(saved.items[0].productId, p.id);
    assert.equal(saved.items[0].quantity, 2);
    assert.equal(saved.items[0].stockDeducted, false);
    assert.equal(saved.items[0].lineTotal.toFixed(2), "200.30");
    assert.equal(saved.payment.amount.toFixed(2), "225.30");
    assert.equal(await stock(p), 5);
    assert.equal((await change(admin, order.id, "CONFIRMED")).status, 200);
    assert.equal(await stock(p), 3);
    assert.equal((await db.orderItem.findFirstOrThrow({where:{orderId:order.id}})).stockDeducted, true);
  });

  test("later stock conflict rolls back earlier reservations and leaves no order or address", async () => {
    const ids = [randomUUID(), randomUUID()].sort((a,b) => a.localeCompare(b));
    const first = await product(5, ids[0]), second = await product(0, ids[1]);
    const where = {userId:alice.id};
    const orders = await db.order.count({where}), addresses = await db.address.count({where});
    assert.equal((await buy(alice, [line(second), line(first, 2)])).status, 409);
    assert.equal(await stock(first), 5);
    assert.equal(await stock(second), 0);
    assert.equal(await db.order.count({where}), orders);
    assert.equal(await db.address.count({where}), addresses);
  });

  test("checkout rejects malformed IDs, missing products and unavailable products", async () => {
    assert.equal((await buy(alice, [line({id:"invalid"})])).status, 400);
    assert.equal((await buy(alice, [line({id:randomUUID()})])).status, 404);
    const p = await product(5, randomUUID(), false);
    assert.equal((await buy(alice, [line(p)])).status, 409);
    assert.equal(await stock(p), 5);
    const unlimited = await product(0, randomUUID(), false, "ALWAYS_AVAILABLE");
    assert.equal((await buy(alice, [line(unlimited)])).status, 409);
  });

  test("tracked stock rejects zero stock and quantities exceeding the available quantity", async () => {
    const empty = await product(0);
    assert.equal((await buy(alice, [line(empty)])).status, 409);
    const p = await product(5);
    assert.equal((await buy(alice, [line(p, 4)])).status, 201);
    assert.equal((await buy(bob, [line(p, 2)])).status, 409);
    assert.equal(await stock(p), 5);
  });

  test("always-available products can be ordered and confirmed without stock deduction", async () => {
    const p = await product(0, randomUUID(), true, "ALWAYS_AVAILABLE");
    const {id} = await place(p, 3);
    assert.equal((await change(admin, id, "CONFIRMED")).status, 200);
    assert.equal(await stock(p), 0);
    assert.equal((await db.orderItem.findFirstOrThrow({where:{orderId:id}})).stockDeducted, false);
  });

  test("manual unavailability blocks confirmation of a pending order", async () => {
    const p = await product(2), {id} = await place(p);
    await db.product.update({where:{id:p.id}, data:{available:false}});
    assert.equal((await change(admin, id, "CONFIRMED")).status, 409);
    assert.equal((await db.order.findUniqueOrThrow({where:{id}})).status, "PENDING");
    assert.equal(await stock(p), 2);
  });

  test("product inventory modes are validated and stock cannot undercut pending orders", async () => {
    const trackedResponse = await createProduct({
      name:"Tracked test product", price:12, categoryId:category.id,
      inventoryMode:"TRACK_STOCK", stock:4,
    });
    assert.equal(trackedResponse.status, 201);
    const tracked = trackedResponse.body.product;
    products.push(tracked.id);
    assert.equal(tracked.inventoryMode, "TRACK_STOCK");
    assert.equal(tracked.stock, 4);

    const unlimitedResponse = await createProduct({
      name:"Unlimited test product", price:12, categoryId:category.id,
      inventoryMode:"ALWAYS_AVAILABLE",
    });
    assert.equal(unlimitedResponse.status, 201);
    const unlimited = unlimitedResponse.body.product;
    products.push(unlimited.id);
    assert.equal(unlimited.inventoryMode, "ALWAYS_AVAILABLE");
    assert.equal(unlimited.stock, 0);

    const {id} = await place(tracked, 2);
    assert.equal((await editProduct(tracked.id, {stock:1})).status, 409);
    assert.equal((await editProduct(tracked.id, {stock:2})).status, 200);
    assert.equal((await change(admin, id)).status, 200);
    assert.equal(await stock(tracked), 2);
  });

  test("checkout rejects empty carts, invalid quantities and duplicate lines", async () => {
    const p = await product(5);
    for (const items of [[], [line(p, 0)], [line(p, -1)], [line(p, 1.5)], [line(p, 31)], [line(p), line(p)]]) {
      assert.equal((await buy(alice, items)).status, 400);
    }
    assert.equal(await stock(p), 5);
  });

  test("checkout ignores client prices and computes free delivery from the stored price", async () => {
    const p = await product(5);
    const rejected = await buy(alice, [{...line(p, 5), unitPrice:0, lineTotal:0}], {total:0, deliveryFee:99});
    assert.equal(rejected.status, 400);
    const response = await buy(alice, [line(p, 5)]);
    assert.equal(response.status, 201);
    assert.equal(Number(response.body.order.deliveryFee), 0);
    assert.equal(Number(response.body.order.total), 500.75);
  });

  test("delivery fees use the selected area's threshold before coupon discounts", async () => {
    const response=await createZone({
      name:`Tiered area ${run}`,threshold:200,feeBelowThreshold:30,feeAtOrAboveThreshold:10,
    });
    assert.equal(response.status,201,JSON.stringify(response.body));
    const area=response.body.zone;
    extraZones.push(area.id);
    const p=await product(10);
    const coupon=await createCoupon({discountType:"FIXED_AMOUNT",discountValue:50});
    const below=await quote([line(p)],{deliveryZoneId:area.id,couponCode:coupon.code});
    assert.equal(below.status,200,JSON.stringify(below.body));
    assert.equal(Number(below.body.quote.deliveryFee),30);
    assert.equal(Number(below.body.quote.discountAmount),50);
    assert.equal(Number(below.body.quote.total),80.15);
    const above=await quote([line(p,2)],{deliveryZoneId:area.id,couponCode:coupon.code});
    assert.equal(above.status,200,JSON.stringify(above.body));
    assert.equal(Number(above.body.quote.deliveryFee),10);
    assert.equal(Number(above.body.quote.total),160.3);
  });

  test("percentage coupons are rounded to cents and consume one use per order", async () => {
    const p=await product(5);
    const coupon=await createCoupon({code:`PCT${run.replaceAll("-","").slice(0,8)}`,discountValue:15,maxUses:2});
    const response=await buy(alice,[line(p,2)],{couponCode:coupon.code.toLowerCase()});
    assert.equal(response.status,201,JSON.stringify(response.body));
    assert.equal(Number(response.body.order.subtotal),200.3);
    assert.equal(Number(response.body.order.discountAmount),30.05);
    assert.equal(Number(response.body.order.deliveryFee),25);
    assert.equal(Number(response.body.order.total),195.25);
    assert.equal(response.body.order.couponCode,coupon.code);
    assert.equal(Number(response.body.order.payment.amount),195.25);
    assert.equal((await db.coupon.findUniqueOrThrow({where:{id:coupon.id}})).usedCount,1);
  });

  test("fixed coupon discounts cannot reduce delivery fees or make the item subtotal negative", async () => {
    const p=await product(5);
    const coupon=await createCoupon({discountType:"FIXED_AMOUNT",discountValue:500});
    const response=await quote([line(p)],{couponCode:coupon.code});
    assert.equal(response.status,200,JSON.stringify(response.body));
    assert.equal(Number(response.body.quote.discountAmount),100.15);
    assert.equal(Number(response.body.quote.deliveryFee),25);
    assert.equal(Number(response.body.quote.total),25);
  });

  test("expired coupons are rejected before creating orders", async () => {
    const p=await product(5);
    const coupon=await createCoupon({expiresAt:new Date(Date.now()-1000)});
    const ordersBefore=await db.order.count({where:{userId:alice.id}});
    assert.equal((await buy(alice,[line(p)],{couponCode:coupon.code})).status,409);
    assert.equal(await db.order.count({where:{userId:alice.id}}),ordersBefore);
  });

  test("incorrect coupon codes return a coupon-specific error", async () => {
    const p=await product(5);
    for (const code of ["X","س","NOT-A-REAL-COUPON"]) {
      const response=await quote([line(p)],{couponCode:code});
      assert.equal(response.status,409,JSON.stringify(response.body));
      assert.equal(response.body.message,"Invalid coupon code.");
    }
  });

  test("coupon usage limits serialize concurrent checkouts and cancellation releases a use once", async () => {
    const p=await product(2),q=await product(2);
    const coupon=await createCoupon({code:`LIMIT${run.replaceAll("-","").slice(0,8)}`,discountType:"FIXED_AMOUNT",discountValue:10,maxUses:1});
    const attempts=[{user:alice,product:p},{user:bob,product:q}];
    const responses=await Promise.all(attempts.map(({user,product})=>buy(user,[line(product)],{couponCode:coupon.code})));
    assert.deepEqual(responses.map(item=>item.status).sort(),[201,409]);
    const winnerIndex=responses.findIndex(item=>item.status===201);
    const placed=responses[winnerIndex].body.order;
    assert.equal((await db.coupon.findUniqueOrThrow({where:{id:coupon.id}})).usedCount,1);
    assert.equal((await change(attempts[winnerIndex].user,placed.id)).status,200);
    assert.equal((await change(attempts[winnerIndex].user,placed.id)).status,200);
    assert.equal((await db.coupon.findUniqueOrThrow({where:{id:coupon.id}})).usedCount,0);
    const losing=attempts[1-winnerIndex];
    const retry=await buy(losing.user,[line(losing.product)],{couponCode:coupon.code});
    assert.equal(retry.status,201,JSON.stringify(retry.body));
    assert.equal((await db.coupon.findUniqueOrThrow({where:{id:coupon.id}})).usedCount,1);
  });

  test("owner cancellation restores every line and repeated requests are no-ops", async () => {
    const p = await product(3), q = await product(4);
    const created = await buy(alice, [line(p, 2), line(q, 3)]);
    assert.equal(created.status, 201);
    const {id} = created.body.order;
    for (const actor of [alice, admin]) {
      const response = await change(actor, id);
      assert.equal(response.status, 200);
      assert.equal(response.body.order.status, "CANCELLED");
      assert.equal(await stock(p), 3);
      assert.equal(await stock(q), 4);
    }
    assert.equal((await db.order.findUniqueOrThrow({where:{id}})).status, "CANCELLED");
  });

  test("customers cannot cancel another customer's order or advance their own order", async () => {
    const p = await product(2), {id} = await place(p);
    assert.equal((await change(bob, id)).status, 403);
    assert.equal((await change(alice, id, "CONFIRMED")).status, 403);
    assert.equal((await change(admin,id,"CONFIRMED")).status,200);
    const afterConfirmation=await change(alice,id);
    assert.equal(afterConfirmation.status,409);
    assert.equal(afterConfirmation.body.message,"Orders can only be cancelled before the restaurant confirms them.");
    assert.equal((await db.order.findUniqueOrThrow({where:{id}})).status,"CONFIRMED");
    assert.equal(await stock(p),1);
  });

  test("only pending and confirmed orders are cancellable", async () => {
    const p = await product(2), {id} = await place(p);
    for (const status of ["CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"]) {
      assert.equal((await change(admin, id, status)).status, 200);
      if (status !== "CONFIRMED") assert.equal((await change(admin, id)).status, 409);
    }
    assert.equal(await stock(p), 1);
  });

  test("an administrator can cancel a confirmed order", async () => {
    const p = await product(2), {id} = await place(p);
    assert.equal((await change(admin, id, "CONFIRMED")).status, 200);
    const result = await change(admin, id);
    assert.equal(result.status, 200);
    assert.equal(result.body.order.status, "CANCELLED");
    assert.equal(await stock(p), 2);
  });

  test("two customers competing for the last unit cannot both succeed", async () => {
    const p = await product(1);
    const responses = await Promise.all([buy(alice, [line(p)]), buy(bob, [line(p)])]);
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    assert.equal(await stock(p), 1);
    assert.equal(await db.orderItem.count({where:{productId:p.id}}), 1);
  });

  test("simultaneous confirmations deduct each reserved quantity once", async () => {
    const p = await product(2);
    const first = await place(p), second = await place(p);
    const responses = await Promise.all([
      change(admin, first.id, "CONFIRMED"),
      change(admin, second.id, "CONFIRMED"),
    ]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    assert.equal(await stock(p), 0);
    assert.equal(await db.orderItem.count({where:{productId:p.id, stockDeducted:true}}), 2);
  });

  test("verified Paymob success and duplicate callbacks confirm and deduct stock once", async()=>{
    const p=await product(4);
    const order=await createCardOrder(p);
    const event=paymobEvent(order);
    const responses=await Promise.all([sendPaymobEvent(event),sendPaymobEvent(event)]);
    assert.ok(responses.every(response=>response.status===200),JSON.stringify(responses.map(response=>response.body)));
    assert.equal((await db.order.findUniqueOrThrow({where:{id:order.id}})).status,"CONFIRMED");
    assert.equal((await db.payment.findUniqueOrThrow({where:{orderId:order.id}})).status,"PAID");
    assert.equal(await stock(p),3);
    assert.equal((await db.orderItem.findFirstOrThrow({where:{orderId:order.id}})).stockDeducted,true);
  });

  test("Paymob pending callbacks can advance to success without duplicate fulfillment", async()=>{
    const p=await product(4);
    const order=await createCardOrder(p);
    const event=paymobEvent(order,{transactionId:`pending-${randomUUID()}`,pending:true});
    const pending=await sendPaymobEvent(event);
    assert.equal(pending.status,200);
    assert.equal(pending.body.status,"pending");
    assert.equal(await stock(p),4);
    const success=await sendPaymobEvent({...event,pending:false,success:true});
    assert.equal(success.status,200);
    assert.equal(success.body.status,"paid");
    assert.equal(await stock(p),3);
  });

  test("verified Paymob failure cancels the order without deducting stock", async()=>{
    const p=await product(4);
    const order=await createCardOrder(p);
    const event=paymobEvent(order,{success:false,errorOccured:true});
    const response=await sendPaymobEvent(event);
    assert.equal(response.status,200);
    assert.equal(response.body.status,"failed");
    assert.equal((await db.order.findUniqueOrThrow({where:{id:order.id}})).status,"CANCELLED");
    assert.equal((await db.payment.findUniqueOrThrow({where:{orderId:order.id}})).status,"FAILED");
    assert.equal(await stock(p),4);
  });

  test("cancelling a pending reservation does not restore stock that was never deducted", async () => {
    const p = await product(2), {id} = await place(p);
    assert.equal(await stock(p), 2);
    assert.equal((await change(alice, id)).status, 200);
    assert.equal(await stock(p), 2);
  });

  test("concurrent cancellation restores stock once and creates one update notification", async () => {
    const p = await product(2), {id, orderNumber} = await place(p, 2);
    assert.equal((await change(admin, id, "CONFIRMED")).status, 200);
    assert.equal(await stock(p), 0);
    const responses = await Promise.all([change(admin, id), change(admin, id)]);
    assert.deepEqual(responses.map(r => r.status), [200, 200]);
    assert.equal(await stock(p), 2);
    assert.equal(await db.notification.count({where:{userId:alice.id, message:`Order ${orderNumber} is now cancelled`}}), 1);
  });

  test("concurrent refresh requests rotate a token once and reject its reuse", async () => {
    const oldToken = refresh(alice);
    await db.refreshToken.create({data:{
      tokenHash:hash(oldToken), userId:alice.id, expiresAt:new Date(Date.now()+604800000),
    }});
    const sendRefresh = () => api.post("/api/v1/auth/refresh").send({refreshToken:oldToken});
    const responses = await Promise.all([sendRefresh(), sendRefresh()]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 401]);
    const success = responses.find(response => response.status === 200);
    assert.equal(success.body.user.id, alice.id);
    const oldRecord = await db.refreshToken.findUniqueOrThrow({where:{tokenHash:hash(oldToken)}});
    assert.ok(oldRecord.revokedAt);
    const newRecord = await db.refreshToken.findUniqueOrThrow({where:{tokenHash:hash(success.body.refreshToken)}});
    assert.equal(newRecord.userId, alice.id);
    assert.equal(newRecord.revokedAt, null);
    assert.equal((await sendRefresh()).status, 401);
  });

  test("a delivered Paymob refund reverses redeemed and earned points exactly once", async()=>{
    const updated=await api.patch("/api/v1/features/settings/loyalty_points")
      .set("Authorization",`Bearer ${sign(admin)}`)
      .send({enabled:true,config:{
        spendAmount:10,pointsPerSpend:1,minimumOrderAmount:0,minimumRedeemPoints:100,
        valuePerPoint:0.1,maximumRedeemPointsPerOrder:1000,combineWithCoupons:false,
        eligibleStatuses:["DELIVERED"],
      }});
    assert.equal(updated.status,200,JSON.stringify(updated.body));
    await db.loyaltyTransaction.create({data:{
      userId:alice.id,kind:"ADJUSTMENT",points:100,reason:"Refund integration test seed",
    }});

    const p=await product(4,randomUUID(),true,"TRACK_STOCK","100.15");
    const order=await createCardOrder(p,{loyaltyPoints:100});
    const paidEvent=paymobEvent(order);
    const paid=await sendPaymobEvent(paidEvent);
    assert.equal(paid.status,200);
    assert.equal(paid.body.status,"paid");
    for(const status of ["PREPARING","READY","DELIVERED"]){
      assert.equal((await change(admin,order.id,status)).status,200);
    }
    assert.equal((await db.payment.findUniqueOrThrow({where:{orderId:order.id}})).status,"PAID");
    assert.equal((await api.get("/api/v1/loyalty/balance").set("Authorization",`Bearer ${sign(alice)}`)).body.points,10);

    const refundEvent=paymobEvent(order,{transactionId:paidEvent.id,isRefunded:true});
    const refunded=await sendPaymobEvent(refundEvent);
    assert.equal(refunded.status,200,JSON.stringify(refunded.body));
    assert.equal(refunded.body.status,"refunded");
    assert.equal((await db.payment.findUniqueOrThrow({where:{orderId:order.id}})).status,"REFUNDED");
    assert.equal((await db.order.findUniqueOrThrow({where:{id:order.id}})).status,"DELIVERED");
    assert.equal((await api.get("/api/v1/loyalty/balance").set("Authorization",`Bearer ${sign(alice)}`)).body.points,100);

    const duplicate=await sendPaymobEvent(refundEvent);
    const secondRefundEvent=await sendPaymobEvent({...refundEvent,id:`refund-${randomUUID()}`});
    assert.equal(duplicate.body.status,"duplicate");
    assert.equal(secondRefundEvent.body.status,"duplicate");
    assert.equal(await db.loyaltyTransaction.count({where:{orderId:order.id}}),4);
    assert.equal(await db.paymobWebhookEvent.count({where:{transactionId:paidEvent.id,state:"REFUNDED"}}),1);
  });
}
