const {randomUUID} = require("node:crypto");
const {Prisma} = require("@prisma/client");
const {z} = require("zod");
const db = require("./db");
const {getPaymobConfig,createIntention,checkoutUrl:buildCheckoutUrl}=require("./paymob");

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
  }).strict().superRefine((item, context) => {
    if (new Set(item.addonIds).size !== item.addonIds.length) {
      context.addIssue({code:"custom",path:["addonIds"],message:"An add-on can only be selected once per product."});
    }
  });
const lineKey = item => `${item.productId}:${item.addonIds.join(",")}`;
const itemsInput = z.array(itemInput).min(1).max(100).refine(
  items => new Set(items.map(lineKey)).size === items.length,
  "Combine identical product and add-on selections into one cart line",
);
const couponCodeInput = z.string().trim().max(32).transform(code => code.toUpperCase()).optional();
const quoteInput = z.object({
  items:itemsInput,
  deliveryZoneId:z.string().uuid().transform(id=>id.toLowerCase()),
  couponCode:couponCodeInput,
});
const checkoutInput = z.object({
  items:itemsInput,
  deliveryZoneId:z.string().uuid().transform(id=>id.toLowerCase()),
  couponCode:couponCodeInput,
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
const statusInput = z.object({
  status:z.enum(["CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
});
const transaction = fn => db.$transaction(fn, {isolationLevel:"ReadCommitted"});
const byProduct = (a, b) => a.productId.localeCompare(b.productId) ||
  a.addonIds.join(",").localeCompare(b.addonIds.join(","));
function requestedQuantities(items) {
  const quantities = new Map();
  for (const item of items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  return quantities;
}
async function selectedAddons(tx, items) {
  const addonIds = [...new Set(items.flatMap(item => item.addonIds))];
  if (!addonIds.length) return new Map(items.map(item => [lineKey(item), []]));
  const settings = await tx.addonSettings.findUnique({
    where:{id:"global"},
    select:{enabled:true},
  });
  if (!settings?.enabled) throw new OrderError(409, "Add-ons are currently unavailable.");
  await tx.$queryRaw`
    SELECT "id" FROM "Addon"
    WHERE "id" IN (${Prisma.join(addonIds)})
    FOR SHARE
  `;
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
  return result;
}
function pricedLine(item, product, addons) {
  const addonTotal = addons.reduce((sum, addon) => sum.plus(addon.price), new Prisma.Decimal(0));
  return {
    ...item,
    unitPrice:product.price,
    lineTotal:product.price.plus(addonTotal).times(item.quantity),
    addons:{create:addons.map(addon => ({addonId:addon.id,name:addon.name,price:addon.price}))},
  };
}
const lockProduct = (tx, id) => tx.$queryRaw`
  SELECT "id", "available", "stock", "inventoryMode", "price"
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

async function getOrderPricing(tx, subtotal, deliveryZoneId, couponCode, lockCoupon=false) {
  const zone = await tx.deliveryZone.findFirst({where:{id:deliveryZoneId,active:true}});
  if (!zone) throw new OrderError(409, "The selected delivery area is no longer available.");

  const deliveryFee = subtotal.gte(zone.threshold) ? zone.feeAtOrAboveThreshold : zone.feeBelowThreshold;
  let coupon = null;
  let discountAmount = new Prisma.Decimal(0);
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
    discountAmount = requestedDiscount.gte(subtotal) ? subtotal : requestedDiscount;
  }

  const total = subtotal.minus(discountAmount).plus(deliveryFee);
  if (total.gt("99999999.99")) throw new OrderError(400, "Order total exceeds the supported limit");
  return {zone,coupon,deliveryFee,discountAmount,total};
}

function quote(input) {
  const data = quoteInput.parse(input);
  return transaction(async tx => {
    const products = await tx.product.findMany({
      where:{id:{in:[...new Set(data.items.map(item=>item.productId))]}},
      select:{id:true,available:true,stock:true,inventoryMode:true,price:true},
    });
    const productById = new Map(products.map(product=>[product.id,product]));
    const addonsByLine = await selectedAddons(tx, data.items);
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
      pricedLine(item, productById.get(item.productId), addonsByLine.get(lineKey(item))));
    const subtotal = lines.reduce((sum,line)=>sum.plus(line.lineTotal),new Prisma.Decimal(0));
    const pricing = await getOrderPricing(tx,subtotal,data.deliveryZoneId,data.couponCode);
    return {
      subtotal,
      deliveryFee:pricing.deliveryFee,
      discountAmount:pricing.discountAmount,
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
    const customer = await tx.user.findUnique({where:{id:userId}, select:{role:true}});
    if (customer?.role !== "CUSTOMER") throw new OrderError(403, "Customer account required");
    await tx.user.update({where:{id:userId},data:{phone:data.phoneNumber}});
    const addonsByLine = await selectedAddons(tx, data.items);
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
    const lines = data.items.sort(byProduct).map(item =>
      pricedLine(item, productsById.get(item.productId), addonsByLine.get(lineKey(item))));
    const subtotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Prisma.Decimal(0));
    const pricing = await getOrderPricing(tx,subtotal,data.deliveryZoneId,data.couponCode,true);
    const orderNumber = `FO-${randomUUID()}`;
    const address = await tx.address.create({data:{...data.address,city:pricing.zone.name,userId}});
    const order = await tx.order.create({
      data:{
        orderNumber, userId, addressId:address.id, subtotal,
        deliveryFee:pricing.deliveryFee, discountAmount:pricing.discountAmount, total:pricing.total,
        deliveryZoneId:pricing.zone.id, couponId:pricing.coupon?.id, couponCode:pricing.coupon?.code,
        paymentMethod:data.paymentMethod, notes:data.notes,
        items:{create:lines},
        payment:{create:{method:data.paymentMethod, amount:pricing.total}},
      },
      include:{items:{include:{product:true,addons:true}}, payment:true, address:true, deliveryZone:true},
    });
    if (pricing.coupon) {
      await tx.coupon.update({where:{id:pricing.coupon.id},data:{usedCount:{increment:1}}});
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
  const nextState=obj.pending===true?"PENDING":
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
    if (!transitions[current.status].includes(status)) throw new OrderError(409, "Invalid order status transition");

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

    const claimed = await tx.order.updateMany({where:{id, status:current.status}, data:{status}});
    const order = await tx.order.findUniqueOrThrow({where:{id}});
    if (!claimed.count) {
      if (status === "CANCELLED" && order.status === status) return {order};
      throw new OrderError(409, "Order status changed. Refresh and try again.");
    }

    if (confirmingPendingOrder) {
      for (const item of confirmationItems) {
        const product = lockedProducts.get(item.productId);
        if (!item.stockDeducted && product.inventoryMode === "TRACK_STOCK") {
          await tx.product.update({where:{id:item.productId}, data:{stock:{decrement:item.quantity}}});
          await tx.orderItem.update({where:{id:item.id}, data:{stockDeducted:true}});
        }
      }
    }

    if (status === "CANCELLED") {
      const items = await tx.orderItem.findMany({where:{orderId:id, stockDeducted:true}});
      for (const {productId, quantity} of items.sort(byProduct)) {
        await lockProduct(tx, productId);
        await tx.product.update({where:{id:productId}, data:{stock:{increment:quantity}}});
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
