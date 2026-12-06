const apiErrorKeys={
 "The server returned an invalid response":"errors.invalidResponse",
 "Request failed":"errors.requestFailed",
 "Your session expired. Please sign in again.":"errors.sessionExpired",
 "Email or password is incorrect":"authentication.invalidCredentials",
 "Current password is incorrect.":"errors.currentPasswordInvalid",
 "Authentication required":"errors.authenticationRequired",
 "Invalid authorization header":"errors.invalidAuthorization",
 "Invalid or expired token":"errors.invalidToken",
 "Forbidden":"errors.forbidden",
 "Customer account required":"errors.customerRequired",
 "Validation failed":"errors.validationFailed",
 "Invalid JSON body":"errors.invalidJson",
 "Request body is too large":"errors.bodyTooLarge",
 "Record already exists":"errors.recordExists",
 "Related records prevent this change":"errors.relatedRecords",
 "Record not found":"errors.recordNotFound",
 "Database unavailable. Start PostgreSQL and verify DATABASE_URL.":"errors.databaseUnavailable",
 "Server error":"errors.serverError",
 "Route not found":"errors.routeNotFound",
 "Product not found":"errors.productNotFound",
 "Insufficient stock. Review your basket and try again.":"errors.insufficientStock",
 "Stock cannot be lower than pending order quantities.":"errors.pendingStock",
 "Stock quantity is only valid for tracked products":"errors.stockNotTracked",
 "A product in your basket is no longer available.":"errors.productUnavailable",
 "The selected delivery area is no longer available.":"errors.deliveryZoneUnavailable",
 "Invalid coupon code.":"errors.couponInvalid",
 "This coupon is expired or unavailable.":"errors.couponUnavailable",
 "The usage limit cannot be lower than the number of redemptions.":"errors.couponUsageLimit",
 "Coupon expiry must be in the future":"errors.couponExpiryFuture",
 "Paymob test checkout is not configured.":"errors.paymobUnavailable",
 "A phone number is required to place an order.":"errors.phoneRequired",
 "Paymob live credentials are disabled. Configure test keys only.":"errors.paymobLiveDisabled",
 "Paymob requires a public HTTPS notification URL.":"errors.paymobNotificationUrl",
 "Paymob could not start the test checkout. Please try again.":"errors.paymobRequestFailed",
 "Paymob returned an invalid checkout response.":"errors.paymobRequestFailed",
 "Paymob rejected the test checkout request. Check the test integration settings.":"errors.paymobIntegrationFailed",
 "Paymob returned an incomplete checkout response.":"errors.paymobRequestFailed",
 "This order is not awaiting a Paymob test payment.":"errors.paymobOrderUnavailable",
 "A Paymob checkout has already been created for this order.":"errors.paymobOrderUnavailable",
 "Verified payment is required before confirming a card order.":"errors.paymentNotVerified",
 "Paid card orders must be refunded before cancellation.":"errors.paidCardCancel",
 "Cancel the active Paymob checkout before cancelling this order.":"errors.paymobCancelFromCheckout",
 "Invalid Paymob webhook signature":"errors.invalidPaymobSignature",
 "Percentage discounts cannot exceed 100":"errors.validationFailed",
 "Order total exceeds the supported limit":"errors.orderTotalTooLarge",
 "Order not found":"errors.orderNotFound",
 "Invalid order status transition":"errors.invalidStatusTransition",
 "Order status changed. Refresh and try again.":"errors.orderChanged",
 "Orders can only be cancelled before the restaurant confirms them.":"errors.orderCancellationClosed",
 "Combine duplicate products into one cart line":"errors.duplicateProducts",
 "Combine identical product and add-on selections into one cart line":"errors.duplicateProducts",
 "Add-ons are currently unavailable.":"errors.addonsDisabled",
 "A selected add-on is no longer available.":"errors.addonUnavailable",
 "A selected add-on is not available for this product.":"errors.addonNotAssigned",
 "An add-on has insufficient stock. Review your basket and try again.":"errors.addonInsufficientStock",
 "An add-on can only be selected once per product.":"errors.duplicateAddons",
 "Extras are currently unavailable.":"errors.extrasDisabled",
 "A selected Extra is no longer available.":"errors.extraUnavailable",
 "A selected Extra is not available for this product.":"errors.extraNotAssigned",
 "An Extra can only be selected once per product.":"errors.duplicateExtras",
 "An Extra has insufficient stock. Review your basket and try again.":"errors.extraOutOfStock",
 "An Extra has insufficient stock. Review pending orders and try again.":"errors.extraOutOfStock",
 "Assignments are not used for Extras available to all products.":"errors.extraAssignmentsForAll",
 "Select at least one product for a product-specific Extra.":"errors.extraProductsRequired",
 "Select at least one category for a category-specific Extra.":"errors.extraCategoriesRequired",
 "One or more selected products or categories do not match the Extra availability scope.":"errors.extraAssignmentsInvalid",
 "Stock quantity requires tracked inventory.":"errors.extraStockNotTracked",
 "Select at least one product for a product-specific add-on.":"errors.selectedProductsRequired",
 "Product assignments are not used for add-ons available to all products.":"errors.assignmentsForAll",
 "One or more selected products do not exist.":"errors.selectedProductsInvalid",
 "Reassign the products in this category before deleting it":"errors.reassignProducts",
 "Refresh token required":"errors.refreshTokenRequired",
 "Invalid refresh token":"errors.invalidRefreshToken",
 "Refresh token expired, revoked or already used":"errors.invalidRefreshToken",
 "Too many contact submissions. Please try again later.":"errors.tooManyContactSubmissions",
};

export function localizeApiError(error,t){
 const message=typeof error==="string"?error:error?.message;
 if(error instanceof TypeError||message==="Failed to fetch")return t("errors.network");
 return t(apiErrorKeys[message]||"errors.requestFailed");
}

export function localizeNotification(message,t){
 if(typeof message!=="string")return t("notifications.newUpdate");
 const placed=/^Your order (.+) has been placed\.$/.exec(message);
 if(placed)return t("notifications.orderPlaced",{orderNumber:placed[1]});
 const update=/^Order (.+) is now (.+)$/.exec(message);
 if(update){
  const status=update[2].toUpperCase().replaceAll(" ","_");
  return t("notifications.orderStatus",{
   orderNumber:update[1],
   status:t(`statuses.${status}`,{defaultValue:t("statuses.UNKNOWN")}),
  });
 }
 return t("notifications.newUpdate");
}

export function localizedStatus(status,t){
 return t(`statuses.${status}`,{defaultValue:t("statuses.UNKNOWN")});
}

export function setLocalizedValidity(event,t){
 const field=event.target;
 const validity=field.validity;
 let key;
 let options={};
 if(validity.valueMissing)key="validation.required";
 else if(validity.typeMismatch&&field.type==="email")key="validation.invalidEmail";
 else if(validity.tooShort){key="validation.tooShort";options.count=field.minLength}
 else if(validity.tooLong){key="validation.tooLong";options.count=field.maxLength}
 else if(validity.rangeUnderflow){key="validation.minimum";options.value=field.min}
 else if(validity.rangeOverflow){key="validation.maximum";options.value=field.max}
 else if(validity.stepMismatch||validity.badInput)key="validation.invalidNumber";
 else if(validity.typeMismatch||validity.patternMismatch)key="validation.invalidFormat";
 field.setCustomValidity(key?t(key,options):"");
}

export function clearLocalizedValidity(event){
 event.target.setCustomValidity?.("");
}
