import {useCallback,useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {AlertTriangle,Eye,EyeOff,Pencil,Plus,Trash2} from "lucide-react";
import {api,formatNumber,money} from "./api";
import ScrollReveal from "./ScrollReveal";
import AdminAddons from "./AdminAddons";
import AdminOptionGroups from "./AdminOptionGroups";
import {clearLocalizedValidity,localizeApiError,setLocalizedValidity} from "./translationUtils";

const emptyProduct={name:"",description:"",price:"",categoryId:"",inventoryMode:"TRACK_STOCK",stock:"100",imageUrl:""};
const slugify=value=>value.trim().toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");

export default function AdminMenu({user}){
 const{t}=useTranslation();
 const[searchParams,setSearchParams]=useSearchParams();
 const [categories,setCategories]=useState([]);
 const [products,setProducts]=useState([]);
 const [categoryForm,setCategoryForm]=useState({name:"",slug:""});
 const [editingCategory,setEditingCategory]=useState(null);
 const [productForm,setProductForm]=useState(emptyProduct);
 const [editingProduct,setEditingProduct]=useState(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [deleteTarget,setDeleteTarget]=useState(null);
 const deleteDialogRef=useRef(null);
 const activeTab=searchParams.get("tab")==="addons"?"addons":searchParams.get("tab")==="options"?"options":"catalog";

 const load=useCallback(async()=>{
  setLoading(true);
  setError("");
  try{
   const [categoryData,productData]=await Promise.all([api("/categories"),api("/products/all")]);
   setCategories(categoryData.categories);
   setProducts(productData.items);
   setProductForm(form=>form.categoryId?form:{...form,categoryId:categoryData.categories[0]?.id||""});
  }catch(e){setError(e.message)}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{if(user?.role==="ADMIN")load()},[load,user]);
 useEffect(()=>{
  const dialog=deleteDialogRef.current;
  if(deleteTarget&&dialog&&!dialog.open)dialog.showModal();
 },[deleteTarget]);

 if(user?.role!=="ADMIN")return <section className="section page-section"><div className="page-heading"><p className="eyebrow">{t("workspace.eyebrow")}</p><ScrollReveal as="h1">{t("adminMenu.title")}</ScrollReveal></div><p>{t("adminMenu.administratorRequired")} <Link to="/login">{t("adminMenu.signIn")}</Link></p></section>;

 async function saveCategory(event){
  event.preventDefault();
  setBusy(true);setError("");setNotice("");
  try{
   const method=editingCategory?"PATCH":"POST";
   const path=editingCategory?`/categories/${editingCategory}`:"/categories";
   await api(path,{method,body:JSON.stringify(categoryForm)});
   setCategoryForm({name:"",slug:""});setEditingCategory(null);
   setNotice("categorySaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function removeCategory(id){
  setBusy(true);setError("");setNotice("");
  try{await api(`/categories/${id}`,{method:"DELETE"});setNotice("categoryDeleted");await load()}
  catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function saveProduct(event){
  event.preventDefault();
  setBusy(true);setError("");setNotice("");
  const data={
   name:productForm.name,
   description:productForm.description,
   price:productForm.price,
   categoryId:productForm.categoryId,
   inventoryMode:productForm.inventoryMode,
  };
  if(productForm.inventoryMode==="TRACK_STOCK")data.stock=productForm.stock;
  if(productForm.imageUrl.trim())data.imageUrl=productForm.imageUrl.trim();
  if(editingProduct&&!productForm.imageUrl.trim())data.imageUrl=null;
  try{
   await api(editingProduct?`/products/${editingProduct}`:"/products",{
    method:editingProduct?"PATCH":"POST",body:JSON.stringify(data),
   });
   setProductForm({...emptyProduct,categoryId:categories[0]?.id||""});
   setEditingProduct(null);setNotice("productSaved");await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function toggleAvailability(product){
  setBusy(true);setError("");setNotice("");
  try{
   await api(`/products/${product.id}`,{method:"PATCH",body:JSON.stringify({available:!product.available})});
   setNotice(product.available?"hiddenNotice":"availableNotice");
   await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 async function deleteProduct(product){
  setBusy(true);setError("");setNotice("");
  try{
   const result=await api(`/products/${product.id}`,{method:"DELETE"});
   setNotice(result.archived?"productArchived":"productDeleted");
   await load();
  }catch(e){setError(e.message)}
  finally{setBusy(false)}
 }

 function editProduct(product){
  setEditingProduct(product.id);
  setProductForm({
   name:product.name,
   description:product.description||"",
   price:String(product.price),
   categoryId:product.categoryId,
   inventoryMode:product.inventoryMode||"TRACK_STOCK",
   stock:String(product.stock??0),
   imageUrl:product.imageUrl||"",
  });
  window.scrollTo({top:0,behavior:"smooth"});
 }

 return <section className="section page-section workspace-page">
  <div className="page-heading"><p className="eyebrow">{t("adminMenu.eyebrow")}</p><ScrollReveal as="h1">{t("adminMenu.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("adminMenu.description")}</ScrollReveal></div>
  <div className="admin-menu-tabs" role="group" aria-label={t("adminMenu.tabs")}>
   <button className="admin-menu-tab" type="button" aria-controls="admin-menu-tabpanel" aria-pressed={activeTab==="catalog"} onClick={()=>setSearchParams({})}>{t("adminMenu.catalogTab")}</button>
   <button className="admin-menu-tab" type="button" aria-controls="admin-menu-tabpanel" aria-pressed={activeTab==="options"} onClick={()=>setSearchParams({tab:"options"})}>{t("adminMenu.optionsTab")}</button>
   <button className="admin-menu-tab" type="button" aria-controls="admin-menu-tabpanel" aria-pressed={activeTab==="addons"} onClick={()=>setSearchParams({tab:"addons"})}>{t("adminMenu.addonsTab")}</button>
  </div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message" role="status">{t(`adminMenu.${notice}`)}</p>}
  <div id="admin-menu-tabpanel">
  {activeTab==="addons"?<AdminAddons user={user}/>:activeTab==="options"?<AdminOptionGroups/>:loading?<p className="status-message" role="status">{t("adminMenu.loading")}</p>:<>
   <div className="admin-form-grid">
    <form className="form-card" onSubmit={saveCategory} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
     <ScrollReveal as="h2">{editingCategory?t("adminMenu.categoryEdit"):t("adminMenu.categoryAdd")}</ScrollReveal>
     <label>{t("adminMenu.categoryName")}<input required minLength="2" maxLength="120" value={categoryForm.name} onChange={event=>setCategoryForm(form=>({...form,name:event.target.value,...(!editingCategory?{slug:slugify(event.target.value)}:{})}))}/></label>
     <label>{t("adminMenu.slug")}<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength="120" value={categoryForm.slug} onChange={event=>setCategoryForm(form=>({...form,slug:event.target.value}))}/></label>
     <div className="form-actions"><button className="button button--primary" disabled={busy}>{!editingCategory&&<Plus size={16}/>} {editingCategory?t("common.save"):t("adminMenu.categoryAdd")}</button>
     {editingCategory&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{setEditingCategory(null);setCategoryForm({name:"",slug:""})}}>{t("adminMenu.cancelEdit")}</button>}</div>
     <ul className="category-admin-list">{categories.map(category=><li key={category.id}>
      <span dir="auto">{category.name}</span><div><button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>{setEditingCategory(category.id);setCategoryForm({name:category.name,slug:category.slug})}}><Pencil size={15}/>{t("common.edit")}</button>
      <button className="button button--quiet button--compact button--danger" type="button" disabled={busy} onClick={()=>removeCategory(category.id)}><Trash2 size={15}/>{t("common.delete")}</button></div>
     </li>)}</ul>
    </form>

    <form className="form-card" onSubmit={saveProduct} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
     <ScrollReveal as="h2">{editingProduct?t("adminMenu.productEdit"):t("adminMenu.productAdd")}</ScrollReveal>
     <label>{t("adminMenu.name")}<input required minLength="2" maxLength="120" value={productForm.name} onChange={event=>setProductForm(form=>({...form,name:event.target.value}))}/></label>
     <label>{t("adminMenu.descriptionLabel")}<textarea maxLength="2000" value={productForm.description} onChange={event=>setProductForm(form=>({...form,description:event.target.value}))}/></label>
     <label>{t("adminMenu.price")}<input required type="number" min="0.01" max="99999999.99" step="0.01" value={productForm.price} onChange={event=>setProductForm(form=>({...form,price:event.target.value}))}/></label>
     <label>{t("adminMenu.category")}<select required value={productForm.categoryId} onChange={event=>setProductForm(form=>({...form,categoryId:event.target.value}))}>{categories.map(category=><option key={category.id} value={category.id} dir="auto">{category.name}</option>)}</select></label>
     <label>{t("adminMenu.inventoryType")}<select value={productForm.inventoryMode} onChange={event=>setProductForm(form=>({...form,inventoryMode:event.target.value}))}><option value="TRACK_STOCK">{t("adminMenu.trackStock")}</option><option value="ALWAYS_AVAILABLE">{t("adminMenu.alwaysAvailable")}</option></select></label>
     {productForm.inventoryMode==="TRACK_STOCK"&&<label>{t("adminMenu.stock")}<input required type="number" min="0" max="2147483647" step="1" value={productForm.stock} onChange={event=>setProductForm(form=>({...form,stock:event.target.value}))}/></label>}
     <label>{t("adminMenu.imageUrl")}<input type="url" maxLength="2048" value={productForm.imageUrl} onChange={event=>setProductForm(form=>({...form,imageUrl:event.target.value}))}/></label>
     <div className="form-actions"><button className="button button--primary" disabled={busy||!categories.length}>{!editingProduct&&<Plus size={16}/>} {editingProduct?t("common.save"):t("adminMenu.productAdd")}</button>
     {editingProduct&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{setEditingProduct(null);setProductForm({...emptyProduct,categoryId:categories[0]?.id||""})}}>{t("adminMenu.cancelEdit")}</button>}</div>
    </form>
   </div>
   <div className="section-heading admin-products-heading"><div><p className="eyebrow">{t("adminMenu.catalogue")}</p><ScrollReveal as="h2">{t("adminMenu.products")}</ScrollReveal></div><span className="result-count">{t("adminMenu.itemsCount",{count:formatNumber(products.length)})}</span></div>
   {!products.length?<p className="empty-state">{t("adminMenu.productsEmpty")}</p>:<div className="product-admin-grid">{products.map(product=><article className="admin-product-card" key={product.id}>
    <div className="admin-product-card__top"><div><ScrollReveal as="h3" dir="auto">{product.name}</ScrollReveal><p dir="auto">{product.category?.name||t("adminMenu.uncategorized")}</p></div><span className={product.available?"availability":"availability availability--unavailable"}>{product.available?t("adminMenu.available"):t("adminMenu.hidden")}</span></div>
    <p className="admin-product-card__details"><strong>{money(product.price)}</strong><span>{product.inventoryMode==="TRACK_STOCK"?t("adminMenu.stockValue",{count:formatNumber(product.stock)}):t("adminMenu.noStockLimit")}</span></p>
    <p className="admin-product-card__details"><span>{product.inventoryMode==="TRACK_STOCK"?t("adminMenu.trackStock"):t("adminMenu.alwaysAvailable")}</span>{product.inventoryMode==="TRACK_STOCK"&&<span className={product.availableStock===0?"availability availability--unavailable":"availability"}>{product.availableStock===0?t("products.outOfStock"):t("adminMenu.remainingStock",{count:formatNumber(product.availableStock)})}</span>}</p>
    <div className="admin-product-card__actions"><Link className="button button--outline button--compact" to={`/admin/menu?tab=options&productId=${encodeURIComponent(product.id)}`}><Plus size={15}/>{t("adminMenu.manageSizes")}</Link><button className="button button--outline button--compact" type="button" disabled={busy} onClick={()=>editProduct(product)}><Pencil size={15}/>{t("common.edit")}</button>
    <button className="button button--quiet button--compact" type="button" disabled={busy} onClick={()=>toggleAvailability(product)}>{product.available?<><EyeOff size={15}/>{t("adminMenu.hide")}</>:<><Eye size={15}/>{t("adminMenu.makeAvailable")}</>}</button>
    <button className="button button--quiet button--compact button--danger" type="button" disabled={busy} onClick={()=>setDeleteTarget(product)}><Trash2 size={15}/>{t("common.delete")}</button></div>
   </article>)}</div>}
  </>}
  </div>
  {deleteTarget&&<dialog ref={deleteDialogRef} className="product-delete-dialog" aria-labelledby="product-delete-title" aria-describedby="product-delete-description product-delete-history-note" onCancel={event=>{event.preventDefault();setDeleteTarget(null)}}>
   <div className="product-delete-dialog__content">
    <span className="product-delete-dialog__icon"><Trash2 size={22} aria-hidden="true"/></span>
    <p className="product-delete-dialog__eyebrow">{t("adminMenu.deleteDialogEyebrow")}</p>
    <h2 id="product-delete-title">{t("adminMenu.deleteDialogTitle")}</h2>
    <p id="product-delete-description" className="product-delete-dialog__message">{t("adminMenu.deleteDialogMessage")}<strong dir="auto">{deleteTarget.name}</strong></p>
    <div id="product-delete-history-note" className="product-delete-dialog__note"><AlertTriangle size={18} aria-hidden="true"/><p>{t("adminMenu.deleteDialogHistoryNote")}</p></div>
    <div className="product-delete-dialog__actions">
     <button className="button button--outline" type="button" disabled={busy} onClick={()=>setDeleteTarget(null)}>{t("common.cancel")}</button>
     <button className="button product-delete-dialog__confirm" type="button" disabled={busy} onClick={()=>{const product=deleteTarget;setDeleteTarget(null);if(product)deleteProduct(product)}}><Trash2 size={16}/>{t("adminMenu.deleteDialogConfirm")}</button>
    </div>
   </div>
  </dialog>}
 </section>;
}
