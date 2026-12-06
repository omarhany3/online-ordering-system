export const cartLineKey=item=>`${item.id}:${[...(item.addonIds||[])].sort().join(",")}:${[...(item.extraIds||[])].sort().join(",")}:${[...(item.optionIds||[])].sort().join(",")}:${encodeURIComponent((item.customizationNotes||"").trim())}`;

export const cartItemTotal=item=>(Number(item.price)+
 (item.addons||[]).reduce((sum,addon)=>sum+Number(addon.price),0)+
 (item.extras||[]).reduce((sum,extra)=>sum+Number(extra.price),0)+
 (item.selectedOptions||[]).reduce((sum,option)=>sum+Number(option.price),0))*item.quantity;

export function mergeCartItem(cart,product,selectedAddons=[],selectedOptions=[],customizationNotes="",quantity=1,selectedExtras=[]){
 const addonIds=selectedAddons.map(addon=>addon.id).sort();
 const extraIds=selectedExtras.map(extra=>extra.id).sort();
 const optionIds=selectedOptions.map(option=>option.id).sort();
 const notes=customizationNotes.trim();
 const key=`${product.id}:${addonIds.join(",")}:${extraIds.join(",")}:${optionIds.join(",")}:${encodeURIComponent(notes)}`;
 const existing=cart.find(item=>cartLineKey(item)===key);
 if(existing)return cart.map(item=>cartLineKey(item)===key?{...item,quantity:item.quantity+quantity}:item);
 return [...cart,{
  ...product,
  addonIds,
  addons:selectedAddons.map(({id,name,price,imageUrl})=>({id,name,price,imageUrl})),
  extraIds,
  extras:selectedExtras.map(({id,nameEn,nameAr,price,imageUrl,categoryNameEn,categoryNameAr})=>({
   id,nameEn,nameAr,price,imageUrl,categoryNameEn,categoryNameAr,
  })),
  optionIds,
  selectedOptions:selectedOptions.map(option=>({
   id:option.id,groupId:option.groupId,kind:option.kind,groupNameEn:option.groupNameEn,
   groupNameAr:option.groupNameAr,nameEn:option.nameEn,nameAr:option.nameAr,price:option.price,
  })),
  customizationNotes:notes,
  quantity,
 }];
}

export const cartOrderItems=cart=>cart.map(item=>({
 productId:item.id,
 quantity:item.quantity,
 addonIds:[...(item.addonIds||[])].sort(),
 extraIds:[...(item.extraIds||[])].sort(),
 optionIds:[...(item.optionIds||[])].sort(),
 ...(item.customizationNotes?{customizationNotes:item.customizationNotes.trim()}:{}),
}));
