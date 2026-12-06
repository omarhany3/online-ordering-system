const express=require("express");
const {z}=require("zod");
const db=require("./db");
const {auth,roles}=require("./auth");
const {definitions,definitionsByKey,getFeatureSettings,getFeatureSetting}=require("./features");

const router=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const featureKey=z.enum(definitions.map(feature=>feature.key));
const orderStatuses=["PENDING","CONFIRMED","PREPARING","READY","OUT_FOR_DELIVERY","DELIVERED","CANCELLED"];
const loyaltyConfig=z.object({
  spendAmount:z.number().finite().positive().max(99999999.99),
  pointsPerSpend:z.number().int().positive().max(100000),
  minimumOrderAmount:z.number().finite().min(0).max(99999999.99),
  minimumRedeemPoints:z.number().int().positive().max(1000000),
  valuePerPoint:z.number().finite().positive().max(99999999.99),
  maximumRedeemPointsPerOrder:z.number().int().positive().max(1000000),
  combineWithCoupons:z.boolean(),
  eligibleStatuses:z.array(z.literal("DELIVERED")).length(1),
}).strict();
const reviewConfig=z.object({
  requireApproval:z.boolean(),
  allowRatings:z.boolean(),
  allowComments:z.boolean(),
  allowEdit:z.boolean(),
  allowDelete:z.boolean(),
  minimumCommentLength:z.number().int().min(0).max(2000),
  maximumCommentLength:z.number().int().min(1).max(2000),
  eligibleStatuses:z.array(z.enum(orderStatuses)).min(1).max(orderStatuses.length),
}).strict()
  .refine(config=>config.minimumCommentLength<=config.maximumCommentLength,"Minimum review length cannot exceed maximum length.")
  .refine(config=>config.allowRatings||config.allowComments,"Enable ratings or comments for customer reviews.");
const trackingConfig=z.object({
  statuses:z.array(z.object({
    code:z.enum(orderStatuses),
    nameEn:z.string().trim().min(2).max(80),
    nameAr:z.string().trim().min(2).max(80),
    visible:z.boolean(),
    displayOrder:z.number().int().min(0).max(20),
  }).strict()).length(orderStatuses.length),
}).strict().superRefine((config,context)=>{
  const codes=config.statuses.map(status=>status.code);
  if(new Set(codes).size!==codes.length)context.addIssue({code:"custom",path:["statuses"],message:"Each order status must be configured once."});
});
const featureConfigSchemas={
  product_variants:z.object({}).strict(),
  meal_customization:z.object({
    specialInstructionsEnabled:z.boolean(),
    specialInstructionsMaxLength:z.number().int().min(1).max(1000),
  }).strict(),
  loyalty_points:loyaltyConfig,
  favorites:z.object({showOnCards:z.boolean(),showOnDetails:z.boolean()}).strict(),
  reorder:z.object({
    eligibleStatuses:z.array(z.enum(orderStatuses)).min(1).max(orderStatuses.length),
    showInOrderHistory:z.boolean(),
  }).strict(),
  customer_reviews:reviewConfig,
  order_tracking:trackingConfig,
};
const featureUpdate=z.object({
  enabled:z.boolean().optional(),
  titleEn:z.string().trim().min(2).max(120).optional(),
  titleAr:z.string().trim().min(2).max(120).optional(),
  descriptionEn:z.string().trim().max(500).optional(),
  descriptionAr:z.string().trim().max(500).optional(),
  config:z.record(z.string(),z.unknown()).optional(),
}).strict().refine(data=>Object.keys(data).length>0,"Provide at least one setting");

