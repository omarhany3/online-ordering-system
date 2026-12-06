const {test}=require("node:test");
const assert=require("node:assert/strict");
const {Prisma}=require("@prisma/client");
const db=require("../src/db");
const {quote,checkout}=require("../src/order-service");

const productId="3b1f3297-f2d5-4c62-9aa4-b781c064ed42";
const zoneId="d0c125c3-85b5-48ac-bbad-dce5e88f98de";
const addonAId="4d439f50-3a4c-4c3b-9bb4-2b9ec173dca1";
const addonBId="ea19f1b6-e8a9-4496-a8f2-27d7bb1f4bd1";
const product={id:productId,available:true,stock:5,inventoryMode:"TRACK_STOCK",price:new Prisma.Decimal("100.15")};
const addons=[
 {id:addonAId,name:"Extra Cheese",price:new Prisma.Decimal("25.00"),availableForAll:true,active:true,inventoryMode:"ALWAYS_AVAILABLE",stock:0},
 {id:addonBId,name:"BBQ Sauce",price:new Prisma.Decimal("15.00"),availableForAll:true,active:true,inventoryMode:"ALWAYS_AVAILABLE",stock:0},
];
const zone={
 id:zoneId,name:"Test area",active:true,threshold:new Prisma.Decimal("500.00"),
 feeBelowThreshold:new Prisma.Decimal("25.00"),feeAtOrAboveThreshold:new Prisma.Decimal("0.00"),
};

function mockTransaction(t,{selectedAddons=addons,stock=product.stock,addonFeatureEnabled=true,selectedOptionGroups=[],enabledFeatures={},reservedAddonQuantities={}}={}){
 const currentProduct={...product,stock};
 const captured={};
 const tx={
  product:{findMany:async()=>[currentProduct]},
  addon:{findMany:async({where})=>selectedAddons.filter(addon=>where.id.in.includes(addon.id))},
  addonSettings:{findUnique:async()=>({enabled:addonFeatureEnabled})},
  orderItemAddon:{groupBy:async()=>Object.entries(reservedAddonQuantities).map(([addonId,quantity])=>({addonId,_sum:{quantity}}))},
  productAddon:{findMany:async()=>[]},
  featureSetting:{findUnique:async({where})=>enabledFeatures[where.key]||null},
  productOptionGroup:{findMany:async()=>selectedOptionGroups},
  orderItem:{
   groupBy:async()=>[],
   aggregate:async()=>({_sum:{quantity:0}}),
  },
  deliveryZone:{findFirst:async()=>zone},
  user:{
   findUnique:async()=>({role:"CUSTOMER"}),
   update:async()=>({}),
  },
  address:{create:async()=>({id:"address-id"})},
  order:{
   create:async({data})=>{
    captured.orderData=data;
    return {id:"order-id",orderNumber:data.orderNumber};
   },
  },
  orderStatusHistory:{create:async()=>({})},
  notification:{create:async()=>({})},
  $queryRaw:async()=>[currentProduct],
 };
 const originalTransaction=db.$transaction;
 db.$transaction=async callback=>callback(tx);
 t.after(()=>{db.$transaction=originalTransaction});
 return captured;
}

test("quote uses database add-on prices and includes them in the item subtotal",async t=>{
 mockTransaction(t);
 const result=await quote({
  items:[{productId,quantity:1,addonIds:[addonAId,addonBId]}],
  deliveryZoneId:zoneId,
 });
 assert.equal(result.subtotal.toFixed(2),"140.15");
 assert.equal(result.deliveryFee.toFixed(2),"25.00");
 assert.equal(result.total.toFixed(2),"165.15");
});

test("checkout stores per-item snapshots and aggregates stock across different add-on lines",async t=>{
 const captured=mockTransaction(t);
 const result=await checkout("customer-id",{
  items:[
   {productId,quantity:2,addonIds:[addonAId]},
   {productId,quantity:3,addonIds:[addonBId]},
  ],
  deliveryZoneId:zoneId,
  address:{street:"10 Test Street",city:"Test area"},
  paymentMethod:"CASH",
  phoneNumber:"+201000000000",
 });
 const items=captured.orderData.items.create;
 assert.equal(items.length,2);
 assert.equal(items[0].lineTotal.toFixed(2),"250.30");
 assert.deepEqual(items[0].addons.create.map(addon=>[addon.name,addon.price.toFixed(2)]),[["Extra Cheese","25.00"]]);
 assert.equal(items[0].addons.create[0].quantity,2);
 assert.equal(items[1].lineTotal.toFixed(2),"345.45");
 assert.deepEqual(items[1].addons.create.map(addon=>[addon.name,addon.price.toFixed(2)]),[["BBQ Sauce","15.00"]]);
 assert.equal(captured.orderData.subtotal.toFixed(2),"595.75");
 assert.equal(captured.orderData.payment.create.amount.toFixed(2),"595.75");
 assert.equal(result.order.id,"order-id");
});

