import test from "node:test";
import assert from "node:assert/strict";
import {cartItemTotal,cartOrderItems,mergeCartItem} from "../src/cart-utils.js";

const product={id:"product-1",name:"Burger",price:"100.00",imageUrl:null};
const cheese={id:"addon-1",name:"Extra Cheese",price:"25.00"};
const sauce={id:"addon-2",name:"BBQ Sauce",price:"15.00"};

test("cart keeps add-on combinations separate and merges equivalent selections",()=>{
 let cart=mergeCartItem([],product,[cheese,sauce]);
 cart=mergeCartItem(cart,product,[sauce,cheese]);
 cart=mergeCartItem(cart,product,[cheese]);
 assert.equal(cart.length,2);
 assert.equal(cart[0].quantity,2);
 assert.equal(cart[1].quantity,1);
 assert.deepEqual(cart[0].addonIds,["addon-1","addon-2"]);
});

test("cart totals include per-unit add-on prices and checkout sends IDs only",()=>{
 const item={...mergeCartItem([],product,[cheese,sauce])[0],quantity:2};
 assert.equal(cartItemTotal(item),280);
 assert.deepEqual(cartOrderItems([item]),[{
  productId:"product-1",
  quantity:2,
  addonIds:["addon-1","addon-2"],
 }]);
});
