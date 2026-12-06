import{useCallback,useEffect,useState}from"react";
import{useSearchParams}from"react-router-dom";
import{useTranslation}from"react-i18next";
import{Check,Plus,Trash2}from"lucide-react";
import{api,formatNumber,money}from"./api";
import{localizeApiError}from"./translationUtils";

const emptyGroup=productId=>({
 kind:"VARIANT",nameEn:"",nameAr:"",descriptionEn:"",descriptionAr:"",
 selectionType:"SINGLE",scope:"SELECTED_PRODUCTS",required:true,minSelections:1,
 maxSelections:1,displayOrder:0,active:true,productIds:productId?[productId]:[],categoryIds:[],
 options:[{nameEn:"",nameAr:"",imageUrl:"",price:"0",isDefault:false,active:true,displayOrder:0}],
});
const arrayToggle=(values,value)=>values.includes(value)?values.filter(item=>item!==value):[...values,value];
const validationFieldKeys={
 kind:"groupType",selectionType:"selectionType",scope:"groupScope",required:"requiredGroup",
 minSelections:"minimumSelections",maxSelections:"maximumSelections",productIds:"assignProducts",
 categoryIds:"assignCategories",options:"groupOptions",price:"optionPrice",imageUrl:"optionImageUrl",isDefault:"defaultOption",
 active:"enabled",displayOrder:"displayOrder",
};
const validationMessageKeys={
 "Minimum selections cannot exceed maximum selections.":"minimumExceedsMaximum",
 "Required groups need at least one selection.":"requiredMinimum",
 "Single-selection groups must allow exactly one selection.":"singleSelectionMaximum",
 "Maximum selections cannot exceed the number of options.":"maximumExceedsOptions",
 "There are more default options than the selection limit.":"defaultsExceedMaximum",
 "All-product groups cannot have product or category assignments.":"assignmentsForAll",
 "Product groups cannot have category assignments.":"categoriesForProducts",
 "Category groups cannot have product assignments.":"productsForCategories",
 "Selected products may only be assigned once.":"duplicateProducts",
 "A category may only be selected once.":"duplicateCategories",
};

function validationPath(issue,t){
 const path=Array.isArray(issue.path)?issue.path:[];
 return path.map(part=>{
  if(typeof part==="number")return t("features.optionNumber",{number:formatNumber(part+1)});
  if(part==="nameEn")return t(`features.${path.includes("options")?"optionNameEn":"groupNameEn"}`);
  if(part==="nameAr")return t(`features.${path.includes("options")?"optionNameAr":"groupNameAr"}`);
  const key=validationFieldKeys[part];
  return key?t(`features.${key}`):String(part);
 }).join(" › ")||t("features.optionGroupsTitle");
}

