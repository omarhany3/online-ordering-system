import {useCallback,useEffect,useState} from "react";
import {useTranslation} from "react-i18next";
import {Eye,EyeOff,Pencil,Plus,Trash2} from "lucide-react";
import {api,formatNumber,money} from "./api";
import ScrollReveal from "./ScrollReveal";
import {clearLocalizedValidity,localizeApiError,setLocalizedValidity} from "./translationUtils";

const emptyExtra={
 nameEn:"",nameAr:"",descriptionEn:"",descriptionAr:"",
 categoryNameEn:"Sauces",categoryNameAr:"صلصات",price:"",imageUrl:"",
 scope:"ALL_PRODUCTS",productIds:[],categoryIds:[],active:true,available:true,
 inventoryMode:"ALWAYS_AVAILABLE",stock:"0",displayOrder:"0",
};

export default function AdminExtras({user}){
 const{t}=useTranslation();
 const[items,setItems]=useState([]),[products,setProducts]=useState([]),[categories,setCategories]=useState([]);
 const[enabled,setEnabled]=useState(false),[form,setForm]=useState(emptyExtra),[editingId,setEditingId]=useState(null);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const data=await api("/extras/all");
   setItems(data.items);setProducts(data.products);setCategories(data.categories);setEnabled(data.enabled===true);
  }catch(e){setError(e.message)}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{if(user?.role==="ADMIN")load();else setLoading(false)},[load,user]);

 if(user?.role!=="ADMIN")return <p>{t("workspace.adminRequired")}</p>;

 function resetForm(){setEditingId(null);setForm(emptyExtra)}
 async function saveExtra(event){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  const data={
   ...form,price:Number(form.price),stock:form.inventoryMode==="TRACK_STOCK"?Number(form.stock):0,
   displayOrder:Number(form.displayOrder),descriptionEn:form.descriptionEn.trim()||null,
   descriptionAr:form.descriptionAr.trim()||null,imageUrl:form.imageUrl.trim()||null,
   productIds:form.scope==="SELECTED_PRODUCTS"?form.productIds:[],
   categoryIds:form.scope==="SELECTED_CATEGORIES"?form.categoryIds:[],
  };
  try{
   await api(editingId?`/extras/${editingId}`:"/extras",{method:editingId?"PATCH":"POST",body:JSON.stringify(data)});
   resetForm();setNotice(editingId?"saved":"created");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function toggleFeature(value){
  setBusy(true);setError("");setNotice("");
  try{
   const result=await api("/extras/settings",{method:"PATCH",body:JSON.stringify({enabled:value})});
   setEnabled(result.enabled);setNotice(result.enabled?"featureEnabledNotice":"featureDisabledNotice");
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function updateExtra(extra,data,noticeKey){
  setBusy(true);setError("");setNotice("");
  try{await api(`/extras/${extra.id}`,{method:"PATCH",body:JSON.stringify(data)});setNotice(noticeKey);await load()}
  catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function removeExtra(extra){
  if(!window.confirm(t("extras.deleteConfirm",{name:i18nName(extra)})))return;
  setBusy(true);setError("");setNotice("");
  try{
   const result=await api(`/extras/${extra.id}`,{method:"DELETE"});
   if(editingId===extra.id)resetForm();
   setNotice(result.archived?"archived":"deleted");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 function i18nName(extra){return extra.nameEn}
 function editExtra(extra){
  setEditingId(extra.id);
  setForm({
   nameEn:extra.nameEn,nameAr:extra.nameAr,descriptionEn:extra.descriptionEn||"",descriptionAr:extra.descriptionAr||"",
   categoryNameEn:extra.categoryNameEn,categoryNameAr:extra.categoryNameAr,price:String(extra.price),imageUrl:extra.imageUrl||"",
   scope:extra.scope,productIds:extra.productAssignments.map(item=>item.productId),categoryIds:extra.categoryAssignments.map(item=>item.categoryId),
   active:extra.active,available:extra.available,inventoryMode:extra.inventoryMode,stock:String(extra.stock),displayOrder:String(extra.displayOrder),
  });
  window.scrollTo({top:0,behavior:"smooth"});
 }
 function toggleAssignment(key,id,checked){
  setForm(current=>({...current,[key]:checked?[...current[key],id]:current[key].filter(value=>value!==id)}));
 }
 function assignmentLabel(extra){
  if(extra.scope==="ALL_PRODUCTS")return t("extras.availableForAll");
  if(extra.scope==="SELECTED_PRODUCTS")return t("extras.assignedProducts",{products:extra.productAssignments.map(item=>item.product.name).join(", ")});
  return t("extras.assignedCategories",{categories:extra.categoryAssignments.map(item=>item.category.name).join(", ")});
 }
 return <div className="extras-admin-panel">
  <div className="page-heading"><p className="eyebrow">{t("extras.eyebrow")}</p><ScrollReveal as="h2">{t("extras.manageTitle")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("extras.description")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message" role="status">{t(`extras.${notice}`)}</p>}
  {loading?<p className="status-message" role="status">{t("extras.loading")}</p>:<>
   <label className="addon-feature-toggle extras-feature-toggle">
    <input type="checkbox" checked={enabled} disabled={busy} onChange={event=>toggleFeature(event.target.checked)}/>
    <span className="addon-feature-toggle__copy"><strong>{t("extras.featureToggle")}</strong><small>{t(enabled?"extras.featureEnabledDescription":"extras.featureDisabledDescription")}</small></span>
    <span className={enabled?"availability":"availability availability--unavailable"}>{t(enabled?"extras.featureEnabledStatus":"extras.featureDisabledStatus")}</span>
   </label>
   <div className="addon-admin-layout extras-admin-layout">
    <form className="form-card addon-admin-form extras-admin-form" onSubmit={saveExtra} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
     <ScrollReveal as="h2">{editingId?t("extras.edit"):t("extras.create")}</ScrollReveal>
     <div className="admin-form-grid">
      <label>{t("extras.nameEn")}<input required minLength={2} maxLength={120} value={form.nameEn} onChange={event=>setForm(current=>({...current,nameEn:event.target.value}))}/></label>
      <label>{t("extras.nameAr")}<input required minLength={2} maxLength={120} dir="rtl" value={form.nameAr} onChange={event=>setForm(current=>({...current,nameAr:event.target.value}))}/></label>
      <label>{t("extras.descriptionEn")}<textarea maxLength={2000} value={form.descriptionEn} onChange={event=>setForm(current=>({...current,descriptionEn:event.target.value}))}/></label>
      <label>{t("extras.descriptionAr")}<textarea maxLength={2000} dir="rtl" value={form.descriptionAr} onChange={event=>setForm(current=>({...current,descriptionAr:event.target.value}))}/></label>
      <label>{t("extras.price")}<input required type="number" min="0" max="99999999.99" step="0.01" value={form.price} onChange={event=>setForm(current=>({...current,price:event.target.value}))}/></label>
      <label>{t("extras.imageUrl")}<input type="url" maxLength={2048} placeholder="https://" value={form.imageUrl} onChange={event=>setForm(current=>({...current,imageUrl:event.target.value}))}/></label>
      <label>{t("extras.categoryNameEn")}<input required maxLength={80} value={form.categoryNameEn} onChange={event=>setForm(current=>({...current,categoryNameEn:event.target.value}))}/></label>
      <label>{t("extras.categoryNameAr")}<input required maxLength={80} dir="rtl" value={form.categoryNameAr} onChange={event=>setForm(current=>({...current,categoryNameAr:event.target.value}))}/></label>
      <label>{t("extras.displayOrder")}<input type="number" min="0" max="10000" step="1" value={form.displayOrder} onChange={event=>setForm(current=>({...current,displayOrder:event.target.value}))}/></label>
      <label>{t("extras.inventoryMode")}<select value={form.inventoryMode} onChange={event=>setForm(current=>({...current,inventoryMode:event.target.value,stock:event.target.value==="ALWAYS_AVAILABLE"?"0":current.stock}))}><option value="ALWAYS_AVAILABLE">{t("extras.unlimitedStock")}</option><option value="TRACK_STOCK">{t("extras.trackStock")}</option></select></label>
      {form.inventoryMode==="TRACK_STOCK"&&<label>{t("extras.stock")}<input required type="number" min="0" max="2147483647" step="1" value={form.stock} onChange={event=>setForm(current=>({...current,stock:event.target.value}))}/></label>}
     </div>
     <fieldset className="addon-scope-options">
      <legend>{t("extras.scope")}</legend>
      {["ALL_PRODUCTS","SELECTED_PRODUCTS","SELECTED_CATEGORIES"].map(scope=><label key={scope}><input type="radio" name="extra-scope" checked={form.scope===scope} onChange={()=>setForm(current=>({...current,scope,productIds:scope==="SELECTED_PRODUCTS"?current.productIds:[],categoryIds:scope==="SELECTED_CATEGORIES"?current.categoryIds:[]}))}/>{t(`extras.scopes.${scope}`)}</label>)}
     </fieldset>
     {form.scope==="SELECTED_PRODUCTS"&&<fieldset className="addon-products-fieldset"><legend>{t("extras.selectProducts")}</legend><div className="addon-product-options">{products.map(product=><label key={product.id} dir="auto"><input type="checkbox" checked={form.productIds.includes(product.id)} onChange={event=>toggleAssignment("productIds",product.id,event.target.checked)}/><span>{product.name}</span></label>)}</div></fieldset>}
     {form.scope==="SELECTED_CATEGORIES"&&<fieldset className="addon-products-fieldset"><legend>{t("extras.selectCategories")}</legend><div className="addon-product-options">{categories.map(category=><label key={category.id} dir="auto"><input type="checkbox" checked={form.categoryIds.includes(category.id)} onChange={event=>toggleAssignment("categoryIds",category.id,event.target.checked)}/><span>{category.name}</span></label>)}</div></fieldset>}
     <div className="extras-form-switches"><label className="feature-checkbox"><input type="checkbox" checked={form.active} onChange={event=>setForm(current=>({...current,active:event.target.checked}))}/>{t("extras.active")}</label><label className="feature-checkbox"><input type="checkbox" checked={form.available} onChange={event=>setForm(current=>({...current,available:event.target.checked}))}/>{t("extras.available")}</label></div>
     <div className="form-actions"><button className="button button--primary" disabled={busy||!form.nameEn.trim()||!form.nameAr.trim()||(form.scope==="SELECTED_PRODUCTS"&&!form.productIds.length)||(form.scope==="SELECTED_CATEGORIES"&&!form.categoryIds.length)}>{!editingId&&<Plus size={16}/>} {editingId?t("common.save"):t("extras.create")}</button>{editingId&&<button className="button button--outline" type="button" disabled={busy} onClick={resetForm}>{t("adminMenu.cancelEdit")}</button>}</div>
    </form>
    <div className="addon-admin-list extras-admin-list">
     {!items.length?<p className="empty-state">{t("extras.empty")}</p>:items.map(extra=><article className="addon-admin-card extras-admin-card" key={extra.id}>
      <div className="addon-admin-card__header"><div><h2 dir="auto">{extra.nameEn} · {extra.nameAr}</h2><p>{t("extras.price")}: {money(extra.price)} · {extra.categoryNameEn} / {extra.categoryNameAr}</p></div><span className={extra.active&&extra.available?"availability":"availability availability--unavailable"}>{t(extra.active&&extra.available?"extras.availableStatus":"extras.unavailableStatus")}</span></div>
      {(extra.descriptionEn||extra.descriptionAr)&&<p className="addon-admin-card__description" dir="auto">{extra.descriptionEn}{extra.descriptionEn&&extra.descriptionAr?" · ":""}{extra.descriptionAr}</p>}
      <p className="addon-admin-card__scope">{assignmentLabel(extra)}</p>
      <p className="addon-admin-card__scope">{extra.inventoryMode==="TRACK_STOCK"?t("extras.stockValue",{count:formatNumber(extra.stock)}):t("extras.unlimitedStock")}</p>
      <div className="addon-admin-card__actions"><button className="button button--outline button--compact" type="button" disabled={busy} onClick={()=>editExtra(extra)}><Pencil size={15}/>{t("common.edit")}</button>
       <button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>updateExtra(extra,{active:!extra.active},extra.active?"disabled":"enabled")}>{extra.active?<><EyeOff size={15}/>{t("extras.disable")}</>:<><Eye size={15}/>{t("extras.enable")}</>}</button>
       <button className="button button--quiet button--compact button--danger" type="button" disabled={busy} onClick={()=>removeExtra(extra)}><Trash2 size={15}/>{t("common.delete")}</button>
      </div>
     </article>)}
    </div>
   </div>
   <p className="summary-note">{t("extras.snapshotNote")}</p>
  </>}
 </div>;
}
