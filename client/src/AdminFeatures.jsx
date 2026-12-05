import{useCallback,useEffect,useState}from"react";
import{Link}from"react-router-dom";
import{useTranslation}from"react-i18next";
import{Check,Eye,EyeOff,Plus,Trash2}from"lucide-react";
import{api,formatNumber,money}from"./api";
import ScrollReveal from"./ScrollReveal";
import{localizeApiError}from"./translationUtils";

const emptyGroup=()=>({
 kind:"VARIANT",nameEn:"",nameAr:"",descriptionEn:"",descriptionAr:"",
 selectionType:"SINGLE",scope:"ALL_PRODUCTS",required:false,minSelections:0,
 maxSelections:1,displayOrder:0,active:true,productIds:[],categoryIds:[],
 options:[{nameEn:"",nameAr:"",price:"0",isDefault:false,active:true,displayOrder:0}],
});
const statusCodes=["PENDING","CONFIRMED","PREPARING","READY","OUT_FOR_DELIVERY","DELIVERED","CANCELLED"];
const arrayToggle=(values,value)=>values.includes(value)?values.filter(item=>item!==value):[...values,value];

export default function AdminFeatures({user}){
 const{t}=useTranslation();
 const[features,setFeatures]=useState([]),[groups,setGroups]=useState([]),[products,setProducts]=useState([]),[categories,setCategories]=useState([]),[reviews,setReviews]=useState([]),[reviewResponses,setReviewResponses]=useState({});
 const[groupForm,setGroupForm]=useState(emptyGroup),[editingGroup,setEditingGroup]=useState("");
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const[settings,options,reviewData]=await Promise.all([
    api("/features/settings"),api("/options/groups/all"),api("/reviews/all"),
   ]);
   setFeatures(settings.features);setGroups(options.groups);setProducts(options.products);setCategories(options.categories);setReviews(reviewData.items);
  }catch(e){setError(e.message)}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{if(user?.role==="ADMIN")load();else setLoading(false)},[load,user]);
 if(user?.role!=="ADMIN")return <section className="section page-section workspace-page"><div className="page-heading"><p className="eyebrow">{t("workspace.eyebrow")}</p><ScrollReveal as="h1">{t("features.adminTitle")}</ScrollReveal></div><p>{t("workspace.adminRequired")} <Link to="/login">{t("workspace.signIn")}</Link></p></section>;

 async function saveFeature(feature,changes){
  setBusy(true);setError("");setNotice("");
  try{
   const{feature:updated}=await api(`/features/settings/${feature.key}`,{method:"PATCH",body:JSON.stringify(changes)});
   setFeatures(current=>current.map(item=>item.key===updated.key?updated:item));
   setNotice("featureSaved");
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function toggleFeature(feature){
  await saveFeature(feature,{enabled:!feature.enabled});
 }
 function updateConfig(feature,key,value){
  setFeatures(current=>current.map(item=>item.key===feature.key?{...item,config:{...item.config,[key]:value}}:item));
 }
 function editGroup(group){
  setEditingGroup(group.id);
  setGroupForm({
   kind:group.kind,nameEn:group.nameEn,nameAr:group.nameAr,descriptionEn:group.descriptionEn||"",descriptionAr:group.descriptionAr||"",
   selectionType:group.selectionType,scope:group.scope,required:group.required,minSelections:group.minSelections,maxSelections:group.maxSelections,
   displayOrder:group.displayOrder,active:group.active,
   productIds:group.productAssignments.map(item=>item.productId),categoryIds:group.categoryAssignments.map(item=>item.categoryId),
   options:group.options.map(option=>({nameEn:option.nameEn,nameAr:option.nameAr,price:String(option.price),isDefault:option.isDefault,active:option.active,displayOrder:option.displayOrder})),
  });
  window.scrollTo({top:0,behavior:"smooth"});
 }
 async function saveGroup(event){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  const data={
   ...groupForm,minSelections:Number(groupForm.minSelections),maxSelections:Number(groupForm.maxSelections),displayOrder:Number(groupForm.displayOrder),
   options:groupForm.options.map((option,index)=>({...option,price:Number(option.price),displayOrder:Number(option.displayOrder??index)})),
  };
  try{
   await api(editingGroup?`/options/groups/${editingGroup}`:"/options/groups",{method:editingGroup?"PUT":"POST",body:JSON.stringify(data)});
   setGroupForm(emptyGroup());setEditingGroup("");setNotice("groupSaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function deleteGroup(group){
  if(!window.confirm(t("features.deleteGroupConfirm",{name:group.nameEn})))return;
  setBusy(true);setError("");setNotice("");
  try{await api(`/options/groups/${group.id}`,{method:"DELETE"});setNotice("groupDeleted");await load()}
  catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function moderateReview(review,status){
  setBusy(true);setError("");setNotice("");
  try{
   await api(`/reviews/${review.id}`,{method:"PATCH",body:JSON.stringify({status})});
   setNotice("reviewSaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 async function saveReviewResponse(review){
  setBusy(true);setError("");setNotice("");
  try{
   const response=(reviewResponses[review.id]??review.adminResponse??"").trim()||null;
   await api(`/reviews/${review.id}`,{method:"PATCH",body:JSON.stringify({adminResponse:response})});
   setNotice("reviewSaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 const setForm=(key,value)=>setGroupForm(current=>({...current,[key]:value}));
 const updateOption=(index,key,value)=>setForm("options",groupForm.options.map((option,i)=>i===index?{...option,[key]:value}:option));
 const commonStatuses=statusCodes.map(code=>({code,label:t(`statuses.${code}`)}));

 return <section className="section page-section workspace-page">
  <div className="page-heading"><p className="eyebrow">{t("features.adminEyebrow")}</p><ScrollReveal as="h1">{t("features.adminTitle")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("features.adminDescription")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message" role="status">{t(`features.${notice}`)}</p>}
  {loading?<p className="status-message" role="status">{t("features.loading")}</p>:<>
   <section className="feature-settings-section">
    <h2>{t("features.settingsHeading")}</h2>
    <div className="feature-switch-grid">{features.map(feature=><article className="feature-setting-card" key={feature.key}>
     <div className="feature-setting-card__heading"><div><h3>{t(`features.featureTitles.${feature.key}`)}</h3><p>{t(`features.featureDescriptions.${feature.key}`)}</p></div>
      <button className={`button button--compact ${feature.enabled?"button--primary":"button--outline"}`} type="button" disabled={busy} aria-pressed={feature.enabled} onClick={()=>toggleFeature(feature)}>{feature.enabled?<><Eye size={15}/>{t("features.enabled")}</>:<><EyeOff size={15}/>{t("features.disabled")}</>}</button>
     </div>
     <FeatureConfig feature={feature} updateConfig={updateConfig} onSave={()=>saveFeature(feature,{config:feature.config})} busy={busy} t={t} statuses={commonStatuses}/>
    </article>)}</div>
   </section>

   <section className="feature-settings-section">
    <div className="section-heading"><div><p className="eyebrow">{t("features.optionGroupsEyebrow")}</p><h2>{t("features.optionGroupsTitle")}</h2></div></div>
    <form className="form-card feature-group-form" onSubmit={saveGroup} aria-busy={busy}>
     <h3>{editingGroup?t("features.editGroup"):t("features.createGroup")}</h3>
     <div className="admin-form-grid">
      <label>{t("features.groupType")}<select value={groupForm.kind} onChange={event=>setForm("kind",event.target.value)}><option value="VARIANT">{t("features.variant")}</option><option value="CUSTOMIZATION">{t("features.customization")}</option></select></label>
      <label>{t("features.selectionType")}<select value={groupForm.selectionType} onChange={event=>setForm("selectionType",event.target.value)}><option value="SINGLE">{t("features.singleChoice")}</option><option value="MULTIPLE">{t("features.multipleChoice")}</option></select></label>
      <label>{t("features.groupNameEn")}<input required minLength="2" maxLength="120" value={groupForm.nameEn} onChange={event=>setForm("nameEn",event.target.value)}/></label>
      <label>{t("features.groupNameAr")}<input required minLength="2" maxLength="120" dir="rtl" value={groupForm.nameAr} onChange={event=>setForm("nameAr",event.target.value)}/></label>
      <label>{t("features.groupDescriptionEn")}<input maxLength="500" value={groupForm.descriptionEn} onChange={event=>setForm("descriptionEn",event.target.value)}/></label>
      <label>{t("features.groupDescriptionAr")}<input maxLength="500" dir="rtl" value={groupForm.descriptionAr} onChange={event=>setForm("descriptionAr",event.target.value)}/></label>
      <label>{t("features.groupScope")}<select value={groupForm.scope} onChange={event=>setGroupForm(current=>({...current,scope:event.target.value,productIds:[],categoryIds:[]}))}><option value="ALL_PRODUCTS">{t("features.allProducts")}</option><option value="SELECTED_PRODUCTS">{t("features.selectedProducts")}</option><option value="SELECTED_CATEGORIES">{t("features.selectedCategories")}</option></select></label>
      <label>{t("features.maximumSelections")}<input type="number" min="1" max="40" step="1" value={groupForm.maxSelections} onChange={event=>setForm("maxSelections",event.target.value)}/></label>
      <label>{t("features.minimumSelections")}<input type="number" min="0" max="40" step="1" value={groupForm.minSelections} onChange={event=>setForm("minSelections",event.target.value)}/></label>
     </div>
     <label className="feature-checkbox"><input type="checkbox" checked={groupForm.required} onChange={event=>setGroupForm(current=>({...current,required:event.target.checked,minSelections:event.target.checked?Math.max(1,Number(current.minSelections)):current.minSelections}))}/>{t("features.requiredGroup")}</label>
     <label className="feature-checkbox"><input type="checkbox" checked={groupForm.active} onChange={event=>setForm("active",event.target.checked)}/>{t("features.enabled")}</label>
     {groupForm.scope==="SELECTED_PRODUCTS"&&<fieldset className="feature-assignment-list"><legend>{t("features.assignProducts")}</legend>{products.map(product=><label key={product.id}><input type="checkbox" checked={groupForm.productIds.includes(product.id)} onChange={()=>setForm("productIds",arrayToggle(groupForm.productIds,product.id))}/><span>{product.name}</span></label>)}</fieldset>}
     {groupForm.scope==="SELECTED_CATEGORIES"&&<fieldset className="feature-assignment-list"><legend>{t("features.assignCategories")}</legend>{categories.map(category=><label key={category.id}><input type="checkbox" checked={groupForm.categoryIds.includes(category.id)} onChange={()=>setForm("categoryIds",arrayToggle(groupForm.categoryIds,category.id))}/><span>{category.name}</span></label>)}</fieldset>}
     <div className="feature-option-editor"><div className="section-heading"><h4>{t("features.groupOptions")}</h4><button className="button button--outline button--compact" type="button" onClick={()=>setForm("options",[...groupForm.options,{nameEn:"",nameAr:"",price:"0",isDefault:false,active:true,displayOrder:groupForm.options.length}])}><Plus size={15}/>{t("features.addOption")}</button></div>
      {groupForm.options.map((option,index)=><div className="feature-option-row" key={index}>
       <label>{t("features.optionNameEn")}<input required maxLength="120" value={option.nameEn} onChange={event=>updateOption(index,"nameEn",event.target.value)}/></label>
       <label>{t("features.optionNameAr")}<input required maxLength="120" dir="rtl" value={option.nameAr} onChange={event=>updateOption(index,"nameAr",event.target.value)}/></label>
       <label>{t("features.optionPrice")}<input type="number" min="0" max="99999999.99" step="0.01" value={option.price} onChange={event=>updateOption(index,"price",event.target.value)}/></label>
       <label className="feature-checkbox"><input type="checkbox" checked={option.isDefault} onChange={event=>updateOption(index,"isDefault",event.target.checked)}/>{t("features.defaultOption")}</label>
       <label className="feature-checkbox"><input type="checkbox" checked={option.active} onChange={event=>updateOption(index,"active",event.target.checked)}/>{t("features.enabled")}</label>
       {groupForm.options.length>1&&<button className="icon-button" type="button" aria-label={t("features.removeOption")} onClick={()=>setForm("options",groupForm.options.filter((_,i)=>i!==index))}><Trash2 size={16}/></button>}
      </div>)}
     </div>
     <div className="form-actions"><button className="button button--primary" disabled={busy}><Check size={16}/>{editingGroup?t("common.save"):t("features.createGroup")}</button>{editingGroup&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{setEditingGroup("");setGroupForm(emptyGroup())}}>{t("adminMenu.cancelEdit")}</button>}</div>
    </form>
    <div className="feature-group-list">{groups.map(group=><article className="dashboard-panel" key={group.id}>
     <div className="dashboard-panel__heading"><div><p className="eyebrow">{t(group.kind==="VARIANT"?"features.variant":"features.customization")}</p><h3 dir="auto">{group.nameEn} · {group.nameAr}</h3><p>{t(`features.scopeNames.${group.scope}`)}</p></div><span className={group.active?"availability":"availability availability--unavailable"}>{group.active?t("features.enabled"):t("features.disabled")}</span></div>
     <ul className="feature-option-summary">{group.options.map(option=><li key={option.id} dir="auto"><span>{option.nameEn} · {option.nameAr}{option.isDefault&&<small> · {t("features.defaultOption")}</small>}</span><strong>{money(option.price)}</strong></li>)}</ul>
     <div className="form-actions"><button className="button button--outline button--compact" type="button" disabled={busy} onClick={()=>editGroup(group)}>{t("common.edit")}</button><button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>deleteGroup(group)}><Trash2 size={15}/>{t("common.delete")}</button></div>
    </article>)}</div>
   </section>

   <section className="feature-settings-section">
    <div className="section-heading"><div><p className="eyebrow">{t("features.reviewsEyebrow")}</p><h2>{t("features.reviewsTitle")}</h2></div></div>
    {!reviews.length?<p className="empty-inline">{t("features.noReviews")}</p>:<div className="feature-review-list">{reviews.map(review=><article className="dashboard-panel" key={review.id}>
     <div className="dashboard-panel__heading"><div><h3 dir="auto">{review.product.name}</h3><p>{review.user.name} · {review.order.orderNumber}</p></div><span className={`availability${review.status==="PUBLISHED"?"":" availability--unavailable"}`}>{t(`features.reviewStatus.${review.status}`)}</span></div>
     <p>{review.rating?`${formatNumber(review.rating)} ${t("features.stars",{count:formatNumber(review.rating)})}`:t("features.noRating")}</p>
     {review.comment&&<p dir="auto">{review.comment}</p>}
     {review.adminResponse&&<p dir="auto">{t("features.adminResponse")}: {review.adminResponse}</p>}
     <label>{t("features.adminResponse")}<textarea maxLength="2000" value={reviewResponses[review.id]??review.adminResponse??""} onChange={event=>setReviewResponses(current=>({...current,[review.id]:event.target.value}))}/></label>
     <button type="button" className="button button--outline button--compact" disabled={busy} onClick={()=>saveReviewResponse(review)}>{t("features.saveResponse")}</button>
     <div className="form-actions">{review.status!=="PUBLISHED"&&<button className="button button--primary button--compact" disabled={busy} onClick={()=>moderateReview(review,"PUBLISHED")}>{t("features.publishReview")}</button>}{review.status!=="REJECTED"&&<button className="button button--outline button--compact" disabled={busy} onClick={()=>moderateReview(review,"REJECTED")}>{t("features.rejectReview")}</button>}{review.status==="PUBLISHED"&&<button className="button button--quiet button--compact" disabled={busy} onClick={()=>moderateReview(review,"HIDDEN")}>{t("features.hideReview")}</button>}</div>
    </article>)}</div>}
   </section>
  </>}
 </section>;
}

function FeatureConfig({feature,updateConfig,onSave,busy,t,statuses}){
 const config=feature.config;
 const input=(key,label,type="number")=><label key={key}>{t(label)}<input type={type} step={type==="number"?"any":undefined} value={config[key]??""} onChange={event=>updateConfig(feature,key,type==="checkbox"?event.target.checked:Number(event.target.value))}/></label>;
 const checkbox=(key,label)=><label className="feature-checkbox" key={key}><input type="checkbox" checked={Boolean(config[key])} onChange={event=>updateConfig(feature,key,event.target.checked)}/>{t(label)}</label>;
 const statusChecks=(key,label)=> <fieldset className="feature-status-options" key={key}><legend>{t(label)}</legend>{statuses.map(status=><label key={status.code}><input type="checkbox" checked={(config[key]||[]).includes(status.code)} onChange={()=>updateConfig(feature,key,arrayToggle(config[key]||[],status.code))}/>{status.label}</label>)}</fieldset>;
 let controls=null;
 if(feature.key==="loyalty_points")controls=<div className="feature-config-grid">{input("spendAmount","features.spendAmount")}{input("pointsPerSpend","features.pointsPerSpend")}{input("minimumOrderAmount","features.minimumOrderAmount")}{input("minimumRedeemPoints","features.minimumRedeemPoints")}{input("valuePerPoint","features.valuePerPoint")}{input("maximumRedeemPointsPerOrder","features.maximumRedeemPointsPerOrder")}{checkbox("combineWithCoupons","features.combineWithCoupons")}</div>;
 if(feature.key==="meal_customization")controls=<div className="feature-config-grid">{checkbox("specialInstructionsEnabled","features.specialInstructionsEnabled")}{input("specialInstructionsMaxLength","features.specialInstructionsMaxLength")}</div>;
 if(feature.key==="favorites")controls=<div className="feature-config-grid">{checkbox("showOnCards","features.showOnCards")}{checkbox("showOnDetails","features.showOnDetails")}</div>;
 if(feature.key==="reorder")controls=<div className="feature-config-grid">{checkbox("showInOrderHistory","features.showInOrderHistory")}{statusChecks("eligibleStatuses","features.eligibleOrderStatuses")}</div>;
 if(feature.key==="customer_reviews")controls=<div className="feature-config-grid">{checkbox("requireApproval","features.requireApproval")}{checkbox("allowRatings","features.allowRatings")}{checkbox("allowComments","features.allowComments")}{checkbox("allowEdit","features.allowReviewEdits")}{checkbox("allowDelete","features.allowReviewDeletes")}{input("minimumCommentLength","features.minimumCommentLength")}{input("maximumCommentLength","features.maximumCommentLength")}{statusChecks("eligibleStatuses","features.eligibleOrderStatuses")}</div>;
 if(feature.key==="order_tracking")controls=<div className="feature-status-config">{config.statuses.map((status,index)=><div className="feature-status-config__row" key={status.code}>
  <strong>{t(`statuses.${status.code}`)}</strong><label>{t("features.statusNameEn")}<input value={status.nameEn} onChange={event=>updateConfig(feature,"statuses",config.statuses.map((item,i)=>i===index?{...item,nameEn:event.target.value}:item))}/></label>
  <label>{t("features.statusNameAr")}<input dir="rtl" value={status.nameAr} onChange={event=>updateConfig(feature,"statuses",config.statuses.map((item,i)=>i===index?{...item,nameAr:event.target.value}:item))}/></label>
  <label className="feature-checkbox"><input type="checkbox" checked={status.visible} onChange={event=>updateConfig(feature,"statuses",config.statuses.map((item,i)=>i===index?{...item,visible:event.target.checked}:item))}/>{t("features.statusVisible")}</label>
 </div>)}</div>;
 if(!controls)return null;
 return <div className="feature-config-editor">{controls}<button className="button button--outline button--compact" type="button" disabled={busy} onClick={onSave}>{t("common.save")}</button></div>;
}