router.get("/features/public",wrap(async(req,res)=>{
  const features=await getFeatureSettings(db);
  res.json({features});
}));
router.get("/features/settings",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const features=await getFeatureSettings(db);
  res.json({features});
}));
router.patch("/features/settings/:key",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const key=featureKey.parse(req.params.key);
  const definition=definitionsByKey.get(key);
  const data=featureUpdate.parse(req.body);
  const current=await getFeatureSetting(db,key);
  const config=data.config===undefined?current.config:featureConfigSchemas[key].parse(data.config);
  const saved=await db.featureSetting.upsert({
    where:{key},
    create:{
      key,
      enabled:data.enabled??current.enabled,
      titleEn:data.titleEn??current.title.en,
      titleAr:data.titleAr??current.title.ar,
      descriptionEn:data.descriptionEn??current.description.en,
      descriptionAr:data.descriptionAr??current.description.ar,
      config,
    },
    update:{
      ...(data.enabled!==undefined?{enabled:data.enabled}:{}),
      ...(data.titleEn!==undefined?{titleEn:data.titleEn}:{}),
      ...(data.titleAr!==undefined?{titleAr:data.titleAr}:{}),
      ...(data.descriptionEn!==undefined?{descriptionEn:data.descriptionEn}:{}),
      ...(data.descriptionAr!==undefined?{descriptionAr:data.descriptionAr}:{}),
      ...(data.config!==undefined?{config}:{}),
    },
  });
  res.json({feature:{
    key:saved.key,enabled:saved.enabled,title:{en:saved.titleEn,ar:saved.titleAr},
    description:{en:saved.descriptionEn,ar:saved.descriptionAr},config:saved.config,
  },defaultTitle:definition.titleEn});
}));

