const definitions = [
  {
    key:"product_variants",
    titleEn:"Product variants",
    titleAr:"أحجام وأنواع المنتجات",
    descriptionEn:"Offer size, portion, or style choices for products.",
    descriptionAr:"إتاحة خيارات الحجم أو الحصة أو طريقة التحضير للمنتجات.",
    config:{},
  },
  {
    key:"meal_customization",
    titleEn:"Meal customization",
    titleAr:"تخصيص الوجبات",
    descriptionEn:"Let customers choose ingredients and add special instructions.",
    descriptionAr:"السماح للعملاء باختيار المكونات وإضافة تعليمات خاصة.",
    config:{specialInstructionsEnabled:true,specialInstructionsMaxLength:300},
  },
  {
    key:"loyalty_points",
    titleEn:"Loyalty points",
    titleAr:"نقاط الولاء",
    descriptionEn:"Reward eligible completed orders and allow points to be redeemed.",
    descriptionAr:"مكافأة الطلبات المكتملة المؤهلة وإتاحة استبدال النقاط.",
    config:{
      spendAmount:10,
      pointsPerSpend:1,
      minimumOrderAmount:0,
      minimumRedeemPoints:100,
      valuePerPoint:0.1,
      maximumRedeemPointsPerOrder:1000,
      combineWithCoupons:false,
      eligibleStatuses:["DELIVERED"],
    },
  },
  {
    key:"favorites",
    titleEn:"Favorites",
    titleAr:"المفضلة",
    descriptionEn:"Allow signed-in customers to save products for later.",
    descriptionAr:"السماح للعملاء المسجلين بحفظ المنتجات للرجوع إليها لاحقاً.",
    config:{showOnCards:true,showOnDetails:true},
  },
  {
    key:"reorder",
    titleEn:"Reorder",
    titleAr:"إعادة الطلب",
    descriptionEn:"Let customers add a previous eligible order to their basket.",
    descriptionAr:"السماح للعملاء بإضافة طلب سابق مؤهل إلى السلة.",
    config:{eligibleStatuses:["DELIVERED"],showInOrderHistory:true},
  },
  {
    key:"customer_reviews",
    titleEn:"Customer reviews",
    titleAr:"تقييمات العملاء",
    descriptionEn:"Collect and moderate reviews for products in completed orders.",
    descriptionAr:"جمع تقييمات المنتجات التي تم شراؤها ومراجعتها قبل النشر.",
    config:{
      requireApproval:true,
      allowRatings:true,
      allowComments:true,
      allowEdit:false,
      allowDelete:false,
      minimumCommentLength:0,
      maximumCommentLength:2000,
      eligibleStatuses:["DELIVERED"],
    },
  },
  {
    key:"order_tracking",
    titleEn:"Order tracking",
    titleAr:"تتبع الطلب",
    descriptionEn:"Show order progress and status history to customers.",
    descriptionAr:"عرض تقدم الطلب وسجل حالته للعملاء.",
    config:{
      statuses:[
        {code:"PENDING",nameEn:"Pending",nameAr:"قيد الانتظار",visible:true,displayOrder:0},
        {code:"CONFIRMED",nameEn:"Confirmed",nameAr:"تم التأكيد",visible:true,displayOrder:1},
        {code:"PREPARING",nameEn:"Preparing",nameAr:"قيد التحضير",visible:true,displayOrder:2},
        {code:"READY",nameEn:"Ready",nameAr:"جاهز",visible:true,displayOrder:3},
        {code:"OUT_FOR_DELIVERY",nameEn:"Out for delivery",nameAr:"خرج للتوصيل",visible:true,displayOrder:4},
        {code:"DELIVERED",nameEn:"Delivered",nameAr:"تم التوصيل",visible:true,displayOrder:5},
        {code:"CANCELLED",nameEn:"Cancelled",nameAr:"ملغي",visible:true,displayOrder:6},
      ],
    },
  },
];

const definitionsByKey = new Map(definitions.map(feature => [feature.key,feature]));
const publicDefinition = ({key,enabled,titleEn,titleAr,descriptionEn,descriptionAr,config}) => ({
  key,
  enabled,
  title:{en:titleEn,ar:titleAr},
  description:{en:descriptionEn,ar:descriptionAr},
  config,
});

async function getFeatureSettings(tx) {
  const records = await tx.featureSetting.findMany();
  const byKey = new Map(records.map(feature => [feature.key,feature]));
  return definitions.map(definition => {
    const saved = byKey.get(definition.key);
    return publicDefinition({
      ...definition,
      enabled:saved?.enabled ?? false,
      titleEn:saved?.titleEn ?? definition.titleEn,
      titleAr:saved?.titleAr ?? definition.titleAr,
      descriptionEn:saved?.descriptionEn ?? definition.descriptionEn,
      descriptionAr:saved?.descriptionAr ?? definition.descriptionAr,
      config:saved?.config ?? definition.config,
    });
  });
}

async function getFeatureSetting(tx, key) {
  const definition = definitionsByKey.get(key);
  if (!definition) return null;
  const saved = await tx.featureSetting.findUnique({where:{key}});
  return publicDefinition({
    ...definition,
    enabled:saved?.enabled ?? false,
    titleEn:saved?.titleEn ?? definition.titleEn,
    titleAr:saved?.titleAr ?? definition.titleAr,
    descriptionEn:saved?.descriptionEn ?? definition.descriptionEn,
    descriptionAr:saved?.descriptionAr ?? definition.descriptionAr,
    config:saved?.config ?? definition.config,
  });
}

module.exports = {definitions, definitionsByKey, getFeatureSettings, getFeatureSetting};
