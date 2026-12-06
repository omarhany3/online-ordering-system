require("dotenv").config();
const express=require("express"),cors=require("cors"),helmet=require("helmet"),rateLimit=require("express-rate-limit"),bcrypt=require("bcryptjs"),{z}=require("zod"),{Prisma}=require("@prisma/client");
const db=require("./db"),{sign,refresh,hash,auth,optionalAuth,roles}=require("./auth");
const {quote, checkout, createPaymobIntention, processPaymobWebhook, changeOrderStatus, OrderError} = require("./order-service");
const {PaymobError,getPaymobConfig,verifyTransactionHmac} = require("./paymob");
const advancedFeatures=require("./advanced-features");
const app=express();
if(process.env.TRUST_PROXY_HOPS!==undefined){
 const trustProxyHops=Number(process.env.TRUST_PROXY_HOPS);
 if(!Number.isSafeInteger(trustProxyHops)||trustProxyHops<1)throw new Error("TRUST_PROXY_HOPS must be a positive integer");
 app.set("trust proxy",trustProxyHops);
}
app.use(helmet());app.use(cors({origin:(process.env.CLIENT_URL||"http://localhost:5173").split(","),credentials:true}));app.use(express.json({limit:"2mb"}));app.use(rateLimit({windowMs:900000,limit:300}));
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const contactLimiter=rateLimit({windowMs:900000,limit:5,standardHeaders:true,legacyHeaders:false,message:{message:"Too many contact submissions. Please try again later."}});
app.get("/api/health",(req,res)=>res.json({status:"ok"}));
const contactMessageInput=z.object({
 name:z.string().trim().min(2).max(100),
 email:z.string().trim().max(254).email(),
 subject:z.string().trim().min(3).max(160),
 message:z.string().trim().min(10).max(5000),
}).strict();
app.post("/api/v1/contact",contactLimiter,wrap(async(req,res)=>{
 const data=contactMessageInput.parse(req.body);
 await db.contactMessage.create({data:{...data,email:data.email.toLowerCase()}});
 res.status(201).json({message:"Your message was submitted."});
}));
app.post("/api/v1/auth/register",wrap(async(req,res)=>{const d=z.object({name:z.string().min(2),email:z.string().email(),password:z.string().min(8)}).parse(req.body);const u=await db.user.create({data:{name:d.name,email:d.email.toLowerCase(),passwordHash:await bcrypt.hash(d.password,12)}});const user={id:u.id,name:u.name,email:u.email,role:u.role};const a=sign(user),r=refresh(user);await db.refreshToken.create({data:{tokenHash:hash(r),userId:u.id,expiresAt:new Date(Date.now()+604800000)}});res.status(201).json({user,accessToken:a,refreshToken:r})}));
app.post("/api/v1/auth/login",wrap(async(req,res)=>{const d=z.object({email:z.string().email(),password:z.string().min(1)}).parse(req.body);const u=await db.user.findUnique({where:{email:d.email.toLowerCase()}});if(!u||!await bcrypt.compare(d.password,u.passwordHash))return res.status(401).json({message:"Email or password is incorrect"});const user={id:u.id,name:u.name,email:u.email,role:u.role},a=sign(user),r=refresh(user);await db.refreshToken.create({data:{tokenHash:hash(r),userId:u.id,expiresAt:new Date(Date.now()+604800000)}});res.json({user,accessToken:a,refreshToken:r})}));
app.post("/api/v1/auth/refresh",wrap(async(req,res)=>{
 const token=req.body.refreshToken;
 if(!token)return res.status(400).json({message:"Refresh token required"});
 let payload;
 try{payload=require("jsonwebtoken").verify(token,process.env.JWT_REFRESH_SECRET,{algorithms:["HS256"]})}
 catch{return res.status(401).json({message:"Invalid refresh token"})}
 if(payload.type!=="refresh"||typeof payload.sub!=="string")return res.status(401).json({message:"Invalid refresh token"});
 const rotated=await db.$transaction(async tx=>{
  const now=new Date();
  const claimed=await tx.refreshToken.updateMany({where:{tokenHash:hash(token),revokedAt:null,expiresAt:{gt:now}},data:{revokedAt:now}});
  if(!claimed.count)return null;
  const u=await tx.user.findUnique({where:{id:payload.sub},select:{id:true,name:true,email:true,role:true}});
  if(!u)return null;
  const accessToken=sign(u),refreshToken=refresh(u);
  await tx.refreshToken.create({data:{tokenHash:hash(refreshToken),userId:u.id,expiresAt:new Date(Date.now()+604800000)}});
  return {user:u,accessToken,refreshToken};
 });
 if(!rotated)return res.status(401).json({message:"Refresh token expired, revoked or already used"});
 res.json(rotated);
}));
app.post("/api/v1/auth/logout",wrap(async(req,res)=>{if(req.body.refreshToken)await db.refreshToken.updateMany({where:{tokenHash:hash(req.body.refreshToken),revokedAt:null},data:{revokedAt:new Date()}});res.json({message:"Logged out"})}));
const accountSelect={id:true,name:true,email:true,role:true,phone:true};
const accountProfileInput=z.object({
 name:z.string().trim().min(2).max(100),
 email:z.string().trim().max(254).email(),
 phone:z.string().trim().max(40).nullable().optional(),
 currentPassword:z.string().min(1).max(200).optional(),
}).strict();
const accountPasswordInput=z.object({
 currentPassword:z.string().min(1).max(200),
 newPassword:z.string().min(8).max(200),
}).strict();
app.get("/api/v1/auth/me",auth,wrap(async(req,res)=>{
 const user=await db.user.findUnique({where:{id:req.user.sub},select:accountSelect});
 res.json({user});
}));
app.patch("/api/v1/auth/profile",auth,wrap(async(req,res)=>{
 const data=accountProfileInput.parse(req.body);
 const current=await db.user.findUnique({where:{id:req.user.sub},select:{email:true,passwordHash:true}});
 if(!current)return res.status(404).json({message:"Record not found"});
 const email=data.email.toLowerCase();
 if(email!==current.email&&(!data.currentPassword||!await bcrypt.compare(data.currentPassword,current.passwordHash))){
  return res.status(403).json({message:"Current password is incorrect."});
 }
 const user=await db.user.update({
  where:{id:req.user.sub},
  data:{
   name:data.name,
   email,
   ...(data.phone===undefined?{}:{phone:data.phone||null}),
  },
  select:accountSelect,
 });
 res.json({user});
}));
app.patch("/api/v1/auth/password",auth,wrap(async(req,res)=>{
 const data=accountPasswordInput.parse(req.body);
 const current=await db.user.findUnique({where:{id:req.user.sub},select:{id:true,passwordHash:true}});
 if(!current||!await bcrypt.compare(data.currentPassword,current.passwordHash)){
  return res.status(403).json({message:"Current password is incorrect."});
 }
 const passwordHash=await bcrypt.hash(data.newPassword,12);
 const session=await db.$transaction(async tx=>{
  const user=await tx.user.update({
   where:{id:req.user.sub},
   data:{passwordHash},
   select:accountSelect,
  });
  const now=new Date();
  await tx.refreshToken.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:now}});
  const accessToken=sign(user),refreshToken=refresh(user);
  await tx.refreshToken.create({data:{tokenHash:hash(refreshToken),userId:user.id,expiresAt:new Date(Date.now()+604800000)}});
  return {user,accessToken,refreshToken};
 });
 res.json(session);
}));
app.get("/api/v1/categories",wrap(async(req,res)=>res.json({categories:await db.category.findMany({orderBy:{name:"asc"}})})));
app.post("/api/v1/categories",auth,roles("ADMIN"),wrap(async(req,res)=>{const d=z.object({name:z.string().trim().min(2).max(120),slug:z.string().trim().max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)}).strict().parse(req.body);res.status(201).json({category:await db.category.create({data:d})})}));
const categoryId = z.string().uuid();
const categoryUpdate = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  slug: z.string().max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
}).strict().refine(data => Object.keys(data).length > 0, "Provide at least one field");
app.patch("/api/v1/categories/:id", auth, roles("ADMIN"), wrap(async (req, res) => {
  const id = categoryId.parse(req.params.id);
  const category = await db.category.update({where:{id}, data:categoryUpdate.parse(req.body)});
  res.json({category});
}));
app.delete("/api/v1/categories/:id", auth, roles("ADMIN"), wrap(async (req, res) => {
  const id = categoryId.parse(req.params.id);
  try {
    await db.category.delete({where:{id}});
  } catch (error) {
    if (error.code === "P2003") {
      return res.status(409).json({message:"Reassign the products in this category before deleting it"});
    }
    throw error;
  }
  res.sendStatus(204);
}));
const nonnegativeMoney=z.coerce.number().finite().min(0).max(99999999.99);
const deliveryZoneCreate=z.object({
 name:z.string().trim().min(2).max(120),
 threshold:nonnegativeMoney.default(500),
 feeBelowThreshold:nonnegativeMoney,
 feeAtOrAboveThreshold:nonnegativeMoney,
}).strict();
const deliveryZoneUpdate=z.object({
 name:z.string().trim().min(2).max(120).optional(),
 threshold:nonnegativeMoney.optional(),
 feeBelowThreshold:nonnegativeMoney.optional(),
 feeAtOrAboveThreshold:nonnegativeMoney.optional(),
 active:z.boolean().optional(),
}).strict().refine(data=>Object.keys(data).length>0,"Provide at least one field");
app.get("/api/v1/delivery-zones",wrap(async(req,res)=>{
 res.json({items:await db.deliveryZone.findMany({where:{active:true},orderBy:{name:"asc"}})});
}));
app.get("/api/v1/delivery-zones/all",auth,roles("ADMIN"),wrap(async(req,res)=>{
 res.json({items:await db.deliveryZone.findMany({orderBy:{name:"asc"}})});
}));
app.post("/api/v1/delivery-zones",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const zone=await db.deliveryZone.create({data:deliveryZoneCreate.parse(req.body)});
 res.status(201).json({zone});
}));
app.patch("/api/v1/delivery-zones/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const zone=await db.deliveryZone.update({where:{id},data:deliveryZoneUpdate.parse(req.body)});
 res.json({zone});
}));
const couponCode=z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/).transform(code=>code.toUpperCase());
const couponFields={
 code:couponCode,
 discountType:z.enum(["PERCENTAGE","FIXED_AMOUNT"]),
 discountValue:z.coerce.number().finite().positive().max(99999999.99),
 expiresAt:z.coerce.date().refine(date=>date>new Date(),"Coupon expiry must be in the future"),
 maxUses:z.union([z.coerce.number().int().positive(),z.null()]),
};
const couponCreate=z.object(couponFields).strict().superRefine((data,context)=>{
 if(data.discountType==="PERCENTAGE"&&data.discountValue>100)context.addIssue({code:"custom",path:["discountValue"],message:"Percentage discounts cannot exceed 100"});
});
const couponUpdate=z.object({
 code:couponFields.code.optional(),
 discountType:couponFields.discountType.optional(),
 discountValue:couponFields.discountValue.optional(),
 expiresAt:couponFields.expiresAt.optional(),
 maxUses:couponFields.maxUses.optional(),
 active:z.boolean().optional(),
}).strict().refine(data=>Object.keys(data).length>0,"Provide at least one field");
app.get("/api/v1/coupons/all",auth,roles("ADMIN"),wrap(async(req,res)=>{
 res.json({items:await db.coupon.findMany({orderBy:{createdAt:"desc"}})});
}));
app.post("/api/v1/coupons",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const coupon=await db.coupon.create({data:couponCreate.parse(req.body)});
 res.status(201).json({coupon});
}));
app.patch("/api/v1/coupons/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const data=couponUpdate.parse(req.body);
 const result=await db.$transaction(async tx=>{
  const [locked]=await tx.$queryRaw`SELECT "id" FROM "Coupon" WHERE "id" = ${id} FOR UPDATE`;
  if(!locked)return {notFound:true};
  const current=await tx.coupon.findUniqueOrThrow({where:{id}});
  const discountType=data.discountType??current.discountType;
  const discountValue=data.discountValue??Number(current.discountValue);
  if(discountType==="PERCENTAGE"&&discountValue>100)return {invalidPercentage:true};
  const maxUses=data.maxUses===undefined?current.maxUses:data.maxUses;
  if(maxUses!==null&&maxUses<current.usedCount)return {usageLimit:true};
  return {coupon:await tx.coupon.update({where:{id},data})};
 });
 if(result.notFound)return res.status(404).json({message:"Record not found"});
 if(result.invalidPercentage)return res.status(400).json({message:"Percentage discounts cannot exceed 100"});
 if(result.usageLimit)return res.status(409).json({message:"The usage limit cannot be lower than the number of redemptions."});
 res.json({coupon:result.coupon});
}));
const productListQuery=z.object({
 page:z.coerce.number().int().min(1).max(1000000).default(1),
 limit:z.coerce.number().int().min(1).max(50).default(12),
 search:z.string().max(120).default(""),
 categoryId:z.string().uuid().optional(),
 sortBy:z.enum(["newest","price_asc","price_desc","most_ordered"]).default("newest"),
}).strict();
async function addAvailableStock(products, includeReservations=false){
 const tracked=products.filter(product=>product.inventoryMode==="TRACK_STOCK");
 const reservations=tracked.length?await db.orderItem.groupBy({
  by:["productId"],
  where:{productId:{in:tracked.map(product=>product.id)},stockDeducted:false,order:{status:"PENDING"}},
  _sum:{quantity:true},
 }):[];
 const reservedByProduct=new Map(reservations.map(item=>[item.productId,item._sum.quantity||0]));
 return products.map(product=>{
  const reservedStock=product.inventoryMode==="TRACK_STOCK"?(reservedByProduct.get(product.id)||0):0;
  const availableStock=product.inventoryMode==="TRACK_STOCK"?Math.max(0,product.stock-reservedStock):null;
  if(includeReservations)return {...product,availableStock,reservedStock};
  return {...product,stock:availableStock,availableStock};
 });
}
async function addReviewSummaries(products){
 if(!products.length)return products;
 const feature=await db.featureSetting.findUnique({
 where:{key:"customer_reviews"},
 select:{enabled:true},
 });
 if(!feature?.enabled)return products.map(product=>({...product,reviewCount:0,averageRating:null}));
 const summaries=await db.productReview.groupBy({
 by:["productId"],
 where:{productId:{in:products.map(product=>product.id)},status:"PUBLISHED"},
 _avg:{rating:true},
 _count:{_all:true},
 });
 const byProduct=new Map(summaries.map(summary=>[summary.productId,{
 reviewCount:summary._count._all,
 averageRating:summary._avg.rating===null?null:Number(summary._avg.rating),
 }]));
 return products.map(product=>({...product,...(byProduct.get(product.id)||{reviewCount:0,averageRating:null})}));
}
app.get("/api/v1/products",wrap(async(req,res)=>{
 const {page,limit,search,categoryId,sortBy}=productListQuery.parse(req.query);
 const where={available:true,...(categoryId?{categoryId}:{}),...(search?{name:{contains:search,mode:"insensitive"}}:{})};
 const orderBy=sortBy==="price_asc"
  ?[{price:"asc"},{createdAt:"desc"},{id:"asc"}]
  :sortBy==="price_desc"
   ?[{price:"desc"},{createdAt:"desc"},{id:"asc"}]
   :[{createdAt:"desc"},{id:"asc"}];
 const itemsPromise=sortBy==="most_ordered"?(async()=>{
  const filters=[Prisma.sql`p."available" = true`];
  if(categoryId)filters.push(Prisma.sql`p."categoryId" = ${categoryId}`);
  if(search)filters.push(Prisma.sql`STRPOS(LOWER(p."name"), LOWER(${search})) > 0`);
  const orderedProducts=await db.$queryRaw`
   SELECT p."id"
   FROM "Product" p
   LEFT JOIN (
    SELECT oi."productId",SUM(oi."quantity") AS "unitsOrdered"
    FROM "OrderItem" oi
    INNER JOIN "Order" o ON o."id" = oi."orderId"
    WHERE o."status" <> 'CANCELLED'
    GROUP BY oi."productId"
   ) popularity ON popularity."productId" = p."id"
   WHERE ${Prisma.join(filters," AND ")}
   ORDER BY COALESCE(popularity."unitsOrdered",0) DESC,
    CASE WHEN popularity."unitsOrdered" IS NULL THEN p."createdAt" END ASC,
    p."createdAt" DESC,p."id" ASC
   LIMIT ${limit} OFFSET ${(page-1)*limit}
  `;
  const products=await db.product.findMany({
   where:{...where,id:{in:orderedProducts.map(product=>product.id)}},
   include:{category:true},
  });
  const productsById=new Map(products.map(product=>[product.id,product]));
  return orderedProducts.map(({id})=>productsById.get(id)).filter(Boolean);
 })():db.product.findMany({where,include:{category:true},skip:(page-1)*limit,take:limit,orderBy});
 const [items,total]=await Promise.all([
  itemsPromise,
  db.product.count({where}),
 ]);
 const featureSettings=await db.featureSetting.findMany({
  where:{key:{in:["product_variants","meal_customization"]},enabled:true},
  select:{key:true},
 });
 const enabledKinds=featureSettings.map(feature=>feature.key==="product_variants"?"VARIANT":"CUSTOMIZATION");
 const optionGroups=items.length&&enabledKinds.length?await db.productOptionGroup.findMany({
  where:{active:true,kind:{in:enabledKinds},options:{some:{active:true}},OR:[
   {scope:"ALL_PRODUCTS"},
   {scope:"SELECTED_PRODUCTS",productAssignments:{some:{productId:{in:items.map(item=>item.id)}}}},
   {scope:"SELECTED_CATEGORIES",categoryAssignments:{some:{categoryId:{in:[...new Set(items.map(item=>item.categoryId))]}}}},
  ]},
  include:{
   productAssignments:{where:{productId:{in:items.map(item=>item.id)}},select:{productId:true}},
   categoryAssignments:{select:{categoryId:true}},
  },
 }):[];
 const hasOptions=product=>optionGroups.some(group=>
  group.scope==="ALL_PRODUCTS"||
  (group.scope==="SELECTED_PRODUCTS"&&group.productAssignments.some(assignment=>assignment.productId===product.id))||
  (group.scope==="SELECTED_CATEGORIES"&&group.categoryAssignments.some(assignment=>assignment.categoryId===product.categoryId))
 );
 const itemsWithReviews=await addReviewSummaries(items);
 res.json({items:await addAvailableStock(itemsWithReviews.map(item=>({...item,hasConfigurableOptions:hasOptions(item)}))),pagination:{page,limit,total,pages:Math.ceil(total/limit)}});
}));
app.get("/api/v1/products/all",auth,roles("ADMIN","STAFF"),wrap(async(req,res)=>{
 const products=await db.product.findMany({include:{category:true}});
 res.json({items:await addAvailableStock(products,true)});
}));
async function getApplicableAddons(productId){
 const settings=await db.addonSettings.findUnique({where:{id:"global"},select:{enabled:true}});
 if(!settings?.enabled)return [];
 const addons=await db.addon.findMany({
  where:{active:true,OR:[{availableForAll:true},{productAssignments:{some:{productId}}}]},
  orderBy:[{name:"asc"},{id:"asc"}],
  select:{id:true,name:true,description:true,price:true,imageUrl:true,inventoryMode:true,stock:true},
 });
 const trackedIds=addons.filter(addon=>addon.inventoryMode==="TRACK_STOCK").map(addon=>addon.id);
 const reservations=trackedIds.length?await db.orderItemAddon.groupBy({
  by:["addonId"],
  where:{addonId:{in:trackedIds},stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
  _sum:{quantity:true},
 }):[];
 const reservedByAddon=new Map(reservations.map(item=>[item.addonId,item._sum.quantity??0]));
 return addons.flatMap(addon=>{
  if(addon.inventoryMode!=="TRACK_STOCK")return [{...addon,availableStock:null}];
  const availableStock=Math.max(0,addon.stock-(reservedByAddon.get(addon.id)??0));
  return availableStock>0?[{...addon,availableStock}]:[];
 });
}
async function getApplicableExtras(product){
 const settings=await db.extraSettings.findUnique({where:{id:"global"},select:{enabled:true}});
 if(!settings?.enabled)return [];
 const extras=await db.extra.findMany({
  where:{active:true,available:true,OR:[
   {scope:"ALL_PRODUCTS"},
   {scope:"SELECTED_PRODUCTS",productAssignments:{some:{productId:product.id}}},
   {scope:"SELECTED_CATEGORIES",categoryAssignments:{some:{categoryId:product.categoryId}}},
  ]},
  orderBy:[{categoryNameEn:"asc"},{displayOrder:"asc"},{nameEn:"asc"},{id:"asc"}],
  select:{
   id:true,nameEn:true,nameAr:true,descriptionEn:true,descriptionAr:true,
   categoryNameEn:true,categoryNameAr:true,price:true,imageUrl:true,
   inventoryMode:true,stock:true,displayOrder:true,
  },
 });
 const trackedIds=extras.filter(extra=>extra.inventoryMode==="TRACK_STOCK").map(extra=>extra.id);
 const reservations=trackedIds.length?await db.orderItemExtraSnapshot.groupBy({
  by:["extraId"],
  where:{extraId:{in:trackedIds},stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
  _sum:{quantity:true},
 }):[];
 const reservedByExtra=new Map(reservations.map(item=>[item.extraId,item._sum.quantity??0]));
 return extras.flatMap(extra=>{
  if(extra.inventoryMode!=="TRACK_STOCK")return [{...extra,availableStock:null}];
  const availableStock=Math.max(0,extra.stock-(reservedByExtra.get(extra.id)??0));
  return availableStock>0?[{...extra,availableStock}]:[];
 });
}
app.get("/api/v1/extras",wrap(async(req,res)=>{
 const productId=z.string().uuid().parse(req.query.productId);
 const product=await db.product.findFirst({where:{id:productId,available:true},select:{id:true,categoryId:true}});
 if(!product)return res.status(404).json({message:"Product not found"});
 const settings=await db.extraSettings.findUnique({where:{id:"global"},select:{enabled:true}});
 res.json({enabled:settings?.enabled??false,items:settings?.enabled?await getApplicableExtras(product):[]});
}));
app.get("/api/v1/products/:id",wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const product=await db.product.findFirst({where:{id,available:true},include:{category:true}});
 if(!product)return res.status(404).json({message:"Product not found"});
 const [productWithStock]=await addAvailableStock([product]);
 const [productWithReviews]=await addReviewSummaries([productWithStock]);
 const addons=await getApplicableAddons(id);
 const extras=await getApplicableExtras(product);
 const features=await db.featureSetting.findMany({
  where:{key:{in:["product_variants","meal_customization"]}},
  select:{key:true,enabled:true,config:true},
 });
 const enabledKinds=features.filter(feature=>feature.enabled).map(feature=>feature.key==="product_variants"?"VARIANT":"CUSTOMIZATION");
 const optionGroups=enabledKinds.length?await db.productOptionGroup.findMany({
  where:{active:true,kind:{in:enabledKinds},options:{some:{active:true}},OR:[
   {scope:"ALL_PRODUCTS"},
   {scope:"SELECTED_PRODUCTS",productAssignments:{some:{productId:id}}},
   {scope:"SELECTED_CATEGORIES",categoryAssignments:{some:{categoryId:product.categoryId}}},
  ]},
  include:{options:{where:{active:true},orderBy:[{displayOrder:"asc"},{id:"asc"}]}},
  orderBy:[{displayOrder:"asc"},{createdAt:"asc"}],
 }):[];
 const customizationFeature=features.find(feature=>feature.key==="meal_customization");
 res.json({product:{...productWithReviews,addons,extras,optionGroups},features:{
  productVariants:features.some(feature=>feature.key==="product_variants"&&feature.enabled),
  mealCustomization:customizationFeature?.enabled?customizationFeature.config:{},
 }});
}));
const productCreate=z.object({
 name:z.string().trim().min(2).max(120),
 description:z.string().trim().max(2000).optional(),
 price:z.coerce.number().finite().positive().max(99999999.99),
 categoryId:z.string().uuid(),
 imageUrl:z.string().url().max(2048).optional(),
 inventoryMode:z.enum(["TRACK_STOCK","ALWAYS_AVAILABLE"]).default("TRACK_STOCK"),
 stock:z.coerce.number().int().min(0).max(2147483647).optional(),
}).strict();
const productUpdate=z.object({
 name:z.string().trim().min(2).max(120).optional(),
 price:z.coerce.number().finite().positive().max(99999999.99).optional(),
 categoryId:z.string().uuid().optional(),
 available:z.boolean().optional(),
 inventoryMode:z.enum(["TRACK_STOCK","ALWAYS_AVAILABLE"]).optional(),
 stock:z.coerce.number().int().min(0).max(2147483647).optional(),
 description:z.string().trim().max(2000).optional(),
 imageUrl:z.string().url().max(2048).nullable().optional(),
}).strict().refine(data=>Object.keys(data).length>0,"Provide at least one field");
app.post("/api/v1/products",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const d=productCreate.parse(req.body);
 const stock=d.inventoryMode==="TRACK_STOCK"?(d.stock??100):0;
 res.status(201).json({product:await db.product.create({data:{...d,stock}})});
}));
app.patch("/api/v1/products/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const d=productUpdate.parse(req.body);
 const result=await db.$transaction(async tx=>{
  const [current]=await tx.$queryRaw`SELECT "id","inventoryMode","stock" FROM "Product" WHERE "id" = ${id} FOR UPDATE`;
  if(!current)return {notFound:true};
  const inventoryMode=d.inventoryMode??current.inventoryMode;
  if(d.stock!==undefined&&inventoryMode!=="TRACK_STOCK")return {stockNotTracked:true};
  if(inventoryMode==="TRACK_STOCK"&&(d.stock!==undefined||d.inventoryMode!==undefined)){
   const pending=await tx.orderItem.aggregate({
    where:{productId:id,stockDeducted:false,order:{status:"PENDING"}},
    _sum:{quantity:true},
   });
   if((d.stock??current.stock)<(pending._sum.quantity||0))return {pendingStock:true};
  }
  return {product:await tx.product.update({where:{id},data:d})};
 });
 if(result.notFound)return res.status(404).json({message:"Record not found"});
 if(result.stockNotTracked)return res.status(400).json({message:"Stock quantity is only valid for tracked products"});
 if(result.pendingStock)return res.status(409).json({message:"Stock cannot be lower than pending order quantities."});
 res.json({product:result.product});
}));
app.delete("/api/v1/products/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const result=await db.$transaction(async tx=>{
  const [product]=await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${id} FOR UPDATE`;
  if(!product)return {notFound:true};
  const existingOrderItem=await tx.orderItem.findFirst({where:{productId:id},select:{id:true}});
  if(existingOrderItem){
   await tx.product.update({where:{id},data:{available:false}});
   return {archived:true};
  }
  await tx.product.delete({where:{id}});
  return {deleted:true};
 });
 if(result.notFound)return res.status(404).json({message:"Record not found"});
 if(result.archived)return res.json({archived:true,message:"Product hidden to preserve order history"});
 res.sendStatus(204);
}));
const addonInventoryMode=z.enum(["TRACK_STOCK","ALWAYS_AVAILABLE"]);
const addonStock=z.coerce.number().int().min(0).max(2147483647);
const addonFields={
 name:z.string().trim().min(2).max(120),
 description:z.string().trim().max(2000).optional(),
 price:z.coerce.number().finite().min(0).max(99999999.99),
 imageUrl:z.string().url().max(2048).nullable().optional(),
 availableForAll:z.boolean(),
 productIds:z.array(z.string().uuid().transform(id=>id.toLowerCase())).max(500).default([]),
 active:z.boolean().default(true),
 inventoryMode:addonInventoryMode.default("ALWAYS_AVAILABLE"),
 stock:addonStock.default(0),
};
const addonCreate=z.object(addonFields).strict().superRefine((data,context)=>{
 if(new Set(data.productIds).size!==data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"A product can only be selected once."});
 if(data.availableForAll&&data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"Product assignments are not used for add-ons available to all products."});
 if(!data.availableForAll&&!data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"Select at least one product for a product-specific add-on."});
 if(data.inventoryMode==="ALWAYS_AVAILABLE"&&data.stock!==0)context.addIssue({code:"custom",path:["stock"],message:"Stock quantity is only valid for tracked products"});
});
const addonUpdate=z.object({
 name:addonFields.name.optional(),
 description:addonFields.description,
 price:addonFields.price.optional(),
 imageUrl:addonFields.imageUrl,
 availableForAll:addonFields.availableForAll.optional(),
 productIds:z.array(z.string().uuid().transform(id=>id.toLowerCase())).max(500).optional(),
 active:z.boolean().optional(),
 inventoryMode:addonInventoryMode.optional(),
 stock:addonStock.optional(),
}).strict().refine(data=>Object.keys(data).length>0,"Provide at least one field").superRefine((data,context)=>{
 if(data.productIds&&new Set(data.productIds).size!==data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"A product can only be selected once."});
 if(data.availableForAll===true&&data.productIds?.length)context.addIssue({code:"custom",path:["productIds"],message:"Product assignments are not used for add-ons available to all products."});
 if(data.inventoryMode==="ALWAYS_AVAILABLE"&&data.stock!==undefined&&data.stock!==0)context.addIssue({code:"custom",path:["stock"],message:"Stock quantity is only valid for tracked products"});
});
const addonInclude={productAssignments:{include:{product:{select:{id:true,name:true,available:true}}}}};
const addonFeatureInput=z.object({enabled:z.boolean()}).strict();
app.get("/api/v1/addons/all",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const [items,settings]=await Promise.all([
  db.addon.findMany({include:addonInclude,orderBy:{createdAt:"desc"}}),
  db.addonSettings.findUnique({where:{id:"global"},select:{enabled:true}}),
 ]);
 res.json({items,enabled:settings?.enabled??false});
}));
app.patch("/api/v1/addons/settings",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const {enabled}=addonFeatureInput.parse(req.body);
 const settings=await db.addonSettings.upsert({
  where:{id:"global"},
  create:{id:"global",enabled},
  update:{enabled},
 });
 res.json({enabled:settings.enabled});
}));
app.post("/api/v1/addons",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const data=addonCreate.parse(req.body);
 const result=await db.$transaction(async tx=>{
  if(data.productIds.length){
   const products=await tx.product.findMany({where:{id:{in:data.productIds}},select:{id:true}});
   if(products.length!==data.productIds.length)return {invalidProducts:true};
  }
  const {productIds,...fields}=data;
  return {addon:await tx.addon.create({
   data:{
    ...fields,
    description:fields.description||null,
    imageUrl:fields.imageUrl||null,
    ...(productIds.length?{productAssignments:{create:productIds.map(productId=>({productId}))}}:{}),
   },
   include:addonInclude,
  })};
 });
 if(result.invalidProducts)return res.status(400).json({message:"One or more selected products do not exist."});
 res.status(201).json({addon:result.addon});
}));
app.patch("/api/v1/addons/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const data=addonUpdate.parse(req.body);
 const result=await db.$transaction(async tx=>{
  const [locked]=await tx.$queryRaw`SELECT "id" FROM "Addon" WHERE "id" = ${id} FOR UPDATE`;
  if(!locked)return {notFound:true};
  const current=await tx.addon.findUnique({where:{id},include:{productAssignments:{select:{productId:true}}}});
  if(!current)return {notFound:true};
  const availableForAll=data.availableForAll??current.availableForAll;
  let productIds=data.productIds??current.productAssignments.map(item=>item.productId);
  if(availableForAll){
   if(productIds.length&&data.productIds!==undefined)return {invalidScope:true};
   productIds=[];
  }else if(!productIds.length){
   return {missingProducts:true};
  }
  const assignmentChanged=data.availableForAll!==undefined||data.productIds!==undefined;
  if(assignmentChanged&&productIds.length){
   const products=await tx.product.findMany({where:{id:{in:productIds}},select:{id:true}});
   if(products.length!==productIds.length)return {invalidProducts:true};
  }
  const inventoryMode=data.inventoryMode??current.inventoryMode;
  const stock=data.stock??current.stock;
  if(inventoryMode==="ALWAYS_AVAILABLE"&&data.stock!==undefined&&data.stock!==0)return {invalidStockMode:true};
  if(inventoryMode==="TRACK_STOCK"&&(data.stock!==undefined||data.inventoryMode!==undefined)){
   const pending=await tx.orderItemAddon.aggregate({
    where:{addonId:id,stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
    _sum:{quantity:true},
   });
   if(stock<(pending._sum.quantity??0))return {pendingStock:true};
  }
  const {productIds:ignoredProductIds,...fields}=data;
  const updateData={
   ...fields,
   ...(data.inventoryMode==="ALWAYS_AVAILABLE"&&data.stock===undefined?{stock:0}:{}),
   ...(data.description!==undefined?{description:data.description||null}:{}),
   ...(data.imageUrl!==undefined?{imageUrl:data.imageUrl||null}:{}),
   ...(assignmentChanged?{
    availableForAll,
    productAssignments:{
     deleteMany:{},
     ...(productIds.length?{create:productIds.map(productId=>({productId}))}:{}),
    },
   }:{}),
  };
  return {addon:await tx.addon.update({where:{id},data:updateData,include:addonInclude})};
 });
 if(result.notFound)return res.status(404).json({message:"Record not found"});
 if(result.invalidScope)return res.status(400).json({message:"Product assignments are not used for add-ons available to all products."});
 if(result.missingProducts)return res.status(400).json({message:"Select at least one product for a product-specific add-on."});
 if(result.invalidProducts)return res.status(400).json({message:"One or more selected products do not exist."});
 if(result.invalidStockMode)return res.status(400).json({message:"Stock quantity is only valid for tracked products"});
 if(result.pendingStock)return res.status(409).json({message:"Stock cannot be lower than pending order quantities."});
 res.json({addon:result.addon});
}));
app.delete("/api/v1/addons/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const result=await db.addon.deleteMany({where:{id}});
 if(!result.count)return res.status(404).json({message:"Record not found"});
 res.json({message:"Add-on deleted"});
}));
const extraFields={
 nameEn:z.string().trim().min(2).max(120),
 nameAr:z.string().trim().min(2).max(120),
 descriptionEn:z.string().trim().max(2000).nullable().optional(),
 descriptionAr:z.string().trim().max(2000).nullable().optional(),
 categoryNameEn:z.string().trim().min(2).max(80),
 categoryNameAr:z.string().trim().min(2).max(80),
 price:nonnegativeMoney,
 imageUrl:z.string().url().max(2048).nullable().optional(),
 scope:z.enum(["ALL_PRODUCTS","SELECTED_PRODUCTS","SELECTED_CATEGORIES"]),
 active:z.boolean().default(true),
 available:z.boolean().default(true),
 inventoryMode:z.enum(["TRACK_STOCK","ALWAYS_AVAILABLE"]).default("ALWAYS_AVAILABLE"),
 stock:z.coerce.number().int().min(0).max(2147483647).default(0),
 displayOrder:z.number().int().min(0).max(10000).default(0),
 productIds:z.array(z.string().uuid().transform(id=>id.toLowerCase())).max(500).default([]),
 categoryIds:z.array(z.string().uuid().transform(id=>id.toLowerCase())).max(500).default([]),
};
const extraCreate=z.object(extraFields).strict().superRefine((data,context)=>{
 if(new Set(data.productIds).size!==data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"A product can only be selected once."});
 if(new Set(data.categoryIds).size!==data.categoryIds.length)context.addIssue({code:"custom",path:["categoryIds"],message:"A category can only be selected once."});
 if(data.scope==="ALL_PRODUCTS"&&(data.productIds.length||data.categoryIds.length))context.addIssue({code:"custom",path:["scope"],message:"Assignments are not used for Extras available to all products."});
 if(data.scope==="SELECTED_PRODUCTS"&&(!data.productIds.length||data.categoryIds.length))context.addIssue({code:"custom",path:["productIds"],message:"Select at least one product for a product-specific Extra."});
 if(data.scope==="SELECTED_CATEGORIES"&&(!data.categoryIds.length||data.productIds.length))context.addIssue({code:"custom",path:["categoryIds"],message:"Select at least one category for a category-specific Extra."});
 if(data.inventoryMode==="ALWAYS_AVAILABLE"&&data.stock!==0)context.addIssue({code:"custom",path:["stock"],message:"Stock quantity requires tracked inventory."});
});
const extraUpdate=z.object({
 nameEn:extraFields.nameEn.optional(),
 nameAr:extraFields.nameAr.optional(),
 descriptionEn:extraFields.descriptionEn,
 descriptionAr:extraFields.descriptionAr,
 categoryNameEn:extraFields.categoryNameEn.optional(),
 categoryNameAr:extraFields.categoryNameAr.optional(),
 price:extraFields.price.optional(),
 imageUrl:extraFields.imageUrl,
 scope:extraFields.scope.optional(),
 active:z.boolean().optional(),
 available:z.boolean().optional(),
 inventoryMode:extraFields.inventoryMode.optional(),
 stock:extraFields.stock.optional(),
 displayOrder:extraFields.displayOrder.optional(),
 productIds:extraFields.productIds.optional(),
 categoryIds:extraFields.categoryIds.optional(),
}).strict().refine(data=>Object.keys(data).length>0,"Provide at least one field").superRefine((data,context)=>{
 if(data.productIds&&new Set(data.productIds).size!==data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"A product can only be selected once."});
 if(data.categoryIds&&new Set(data.categoryIds).size!==data.categoryIds.length)context.addIssue({code:"custom",path:["categoryIds"],message:"A category can only be selected once."});
 if(data.inventoryMode==="ALWAYS_AVAILABLE"&&data.stock!==undefined&&data.stock!==0)context.addIssue({code:"custom",path:["stock"],message:"Stock quantity requires tracked inventory."});
});
const extraInclude={
 productAssignments:{include:{product:{select:{id:true,name:true,available:true}}}},
 categoryAssignments:{include:{category:{select:{id:true,name:true}}}},
};
const extraFeatureInput=z.object({enabled:z.boolean()}).strict();
app.get("/api/v1/extras/all",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const [items,settings,products,categories]=await Promise.all([
  db.extra.findMany({include:extraInclude,orderBy:[{categoryNameEn:"asc"},{displayOrder:"asc"},{createdAt:"desc"}]}),
  db.extraSettings.findUnique({where:{id:"global"},select:{enabled:true}}),
  db.product.findMany({select:{id:true,name:true,available:true},orderBy:{name:"asc"}}),
  db.category.findMany({select:{id:true,name:true},orderBy:{name:"asc"}}),
 ]);
 res.json({items,enabled:settings?.enabled??false,products,categories});
}));
app.patch("/api/v1/extras/settings",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const {enabled}=extraFeatureInput.parse(req.body);
 const settings=await db.extraSettings.upsert({
  where:{id:"global"},create:{id:"global",enabled},update:{enabled},
 });
 res.json({enabled:settings.enabled});
}));
async function validateExtraAssignments(tx,data){
 if(data.scope==="ALL_PRODUCTS")return !data.productIds.length&&!data.categoryIds.length;
 if(data.scope==="SELECTED_PRODUCTS"){
  if(!data.productIds.length||data.categoryIds.length)return false;
  const records=await tx.product.findMany({where:{id:{in:data.productIds}},select:{id:true}});
  return records.length===data.productIds.length;
 }
 if(!data.categoryIds.length||data.productIds.length)return false;
 const records=await tx.category.findMany({where:{id:{in:data.categoryIds}},select:{id:true}});
 return records.length===data.categoryIds.length;
}
app.post("/api/v1/extras",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const data=extraCreate.parse(req.body);
 const result=await db.$transaction(async tx=>{
  if(!await validateExtraAssignments(tx,data))return {invalidAssignments:true};
  const {productIds,categoryIds,...fields}=data;
  return {extra:await tx.extra.create({data:{
   ...fields,
   descriptionEn:fields.descriptionEn||null,
   descriptionAr:fields.descriptionAr||null,
   imageUrl:fields.imageUrl||null,
   ...(productIds.length?{productAssignments:{create:productIds.map(productId=>({productId}))}}:{}),
   ...(categoryIds.length?{categoryAssignments:{create:categoryIds.map(categoryId=>({categoryId}))}}:{}),
  },include:extraInclude})};
 });
 if(result.invalidAssignments)return res.status(400).json({message:"One or more selected products or categories do not match the Extra availability scope."});
 res.status(201).json({extra:result.extra});
}));
app.patch("/api/v1/extras/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const data=extraUpdate.parse(req.body);
 const result=await db.$transaction(async tx=>{
  const current=await tx.extra.findUnique({where:{id},include:{productAssignments:{select:{productId:true}},categoryAssignments:{select:{categoryId:true}}}});
  if(!current)return {notFound:true};
  const scope=data.scope??current.scope;
  const productIds=data.productIds??(scope==="SELECTED_PRODUCTS"&&scope===current.scope?current.productAssignments.map(item=>item.productId):[]);
  const categoryIds=data.categoryIds??(scope==="SELECTED_CATEGORIES"&&scope===current.scope?current.categoryAssignments.map(item=>item.categoryId):[]);
  const effective={scope,productIds,categoryIds};
  if(!await validateExtraAssignments(tx,effective))return {invalidAssignments:true};
  const inventoryMode=data.inventoryMode??current.inventoryMode;
  const stock=data.stock??current.stock;
  if(inventoryMode==="ALWAYS_AVAILABLE"&&data.stock!==undefined&&data.stock!==0)return {invalidStockMode:true};
  if(inventoryMode==="TRACK_STOCK"&&(data.stock!==undefined||data.inventoryMode!==undefined)){
   const pending=await tx.orderItemExtraSnapshot.aggregate({
    where:{extraId:id,stockDeducted:false,orderItem:{order:{status:"PENDING"}}},
    _sum:{quantity:true},
   });
   if(stock<(pending._sum.quantity??0))return {pendingStock:true};
  }
  const assignmentChanged=data.scope!==undefined||data.productIds!==undefined||data.categoryIds!==undefined;
  const {productIds:ignoredProductIds,categoryIds:ignoredCategoryIds,...fields}=data;
  const extra=await tx.extra.update({where:{id},data:{
   ...fields,
   ...(data.descriptionEn!==undefined?{descriptionEn:data.descriptionEn||null}:{}),
   ...(data.descriptionAr!==undefined?{descriptionAr:data.descriptionAr||null}:{}),
   ...(data.imageUrl!==undefined?{imageUrl:data.imageUrl||null}:{}),
   ...(assignmentChanged?{
    scope,
    productAssignments:{deleteMany:{},...(productIds.length?{create:productIds.map(productId=>({productId}))}:{})},
    categoryAssignments:{deleteMany:{},...(categoryIds.length?{create:categoryIds.map(categoryId=>({categoryId}))}:{})},
   }:{}),
  },include:extraInclude});
  return {extra};
 });
 if(result.notFound)return res.status(404).json({message:"Record not found"});
 if(result.invalidAssignments)return res.status(400).json({message:"One or more selected products or categories do not match the Extra availability scope."});
 if(result.invalidStockMode)return res.status(400).json({message:"Stock quantity requires tracked inventory."});
 if(result.pendingStock)return res.status(409).json({message:"Stock cannot be lower than pending order quantities."});
 res.json({extra:result.extra});
}));
app.delete("/api/v1/extras/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
 const id=z.string().uuid().parse(req.params.id);
 const result=await db.$transaction(async tx=>{
  const snapshots=await tx.orderItemExtraSnapshot.count({where:{extraId:id}});
  if(snapshots){
   const archived=await tx.extra.updateMany({where:{id},data:{active:false,available:false}});
   return archived.count?{archived:true}:{notFound:true};
  }
  const deleted=await tx.extra.deleteMany({where:{id}});
  return deleted.count?{deleted:true}:{notFound:true};
 });
 if(result.notFound)return res.status(404).json({message:"Record not found"});
 if(result.archived)return res.json({archived:true,message:"Extra deactivated to preserve order history"});
 res.sendStatus(204);
}));
app.post("/api/v1/orders/quote",optionalAuth,wrap(async(req,res)=>{
 if(Number(req.body?.loyaltyPoints)>0&&req.user?.role!=="CUSTOMER")return res.status(403).json({message:"Customer account required"});
 res.json({quote:await quote(req.body,req.user?.sub||null)});
}));
app.post("/api/v1/paymob/webhook",wrap(async(req,res)=>{
 const config=getPaymobConfig();
 const obj=req.body?.obj;
 if(!verifyTransactionHmac(obj,req.query.hmac,config.hmacSecret)){
  return res.status(401).json({message:"Invalid Paymob webhook signature"});
 }
 const result=await processPaymobWebhook(obj);
 if(result.status==="refunded"){
  const room="user:"+result.userId;
  req.app.get("io")?.to(room).emit("notification",{message:result.message});
  req.app.get("io")?.to(room).emit("order:update",{orderId:result.orderId,status:result.orderStatus,message:result.message});
 }
 res.status(200).json({received:true,status:result.status});
}));
app.post("/api/v1/orders", auth, roles("CUSTOMER"), wrap(async (req, res) => {
  const {order, message} = await checkout(req.user.sub, req.body);
  req.app.get("io")?.to("user:" + req.user.sub).emit("notification", {message});
  res.status(201).json({order});
}));
app.post("/api/v1/orders/:id/paymob-intention",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
 const data=z.object({phoneNumber:z.string().trim().min(7).max(32)}).strict().parse(req.body);
 res.json(await createPaymobIntention(req.user.sub,req.params.id,data.phoneNumber));
}));
app.get("/api/v1/orders/mine",auth,roles("CUSTOMER"),wrap(async(req,res)=>res.json({orders:await db.order.findMany({where:{userId:req.user.sub},include:{items:{include:{product:true,addons:true,extraSnapshots:true,optionSnapshots:true}},payment:{select:{method:true,status:true,amount:true}},address:true,deliveryZone:true,statusHistory:{select:{status:true,createdAt:true,isBaseline:true},orderBy:{createdAt:"asc"}}},orderBy:{createdAt:"desc"}})})));
const staffOrderQuery=z.object({
 page:z.coerce.number().int().min(1).max(1000000).default(1),
 limit:z.coerce.number().int().min(1).max(50).default(20),
 status:z.enum(["PENDING","CONFIRMED","PREPARING","READY","OUT_FOR_DELIVERY","DELIVERED","CANCELLED"]).optional(),
}).strict();
app.get("/api/v1/orders",auth,roles("ADMIN","STAFF"),wrap(async(req,res)=>{
 const {page,limit,status}=staffOrderQuery.parse(req.query);
 const where=status?{status}:{};
 const [orders,total]=await Promise.all([
  db.order.findMany({where,include:{user:{select:{name:true,email:true}},items:{include:{product:true,addons:true,extraSnapshots:true,optionSnapshots:true}},address:true,deliveryZone:true,statusHistory:{include:{actor:{select:{name:true,role:true}}},orderBy:{createdAt:"asc"}}},skip:(page-1)*limit,take:limit,orderBy:{createdAt:"desc"}}),
  db.order.count({where}),
 ]);
 res.json({orders,pagination:{page,limit,total,pages:Math.ceil(total/limit)}});
}));
app.patch("/api/v1/orders/:id/status", auth, roles("ADMIN", "STAFF", "CUSTOMER"), wrap(async (req, res) => {
  const {order, message} = await changeOrderStatus(req.user, req.params.id, req.body);
  if (message) req.app.get("io")?.to("user:" + order.userId).emit("order:update", {orderId:order.id, status:order.status, message});
  res.json({order});
}));
app.get("/api/v1/notifications",auth,wrap(async(req,res)=>res.json({notifications:await db.notification.findMany({where:{userId:req.user.sub},orderBy:{createdAt:"desc"},take:50})})));
app.patch("/api/v1/notifications/:id/read",auth,wrap(async(req,res)=>{const r=await db.notification.updateMany({where:{id:req.params.id,userId:req.user.sub},data:{read:true}});res.json({updated:r.count})}));
app.get("/api/v1/dashboard/summary",auth,roles("ADMIN"),wrap(async(req,res)=>{const [totalOrders,customers,activeProducts,revenue,ordersByStatus,recentOrders]=await Promise.all([db.order.count(),db.user.count({where:{role:"CUSTOMER"}}),db.product.count({where:{available:true}}),db.order.aggregate({where:{status:{not:"CANCELLED"}},_sum:{total:true}}),db.order.groupBy({by:["status"],_count:{_all:true}}),db.order.findMany({take:7,orderBy:{createdAt:"desc"},include:{user:{select:{name:true}}}})]);res.json({summary:{totalOrders,customers,activeProducts,revenue:Number(revenue._sum.total||0),ordersByStatus:ordersByStatus.map(x=>({status:x.status,count:x._count._all})),recentOrders}})}));
app.use("/api/v1",advancedFeatures);
app.use((req,res)=>res.status(404).json({message:"Route not found"}));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof OrderError) return res.status(err.status).json({message:err.message});
  if (err instanceof PaymobError) return res.status(err.status).json({message:err.message});
  if (err.name === "ZodError") return res.status(400).json({message:"Validation failed", errors:err.issues});
  if (err.name === "PrismaClientInitializationError") {
    console.error("Database unavailable", {method:req.method, errorCode:err.errorCode});
    return res.status(503).json({message:"Database unavailable. Start PostgreSQL and verify DATABASE_URL."});
  }
  if (err.type === "entity.parse.failed") return res.status(400).json({message:"Invalid JSON body"});
  if (err.type === "entity.too.large") return res.status(413).json({message:"Request body is too large"});
  if (err.code === "P2002") return res.status(409).json({message:"Record already exists"});
  if (err.code === "P2003") return res.status(409).json({message:"Related records prevent this change"});
  if (err.code === "P2025") return res.status(404).json({message:"Record not found"});
  console.error("Unhandled API error", {method:req.method, name:err.name, code:err.code});
  res.status(500).json({message:"Server error"});
});
module.exports=app;