const optionInput=z.object({
  nameEn:z.string().trim().min(1).max(120),
  nameAr:z.string().trim().min(1).max(120),
  imageUrl:z.string().url().max(2048).nullable().optional(),
  price:z.number().finite().min(0).max(99999999.99),
  isDefault:z.boolean().default(false),
  active:z.boolean().default(true),
  displayOrder:z.number().int().min(0).max(1000).default(0),
}).strict();
const optionGroupInput=z.object({
  kind:z.enum(["VARIANT","CUSTOMIZATION"]),
  nameEn:z.string().trim().min(2).max(120),
  nameAr:z.string().trim().min(2).max(120),
  descriptionEn:z.string().trim().max(500).nullable().optional(),
  descriptionAr:z.string().trim().max(500).nullable().optional(),
  selectionType:z.enum(["SINGLE","MULTIPLE"]),
  scope:z.enum(["ALL_PRODUCTS","SELECTED_PRODUCTS","SELECTED_CATEGORIES"]),
  required:z.boolean().default(false),
  minSelections:z.number().int().min(0).max(40).default(0),
  maxSelections:z.number().int().min(1).max(40).default(1),
  displayOrder:z.number().int().min(0).max(1000).default(0),
  active:z.boolean().default(true),
  productIds:z.array(z.string().uuid().transform(id=>id.toLowerCase())).max(500).default([]),
  categoryIds:z.array(z.string().uuid().transform(id=>id.toLowerCase())).max(500).default([]),
  options:z.array(optionInput).min(1).max(40),
}).strict().superRefine((data,context)=>{
  if(new Set(data.productIds).size!==data.productIds.length)context.addIssue({code:"custom",path:["productIds"],message:"A product may only be selected once."});
  if(new Set(data.categoryIds).size!==data.categoryIds.length)context.addIssue({code:"custom",path:["categoryIds"],message:"A category may only be selected once."});
  if(data.minSelections>data.maxSelections)context.addIssue({code:"custom",path:["minSelections"],message:"Minimum selections cannot exceed maximum selections."});
  if(data.required&&data.minSelections===0)context.addIssue({code:"custom",path:["minSelections"],message:"Required groups need at least one selection."});
  if(data.selectionType==="SINGLE"&&data.maxSelections!==1)context.addIssue({code:"custom",path:["maxSelections"],message:"Single-selection groups must allow exactly one selection."});
  if(data.maxSelections>data.options.length)context.addIssue({code:"custom",path:["maxSelections"],message:"Maximum selections cannot exceed the number of options."});
  if(data.options.filter(option=>option.isDefault).length>data.maxSelections)context.addIssue({code:"custom",path:["options"],message:"There are more default options than the selection limit."});
  if(data.scope==="ALL_PRODUCTS"&&(data.productIds.length||data.categoryIds.length))context.addIssue({code:"custom",path:["scope"],message:"All-product groups cannot have product or category assignments."});
  if(data.scope==="SELECTED_PRODUCTS"&&(!data.productIds.length||data.categoryIds.length))context.addIssue({code:"custom",path:["productIds"],message:"Select products for a product-specific group."});
  if(data.scope==="SELECTED_CATEGORIES"&&(!data.categoryIds.length||data.productIds.length))context.addIssue({code:"custom",path:["categoryIds"],message:"Select categories for a category-specific group."});
});
const optionGroupInclude={
  options:{orderBy:[{displayOrder:"asc"},{createdAt:"asc"}]},
  productAssignments:{include:{product:{select:{id:true,name:true,available:true}}}},
  categoryAssignments:{include:{category:{select:{id:true,name:true}}}},
};
router.get("/options/groups/all",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const groups=await db.productOptionGroup.findMany({include:optionGroupInclude,orderBy:[{kind:"asc"},{displayOrder:"asc"},{createdAt:"desc"}]});
  const [products,categories]=await Promise.all([
    db.product.findMany({select:{id:true,name:true,available:true},orderBy:{name:"asc"}}),
    db.category.findMany({select:{id:true,name:true},orderBy:{name:"asc"}}),
  ]);
  res.json({groups,products,categories});
}));
async function validateGroupAssignments(tx,data){
  if(data.scope==="SELECTED_PRODUCTS"){
    const records=await tx.product.findMany({where:{id:{in:data.productIds}},select:{id:true}});
    if(records.length!==data.productIds.length)return false;
  }
  if(data.scope==="SELECTED_CATEGORIES"){
    const records=await tx.category.findMany({where:{id:{in:data.categoryIds}},select:{id:true}});
    if(records.length!==data.categoryIds.length)return false;
  }
  return true;
}
function groupData(data){
  const {productIds,categoryIds,options,...fields}=data;
  return {
    ...fields,
    descriptionEn:fields.descriptionEn||null,
    descriptionAr:fields.descriptionAr||null,
    options:{create:options},
    ...(productIds.length?{productAssignments:{create:productIds.map(productId=>({productId}))}}:{}),
    ...(categoryIds.length?{categoryAssignments:{create:categoryIds.map(categoryId=>({categoryId}))}}:{}),
  };
}
router.post("/options/groups",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const data=optionGroupInput.parse(req.body);
  if(!await validateGroupAssignments(db,data))return res.status(400).json({message:"One or more selected products or categories do not exist."});
  const group=await db.productOptionGroup.create({data:groupData(data),include:optionGroupInclude});
  res.status(201).json({group});
}));
router.put("/options/groups/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const id=z.string().uuid().parse(req.params.id);
  const data=optionGroupInput.parse(req.body);
  const exists=await db.productOptionGroup.findUnique({where:{id},select:{id:true}});
  if(!exists)return res.status(404).json({message:"Record not found"});
  if(!await validateGroupAssignments(db,data))return res.status(400).json({message:"One or more selected products or categories do not exist."});
  const {productIds,categoryIds,options,...fields}=data;
  const group=await db.productOptionGroup.update({
    where:{id},
    data:{
      ...fields,descriptionEn:fields.descriptionEn||null,descriptionAr:fields.descriptionAr||null,
      options:{deleteMany:{},create:options},
      productAssignments:{deleteMany:{},...(productIds.length?{create:productIds.map(productId=>({productId}))}:{})},
      categoryAssignments:{deleteMany:{},...(categoryIds.length?{create:categoryIds.map(categoryId=>({categoryId}))}:{})},
    },
    include:optionGroupInclude,
  });
  res.json({group});
}));
router.delete("/options/groups/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const id=z.string().uuid().parse(req.params.id);
  await db.productOptionGroup.delete({where:{id}});
  res.sendStatus(204);
}));

router.get("/loyalty/balance",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"loyalty_points");
  if(!feature?.enabled)return res.status(409).json({message:"Loyalty points are currently unavailable."});
  const [balance,transactions]=await Promise.all([
    db.loyaltyTransaction.aggregate({where:{userId:req.user.sub},_sum:{points:true}}),
    db.loyaltyTransaction.findMany({where:{userId:req.user.sub},orderBy:{createdAt:"desc"},take:20}),
  ]);
  res.json({points:Math.max(0,balance._sum.points??0),transactions});
}));

