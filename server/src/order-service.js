const {randomUUID} = require("node:crypto");
const {Prisma} = require("@prisma/client");
const {z} = require("zod");
const db = require("./db");
const {getPaymobConfig,createIntention,checkoutUrl:buildCheckoutUrl}=require("./paymob");
const {getFeatureSetting} = require("./features");

class OrderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const itemInput = z.object({
    productId: z.string().uuid().transform(id => id.toLowerCase()),
    quantity: z.number().int().min(1).max(30),
    addonIds: z.array(z.string().uuid().transform(id => id.toLowerCase())).max(20).default([]).transform(ids => ids.sort()),
    extraIds: z.array(z.string().uuid().transform(id => id.toLowerCase())).max(20).default([]).transform(ids => ids.sort()),
    optionIds: z.array(z.string().uuid().transform(id => id.toLowerCase())).max(40).default([]).transform(ids => ids.sort()),
    customizationNotes:z.string().trim().max(1000).optional(),
  }).strict().superRefine((item, context) => {
    if (new Set(item.addonIds).size !== item.addonIds.length) {
      context.addIssue({code:"custom",path:["addonIds"],message:"An add-on can only be selected once per product."});
    }
    if (new Set(item.extraIds).size !== item.extraIds.length) {
      context.addIssue({code:"custom",path:["extraIds"],message:"An Extra can only be selected once per product."});
    }
    if (new Set(item.optionIds).size !== item.optionIds.length) {
      context.addIssue({code:"custom",path:["optionIds"],message:"A product option can only be selected once."});
    }
  });
const lineKey = item => `${item.productId}:${item.addonIds.join(",")}:${item.extraIds.join(",")}:${item.optionIds.join(",")}:${item.customizationNotes||""}`;
const itemsInput = z.array(itemInput).min(1).max(100).refine(
  items => new Set(items.map(lineKey)).size === items.length,
  "Combine identical product and additional-item selections into one cart line",
);
const couponCodeInput = z.string().trim().max(32).transform(code => code.toUpperCase()).optional();
const quoteInput = z.object({
  items:itemsInput,
  deliveryZoneId:z.string().uuid().transform(id=>id.toLowerCase()),
  couponCode:couponCodeInput,
  loyaltyPoints:z.number().int().min(0).max(1000000).default(0),
});
const checkoutInput = z.object({
  items:itemsInput,
  deliveryZoneId:z.string().uuid().transform(id=>id.toLowerCase()),
  couponCode:couponCodeInput,
  loyaltyPoints:z.number().int().min(0).max(1000000).default(0),
  address: z.object({street:z.string().trim().min(4).max(300), city:z.string().trim().min(2).max(120)}),
  paymentMethod: z.enum(["CASH", "CARD"]),
  phoneNumber:z.string().trim().max(32).optional(),
  notes: z.string().max(1000).optional(),
}).strict().superRefine((data,context)=>{
  if(!data.phoneNumber||data.phoneNumber.length<7){
    context.addIssue({code:"custom",path:["phoneNumber"],message:"A phone number is required to place an order."});
  }
});

const transitions = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY"],
  READY: ["OUT_FOR_DELIVERY", "DELIVERED"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};