export default function AdminOptionGroups(){
 const{t}=useTranslation();
 const[searchParams]=useSearchParams();
 const productId=searchParams.get("productId")||"";
 const[groups,setGroups]=useState([]),[products,setProducts]=useState([]),[categories,setCategories]=useState([]);
 const[groupForm,setGroupForm]=useState(()=>emptyGroup(productId)),[editingGroup,setEditingGroup]=useState("");
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const[validationErrors,setValidationErrors]=useState([]),[notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");setValidationErrors([]);
  try{
   const data=await api("/options/groups/all");
   setGroups(data.groups);setProducts(data.products);setCategories(data.categories);
  }catch(e){setError(e.message)}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{load()},[load]);

 function editGroup(group){
  setEditingGroup(group.id);
  setGroupForm({
   kind:group.kind,nameEn:group.nameEn,nameAr:group.nameAr,descriptionEn:group.descriptionEn||"",descriptionAr:group.descriptionAr||"",
   selectionType:group.selectionType,scope:group.scope,required:group.required,minSelections:group.minSelections,maxSelections:group.maxSelections,
   displayOrder:group.displayOrder,active:group.active,
   productIds:group.productAssignments.map(item=>item.productId),categoryIds:group.categoryAssignments.map(item=>item.categoryId),
   options:group.options.map(option=>({nameEn:option.nameEn,nameAr:option.nameAr,imageUrl:option.imageUrl||"",price:String(option.price),isDefault:option.isDefault,active:option.active,displayOrder:option.displayOrder})),
  });
  window.scrollTo({top:0,behavior:"smooth"});
 }
 async function saveGroup(event){
  event.preventDefault();setBusy(true);setError("");setValidationErrors([]);setNotice("");
  const data={
   ...groupForm,minSelections:Number(groupForm.minSelections),maxSelections:Number(groupForm.maxSelections),displayOrder:Number(groupForm.displayOrder),
   options:groupForm.options.map((option,index)=>({...option,imageUrl:option.imageUrl.trim()||null,price:Number(option.price),displayOrder:Number(option.displayOrder??index)})),
  };
  try{
   await api(editingGroup?`/options/groups/${editingGroup}`:"/options/groups",{method:editingGroup?"PUT":"POST",body:JSON.stringify(data)});
   setGroupForm(emptyGroup(productId));setEditingGroup("");setNotice("groupSaved");await load();
  }catch(e){setError(e.message);setValidationErrors(e.validationErrors||[])}
  finally{setBusy(false)}
 }
 async function deleteGroup(group){
  if(!window.confirm(t("features.deleteGroupConfirm",{name:group.nameEn})))return;
  setBusy(true);setError("");setValidationErrors([]);setNotice("");
  try{await api(`/options/groups/${group.id}`,{method:"DELETE"});setNotice("groupDeleted");await load()}
  catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 const setForm=(key,value)=>setGroupForm(current=>({...current,[key]:value}));
 const updateOption=(index,key,value)=>setForm("options",groupForm.options.map((option,i)=>i===index?{...option,[key]:value}:option));
 return <>
  {error&&<div className="error" role="alert"><p>{localizeApiError(error,t)}</p>{validationErrors.length>0&&<ul className="validation-error-list">{validationErrors.map((issue,index)=><li key={`${validationPath(issue,t)}-${index}`}><strong>{validationPath(issue,t)}:</strong> {t(`features.validationMessages.${validationMessageKeys[issue.message]||"unknown"}`,{defaultValue:issue.message})}</li>)}</ul>}</div>}
  {notice&&<p className="success-message" role="status">{t(`features.${notice}`)}</p>}
  {loading?<p className="status-message" role="status">{t("features.loading")}</p>:<>
   <section className="feature-settings-section admin-menu-option-groups">
    <div className="section-heading"><div><p className="eyebrow">{t("features.optionGroupsEyebrow")}</p><h2>{t("features.optionGroupsTitle")}</h2><p>{t("adminMenu.optionsHelp")}</p></div></div>
    <form className="form-card feature-group-form" onSubmit={saveGroup} aria-busy={busy}>
     <h3>{editingGroup?t("features.editGroup"):t("features.createGroup")}</h3>
     <p className="feature-group-help">{t("features.optionGroupHint")}</p>
     <div className="admin-form-grid">
      <label>{t("features.groupType")}<select value={groupForm.kind} onChange={event=>{const kind=event.target.value;setGroupForm(current=>({...current,kind,selectionType:kind==="VARIANT"?"SINGLE":"MULTIPLE",required:kind==="VARIANT",minSelections:kind==="VARIANT"?1:0,maxSelections:kind==="VARIANT"?1:current.maxSelections}))}}><option value="VARIANT">{t("features.variant")}</option><option value="CUSTOMIZATION">{t("features.customization")}</option></select></label>
      <label>{t("features.selectionType")}<select value={groupForm.selectionType} onChange={event=>{const selectionType=event.target.value;setGroupForm(current=>({...current,selectionType,...(selectionType==="SINGLE"?{maxSelections:1,minSelections:Math.min(Number(current.minSelections),1)}:{})}))}}><option value="SINGLE">{t("features.singleChoice")}</option><option value="MULTIPLE">{t("features.multipleChoice")}</option></select></label>
      <label>{t("features.groupNameEn")}<input required minLength="2" maxLength="120" value={groupForm.nameEn} onChange={event=>setForm("nameEn",event.target.value)}/></label>
      <label>{t("features.groupNameAr")}<input required minLength="2" maxLength="120" dir="rtl" value={groupForm.nameAr} onChange={event=>setForm("nameAr",event.target.value)}/></label>
      <label>{t("features.groupDescriptionEn")}<input maxLength="500" value={groupForm.descriptionEn} onChange={event=>setForm("descriptionEn",event.target.value)}/></label>
      <label>{t("features.groupDescriptionAr")}<input maxLength="500" dir="rtl" value={groupForm.descriptionAr} onChange={event=>setForm("descriptionAr",event.target.value)}/></label>
      <label>{t("features.groupScope")}<select value={groupForm.scope} onChange={event=>setGroupForm(current=>({...current,scope:event.target.value,productIds:[],categoryIds:[]}))}><option value="ALL_PRODUCTS">{t("features.allProducts")}</option><option value="SELECTED_PRODUCTS">{t("features.selectedProducts")}</option><option value="SELECTED_CATEGORIES">{t("features.selectedCategories")}</option></select></label>
      <label>{t("features.maximumSelections")}<input type="number" min="1" max="40" step="1" value={groupForm.maxSelections} onChange={event=>setForm("maxSelections",event.target.value)}/></label>
      <label>{t("features.minimumSelections")}<input type="number" min="0" max="40" step="1" value={groupForm.minSelections} onChange={event=>setForm("minSelections",event.target.value)}/></label>
     </div>
     <label className="feature-checkbox"><input type="checkbox" checked={groupForm.required} onChange={event=>setGroupForm(current=>({...current,required:event.target.checked,minSelections:event.target.checked?Math.max(1,Number(current.minSelections)):0}))}/>{t("features.requiredGroup")}</label>
     <label className="feature-checkbox"><input type="checkbox" checked={groupForm.active} onChange={event=>setForm("active",event.target.checked)}/>{t("features.enabled")}</label>
     {groupForm.scope==="SELECTED_PRODUCTS"&&<fieldset className="feature-assignment-list"><legend>{t("features.assignProducts")}</legend>{products.map(product=><label key={product.id}><input type="checkbox" checked={groupForm.productIds.includes(product.id)} onChange={()=>setForm("productIds",arrayToggle(groupForm.productIds,product.id))}/><span>{product.name}</span></label>)}</fieldset>}
     {groupForm.scope==="SELECTED_CATEGORIES"&&<fieldset className="feature-assignment-list"><legend>{t("features.assignCategories")}</legend>{categories.map(category=><label key={category.id}><input type="checkbox" checked={groupForm.categoryIds.includes(category.id)} onChange={()=>setForm("categoryIds",arrayToggle(groupForm.categoryIds,category.id))}/><span>{category.name}</span></label>)}</fieldset>}
     <div className="feature-option-editor"><div className="section-heading"><h4>{t("features.groupOptions")}</h4><button className="button button--outline button--compact" type="button" disabled={busy} onClick={()=>setForm("options",[...groupForm.options,{nameEn:"",nameAr:"",imageUrl:"",price:"0",isDefault:false,active:true,displayOrder:groupForm.options.length}])}><Plus size={15}/>{t("features.addOption")}</button></div>
      {groupForm.options.map((option,index)=><div className="feature-option-row" key={index}>
       <label>{t("features.optionNameEn")}<input required maxLength="120" value={option.nameEn} onChange={event=>updateOption(index,"nameEn",event.target.value)}/></label>
       <label>{t("features.optionNameAr")}<input required maxLength="120" dir="rtl" value={option.nameAr} onChange={event=>updateOption(index,"nameAr",event.target.value)}/></label>
       <label>{t("features.optionImageUrl")}<input type="url" maxLength="2048" placeholder="https://" value={option.imageUrl} onChange={event=>updateOption(index,"imageUrl",event.target.value)}/><small>{t("features.optionImageHint")}</small></label>
       <label>{t("features.optionPrice")}<input type="number" min="0" max="99999999.99" step="0.01" value={option.price} onChange={event=>updateOption(index,"price",event.target.value)}/></label>
       <label className="feature-checkbox"><input type="checkbox" checked={option.isDefault} onChange={event=>updateOption(index,"isDefault",event.target.checked)}/>{t("features.defaultOption")}</label>
       <label className="feature-checkbox"><input type="checkbox" checked={option.active} onChange={event=>updateOption(index,"active",event.target.checked)}/>{t("features.enabled")}</label>
       {groupForm.options.length>1&&<button className="icon-button" type="button" aria-label={t("features.removeOption")} disabled={busy} onClick={()=>setForm("options",groupForm.options.filter((_,i)=>i!==index))}><Trash2 size={16}/></button>}
      </div>)}
     </div>
     <div className="form-actions"><button className="button button--primary" disabled={busy}><Check size={16}/>{editingGroup?t("common.save"):t("features.createGroup")}</button>{editingGroup&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{setEditingGroup("");setGroupForm(emptyGroup(productId))}}>{t("adminMenu.cancelEdit")}</button>}</div>
    </form>
    {!groups.length?<p className="empty-inline">{t("adminMenu.noOptionGroups")}</p>:<div className="feature-group-list">{groups.map(group=><article className="dashboard-panel" key={group.id}>
     <div className="dashboard-panel__heading"><div><p className="eyebrow">{t(group.kind==="VARIANT"?"features.variant":"features.customization")}</p><h3 dir="auto">{group.nameEn} · {group.nameAr}</h3><p>{t(`features.scopeNames.${group.scope}`)}</p></div><span className={group.active?"availability":"availability availability--unavailable"}>{group.active?t("features.enabled"):t("features.disabled")}</span></div>
     <ul className="feature-option-summary">{group.options.map(option=><li key={option.id} dir="auto"><span>{option.imageUrl&&<img className="feature-option-summary__image" src={option.imageUrl} alt="" loading="lazy"/>}{option.nameEn} · {option.nameAr}{option.isDefault&&<small> · {t("features.defaultOption")}</small>}</span><strong>{money(option.price)}</strong></li>)}</ul>
     <div className="form-actions"><button className="button button--outline button--compact" type="button" disabled={busy} onClick={()=>editGroup(group)}>{t("common.edit")}</button><button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>deleteGroup(group)}><Trash2 size={15}/>{t("common.delete")}</button></div>
    </article>)}</div>}
   </section>
  </>}
 </>;
}