test("tracked add-on stock includes pending reservations across different cart lines",async t=>{
 mockTransaction(t,{
  selectedAddons:[
   {...addons[0],inventoryMode:"TRACK_STOCK",stock:4},
   addons[1],
  ],
  reservedAddonQuantities:{[addonAId]:1},
 });
 await assert.rejects(
  quote({
   items:[
    {productId,quantity:2,addonIds:[addonAId]},
    {productId,quantity:2,addonIds:[addonAId,addonBId]},
   ],
   deliveryZoneId:zoneId,
  }),
  error=>error.status===409&&error.message==="An add-on has insufficient stock. Review your basket and try again.",
 );
});

test("inactive add-ons cannot be quoted",async t=>{
 mockTransaction(t,{selectedAddons:[{...addons[0],active:false}]});
 await assert.rejects(
  quote({items:[{productId,quantity:1,addonIds:[addonAId]}],deliveryZoneId:zoneId}),
  error=>error.status===409&&error.message==="A selected add-on is no longer available.",
 );
});

test("product-specific add-ons cannot be quoted for unassigned products",async t=>{
 mockTransaction(t,{selectedAddons:[{...addons[0],availableForAll:false}]});
 await assert.rejects(
  quote({items:[{productId,quantity:1,addonIds:[addonAId]}],deliveryZoneId:zoneId}),
  error=>error.status===409&&error.message==="A selected add-on is not available for this product.",
 );
});

test("add-on selections cannot be quoted while the feature is disabled",async t=>{
 mockTransaction(t,{addonFeatureEnabled:false});
 await assert.rejects(
  quote({items:[{productId,quantity:1,addonIds:[addonAId]}],deliveryZoneId:zoneId}),
  error=>error.status===409&&error.message==="Add-ons are currently unavailable.",
 );
});

test("stock validation sums quantities for multiple add-on combinations",async t=>{
 mockTransaction(t);
 await assert.rejects(
  quote({
   items:[
    {productId,quantity:3,addonIds:[addonAId]},
    {productId,quantity:3,addonIds:[addonBId]},
   ],
   deliveryZoneId:zoneId,
  }),
  error=>error.status===409&&error.message==="Insufficient stock. Review your basket and try again.",
 );
});

test("variant prices come from active database options and are snapshotted at checkout",async t=>{
 const optionId="cff6f2e3-c55d-4952-92b4-9f1fb1238daf";
 const group={
  id:"8d4a9aad-b91c-4803-b5a3-4f5c6706635c",kind:"VARIANT",nameEn:"Size",nameAr:"الحجم",
  scope:"ALL_PRODUCTS",required:true,minSelections:1,maxSelections:1,selectionType:"SINGLE",
  productAssignments:[],categoryAssignments:[],
  options:[{id:optionId,nameEn:"Large",nameAr:"كبير",price:new Prisma.Decimal("50.00"),active:true}],
 };
 const captured=mockTransaction(t,{
  selectedOptionGroups:[group],
  enabledFeatures:{product_variants:{key:"product_variants",enabled:true,config:{}}},
 });
 const result=await checkout("customer-id",{
  items:[{productId,quantity:1,optionIds:[optionId]}],
  deliveryZoneId:zoneId,address:{street:"10 Test Street",city:"Test area"},
  paymentMethod:"CASH",phoneNumber:"+201000000000",
 });
 assert.equal(captured.orderData.subtotal.toFixed(2),"150.15");
 assert.deepEqual(captured.orderData.items.create[0].optionSnapshots.create.map(option=>[
  option.groupNameEn,option.optionNameEn,option.price.toFixed(2),
 ]),[["Size","Large","50.00"]]);
 assert.equal(result.order.id,"order-id");
});

test("required option groups reject missing selections",async t=>{
 const group={
  id:"8d4a9aad-b91c-4803-b5a3-4f5c6706635c",kind:"VARIANT",nameEn:"Size",nameAr:"الحجم",
  scope:"ALL_PRODUCTS",required:true,minSelections:1,maxSelections:1,selectionType:"SINGLE",
  productAssignments:[],categoryAssignments:[],
  options:[{id:"cff6f2e3-c55d-4952-92b4-9f1fb1238daf",nameEn:"Large",nameAr:"كبير",price:new Prisma.Decimal("50.00"),active:true}],
 };
 mockTransaction(t,{selectedOptionGroups:[group],enabledFeatures:{product_variants:{key:"product_variants",enabled:true,config:{}}}});
 await assert.rejects(
  quote({items:[{productId,quantity:1}],deliveryZoneId:zoneId}),
  error=>error.status===400&&error.message.includes("Select between"),
 );
});