router.get("/favorites",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"favorites");
  if(!feature?.enabled)return res.status(409).json({message:"Favorites are currently unavailable."});
  const items=await db.favorite.findMany({where:{userId:req.user.sub,product:{available:true}},include:{product:{include:{category:true}}},orderBy:{createdAt:"desc"}});
  res.json({items:items.map(item=>item.product)});
}));
router.put("/favorites/:productId",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"favorites");
  if(!feature?.enabled)return res.status(409).json({message:"Favorites are currently unavailable."});
  const productId=z.string().uuid().parse(req.params.productId);
  const product=await db.product.findFirst({where:{id:productId,available:true},select:{id:true}});
  if(!product)return res.status(404).json({message:"Product not found"});
  await db.favorite.upsert({where:{userId_productId:{userId:req.user.sub,productId}},create:{userId:req.user.sub,productId},update:{}});
  res.status(204).end();
}));
router.delete("/favorites/:productId",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"favorites");
  if(!feature?.enabled)return res.status(409).json({message:"Favorites are currently unavailable."});
  const productId=z.string().uuid().parse(req.params.productId);
  await db.favorite.deleteMany({where:{userId:req.user.sub,productId}});
  res.sendStatus(204);
}));

router.post("/orders/:id/reorder",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"reorder");
  if(!feature?.enabled)return res.status(409).json({message:"Reordering is currently unavailable."});
  const id=z.string().uuid().parse(req.params.id);
  const order=await db.order.findFirst({
    where:{id,userId:req.user.sub,status:{in:feature.config.eligibleStatuses}},
    include:{items:{include:{product:true,addons:true,extraSnapshots:true,optionSnapshots:true}}},
  });
  if(!order)return res.status(404).json({message:"Eligible order not found"});
  if(order.items.some(item=>!item.product.available))return res.status(409).json({message:"A product in this order is no longer available."});
  if(order.items.some(item=>item.addons.some(addon=>!addon.addonId)||item.extraSnapshots.some(extra=>!extra.extraId)||item.optionSnapshots.some(option=>!option.optionId))) {
    return res.status(409).json({message:"A previous selection is no longer available to reorder."});
  }
  res.json({items:order.items.map(item=>({
    productId:item.productId,quantity:item.quantity,
    addonIds:item.addons.filter(addon=>addon.addonId).map(addon=>addon.addonId).sort(),
    extraIds:item.extraSnapshots.filter(extra=>extra.extraId).map(extra=>extra.extraId).sort(),
    optionIds:item.optionSnapshots.filter(option=>option.optionId).map(option=>option.optionId).sort(),
    customizationNotes:item.customizationNotes||undefined,
  }))});
}));

router.get("/orders/:id/tracking",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"order_tracking");
  if(!feature?.enabled)return res.status(409).json({message:"Order tracking is currently unavailable."});
  const id=z.string().uuid().parse(req.params.id);
  const order=await db.order.findFirst({
    where:{id,userId:req.user.sub},
    select:{id:true,orderNumber:true,status:true,createdAt:true,updatedAt:true,statusHistory:{select:{status:true,createdAt:true,isBaseline:true},orderBy:{createdAt:"asc"}}},
  });
  if(!order)return res.status(404).json({message:"Order not found"});
  res.json({order,config:feature.config});
}));

