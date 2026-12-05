import {useCallback,useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {Eye,EyeOff,Pencil,Plus} from "lucide-react";
import {api,formatNumber,money} from "./api";
import ScrollReveal from "./ScrollReveal";
import {clearLocalizedValidity,localizeApiError,setLocalizedValidity} from "./translationUtils";

const emptyZone={name:"",threshold:"500",feeBelowThreshold:"25",feeAtOrAboveThreshold:"0"};
const emptyCoupon={code:"",discountType:"PERCENTAGE",discountValue:"10",expiresAt:"",maxUses:""};
const localDateTime=value=>{
 const date=new Date(value);
 return Number.isNaN(date.getTime())?"":new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
};

export default function AdminSettings({user}){
 const{t,i18n}=useTranslation();
 const[zones,setZones]=useState([]),[coupons,setCoupons]=useState([]);
 const[zoneForm,setZoneForm]=useState(emptyZone),[couponForm,setCouponForm]=useState(emptyCoupon);
 const[editingZone,setEditingZone]=useState(null),[editingCoupon,setEditingCoupon]=useState(null);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const[error,setError]=useState(""),[notice,setNotice]=useState("");

 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const[zoneData,couponData]=await Promise.all([api("/delivery-zones/all"),api("/coupons/all")]);
   setZones(zoneData.items);setCoupons(couponData.items);
  }catch(e){setError(e.message)}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{if(user?.role==="ADMIN")load();else setLoading(false)},[load,user]);

 if(user?.role!=="ADMIN")return <section className="section page-section workspace-page"><div className="page-heading"><p className="eyebrow">{t("workspace.eyebrow")}</p><ScrollReveal as="h1">{t("settings.title")}</ScrollReveal></div><p>{t("workspace.adminRequired")} <Link to="/login">{t("adminMenu.signIn")}</Link></p></section>;

 async function saveZone(event){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  const data={name:zoneForm.name,threshold:Number(zoneForm.threshold),feeBelowThreshold:Number(zoneForm.feeBelowThreshold),feeAtOrAboveThreshold:Number(zoneForm.feeAtOrAboveThreshold)};
  try{
   await api(editingZone?`/delivery-zones/${editingZone}`:"/delivery-zones",{
    method:editingZone?"PATCH":"POST",body:JSON.stringify(data),
   });
   setZoneForm(emptyZone);setEditingZone(null);setNotice("zoneSaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function toggleZone(zone){
  setBusy(true);setError("");setNotice("");
  try{
   await api(`/delivery-zones/${zone.id}`,{method:"PATCH",body:JSON.stringify({active:!zone.active})});
   setNotice(zone.active?"zoneDisabled":"zoneEnabled");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function saveCoupon(event){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  try{
   const expiresAt=new Date(couponForm.expiresAt);
   if(Number.isNaN(expiresAt.getTime()))throw new Error("Coupon expiry must be in the future");
   const data={
    code:couponForm.code,
    discountType:couponForm.discountType,
    discountValue:Number(couponForm.discountValue),
    expiresAt:expiresAt.toISOString(),
    maxUses:couponForm.maxUses.trim()?Number(couponForm.maxUses):null,
   };
   await api(editingCoupon?`/coupons/${editingCoupon}`:"/coupons",{
    method:editingCoupon?"PATCH":"POST",body:JSON.stringify(data),
   });
   setCouponForm(emptyCoupon);setEditingCoupon(null);setNotice("couponSaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function toggleCoupon(coupon){
  setBusy(true);setError("");setNotice("");
  try{
   await api(`/coupons/${coupon.id}`,{method:"PATCH",body:JSON.stringify({active:!coupon.active})});
   setNotice(coupon.active?"couponDisabled":"couponEnabled");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 function editZone(zone){
  setEditingZone(zone.id);
  setZoneForm({name:zone.name,threshold:String(zone.threshold),feeBelowThreshold:String(zone.feeBelowThreshold),feeAtOrAboveThreshold:String(zone.feeAtOrAboveThreshold)});
  window.scrollTo({top:0,behavior:"smooth"});
 }

 function editCoupon(coupon){
  setEditingCoupon(coupon.id);
  setCouponForm({
   code:coupon.code,discountType:coupon.discountType,discountValue:String(coupon.discountValue),
   expiresAt:localDateTime(coupon.expiresAt),maxUses:coupon.maxUses===null?"":String(coupon.maxUses),
  });
  window.scrollTo({top:0,behavior:"smooth"});
 }

 const expiryMinimum=localDateTime(Date.now());
 return <section className="section page-section workspace-page">
  <div className="page-heading"><p className="eyebrow">{t("settings.eyebrow")}</p><ScrollReveal as="h1">{t("settings.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("settings.description")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message" role="status">{t(`settings.${notice}`)}</p>}
  {loading?<p className="status-message" role="status">{t("settings.loading")}</p>:<>
   <div className="admin-form-grid">
    <div>
     <form className="form-card" onSubmit={saveZone} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
      <ScrollReveal as="h2">{editingZone?t("settings.zoneEdit"):t("settings.zoneAdd")}</ScrollReveal>
      <label>{t("settings.zoneName")}<input required minLength="2" maxLength="120" value={zoneForm.name} onChange={event=>setZoneForm(form=>({...form,name:event.target.value}))}/></label>
      <label>{t("settings.threshold")}<input required type="number" min="0" max="99999999.99" step="0.01" value={zoneForm.threshold} onChange={event=>setZoneForm(form=>({...form,threshold:event.target.value}))}/></label>
      <label>{t("settings.feeBelowThreshold")}<input required type="number" min="0" max="99999999.99" step="0.01" value={zoneForm.feeBelowThreshold} onChange={event=>setZoneForm(form=>({...form,feeBelowThreshold:event.target.value}))}/></label>
      <label>{t("settings.feeAtOrAboveThreshold")}<input required type="number" min="0" max="99999999.99" step="0.01" value={zoneForm.feeAtOrAboveThreshold} onChange={event=>setZoneForm(form=>({...form,feeAtOrAboveThreshold:event.target.value}))}/></label>
      <div className="form-actions"><button className="button button--primary" disabled={busy}>{!editingZone&&<Plus size={16}/>} {editingZone?t("common.save"):t("settings.zoneAdd")}</button>
       {editingZone&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{setEditingZone(null);setZoneForm(emptyZone)}}>{t("adminMenu.cancelEdit")}</button>}
      </div>
     </form>
     <ul className="category-admin-list settings-list">{zones.map(zone=><li key={zone.id}>
      <span><strong dir="auto">{zone.name}</strong><small>{t("settings.zoneRateSummary",{threshold:money(zone.threshold),below:money(zone.feeBelowThreshold),above:money(zone.feeAtOrAboveThreshold)})}</small></span>
      <div><button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>editZone(zone)}><Pencil size={15}/>{t("common.edit")}</button>
       <button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>toggleZone(zone)}>{zone.active?<><EyeOff size={15}/>{t("settings.disable")}</>:<><Eye size={15}/>{t("settings.enable")}</>}</button>
      </div>
     </li>)}</ul>
    </div>

    <div>
     <form className="form-card" onSubmit={saveCoupon} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
      <ScrollReveal as="h2">{editingCoupon?t("settings.couponEdit"):t("settings.couponAdd")}</ScrollReveal>
      <label>{t("settings.couponCode")}<input required minLength="3" maxLength="32" pattern="[A-Za-z0-9_-]+" autoCapitalize="characters" value={couponForm.code} onChange={event=>setCouponForm(form=>({...form,code:event.target.value.toUpperCase()}))}/></label>
      <label>{t("settings.discountType")}<select value={couponForm.discountType} onChange={event=>setCouponForm(form=>({...form,discountType:event.target.value}))}><option value="PERCENTAGE">{t("settings.percentage")}</option><option value="FIXED_AMOUNT">{t("settings.fixedAmount")}</option></select></label>
      <label>{t("settings.discountValue")}<input required type="number" min="0.01" max={couponForm.discountType==="PERCENTAGE"?"100":"99999999.99"} step="0.01" value={couponForm.discountValue} onChange={event=>setCouponForm(form=>({...form,discountValue:event.target.value}))}/></label>
      <label>{t("settings.expiresAt")}<input required type="datetime-local" min={expiryMinimum} value={couponForm.expiresAt} onChange={event=>setCouponForm(form=>({...form,expiresAt:event.target.value}))}/></label>
      <label>{t("settings.maxUses")}<input type="number" min="1" step="1" value={couponForm.maxUses} onChange={event=>setCouponForm(form=>({...form,maxUses:event.target.value}))}/><small>{t("settings.unlimitedUsesHint")}</small></label>
      <div className="form-actions"><button className="button button--primary" disabled={busy}>{!editingCoupon&&<Plus size={16}/>} {editingCoupon?t("common.save"):t("settings.couponAdd")}</button>
       {editingCoupon&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{setEditingCoupon(null);setCouponForm(emptyCoupon)}}>{t("adminMenu.cancelEdit")}</button>}
      </div>
     </form>
     <ul className="category-admin-list settings-list">{coupons.map(coupon=>{
      const expired=new Date(coupon.expiresAt)<=new Date();
      const exhausted=coupon.maxUses!==null&&coupon.usedCount>=coupon.maxUses;
      return <li key={coupon.id}>
       <span><strong dir="ltr">{coupon.code}</strong><small>{coupon.discountType==="PERCENTAGE"?t("settings.percentDiscount",{value:formatNumber(coupon.discountValue)}):t("settings.fixedDiscount",{value:money(coupon.discountValue)})} · {t("settings.usageCount",{used:formatNumber(coupon.usedCount),limit:coupon.maxUses===null?t("settings.unlimited"):formatNumber(coupon.maxUses)})} · {t("settings.expiresValue",{date:new Date(coupon.expiresAt).toLocaleString(i18n.resolvedLanguage==="ar"?"ar-EG":"en-EG")})}</small></span>
       <div><span className={coupon.active&&!expired&&!exhausted?"availability":"availability availability--unavailable"}>{!coupon.active?t("settings.disabled"):expired?t("settings.expired"):exhausted?t("settings.exhausted"):t("settings.active")}</span>
        <button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>editCoupon(coupon)}><Pencil size={15}/>{t("common.edit")}</button>
        <button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>toggleCoupon(coupon)}>{coupon.active?<><EyeOff size={15}/>{t("settings.disable")}</>:<><Eye size={15}/>{t("settings.enable")}</>}</button>
       </div>
      </li>;
     })}</ul>
    </div>
   </div>
  </>}
 </section>;
}