const staffTransitions = {
  ...transitions,
  CONFIRMED: ["PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  PREPARING: ["READY", "OUT_FOR_DELIVERY", "DELIVERED"],
  READY: ["OUT_FOR_DELIVERY", "DELIVERED"],
};
const statusInput = z.object({
  status:z.enum(["CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
});
const transaction = fn => db.$transaction(fn, {isolationLevel:"ReadCommitted"});
const byProduct = (a, b) => a.productId.localeCompare(b.productId) ||
  a.addonIds.join(",").localeCompare(b.addonIds.join(",")) ||
  a.extraIds.join(",").localeCompare(b.extraIds.join(","));
function requestedQuantities(items) {
  const quantities = new Map();
  for (const item of items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  return quantities;
}
async function selectedAddons(tx, items, lockRows=false) {
  const addonIds = [...new Set(items.flatMap(item => item.addonIds))].sort();
  if (!addonIds.length) return new Map(items.map(item => [lineKey(item), []]));
  const settings = await tx.addonSettings.findUnique({
    where:{id:"global"},
    select:{enabled:true},
  });
  if (!settings?.enabled) throw new OrderError(409, "Add-ons are currently unavailable.");
  if(lockRows){
    await tx.$queryRaw`
      SELECT "id" FROM "Addon"
      WHERE "id" IN (${Prisma.join(addonIds)})
      ORDER BY "id"
      FOR UPDATE
    `;
  }else{
    await tx.$queryRaw`
      SELECT "id" FROM "Addon"
      WHERE "id" IN (${Prisma.join(addonIds)})
      ORDER BY "id"
      FOR SHARE
    `;
  }
  const addons = await tx.addon.findMany({where:{id:{in:addonIds}}});
  const addonById = new Map(addons.map(addon => [addon.id, addon]));
  if (addons.length !== addonIds.length || addons.some(addon => !addon.active)) {
    throw new OrderError(409, "A selected add-on is no longer available.");
  }
  const productIds = [...new Set(items.map(item => item.productId))];
  const assignments = await tx.productAddon.findMany({
    where:{addonId:{in:addonIds},productId:{in:productIds}},
    select:{productId:true,addonId:true},
  });
  const assigned = new Set(assignments.map(item => `${item.productId}:${item.addonId}`));
  const result = new Map();
  for (const item of items) {
    const addonsForLine = item.addonIds.map(id => addonById.get(id));
    if (addonsForLine.some(addon =>
      !addon.availableForAll && !assigned.has(`${item.productId}:${addon.id}`))) {
      throw new OrderError(409, "A selected add-on is not available for this product.");
    }
    result.set(lineKey(item), addonsForLine);
  }
  const trackedIds=addons.filter(addon=>addon.inventoryMode==="TRACK_STOCK").map(addon=>addon.id);
  const reservations=trackedIds.length?await tx.orderItemAddon.groupBy({
    by:["addonId"],
    where:{addonId:{in:trackedIds},stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
    _sum:{quantity:true},
  }):[];
  const reservedByAddon=new Map(reservations.map(item=>[item.addonId,item._sum.quantity??0]));
  const requestedByAddon=new Map();
  for(const item of items)for(const id of item.addonIds){
    requestedByAddon.set(id,(requestedByAddon.get(id)??0)+item.quantity);
  }
  for(const [id,quantity]of requestedByAddon){
    const addon=addonById.get(id);
    if(addon.inventoryMode==="TRACK_STOCK"&&addon.stock-(reservedByAddon.get(id)??0)<quantity){
      throw new OrderError(409,"An add-on has insufficient stock. Review your basket and try again.");
    }
  }
  return result;
}
async function selectedExtras(tx,items,productsById,lockRows=false){
 const extraIds=[...new Set(items.flatMap(item=>item.extraIds))].sort();
 if(!extraIds.length)return new Map(items.map(item=>[lineKey(item),[]]));
 const settings=await tx.extraSettings.findUnique({where:{id:"global"},select:{enabled:true}});
 if(!settings?.enabled)throw new OrderError(409,"Extras are currently unavailable.");
 const productIds=[...new Set(items.map(item=>item.productId))];
 if(productIds.some(id=>!productsById.has(id)))throw new OrderError(404,"Product not found");
 if(lockRows){
  await tx.$queryRaw`
   SELECT "id" FROM "Extra"
   WHERE "id" IN (${Prisma.join(extraIds)})
   ORDER BY "id"
   FOR UPDATE
  `;
 }
 const extras=await tx.extra.findMany({where:{id:{in:extraIds}}});
 const extraById=new Map(extras.map(extra=>[extra.id,extra]));
 if(extras.length!==extraIds.length||extras.some(extra=>!extra.active||!extra.available)){
  throw new OrderError(409,"A selected Extra is no longer available.");
 }
 const [productAssignments,categoryAssignments]=await Promise.all([
  tx.extraProduct.findMany({where:{extraId:{in:extraIds},productId:{in:productIds}},select:{extraId:true,productId:true}}),
  tx.extraCategory.findMany({where:{extraId:{in:extraIds},categoryId:{in:[...new Set([...productsById.values()].map(product=>product.categoryId))]}},select:{extraId:true,categoryId:true}}),
 ]);
 const assignedProducts=new Set(productAssignments.map(item=>`${item.extraId}:${item.productId}`));
 const assignedCategories=new Set(categoryAssignments.map(item=>`${item.extraId}:${item.categoryId}`));
 for(const item of items){
  const product=productsById.get(item.productId);
  for(const id of item.extraIds){
   const extra=extraById.get(id);
   const assigned=extra.scope==="ALL_PRODUCTS"||
    (extra.scope==="SELECTED_PRODUCTS"&&assignedProducts.has(`${id}:${item.productId}`))||
    (extra.scope==="SELECTED_CATEGORIES"&&assignedCategories.has(`${id}:${product.categoryId}`));
   if(!assigned)throw new OrderError(409,"A selected Extra is not available for this product.");
  }
 }
 const trackedIds=extras.filter(extra=>extra.inventoryMode==="TRACK_STOCK").map(extra=>extra.id);
 const reservations=trackedIds.length?await tx.orderItemExtraSnapshot.groupBy({
  by:["extraId"],
  where:{extraId:{in:trackedIds},stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
  _sum:{quantity:true},
 }):[];
 const reservedByExtra=new Map(reservations.map(item=>[item.extraId,item._sum.quantity??0]));
 const requestedByExtra=new Map();
 for(const item of items)for(const id of item.extraIds){
  requestedByExtra.set(id,(requestedByExtra.get(id)||0)+item.quantity);
 }
 for(const [id,quantity]of requestedByExtra){
  const extra=extraById.get(id);
  if(extra.inventoryMode==="TRACK_STOCK"&&extra.stock-(reservedByExtra.get(id)??0)<quantity){
   throw new OrderError(409,"An Extra has insufficient stock. Review your basket and try again.");
  }
 }
 return new Map(items.map(item=>[lineKey(item),item.extraIds.map(id=>extraById.get(id))]));
}
async function selectedOptions(tx, items, productsById) {
  const optionIds = [...new Set(items.flatMap(item => item.optionIds))];
  const productIds=[...new Set(items.map(item=>item.productId))];
  if (productIds.some(id=>!productsById.has(id))) throw new OrderError(404,"Product not found");
  await tx.$queryRaw`
    SELECT "key" FROM "FeatureSetting"
    WHERE "key" IN ('product_variants','meal_customization')
    FOR SHARE
  `;
  await tx.$queryRaw`SELECT "id" FROM "ProductOptionGroup" WHERE "active" = true FOR SHARE`;
  const groups = await tx.productOptionGroup.findMany({
    where:{active:true,options:{some:{active:true}},OR:[
      {scope:"ALL_PRODUCTS"},
      {scope:"SELECTED_PRODUCTS",productAssignments:{some:{productId:{in:productIds}}}},
      {scope:"SELECTED_CATEGORIES",categoryAssignments:{some:{categoryId:{in:[...new Set([...productsById.values()].map(product=>product.categoryId))]}}}},
    ]},
    include:{
      options:{where:{active:true},orderBy:[{displayOrder:"asc"},{id:"asc"}]},
      productAssignments:{where:{productId:{in:productIds}},select:{productId:true}},
      categoryAssignments:{select:{categoryId:true}},
    },
    orderBy:[{displayOrder:"asc"},{createdAt:"asc"}],
  });
  const features = new Map();
  for (const key of ["product_variants","meal_customization"]) {
    features.set(key,await getFeatureSetting(tx,key));
  }
  const groupsByProduct = new Map();
  for (const item of items) {
    const product = productsById.get(item.productId);
    const applicable = groups.filter(group=>
      group.scope==="ALL_PRODUCTS"||
      (group.scope==="SELECTED_PRODUCTS"&&group.productAssignments.some(assignment=>assignment.productId===item.productId))||
      (group.scope==="SELECTED_CATEGORIES"&&group.categoryAssignments.some(assignment=>assignment.categoryId===product.categoryId))
    );
    groupsByProduct.set(item.productId,applicable);
  }
  const optionById = new Map();
  for (const group of groups) {
    const key=group.kind==="VARIANT"?"product_variants":"meal_customization";
    if (!features.get(key)?.enabled) {
      if (group.options.some(option=>optionIds.includes(option.id))) {
        throw new OrderError(409,"A selected product option is currently unavailable.");
      }
      continue;
    }
    for (const option of group.options) optionById.set(option.id,{...option,group});
  }
  if (optionIds.some(id=>!optionById.has(id))) {
    throw new OrderError(409,"A selected product option is no longer available.");
  }
  const customization=features.get("meal_customization");
  if (items.some(item=>item.customizationNotes&&
    (!customization?.enabled||!customization.config.specialInstructionsEnabled||
      item.customizationNotes.length>customization.config.specialInstructionsMaxLength))) {
    throw new OrderError(409,"Special instructions are currently unavailable.");
  }
  const chosenByLine=new Map();
  for (const item of items) {
    const applicable=groupsByProduct.get(item.productId)||[];
    const chosen=item.optionIds.map(id=>optionById.get(id));
    for (const group of applicable) {
      const groupFeature=features.get(group.kind==="VARIANT"?"product_variants":"meal_customization");
      if (!groupFeature?.enabled) continue;
      const selected=chosen.filter(option=>option.group.id===group.id);
      const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
      if (selected.length<minimum||selected.length>group.maxSelections) {
        throw new OrderError(400,`Select between ${minimum} and ${group.maxSelections} options for ${group.nameEn}.`);
      }
      if (group.selectionType==="SINGLE"&&selected.length>1) {
        throw new OrderError(400,`Select only one option for ${group.nameEn}.`);
      }
    }
    if (chosen.some(option=>!applicable.some(group=>group.id===option.group.id))) {
      throw new OrderError(409,"A selected product option is not available for this product.");
    }
    chosenByLine.set(lineKey(item),chosen);
  }
  return chosenByLine;
}
function pricedLine(item, product, addons, extras, options) {
  const addonTotal = addons.reduce((sum, addon) => sum.plus(addon.price), new Prisma.Decimal(0));
  const extraTotal = extras.reduce((sum, extra) => sum.plus(extra.price), new Prisma.Decimal(0));
  const optionTotal = options.reduce((sum, option) => sum.plus(option.price), new Prisma.Decimal(0));
  const {addonIds,extraIds,optionIds,...orderItem}=item;
  return {
    ...orderItem,
    unitPrice:product.price,
    lineTotal:product.price.plus(addonTotal).plus(extraTotal).plus(optionTotal).times(item.quantity),
    addons:{create:addons.map(addon => ({
      addonId:addon.id,name:addon.name,price:addon.price,quantity:item.quantity,
    }))},
    extraSnapshots:{create:extras.map(extra=>({
      extraId:extra.id,nameEn:extra.nameEn,nameAr:extra.nameAr,
      price:extra.price,quantity:item.quantity,
    }))},
    optionSnapshots:{create:options.map(option=>({
      optionId:option.id,
      kind:option.group.kind,
      groupNameEn:option.group.nameEn,
      groupNameAr:option.group.nameAr,
      optionNameEn:option.nameEn,
      optionNameAr:option.nameAr,
      price:option.price,
    }))},
    customizationNotes:item.customizationNotes||null,
  };
}
const lockProduct = (tx, id) => tx.$queryRaw`
  SELECT "id", "available", "stock", "inventoryMode", "price", "categoryId"
  FROM "Product"
  WHERE "id" = ${id}
  FOR UPDATE
`;
async function pendingQuantity(tx, productId) {
  const pending = await tx.orderItem.aggregate({
    where:{productId, stockDeducted:false, order:{status:"PENDING"}},
    _sum:{quantity:true},
  });
  return pending._sum.quantity ?? 0;
}

async function getOrderPricing(tx, subtotal, deliveryZoneId, couponCode, lockCoupon=false, userId=null, requestedLoyaltyPoints=0) {
  const zone = await tx.deliveryZone.findFirst({where:{id:deliveryZoneId,active:true}});
  if (!zone) throw new OrderError(409, "The selected delivery area is no longer available.");

  const deliveryFee = subtotal.gte(zone.threshold) ? zone.feeAtOrAboveThreshold : zone.feeBelowThreshold;
  let coupon = null;
  let couponDiscountAmount = new Prisma.Decimal(0);
  if (couponCode) {
    if (lockCoupon) {
      await tx.$queryRaw`SELECT "id" FROM "Coupon" WHERE "code" = ${couponCode} FOR UPDATE`;
    }
    coupon = await tx.coupon.findUnique({where:{code:couponCode}});
    if (!coupon) throw new OrderError(409, "Invalid coupon code.");
    if (!coupon.active || coupon.expiresAt <= new Date() ||
      (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses)) {
      throw new OrderError(409, "This coupon is expired or unavailable.");
    }
    const requestedDiscount = coupon.discountType === "PERCENTAGE"
      ? subtotal.mul(coupon.discountValue).div(100).toDecimalPlaces(2)
      : new Prisma.Decimal(coupon.discountValue);
    couponDiscountAmount = requestedDiscount.gte(subtotal) ? subtotal : requestedDiscount;
  }

  let loyaltyDiscountAmount = new Prisma.Decimal(0);
  let loyaltyPointsRedeemed = 0;
  if (requestedLoyaltyPoints > 0) {
    if (!userId) throw new OrderError(401,"Sign in to redeem loyalty points.");
    const feature=await getFeatureSetting(tx,"loyalty_points");
    if (!feature?.enabled) throw new OrderError(409,"Loyalty points are currently unavailable.");
    const config=feature.config;
    if (subtotal.lt(config.minimumOrderAmount)) {
      throw new OrderError(409,"This order does not meet the minimum amount for points redemption.");
    }
    if (coupon&&config.combineWithCoupons!==true) {
      throw new OrderError(409,"Loyalty points cannot be combined with this coupon.");
    }
    if (requestedLoyaltyPoints<config.minimumRedeemPoints||
      requestedLoyaltyPoints>config.maximumRedeemPointsPerOrder) {
      throw new OrderError(400,"The requested loyalty points are outside the allowed range.");
    }
    const balance=await tx.loyaltyTransaction.aggregate({
      where:{userId,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]},
      _sum:{points:true},
    });
    const availablePoints=balance._sum.points??0;
    if (requestedLoyaltyPoints>availablePoints) {
      throw new OrderError(409,"There are not enough available loyalty points.");
    }
    loyaltyPointsRedeemed=requestedLoyaltyPoints;
    loyaltyDiscountAmount=new Prisma.Decimal(config.valuePerPoint).mul(loyaltyPointsRedeemed).toDecimalPlaces(2);
    const remaining=subtotal.minus(couponDiscountAmount);
    if (loyaltyDiscountAmount.gt(remaining)) {
      throw new OrderError(400,"The requested loyalty points exceed the amount payable.");
    }
  }
  const discountAmount=couponDiscountAmount.plus(loyaltyDiscountAmount);
  const total = subtotal.minus(discountAmount).plus(deliveryFee);
  if (total.gt("99999999.99")) throw new OrderError(400, "Order total exceeds the supported limit");
  return {zone,coupon,deliveryFee,discountAmount,loyaltyDiscountAmount,loyaltyPointsRedeemed,total};
}

function quote(input,userId=null) {
  const data = quoteInput.parse(input);
  return transaction(async tx => {
    const products = await tx.product.findMany({
      where:{id:{in:[...new Set(data.items.map(item=>item.productId))]}},
      select:{id:true,available:true,stock:true,inventoryMode:true,price:true,categoryId:true},
    });
    const productById = new Map(products.map(product=>[product.id,product]));
    const addonsByLine = await selectedAddons(tx, data.items);
    const extrasByLine = await selectedExtras(tx,data.items,productById);
    const optionsByLine = await selectedOptions(tx,data.items,productById);
    const quantities = requestedQuantities(data.items);
    const trackedIds = products.filter(product=>product.inventoryMode==="TRACK_STOCK").map(product=>product.id);
    const reservations = trackedIds.length ? await tx.orderItem.groupBy({
      by:["productId"],
      where:{productId:{in:trackedIds},stockDeducted:false,order:{status:"PENDING"}},
      _sum:{quantity:true},
    }) : [];
    const reservedByProduct = new Map(reservations.map(item=>[item.productId,item._sum.quantity??0]));
    for (const [productId, quantity] of quantities) {
      const product = productById.get(productId);
      if (!product) throw new OrderError(404, "Product not found");
      if (!product.available) {
        throw new OrderError(409, "A product in your basket is no longer available.");
      }
      if (product.inventoryMode === "TRACK_STOCK") {
        const reserved = reservedByProduct.get(productId)??0;
        if (product.stock - reserved < quantity) {
          throw new OrderError(409, "Insufficient stock. Review your basket and try again.");
        }
      }
    }
    const lines = data.items.sort(byProduct).map(item =>
      pricedLine(item,productById.get(item.productId),addonsByLine.get(lineKey(item)),extrasByLine.get(lineKey(item)),optionsByLine.get(lineKey(item))));
    const subtotal = lines.reduce((sum,line)=>sum.plus(line.lineTotal),new Prisma.Decimal(0));
    const pricing = await getOrderPricing(tx,subtotal,data.deliveryZoneId,data.couponCode,false,userId,data.loyaltyPoints);
    return {
      subtotal,
      deliveryFee:pricing.deliveryFee,
      discountAmount:pricing.discountAmount,
      loyaltyDiscountAmount:pricing.loyaltyDiscountAmount,
      loyaltyPointsRedeemed:pricing.loyaltyPointsRedeemed,
      total:pricing.total,
      deliveryZone:{id:pricing.zone.id,name:pricing.zone.name},
      couponCode:pricing.coupon?.code||null,
    };
  });
}

function checkout(userId, input) {
  const data = checkoutInput.parse(input);
  if(data.paymentMethod==="CARD")getPaymobConfig();
  return transaction(async tx => {
    if(data.loyaltyPoints>0) {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    }
    const customer = await tx.user.findUnique({where:{id:userId}, select:{role:true}});
    if (customer?.role !== "CUSTOMER") throw new OrderError(403, "Customer account required");
    await tx.user.update({where:{id:userId},data:{phone:data.phoneNumber}});
    const quantities = requestedQuantities(data.items);
    const productsById = new Map();
    // Product locks serialize pending reservations and confirmations.
    for (const [id, quantity] of [...quantities].sort(([a],[b]) => a.localeCompare(b))) {
      const [product] = await lockProduct(tx, id);
      if (!product) throw new OrderError(404, "Product not found");
      if (!product.available) {
        throw new OrderError(409, "A product in your basket is no longer available.");
      }
      if (product.inventoryMode === "TRACK_STOCK") {
        const reserved = await pendingQuantity(tx, id);
        if (product.stock - reserved < quantity) {
          throw new OrderError(409, "Insufficient stock. Review your basket and try again.");
        }
      }
      productsById.set(id, product);
    }
    const addonsByLine=await selectedAddons(tx,data.items,true);
    const extrasByLine=await selectedExtras(tx,data.items,productsById,true);
    const optionsByLine=await selectedOptions(tx,data.items,productsById);
    const lines = data.items.sort(byProduct).map(item =>
      pricedLine(item,productsById.get(item.productId),addonsByLine.get(lineKey(item)),extrasByLine.get(lineKey(item)),optionsByLine.get(lineKey(item))));
    const subtotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Prisma.Decimal(0));
    const pricing = await getOrderPricing(tx,subtotal,data.deliveryZoneId,data.couponCode,true,userId,data.loyaltyPoints);
    const orderNumber = `FO-${randomUUID()}`;
    const address = await tx.address.create({data:{...data.address,city:pricing.zone.name,userId}});
    const order = await tx.order.create({
      data:{
        orderNumber, userId, addressId:address.id, subtotal,
        deliveryFee:pricing.deliveryFee, discountAmount:pricing.discountAmount, total:pricing.total,
        loyaltyDiscountAmount:pricing.loyaltyDiscountAmount,loyaltyPointsRedeemed:pricing.loyaltyPointsRedeemed,
        deliveryZoneId:pricing.zone.id, couponId:pricing.coupon?.id, couponCode:pricing.coupon?.code,
        paymentMethod:data.paymentMethod, notes:data.notes,
        items:{create:lines},
        payment:{create:{method:data.paymentMethod, amount:pricing.total}},
      },
      include:{items:{include:{product:true,addons:true,extraSnapshots:true,optionSnapshots:true}}, payment:true, address:true, deliveryZone:true},
    });
    await tx.orderStatusHistory.create({data:{orderId:order.id,status:"PENDING",actorId:userId,actorRole:"CUSTOMER"}});
    if (pricing.coupon) {
      await tx.coupon.update({where:{id:pricing.coupon.id},data:{usedCount:{increment:1}}});
    }
    if(pricing.loyaltyPointsRedeemed>0) {
      await tx.loyaltyTransaction.create({data:{
        userId,orderId:order.id,kind:"REDEEM",points:-pricing.loyaltyPointsRedeemed,
        amount:pricing.loyaltyDiscountAmount,reason:"Redeemed at checkout",
      }});
    }
    const message = `Your order ${orderNumber} has been placed.`;
    await tx.notification.create({data:{userId, title:"Order received", message}});
    return {order, message};
  });
}

async function createPaymobIntention(userId,orderId,phoneNumber){
  const config=getPaymobConfig();
  const id=z.string().uuid().parse(orderId);
  const phone=z.string().trim().min(7).max(32).parse(phoneNumber);
  return db.$transaction(async tx=>{
    const [orderLock]=await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
    if(!orderLock)throw new OrderError(404,"Order not found");
    const [paymentLock]=await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "orderId" = ${id} FOR UPDATE`;
    if(!paymentLock)throw new OrderError(404,"Payment not found");
    const order=await tx.order.findUniqueOrThrow({
      where:{id},
      include:{payment:true,user:true,address:true,items:{include:{product:true}}},
    });
    if(order.userId!==userId)throw new OrderError(404,"Order not found");
    if(order.paymentMethod!=="CARD"||order.status!=="PENDING"||order.payment.status!=="PENDING"){
      throw new OrderError(409,"This order is not awaiting a Paymob test payment.");
    }
    if(order.payment.paymobClientSecret&&order.payment.paymobOrderId){
      return {checkoutUrl:buildCheckoutUrl(config.baseUrl,config.publicKey,order.payment.paymobClientSecret)};
    }
    if(order.payment.paymobOrderId){
      throw new OrderError(409,"A Paymob checkout has already been created for this order.");
    }
    const intention=await createIntention(config,order,phone);
    await tx.payment.update({
      where:{orderId:id},
      data:{
        paymobIntentionId:intention.intentionId,
        paymobOrderId:intention.paymobOrderId,
        paymobClientSecret:intention.clientSecret,
      },
    });
    return {checkoutUrl:intention.checkoutUrl};
  },{isolationLevel:"ReadCommitted",maxWait:5000,timeout:20000});
}

async function reverseLoyaltyForRefund(tx,order){
  const [redemption,earnings]=await Promise.all([
    tx.loyaltyTransaction.findUnique({where:{orderId_kind:{orderId:order.id,kind:"REDEEM"}}}),
    tx.loyaltyTransaction.findUnique({where:{orderId_kind:{orderId:order.id,kind:"EARN"}}}),
  ]);
  if(redemption?.points<0&&!await tx.loyaltyTransaction.findUnique({
    where:{orderId_kind:{orderId:order.id,kind:"REVERSAL"}},
  })){
    await tx.loyaltyTransaction.create({data:{
      userId:order.userId,orderId:order.id,kind:"REVERSAL",points:-redemption.points,
      amount:redemption.amount,reason:"Refunded order redemption reversal",
    }});
  }
  if(earnings?.points>0&&!await tx.loyaltyTransaction.findUnique({
    where:{orderId_kind:{orderId:order.id,kind:"REFUND"}},
  })){
    await tx.loyaltyTransaction.create({data:{
      userId:order.userId,orderId:order.id,kind:"REFUND",points:-earnings.points,
      amount:earnings.amount,reason:"Refunded order earned-points reversal",
    }});
  }
}

async function processPaymobWebhook(obj){
  const config=getPaymobConfig();
  const transactionId=String(obj?.id??"");
  const merchantOrderId=String(obj?.order?.merchant_order_id??"");
  const paymobOrderId=String(obj?.order?.id??"");
  const amountCents=Number(obj?.amount_cents);
  if(!transactionId||!merchantOrderId||!paymobOrderId||
    String(obj.currency)!=="EGP"||Number(obj.integration_id)!==config.integrationId||
    !Number.isSafeInteger(amountCents)||amountCents<0){
    return {status:"ignored"};
  }
  const nextState=obj.is_refunded===true?"REFUNDED":
    obj.pending===true?"PENDING":
    obj.success===true&&obj.error_occured===false?"SUCCESS":
    obj.pending===false&&(obj.success===false||obj.error_occured===true)?"FAILURE":null;
  if(!nextState)return {status:"ignored"};
  try{
    return await transaction(async tx=>{
      const currentOrder=await tx.order.findUnique({where:{orderNumber:merchantOrderId},select:{id:true}});
      if(!currentOrder)return {status:"ignored"};
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${currentOrder.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "orderId" = ${currentOrder.id} FOR UPDATE`;
      const order=await tx.order.findUniqueOrThrow({
        where:{id:currentOrder.id},
        include:{payment:true},
      });
      const payment=order.payment;
      if(order.paymentMethod!=="CARD"||!payment||payment.amount.mul(100).toDecimalPlaces(0).toNumber()!==amountCents){
        return {status:"ignored"};
      }
      if(payment.paymobOrderId!==paymobOrderId){
        return {status:"ignored"};
      }
      const existingEvent=await tx.paymobWebhookEvent.findUnique({where:{transactionId}});
      if(nextState==="REFUNDED"){
        if(payment.status!=="PAID")return {status:payment.status==="REFUNDED"?"duplicate":"ignored"};
        if(existingEvent&&!["PENDING","SUCCESS"].includes(existingEvent.state)){
          return {status:"duplicate"};
        }
        if(existingEvent){
          await tx.paymobWebhookEvent.update({where:{transactionId},data:{state:"REFUNDED"}});
        }else{
          await tx.paymobWebhookEvent.create({data:{transactionId,state:"REFUNDED"}});
        }
        await tx.payment.update({
          where:{orderId:order.id},
          data:{status:"REFUNDED",paymobClientSecret:null},
        });
        await reverseLoyaltyForRefund(tx,order);
        const message=`Your refund for order ${order.orderNumber} has been processed.`;
        await tx.notification.create({data:{userId:order.userId,title:"Payment refunded",message}});
        return {status:"refunded",orderId:order.id,userId:order.userId,orderStatus:order.status,message};
      }
      if(existingEvent){
        if(existingEvent.state!=="PENDING"||nextState==="PENDING"){
          return {status:"duplicate"};
        }
        await tx.paymobWebhookEvent.update({where:{transactionId},data:{state:nextState}});
      }else{
        await tx.paymobWebhookEvent.create({data:{transactionId,state:nextState}});
      }
      if(nextState==="PENDING"||payment.status!=="PENDING"){
        return {status:nextState==="PENDING"?"pending":"duplicate"};
      }
      if(nextState==="SUCCESS"){
        await tx.payment.update({
          where:{orderId:order.id},
          data:{status:"PAID",paymobClientSecret:null},
        });
        await updateOrderStatus(tx,{role:"ADMIN"},order.id,"CONFIRMED");
        return {status:"paid"};
      }
      await tx.payment.update({
        where:{orderId:order.id},
        data:{status:"FAILED",paymobClientSecret:null},
      });
      await updateOrderStatus(tx,{role:"ADMIN"},order.id,"CANCELLED");
      return {status:"failed"};
    });
  }catch(error){
    if(error.code==="P2002")return {status:"duplicate"};
    throw error;
  }
}

async function updateOrderStatus(tx,actor,id,status){
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
    const current = await tx.order.findUnique({where:{id}});
    if (!current) throw new OrderError(404, "Order not found");
    if (actor.role === "CUSTOMER" && (current.userId !== actor.sub || status !== "CANCELLED")) {
      throw new OrderError(403, "Forbidden");
    }
    if (status === "CANCELLED" && current.status === status) return {order:current};
    if(actor.role==="CUSTOMER"&&current.status!=="PENDING"){
      throw new OrderError(409,"Orders can only be cancelled before the restaurant confirms them.");
    }
    const allowedTransitions = ["ADMIN", "STAFF"].includes(actor.role)
      ? staffTransitions[current.status]
      : transitions[current.status];
    if (!allowedTransitions.includes(status)) throw new OrderError(409, "Invalid order status transition");

    if(status==="CANCELLED"&&current.paymentMethod==="CARD"){
      const payment=await tx.payment.findUnique({where:{orderId:id},select:{status:true,paymobOrderId:true}});
      if(payment?.status==="PAID")throw new OrderError(409,"Paid card orders must be refunded before cancellation.");
      if(payment?.status==="PENDING"&&payment.paymobOrderId){
        throw new OrderError(409,"Cancel the active Paymob checkout before cancelling this order.");
      }
    }

    const confirmingPendingOrder = status === "CONFIRMED" && current.status === "PENDING";
    if(confirmingPendingOrder&&current.paymentMethod==="CARD"){
      const payment=await tx.payment.findUnique({where:{orderId:id},select:{status:true}});
      if(payment?.status!=="PAID")throw new OrderError(409,"Verified payment is required before confirming a card order.");
    }
    const confirmationItems = confirmingPendingOrder
      ? await tx.orderItem.findMany({where:{orderId:id}, select:{id:true, productId:true, quantity:true, stockDeducted:true}})
      : [];
    const confirmationExtras = confirmingPendingOrder
      ? await tx.orderItemExtraSnapshot.findMany({
        where:{orderItem:{orderId:id},extraId:{not:null},stockDeducted:false},
        include:{extra:{select:{id:true,inventoryMode:true,stock:true}}},
      })
      : [];
    const confirmationAddons = confirmingPendingOrder
      ? await tx.orderItemAddon.findMany({
        where:{orderItem:{orderId:id},addonId:{not:null},stockDeducted:false},
        select:{id:true,addonId:true,quantity:true},
      })
      : [];
    const lockedProducts = new Map();
    for (const item of confirmationItems.sort(byProduct)) {
      const [product] = await lockProduct(tx, item.productId);
      if (!product) throw new OrderError(404, "Product not found");
      lockedProducts.set(item.productId, product);
      if (item.stockDeducted) continue;
      if (!product.available) {
        throw new OrderError(409, "A product in your basket is no longer available.");
      }
      if (product.inventoryMode === "TRACK_STOCK" && product.stock < await pendingQuantity(tx, item.productId)) {
        throw new OrderError(409, "Insufficient stock. Review your basket and try again.");
      }
    }
    const confirmationAddonIds=[...new Set(confirmationAddons.map(snapshot=>snapshot.addonId))].sort();
    if(confirmationAddonIds.length){
      await tx.$queryRaw`
        SELECT "id" FROM "Addon"
        WHERE "id" IN (${Prisma.join(confirmationAddonIds)})
        ORDER BY "id"
        FOR UPDATE
      `;
    }
    const confirmationAddonRecords=confirmationAddonIds.length?await tx.addon.findMany({
      where:{id:{in:confirmationAddonIds}},
      select:{id:true,inventoryMode:true,stock:true},
    }):[];
    const confirmationAddonById=new Map(confirmationAddonRecords.map(addon=>[addon.id,addon]));
    const trackedAddons=confirmationAddonRecords.filter(addon=>addon.inventoryMode==="TRACK_STOCK");
    for(const addon of trackedAddons){
      const reserved=await tx.orderItemAddon.aggregate({
        where:{addonId:addon.id,stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
        _sum:{quantity:true},
      });
      if(addon.stock<(reserved._sum.quantity??0)){
        throw new OrderError(409,"An add-on has insufficient stock. Review pending orders and try again.");
      }
    }
    const trackedExtras=[...new Map(confirmationExtras
      .filter(snapshot=>snapshot.extra?.inventoryMode==="TRACK_STOCK")
      .map(snapshot=>[snapshot.extra.id,snapshot.extra])).values()].sort((a,b)=>a.id.localeCompare(b.id));
    for(const extra of trackedExtras){
      await tx.$queryRaw`SELECT "id" FROM "Extra" WHERE "id" = ${extra.id} FOR UPDATE`;
      const reserved=await tx.orderItemExtraSnapshot.aggregate({
        where:{extraId:extra.id,stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
        _sum:{quantity:true},
      });
      if(extra.stock<(reserved._sum.quantity??0)){
        throw new OrderError(409,"An Extra has insufficient stock. Review pending orders and try again.");
      }
    }

    const claimed = await tx.order.updateMany({where:{id, status:current.status}, data:{status}});
    if (!claimed.count) {
      const order = await tx.order.findUniqueOrThrow({
        where:{id},
        include:{statusHistory:{select:{status:true,createdAt:true},orderBy:{createdAt:"asc"}}},
      });
      if (status === "CANCELLED" && order.status === status) return {order};
      throw new OrderError(409, "Order status changed. Refresh and try again.");
    }
    const actorId=actor.sub||actor.id||null;
    await tx.orderStatusHistory.create({
      data:{orderId:id,status,actorId,actorRole:actor.role||null},
    });
    const order = await tx.order.findUniqueOrThrow({
      where:{id},
      include:{statusHistory:{select:{status:true,createdAt:true},orderBy:{createdAt:"asc"}}},
    });

    if (confirmingPendingOrder) {
      for (const item of confirmationItems) {
        const product = lockedProducts.get(item.productId);
        if (!item.stockDeducted && product.inventoryMode === "TRACK_STOCK") {
          await tx.product.update({where:{id:item.productId}, data:{stock:{decrement:item.quantity}}});
          await tx.orderItem.update({where:{id:item.id}, data:{stockDeducted:true}});
        }
      }
      for(const snapshot of confirmationExtras){
        if(snapshot.extra?.inventoryMode==="TRACK_STOCK"){
          await tx.extra.update({where:{id:snapshot.extra.id},data:{stock:{decrement:snapshot.quantity}}});
          await tx.orderItemExtraSnapshot.update({where:{id:snapshot.id},data:{stockDeducted:true}});
        }
      }
      for(const snapshot of confirmationAddons){
        const addon=confirmationAddonById.get(snapshot.addonId);
        if(addon?.inventoryMode==="TRACK_STOCK"){
          await tx.addon.update({where:{id:addon.id},data:{stock:{decrement:snapshot.quantity}}});
          await tx.orderItemAddon.update({where:{id:snapshot.id},data:{stockDeducted:true}});
        }
      }
    }

    if (status === "CANCELLED") {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${order.userId} FOR UPDATE`;
      const items = await tx.orderItem.findMany({where:{orderId:id, stockDeducted:true}});
      for (const {productId, quantity} of items.sort(byProduct)) {
        await lockProduct(tx, productId);
        await tx.product.update({where:{id:productId}, data:{stock:{increment:quantity}}});
      }
      const addonSnapshots=await tx.orderItemAddon.findMany({
        where:{stockDeducted:true,orderItem:{orderId:id},addonId:{not:null}},
        select:{id:true,addonId:true,quantity:true},
      });
      const addonIds=[...new Set(addonSnapshots.map(snapshot=>snapshot.addonId))].sort();
      if(addonIds.length){
        await tx.$queryRaw`
          SELECT "id" FROM "Addon"
          WHERE "id" IN (${Prisma.join(addonIds)})
          ORDER BY "id"
          FOR UPDATE
        `;
      }
      const addons=addonIds.length?await tx.addon.findMany({
        where:{id:{in:addonIds}},select:{id:true,inventoryMode:true},
      }):[];
      const addonById=new Map(addons.map(addon=>[addon.id,addon]));
      for(const snapshot of addonSnapshots){
        const addon=addonById.get(snapshot.addonId);
        if(addon?.inventoryMode==="TRACK_STOCK"){
          await tx.addon.update({where:{id:addon.id},data:{stock:{increment:snapshot.quantity}}});
        }
        await tx.orderItemAddon.update({where:{id:snapshot.id},data:{stockDeducted:false}});
      }
      const extraSnapshots=await tx.orderItemExtraSnapshot.findMany({
        where:{stockDeducted:true,orderItem:{orderId:id},extraId:{not:null}},
        select:{id:true,extraId:true,quantity:true},
      });
      const extraIds=[...new Set(extraSnapshots.map(snapshot=>snapshot.extraId))].sort();
      for(const extraId of extraIds){
        await tx.$queryRaw`SELECT "id" FROM "Extra" WHERE "id" = ${extraId} FOR UPDATE`;
      }
      for(const snapshot of extraSnapshots){
        await tx.extra.update({where:{id:snapshot.extraId},data:{stock:{increment:snapshot.quantity}}});
        await tx.orderItemExtraSnapshot.update({where:{id:snapshot.id},data:{stockDeducted:false}});
      }
      if (order.couponId && !order.couponUsageReleased) {
        const released = await tx.order.updateMany({
          where:{id,couponUsageReleased:false},
          data:{couponUsageReleased:true},
        });
        if (released.count) {
          const coupon = await tx.coupon.updateMany({
            where:{id:order.couponId,usedCount:{gt:0}},
            data:{usedCount:{decrement:1}},
          });
          if (!coupon.count) throw new Error("Coupon usage count is inconsistent");
        }
      }
      const redemption=await tx.loyaltyTransaction.findUnique({
        where:{orderId_kind:{orderId:id,kind:"REDEEM"}},
      });
      if(redemption&&redemption.points<0) {
        await tx.loyaltyTransaction.create({data:{
          userId:order.userId,orderId:id,kind:"REVERSAL",points:-redemption.points,
          amount:redemption.amount,reason:"Cancelled order points reversal",
        }});
      }
    }
    if(status==="DELIVERED") {
      const feature=await getFeatureSetting(tx,"loyalty_points");
      if(feature?.enabled&&feature.config.eligibleStatuses.includes(status)) {
        const config=feature.config;
        const eligibleAmount=order.subtotal.minus(order.discountAmount.minus(order.loyaltyDiscountAmount));
        if(eligibleAmount.gte(config.minimumOrderAmount)) {
          const earned=Math.floor(eligibleAmount.div(config.spendAmount).toNumber())*config.pointsPerSpend;
          if(earned>0) {
            const expiresAt=Number.isInteger(config.expirationDays)&&config.expirationDays>0
              ?new Date(Date.now()+config.expirationDays*86400000):null;
            await tx.loyaltyTransaction.create({data:{
              userId:order.userId,orderId:id,kind:"EARN",points:earned,amount:eligibleAmount,
              reason:"Points earned for delivered order",expiresAt,
            }});
          }
        }
      }
    }
    const message = `Order ${order.orderNumber} is now ${status.toLowerCase().replaceAll("_", " ")}`;
    await tx.notification.create({data:{userId:order.userId, title:"Order update", message}});
    return {order, message};
}

function changeOrderStatus(actor, orderId, input) {
  const id = z.string().uuid().parse(orderId);
  const {status} = statusInput.parse(input);
  return transaction(tx=>updateOrderStatus(tx,actor,id,status));
}

module.exports = {quote, checkout, createPaymobIntention, processPaymobWebhook, changeOrderStatus, OrderError};
