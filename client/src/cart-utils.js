export const cartLineKey=item=>`${item.id}:${[...(item.addonIds||[])].sort().join(",")}`;

export const cartItemTotal=item=>(Number(item.price)+(item.addons||[]).reduce((sum,addon)=>sum+Number(addon.price),0))*item.quantity;

export function mergeCartItem(cart,product,selectedAddons=[]){
 const addonIds=selectedAddons.map(addon=>addon.id).sort();
 const key=`${product.id}:${addonIds.join(",")}`;
 const existing=cart.find(item=>cartLineKey(item)===key);
 if(existing)return cart.map(item=>cartLineKey(item)===key?{...item,quantity:item.quantity+1}:item);
 return [...cart,{
  ...product,
  addonIds,
  addons:selectedAddons.map(({id,name,price,imageUrl})=>({id,name,price,imageUrl})),
  quantity:1,
 }];
}

export const cartOrderItems=cart=>cart.map(item=>({
 productId:item.id,
 quantity:item.quantity,
 addonIds:[...(item.addonIds||[])].sort(),
}));
