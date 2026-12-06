import {useCallback,useEffect,useState} from "react";
import {useTranslation} from "react-i18next";
import {Eye,EyeOff,Pencil,Plus,Trash2} from "lucide-react";
import {api,formatNumber,money} from "./api";
import ScrollReveal from "./ScrollReveal";
import AdminExtras from "./AdminExtras";
import {clearLocalizedValidity,localizeApiError,setLocalizedValidity} from "./translationUtils";

const emptyAddon={name:"",description:"",price:"",imageUrl:"",availableForAll:true,productIds:[],inventoryMode:"ALWAYS_AVAILABLE",stock:"0"};

export default function AdminAddons({user}){
 const{t}=useTranslation();
 const[activeSection,setActiveSection]=useState("addons");
 const[addons,setAddons]=useState([]),[products,setProducts]=useState([]);
 const[featureEnabled,setFeatureEnabled]=useState(false);
 const[form,setForm]=useState(emptyAddon),[editingId,setEditingId]=useState(null);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const[error,setError]=useState(""),[notice,setNotice]=useState("");

 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const[addonData,productData]=await Promise.all([api("/addons/all"),api("/products/all")]);
   setAddons(addonData.items);setProducts(productData.items);setFeatureEnabled(addonData.enabled===true);
  }catch(e){setError(e.message)}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{if(user?.role==="ADMIN")load();else setLoading(false)},[load,user]);

 if(user?.role!=="ADMIN")return <p>{t("workspace.adminRequired")}</p>;

 function resetForm(){
  setEditingId(null);
  setForm(emptyAddon);
 }
 async function saveAddon(event){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  const data={
   name:form.name,
   description:form.description,
   price:Number(form.price),
   availableForAll:form.availableForAll,
   productIds:form.availableForAll?[]:form.productIds,
   inventoryMode:form.inventoryMode,
   stock:form.inventoryMode==="TRACK_STOCK"?Number(form.stock):0,
  };
  if(form.imageUrl.trim())data.imageUrl=form.imageUrl.trim();
  else if(editingId)data.imageUrl=null;
  try{
   await api(editingId?`/addons/${editingId}`:"/addons",{method:editingId?"PATCH":"POST",body:JSON.stringify(data)});
   resetForm();setNotice(editingId?"saved":"created");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function toggleActive(addon){
  setBusy(true);setError("");setNotice("");
  try{
   await api(`/addons/${addon.id}`,{method:"PATCH",body:JSON.stringify({active:!addon.active})});
   setNotice(addon.active?"disabled":"enabled");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function toggleFeature(enabled){
  setBusy(true);setError("");setNotice("");
  try{
   const result=await api("/addons/settings",{method:"PATCH",body:JSON.stringify({enabled})});
   setFeatureEnabled(result.enabled);
   setNotice(result.enabled?"featureEnabledNotice":"featureDisabledNotice");
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function removeAddon(addon){
  if(!window.confirm(t("addons.deleteConfirm",{name:addon.name})))return;
  setBusy(true);setError("");setNotice("");
  try{
   await api(`/addons/${addon.id}`,{method:"DELETE"});
   if(editingId===addon.id)resetForm();
   setNotice("deleted");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 function editAddon(addon){
  setEditingId(addon.id);
  setForm({
   name:addon.name,
   description:addon.description||"",
   price:String(addon.price),
   imageUrl:addon.imageUrl||"",
   availableForAll:addon.availableForAll,
   productIds:addon.productAssignments.map(assignment=>assignment.productId),
   inventoryMode:addon.inventoryMode,
   stock:String(addon.stock),
  });
  window.scrollTo({top:0,behavior:"smooth"});
 }
 function toggleProduct(productId,checked){
  setForm(current=>({...current,productIds:checked
   ?[...current.productIds,productId]
   :current.productIds.filter(id=>id!==productId)}));
 }

 return <div className="addons-extras-page">
  <div className="admin-menu-tabs" role="group" aria-label={t("addons.tabs")}>
   <button className="admin-menu-tab" type="button" aria-pressed={activeSection==="addons"} onClick={()=>setActiveSection("addons")}>{t("addons.addonsTab")}</button>
   <button className="admin-menu-tab" type="button" aria-pressed={activeSection==="extras"} onClick={()=>setActiveSection("extras")}>{t("extras.tabTitle")}</button>
  </div>
  {activeSection==="extras"?<AdminExtras user={user}/>:<div className="addon-admin-panel">
  <div className="page-heading"><p className="eyebrow">{t("addons.eyebrow")}</p><ScrollReveal as="h2">{t("addons.manageTitle")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("addons.description")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message" role="status">{t(`addons.${notice}`)}</p>}
  {loading?<p className="status-message" role="status">{t("addons.loading")}</p>:<>
   <label className="addon-feature-toggle">
    <input type="checkbox" checked={featureEnabled} disabled={busy} onChange={event=>toggleFeature(event.target.checked)}/>
    <span className="addon-feature-toggle__copy"><strong>{t("addons.featureToggle")}</strong><small>{t(featureEnabled?"addons.featureEnabledDescription":"addons.featureDisabledDescription")}</small></span>
    <span className={featureEnabled?"availability":"availability availability--unavailable"}>{t(featureEnabled?"addons.featureEnabledStatus":"addons.featureDisabledStatus")}</span>
   </label>
   <div className="addon-admin-layout">
    <form className="form-card addon-admin-form" onSubmit={saveAddon} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
     <ScrollReveal as="h2">{editingId?t("addons.edit"):t("addons.create")}</ScrollReveal>
     <label>{t("addons.name")}<input required minLength={2} maxLength={120} placeholder={t("addons.exampleName")} value={form.name} onChange={event=>setForm(current=>({...current,name:event.target.value}))}/></label>
     <label>{t("addons.descriptionLabel")}<textarea maxLength={2000} value={form.description} onChange={event=>setForm(current=>({...current,description:event.target.value}))}/></label>
     <label>{t("addons.additionalPrice")}<input required type="number" min="0" max="99999999.99" step="0.01" value={form.price} onChange={event=>setForm(current=>({...current,price:event.target.value}))}/></label>
     <label>{t("addons.imageUrl")}<input type="url" maxLength={2048} value={form.imageUrl} onChange={event=>setForm(current=>({...current,imageUrl:event.target.value}))}/></label>
     <label>{t("addons.inventoryMode")}<select value={form.inventoryMode} onChange={event=>setForm(current=>({...current,inventoryMode:event.target.value,stock:event.target.value==="ALWAYS_AVAILABLE"?"0":current.stock}))}><option value="ALWAYS_AVAILABLE">{t("addons.unlimitedStock")}</option><option value="TRACK_STOCK">{t("addons.trackStock")}</option></select></label>
     {form.inventoryMode==="TRACK_STOCK"&&<label>{t("addons.stock")}<input required type="number" min="0" max="2147483647" step="1" value={form.stock} onChange={event=>setForm(current=>({...current,stock:event.target.value}))}/></label>}
     <fieldset className="addon-scope-options">
      <legend>{t("addons.availability")}</legend>
      <label><input type="radio" name="addon-scope" checked={form.availableForAll} onChange={()=>setForm(current=>({...current,availableForAll:true,productIds:[]}))}/>{t("addons.availableForAll")}</label>
      <label><input type="radio" name="addon-scope" checked={!form.availableForAll} onChange={()=>setForm(current=>({...current,availableForAll:false}))}/>{t("addons.selectedProducts")}</label>
     </fieldset>
     {!form.availableForAll&&<fieldset className="addon-products-fieldset">
      <legend>{t("addons.selectProducts")}</legend>
      {!products.length?<p className="summary-note">{t("addons.noProducts")}</p>:<div className="addon-product-options">{products.map(product=><label key={product.id} dir="auto">
       <input type="checkbox" checked={form.productIds.includes(product.id)} onChange={event=>toggleProduct(product.id,event.target.checked)}/>
       <span>{product.name}</span>
      </label>)}</div>}
     </fieldset>}
     <div className="form-actions"><button className="button button--primary" disabled={busy||(!form.availableForAll&&!form.productIds.length)}>{!editingId&&<Plus size={16}/>} {editingId?t("common.save"):t("addons.create")}</button>
      {editingId&&<button className="button button--outline" type="button" disabled={busy} onClick={resetForm}>{t("adminMenu.cancelEdit")}</button>}
     </div>
    </form>
    <div className="addon-admin-list">
     {!addons.length?<p className="empty-state">{t("addons.empty")}</p>:addons.map(addon=><article className="addon-admin-card" key={addon.id}>
      <div className="addon-admin-card__header"><div><h2 dir="auto">{addon.name}</h2><p>{t("addons.additionalPrice")}: {money(addon.price)}</p></div><span className={addon.active?"availability":"availability availability--unavailable"}>{t(addon.active?"addons.active":"addons.inactive")}</span></div>
      {addon.description&&<p className="addon-admin-card__description" dir="auto">{addon.description}</p>}
      <p className="addon-admin-card__scope">{addon.availableForAll?t("addons.availableForAll"):t("addons.assignedProducts",{products:addon.productAssignments.map(assignment=>assignment.product.name).join(", ")})}</p>
      <p className="addon-admin-card__scope">{addon.inventoryMode==="TRACK_STOCK"?t("addons.stockValue",{count:formatNumber(addon.stock)}):t("addons.unlimitedStock")}</p>
      <div className="addon-admin-card__actions"><button className="button button--outline button--compact" type="button" disabled={busy} onClick={()=>editAddon(addon)}><Pencil size={15}/>{t("common.edit")}</button>
       <button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>toggleActive(addon)}>{addon.active?<><EyeOff size={15}/>{t("addons.disable")}</>:<><Eye size={15}/>{t("addons.enable")}</>}</button>
       <button className="button button--quiet button--compact button--danger" type="button" disabled={busy} onClick={()=>removeAddon(addon)}><Trash2 size={15}/>{t("common.delete")}</button>
      </div>
     </article>)}
    </div>
   </div>
   <p className="summary-note">{t("addons.snapshotNote")}</p>
  </>}
 </div>}
 </div>;
}