router.get("/reviews/products/:productId",wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"customer_reviews");
  if(!feature?.enabled)return res.json({items:[]});
  const productId=z.string().uuid().parse(req.params.productId);
  const items=await db.productReview.findMany({
    where:{productId,status:"PUBLISHED"},
    select:{id:true,rating:true,comment:true,adminResponse:true,createdAt:true,user:{select:{name:true}}},
    orderBy:{createdAt:"desc"},
  });
  res.json({items});
}));
router.get("/reviews/mine",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"customer_reviews");
  if(!feature?.enabled)return res.status(409).json({message:"Customer reviews are currently unavailable."});
  const items=await db.productReview.findMany({where:{userId:req.user.sub},include:{product:{select:{id:true,name:true}},order:{select:{orderNumber:true}}},orderBy:{createdAt:"desc"}});
  res.json({items});
}));
router.post("/reviews",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"customer_reviews");
  if(!feature?.enabled)return res.status(409).json({message:"Customer reviews are currently unavailable."});
  const input=z.object({
    orderId:z.string().uuid(),productId:z.string().uuid(),
    rating:z.number().int().min(1).max(5).optional(),comment:z.string().trim().max(2000).optional(),
  }).strict().parse(req.body);
  const config=feature.config;
  if(config.allowRatings&&!input.rating) return res.status(400).json({message:"A rating is required."});
  if(!config.allowRatings&&input.rating!==undefined) return res.status(400).json({message:"Ratings are currently disabled."});
  if(!config.allowComments&&input.comment) return res.status(400).json({message:"Review comments are currently disabled."});
  const comment=input.comment||"";
  if(config.allowComments&&(comment.length<config.minimumCommentLength||comment.length>config.maximumCommentLength)) {
    return res.status(400).json({message:"Review comment length is outside the allowed range."});
  }
  const order=await db.order.findFirst({
    where:{id:input.orderId,userId:req.user.sub,status:{in:config.eligibleStatuses},items:{some:{productId:input.productId}}},
    select:{id:true},
  });
  if(!order)return res.status(409).json({message:"A review requires an eligible order containing this product."});
  const review=await db.productReview.create({data:{
    ...input,userId:req.user.sub,status:config.requireApproval?"PENDING":"PUBLISHED",comment:comment||null,
  }});
  res.status(201).json({review});
}));
router.put("/reviews/:id",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"customer_reviews");
  if(!feature?.enabled)return res.status(409).json({message:"Customer reviews are currently unavailable."});
  if(!feature.config.allowEdit)return res.status(409).json({message:"Editing customer reviews is currently unavailable."});
  const id=z.string().uuid().parse(req.params.id);
  const input=z.object({
    rating:z.number().int().min(1).max(5).optional(),
    comment:z.string().trim().max(2000).optional(),
  }).strict().refine(value=>Object.keys(value).length>0,"Provide a rating or comment").parse(req.body);
  const config=feature.config;
  if(!config.allowRatings&&input.rating!==undefined)return res.status(400).json({message:"Ratings are currently disabled."});
  if(!config.allowComments&&input.comment!==undefined)return res.status(400).json({message:"Review comments are currently disabled."});
  const current=await db.productReview.findFirst({where:{id,userId:req.user.sub}});
  if(!current)return res.status(404).json({message:"Review not found"});
  const rating=input.rating??current.rating;
  const comment=input.comment===undefined?current.comment:(input.comment||null);
  if(config.allowRatings&&!rating)return res.status(400).json({message:"A rating is required."});
  const commentLength=comment?.length??0;
  if(config.allowComments&&(commentLength<config.minimumCommentLength||commentLength>config.maximumCommentLength)) {
    return res.status(400).json({message:"Review comment length is outside the allowed range."});
  }
  const review=await db.productReview.update({
    where:{id},
    data:{
      ...input,
      comment:input.comment===undefined?undefined:(input.comment||null),
      status:config.requireApproval?"PENDING":"PUBLISHED",
      adminResponse:null,
    },
  });
  res.json({review});
}));
router.delete("/reviews/:id",auth,roles("CUSTOMER"),wrap(async(req,res)=>{
  const feature=await getFeatureSetting(db,"customer_reviews");
  if(!feature?.enabled)return res.status(409).json({message:"Customer reviews are currently unavailable."});
  if(!feature.config.allowDelete)return res.status(409).json({message:"Deleting customer reviews is currently unavailable."});
  const id=z.string().uuid().parse(req.params.id);
  const result=await db.productReview.deleteMany({where:{id,userId:req.user.sub}});
  if(!result.count)return res.status(404).json({message:"Review not found"});
  res.sendStatus(204);
}));
router.get("/reviews/all",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const items=await db.productReview.findMany({
    include:{user:{select:{name:true,email:true}},product:{select:{id:true,name:true}},order:{select:{orderNumber:true}}},
    orderBy:{createdAt:"desc"},
  });
  res.json({items});
}));
router.patch("/reviews/:id",auth,roles("ADMIN"),wrap(async(req,res)=>{
  const id=z.string().uuid().parse(req.params.id);
  const data=z.object({
    status:z.enum(["PUBLISHED","REJECTED","HIDDEN"]).optional(),
    adminResponse:z.string().trim().max(2000).nullable().optional(),
  }).strict().refine(value=>Object.keys(value).length>0,"Provide at least one field").parse(req.body);
  const review=await db.productReview.update({where:{id},data});
  res.json({review});
}));

module.exports=router;
