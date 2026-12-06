import{lazy,memo,Suspense,useCallback,useEffect,useLayoutEffect,useRef,useState}from"react";
import{Link,NavLink,Routes,Route,Navigate,useLocation,useNavigate,useParams}from"react-router-dom";
import{ArrowLeft,ArrowRight,ArrowUpRight,Check,ChevronDown,ClipboardList,Clock3,Heart,Languages,LayoutDashboard,LayoutGrid,List,LogOut,MapPin,Menu as MenuIcon,Minus,Package,Phone,Plus,Search,Send,Settings2,ShoppingBag,Star,Trash2,Truck,UserRound,UtensilsCrossed,Users,X}from"lucide-react";
import{useTranslation}from"react-i18next";
import{io}from"socket.io-client";
import{api,user,save,saveUser,clear,formatNumber,money,token}from"./api";
import{cartItemTotal,cartLineKey,cartOrderItems,mergeCartItem}from"./cart-utils";
import ScrollReveal from"./ScrollReveal";
import{localizeApiError,localizeNotification,localizedStatus,setLocalizedValidity,clearLocalizedValidity}from"./translationUtils";
const nextOrderStatuses={PENDING:["CONFIRMED","CANCELLED"],CONFIRMED:["PREPARING","READY","OUT_FOR_DELIVERY","DELIVERED","CANCELLED"],PREPARING:["READY","OUT_FOR_DELIVERY","DELIVERED"],READY:["OUT_FOR_DELIVERY","DELIVERED"],OUT_FOR_DELIVERY:["DELIVERED"],DELIVERED:[],CANCELLED:[]};
const productOrderLimit=product=>product.inventoryMode==="TRACK_STOCK"?Math.min(30,Number(product.availableStock??product.stock??0)):30;
const productCanBeOrdered=product=>product.inventoryMode==="ALWAYS_AVAILABLE"||Number(product.availableStock??product.stock??0)>0;
const loadAdminMenu=()=>import("./AdminMenu");
const AdminMenu=lazy(loadAdminMenu);
const AdminSettings=lazy(()=>import("./AdminSettings"));
const AdminFeatures=lazy(()=>import("./AdminFeatures"));
export default function App(){
 const{t,i18n}=useTranslation();
 const location=useLocation();
 const[u,setU]=useState(user());
 const[cart,setCart]=useState(()=>{
  try{const saved=JSON.parse(localStorage.getItem("cart")||"[]");return Array.isArray(saved)?saved:[]}
  catch{return[]}
 });
 const cartRef=useRef(cart);
 useLayoutEffect(()=>{cartRef.current=cart},[cart]);
 const[notice,setNotice]=useState(null);
 const[featureSettings,setFeatureSettings]=useState([]);
 const[favoriteIds,setFavoriteIds]=useState([]);
 const[mobileNavOpen,setMobileNavOpen]=useState(false);
 const[languageOpen,setLanguageOpen]=useState(false);
 const languageRef=useRef(null);
 const nav=useNavigate();
 useEffect(()=>{
  let active=true;
  const loadFeatures=()=>api("/features/public")
   .then(data=>{if(active)setFeatureSettings(data.features)})
   .catch(error=>{if(active){setFeatureSettings([]);setNotice({message:error.message})}});
  loadFeatures();
  window.addEventListener("forkflame:features-updated",loadFeatures);
  return()=>{active=false;window.removeEventListener("forkflame:features-updated",loadFeatures)};
 },[]);
 const featureEnabled=key=>featureSettings.some(feature=>feature.key===key&&feature.enabled);
 const favoritesFeature=featureSettings.find(feature=>feature.key==="favorites"&&feature.enabled);
 useEffect(()=>{
  let active=true;
  if(u?.role==="CUSTOMER"&&featureEnabled("favorites")){
   api("/favorites").then(data=>{if(active)setFavoriteIds(data.items.map(item=>item.id))}).catch(error=>{if(active){setFavoriteIds([]);setNotice({message:error.message})}});
  }else setFavoriteIds([]);
  return()=>{active=false};
 },[u,featureSettings]);
 useLayoutEffect(()=>{
  const hash=location.hash.slice(1);
  const target=hash?document.getElementById(decodeURIComponent(hash)):null;
  if(target){target.scrollIntoView({block:"start"});return}
  window.scrollTo({top:0,left:0,behavior:"instant"});
 },[location.key,location.pathname,location.search,location.hash]);
 useEffect(()=>{localStorage.setItem("cart",JSON.stringify(cart))},[cart]);
 useEffect(()=>{const onExpired=()=>setU(null);window.addEventListener("session:expired",onExpired);return()=>window.removeEventListener("session:expired",onExpired)},[]);
 useEffect(()=>{
  const releaseTimers=new Map();
  const onPointerDown=event=>{
   if(event.pointerType==="mouse"&&event.button!==0)return;
   if(!(event.target instanceof Element))return;
   const target=event.target.closest("button:not(:disabled), a[href], [role='button']");
   if(!target||target.matches(":disabled, [aria-disabled='true']"))return;
   const previousTimer=releaseTimers.get(target);
   if(previousTimer)window.clearTimeout(previousTimer);
   releaseTimers.delete(target);
   target.classList.add("is-pressed");
   const release=releaseEvent=>{
    if(releaseEvent.pointerId!==event.pointerId)return;
    document.removeEventListener("pointerup",release,true);
    document.removeEventListener("pointercancel",release,true);
    if(releaseEvent.type==="pointercancel"){
     target.classList.remove("is-pressed");
     return;
    }
    releaseTimers.set(target,window.setTimeout(()=>{
     target.classList.remove("is-pressed");
     releaseTimers.delete(target);
    },70));
   };
   document.addEventListener("pointerup",release,true);
   document.addEventListener("pointercancel",release,true);
  };
  document.addEventListener("pointerdown",onPointerDown);
  return()=>{
   document.removeEventListener("pointerdown",onPointerDown);
   releaseTimers.forEach((timer,target)=>{
    window.clearTimeout(timer);
    target.classList.remove("is-pressed");
   });
   releaseTimers.clear();
  };
 },[]);
 useEffect(()=>{
  if(!languageOpen)return;
  const closeOnOutsideClick=event=>{if(!languageRef.current?.contains(event.target))setLanguageOpen(false)};
  document.addEventListener("pointerdown",closeOnOutsideClick);
  return()=>document.removeEventListener("pointerdown",closeOnOutsideClick);
 },[languageOpen]);
 useEffect(()=>{if(!token())return;const socket=io(import.meta.env.VITE_SOCKET_URL||"http://localhost:5000",{auth:{token:token()}});socket.on("notification",n=>setNotice({message:n.message}));socket.on("order:update",n=>{setNotice({message:n.message});window.dispatchEvent(new CustomEvent("order:update",{detail:n}))});return()=>socket.disconnect()},[u]);
 const addToCart=useCallback((product,selectedAddons=[],selectedOptions=[],customizationNotes="",selectedExtras=[])=>{
  const current=cartRef.current;
  const currentQuantity=current.filter(item=>item.id===product.id).reduce((sum,item)=>sum+item.quantity,0);
  const maxQuantity=productOrderLimit(product);
  if(currentQuantity>=maxQuantity){setNotice({key:maxQuantity>=30?"cart.maxQuantity":"cart.stockLimit"});return}
  const next=mergeCartItem(current,product,selectedAddons,selectedOptions,customizationNotes,1,selectedExtras);
  cartRef.current=next;
  setCart(next);
 },[]);
 const toggleFavorite=useCallback(async productId=>{
  if(u?.role!=="CUSTOMER"){nav("/login");return false}
  const isFavorite=favoriteIds.includes(productId);
  try{
   await api(`/favorites/${productId}`,{method:isFavorite?"DELETE":"PUT"});
   setFavoriteIds(ids=>isFavorite?ids.filter(id=>id!==productId):[...ids,productId]);
   return true;
  }catch(error){setNotice({message:error.message})}
  return false;
 },[favoriteIds,nav,u]);
 const logout=()=>{api("/auth/logout",{method:"POST",body:JSON.stringify({refreshToken:localStorage.getItem("refreshToken")})}).catch(()=>{});clear();setU(null);setCart([]);nav("/")};
 const updateUser=useCallback(value=>{saveUser(value);setU(value)},[]);
 const updateSession=useCallback(data=>{save(data);setU(data.user)},[]);
 return <div className="app-shell">
  <header className="site-header">
   <div className="site-header__inner">
    <Link className="brand" to="/" aria-label={t("navigation.brandHome")}><UtensilsCrossed size={21}/><span>fork<span className="brand__amp">&</span>flame</span></Link>
    <button className="mobile-menu-toggle" type="button" aria-label={mobileNavOpen?t("navigation.closeMenu"):t("navigation.openMenu")} aria-expanded={mobileNavOpen} onClick={()=>setMobileNavOpen(open=>!open)}>{mobileNavOpen?<X size={21}/>:<MenuIcon size={21}/>}</button>
    <nav className={`site-nav${mobileNavOpen?" site-nav--open":""}`} onClick={()=>setMobileNavOpen(false)} aria-label={t("navigation.mainNavigation")}>
     <NavLink to="/">{t("navigation.home")}</NavLink>
     <NavLink to="/menu">{t("navigation.menu")}</NavLink>
     <NavLink to="/contact">{t("navigation.contact")}</NavLink>
     {u?.role==="CUSTOMER"&&<><NavLink to="/orders">{t("navigation.myOrders")}</NavLink>{featureEnabled("favorites")&&<NavLink to="/favorites">{t("navigation.favorites")}</NavLink>}</>}
     {u?.role==="STAFF"&&<NavLink to="/manage">{t("navigation.orders")}</NavLink>}
     {u?.role==="ADMIN"&&<NavLink to="/dashboard">{t("navigation.dashboard")}</NavLink>}
    </nav>
    <div className="header-actions">
     <div className="language-control" ref={languageRef} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setLanguageOpen(false)}} onKeyDown={event=>{if(event.key==="Escape"){setLanguageOpen(false);languageRef.current?.querySelector(".language-switcher")?.focus()}}}>
      <button className="language-switcher" type="button" aria-label={t("navigation.language")} aria-haspopup="menu" aria-expanded={languageOpen} aria-controls="language-menu" onClick={()=>setLanguageOpen(open=>!open)}><Languages size={16}/><span>{i18n.resolvedLanguage==="ar"?t("navigation.arabicName"):t("navigation.englishName")}</span><ChevronDown className={languageOpen?"language-switcher__chevron is-open": "language-switcher__chevron"} size={14}/></button>
      <div className="language-menu" id="language-menu" role="menu" aria-label={t("navigation.language")} hidden={!languageOpen}>{["en","ar"].map(language=><button className={`language-option${(i18n.resolvedLanguage==="ar"?"ar":"en")===language?" is-selected":""}`} key={language} type="button" role="menuitemradio" aria-checked={(i18n.resolvedLanguage==="ar"?"ar":"en")===language} onClick={()=>{void i18n.changeLanguage(language);setLanguageOpen(false)}}>{t(language==="ar"?"navigation.arabicName":"navigation.englishName")}{(i18n.resolvedLanguage==="ar"?"ar":"en")===language&&<Check size={15}/>}</button>)}</div>
     </div>
     <Link className="cart-link" to="/cart" aria-label={t("navigation.cartAria",{count:formatNumber(cart.reduce((sum,item)=>sum+item.quantity,0))})}><ShoppingBag size={18}/><span>{t("navigation.cart")}</span><span className="cart-count" key={cart.reduce((sum,item)=>sum+item.quantity,0)} dir="ltr">{formatNumber(cart.reduce((sum,item)=>sum+item.quantity,0))}</span></Link>
     {u?<><Link className="header-account-link" to="/account" aria-label={t("account.open")} title={t("account.open")}><UserRound size={18}/><span className="header-user" dir="auto">{u.name}</span></Link><button className="icon-button" type="button" aria-label={t("navigation.signOut")} onClick={logout}><LogOut size={18}/></button></>:<Link className="button button--dark button--small" to="/login">{t("navigation.signIn")}</Link>}
    </div>
   </div>
  </header>
  {notice&&<div className="notice" role="status"><span>{notice.key?t(notice.key):localizeNotification(notice.message,t)}</span><button className="icon-button" type="button" onClick={()=>setNotice(null)} aria-label={t("navigation.dismissNotification")}><X size={18}/></button></div>}
  <main className="app-main" lang={i18n.resolvedLanguage==="ar"?"ar":"en"} dir={i18n.resolvedLanguage==="ar"?"rtl":"ltr"}>
   <Routes key={location.key}>
    <Route path="/" element={<Home add={addToCart} favoriteIds={favoriteIds} toggleFavorite={favoritesFeature?.config.showOnCards?toggleFavorite:null}/>}/>
    <Route path="/menu" element={<Menu add={addToCart} favoriteIds={favoriteIds} toggleFavorite={favoritesFeature?.config.showOnCards?toggleFavorite:null}/>}/>
    <Route path="/products/:id" element={<ProductDetails add={addToCart} favoriteIds={favoriteIds} toggleFavorite={favoritesFeature?.config.showOnDetails?toggleFavorite:null} reviewsEnabled={featureEnabled("customer_reviews")}/>}/>
    <Route path="/contact" element={<Contact/>}/>
    <Route path="/cart" element={<Cart cart={cart} setCart={setCart} u={u}/>}/>
    <Route path="/checkout" element={<Checkout cart={cart} setCart={setCart} featureSettings={featureSettings}/>}/>
    <Route path="/orders" element={<Orders cart={cart} setCart={setCart} featureSettings={featureSettings}/>}/>
    <Route path="/account" element={u?<AccountSettings u={u} onUserUpdated={updateUser} onSessionUpdated={updateSession}/>:<Navigate to="/login" replace/>}/>
    <Route path="/favorites" element={<Favorites user={u} favoriteIds={favoriteIds} toggleFavorite={toggleFavorite} add={addToCart}/>}/>
    <Route path="/manage" element={<WorkspaceLayout user={u}><Manage u={u}/></WorkspaceLayout>}/>
    <Route path="/dashboard" element={<WorkspaceLayout user={u}><Dashboard u={u}/></WorkspaceLayout>}/>
    <Route path="/admin/menu" element={<WorkspaceLayout user={u}><Suspense fallback={<section className="section page-section workspace-page"><p className="status-message" role="status">{t("common.loading")}</p></section>}><AdminMenu user={u}/></Suspense></WorkspaceLayout>}/>
    <Route path="/admin/settings" element={<WorkspaceLayout user={u}><Suspense fallback={<section className="section page-section workspace-page"><p className="status-message" role="status">{t("common.loading")}</p></section>}><AdminSettings user={u}/></Suspense></WorkspaceLayout>}/>
    <Route path="/admin/features" element={<WorkspaceLayout user={u}><Suspense fallback={<section className="section page-section workspace-page"><p className="status-message" role="status">{t("common.loading")}</p></section>}><AdminFeatures user={u}/></Suspense></WorkspaceLayout>}/>
    <Route path="/admin/addons" element={<Navigate to="/admin/menu?tab=addons" replace/>}/>
    <Route path="/login" element={<Auth mode="login" done={d=>{save(d);setU(d.user);nav("/")}}/>}/>
    <Route path="/register" element={<Auth mode="register" done={d=>{save(d);setU(d.user);nav("/")}}/>}/>
    <Route path="*" element={<NotFound/>}/>
   </Routes>
  </main>
  <footer className="site-footer">
   <div className="site-footer__main">
    <div className="site-footer__brand"><Link className="brand" to="/" aria-label={t("navigation.brandHome")}><UtensilsCrossed size={21}/><span>fork<span className="brand__amp">&</span>flame</span></Link><p>{t("footer.tagline")}</p></div>
    <nav className="footer-group" aria-label={t("navigation.footerNavigation")}><h2>{t("footer.quickLinks")}</h2><Link to="/menu">{t("footer.menu")}</Link><Link to="/contact#branches">{t("footer.branches")}</Link><Link to="/contact">{t("footer.contact")}</Link></nav>
    <div className="footer-group"><h2>{t("footer.hotline")}</h2><a className="footer-highlight" href="tel:1909"><Phone size={17}/><bdi dir="ltr">1909</bdi></a></div>
    <div className="footer-group"><h2>{t("footer.workingHours")}</h2><p dir="auto">{t("footer.hours")}</p></div>
   </div>
   <div className="site-footer__bottom"><span>{t("footer.copyright",{year:new Date().toLocaleString(i18n.resolvedLanguage==="ar"?"ar-EG":"en-EG",{year:"numeric",useGrouping:false})})}</span><span>{t("footer.poweredBy")} <strong>Fork &amp; Flame</strong></span></div>
  </footer>
 </div>
}
function WorkspaceLayout({user,children}){
 const{t}=useTranslation();
 if(!["ADMIN","STAFF"].includes(user?.role))return children;
 return <div className="workspace-layout">
  <aside className="workspace-sidebar" aria-label={t("workspace.navigation")}>
   <p className="eyebrow">{t("workspace.eyebrow")}</p>
   <NavLink to="/manage"><ClipboardList size={17}/>{t("navigation.orders")}</NavLink>
    {user.role==="ADMIN"&&<><NavLink to="/dashboard"><LayoutDashboard size={17}/>{t("navigation.overview")}</NavLink><NavLink to="/admin/menu"><Package size={17}/>{t("navigation.menuManagement")}</NavLink><NavLink to="/admin/settings"><Settings2 size={17}/>{t("navigation.settings")}</NavLink><NavLink to="/admin/features"><Settings2 size={17}/>{t("navigation.features")}</NavLink></>}
  </aside>
  <div className="workspace-content">{children}</div>
 </div>
}
function Home({add,favoriteIds,toggleFavorite}){
  const{t}=useTranslation();
 const[items,S]=useState([]),[error,E]=useState(""),[loading,L]=useState(true),[reload,R]=useState(0);
 useEffect(()=>{let active=true;L(true);E("");api("/products?limit=3&sortBy=most_ordered").then(d=>{if(active)S(d.items)}).catch(e=>{if(active)E(e.message)}).finally(()=>{if(active)L(false)});return()=>{active=false}},[reload]);
 return <>
  <section className="home-hero">
   <div className="home-hero__content">
     <p className="eyebrow">{t("home.eyebrow")}</p>
     <ScrollReveal as="h1">{t("home.headlineFirst")}<br/><span>{t("home.headlineSecond")}</span></ScrollReveal>
     <ScrollReveal as="p" className="home-hero__description" delay={70}>{t("home.description")}</ScrollReveal>
    <div className="hero-actions">
      <Link className="button button--primary" to="/menu">{t("home.browseMenu")} <ArrowUpRight className="directional-icon" size={17}/></Link>
      <span className="delivery-note"><Truck size={17}/><span>{t("home.deliveryNote")}</span></span>
    </div>
   </div>
   <ScrollReveal as="div" className="home-hero__visual">
     <img src="https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=80" srcSet="https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=640&q=75 640w, https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=960&q=78 960w, https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1400&q=80 1400w" sizes="(max-width: 760px) 100vw, 50vw" width="1400" height="900" fetchpriority="high" decoding="async" alt={t("home.imageAlt")}/>
     <div className="hero-caption"><span className="hero-caption__mark"><Check size={17}/></span><span><small>{t("home.captionEyebrow")}</small><strong>{t("home.caption")}</strong></span></div>
   </ScrollReveal>
  </section>
  <section className="section home-favourites">
   <div className="section-heading">
     <div className="section-heading__copy"><p className="eyebrow">{t("home.favouritesEyebrow")}</p><ScrollReveal as="h2">{t("home.favouritesTitle")}</ScrollReveal><p>{t("home.favouritesDescription")}</p></div>
     <Link className="text-link" to="/menu">{t("home.seeMenu")} <ArrowRight className="directional-icon" size={16}/></Link>
   </div>
    {loading?<p className="status-message" role="status">{t("home.loading")}</p>:error?<p className="error" role="alert">{t("home.loadError",{error:localizeApiError(error,t)})} <button className="button button--outline button--compact" onClick={()=>R(value=>value+1)}>{t("common.retry")}</button></p>:items.length?<div className="product-grid">{items.map((p,index)=><Card key={p.id} p={p} add={add} favorite={favoriteIds?.includes(p.id)} toggleFavorite={toggleFavorite} revealDelay={index*70}/>)}</div>:<p className="empty-state">{t("home.empty")}</p>}
  </section>
  <section className="section home-why">
   <div className="home-section-heading"><p className="eyebrow">{t("home.whyEyebrow")}</p><ScrollReveal as="h2">{t("home.whyTitle")}</ScrollReveal></div>
   <div className="home-benefit-grid">
    <article className="home-benefit"><span className="home-benefit__icon"><UtensilsCrossed size={19}/></span><h3>{t("home.freshTitle")}</h3><p>{t("home.freshDescription")}</p></article>
    <article className="home-benefit"><span className="home-benefit__icon"><Check size={19}/></span><h3>{t("home.qualityTitle")}</h3><p>{t("home.qualityDescription")}</p></article>
    <article className="home-benefit"><span className="home-benefit__icon"><ShoppingBag size={19}/></span><h3>{t("home.orderingTitle")}</h3><p>{t("home.orderingDescription")}</p></article>
    <article className="home-benefit"><span className="home-benefit__icon"><Truck size={19}/></span><h3>{t("home.deliveryTitle")}</h3><p>{t("home.deliveryDescription")}</p></article>
   </div>
  </section>
  <section className="section home-cta">
   <div><p className="eyebrow">{t("home.ctaEyebrow")}</p><ScrollReveal as="h2">{t("home.ctaTitle")}</ScrollReveal><p>{t("home.ctaDescription")}</p></div>
   <Link className="button button--primary" to="/menu">{t("home.ctaButton")} <ArrowUpRight className="directional-icon" size={17}/></Link>
  </section>
 </>
}
function ProductImage({src,alt="",className="",width=800,height=600,loading="lazy",fetchPriority="auto"}){
 const[failed,F]=useState(!src);
 useEffect(()=>F(!src),[src]);
 if(failed)return <div className={`product-image-fallback ${className}`.trim()} role={alt?"img":undefined} aria-label={alt||undefined} aria-hidden={alt?undefined:true}><UtensilsCrossed size={27}/><span>fork<span className="brand__amp">&</span>flame</span></div>;
 return <img className={className} src={src} alt={alt} width={width} height={height} loading={loading} decoding="async" fetchPriority={fetchPriority} onError={()=>F(true)}/>;
}
const Card=memo(function Card({p,add,favorite=false,toggleFavorite,revealDelay=0}){
  const{t}=useTranslation();
 const available=productCanBeOrdered(p);
 return <ScrollReveal as="article" className="product-card" delay={revealDelay}>
  {toggleFavorite&&<button className={`favorite-toggle${favorite?" is-active":""}`} type="button" aria-pressed={favorite} aria-label={favorite?t("features.removeFavorite",{name:p.name}):t("features.addFavorite",{name:p.name})} onClick={()=>toggleFavorite(p.id)}><Heart size={17} fill={favorite?"currentColor":"none"}/></button>}
  <Link className="product-card__image" to={`/products/${p.id}`} tabIndex={-1} aria-hidden="true"><ProductImage src={p.imageUrl} className="product-card__photo"/></Link>
  <div className="product-card__body">
    <div className="product-card__meta"><p className="product-card__category" dir="auto">{p.category?.name||t("products.fromKitchen")}</p><span className={available?"product-card__availability":"product-card__availability product-card__availability--unavailable"}>{available?t("products.available"):t("products.outOfStock")}</span></div>
    <h3><Link to={`/products/${p.id}`} dir="auto">{p.name}</Link></h3>
    {!!p.reviewCount&&<p className="product-card__rating" aria-label={p.averageRating===null?t("features.reviewCount",{count:formatNumber(p.reviewCount)}):t("features.averageRatingSummary",{rating:formatNumber(Number(p.averageRating).toFixed(1)),count:formatNumber(p.reviewCount)})}>{p.averageRating!==null&&<><Star size={14} fill="currentColor"/><strong>{formatNumber(Number(p.averageRating).toFixed(1))}</strong></>}<span>{t("features.reviewCountShort",{count:formatNumber(p.reviewCount)})}</span></p>}
    <p className="product-card__description" dir="auto">{p.description||t("products.fallbackDescription")}</p>
    <div className="product-card__footer"><strong dir="auto">{money(p.price)}</strong>{add&&(p.hasConfigurableOptions&&available?<Link className="button button--primary button--compact" to={`/products/${p.id}`}>{t("products.customize")}</Link>:<button className="button button--primary button--compact" aria-label={`${t("products.addToCart")}: ${p.name}`} disabled={!available} onClick={()=>add(p)}>{available?<><Plus size={16}/>{t("products.add")}</>:t("products.outOfStock")}</button>)}</div>
  </div>
 </ScrollReveal>
});
function Menu({add,favoriteIds,toggleFavorite}){
  const{t}=useTranslation();
 const[items,S]=useState([]),[cats,C]=useState([]),[cat,T]=useState(""),[q,Q]=useState(""),[debouncedQ,DQ]=useState(""),[page,P]=useState(1),[pages,PG]=useState(1),[sortBy,SB]=useState("most_ordered"),[viewMode,V]=useState("grid"),[loading,L]=useState(true),[error,E]=useState(""),[categoryError,CE]=useState(""),[reload,R]=useState(0),[unfilteredResult,UR]=useState(null);
 const sortOptions=[
  {value:"most_ordered",label:t("menu.sortMostOrdered")},
  {value:"newest",label:t("menu.sortNewest")},
  {value:"price_asc",label:t("menu.sortPriceAsc")},
  {value:"price_desc",label:t("menu.sortPriceDesc")},
 ];
 useEffect(()=>{const timer=window.setTimeout(()=>DQ(q),220);return()=>window.clearTimeout(timer)},[q]);
 useEffect(()=>{let active=true;api("/categories").then(d=>{if(active)C(d.categories)}).catch(e=>{if(active)CE(e.message)});return()=>{active=false}},[reload]);
 useEffect(()=>{
  if(unfilteredResult&&page===1&&!debouncedQ&&unfilteredResult.sortBy===sortBy&&unfilteredResult.reload===reload){
   S(cat?unfilteredResult.items.filter(p=>p.category?.id===cat):unfilteredResult.items);
   PG(1);E("");L(false);
   return;
  }
  let active=true;L(true);E("");
  api(`/products?page=${page}&limit=9&search=${encodeURIComponent(debouncedQ)}${cat?"&categoryId="+cat:""}${sortBy==="newest"?"":"&sortBy="+sortBy}`).then(d=>{if(active){S(d.items);PG(d.pagination.pages);if(!cat&&!debouncedQ)UR(d.pagination.pages===1?{sortBy,reload,items:d.items}:null)}}).catch(e=>{if(active)E(e.message)}).finally(()=>{if(active)L(false)});
  return()=>{active=false}
 },[debouncedQ,cat,page,sortBy,reload,unfilteredResult]);
 const loadError=error||categoryError;
 const selectCategory=value=>{T(value);DQ(q);P(1)};
 return <section className="section page-section">
  <div className="page-heading"><p className="eyebrow">{t("menu.eyebrow")}</p><ScrollReveal as="h1">{t("menu.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("menu.description")}</ScrollReveal></div>
  <div className="menu-controls">
   <div className="menu-controls__search-row">
    <label className="search-field"><Search size={18}/><span className="visually-hidden">{t("menu.searchLabel")}</span><input aria-label={t("menu.searchLabel")} placeholder={t("menu.searchPlaceholder")} value={q} onChange={e=>{Q(e.target.value);P(1)}}/></label>
    <CheckoutPicker id="menu-sort" className="menu-sort-picker" label={t("menu.sortLabel")} value={sortBy} options={sortOptions} onChange={value=>{SB(value);P(1)}}/>
   </div>
   <div className="menu-controls__filter-row">
    <div className="category-filters" aria-label={t("menu.allDishes")}><button className={!cat?"filter-chip is-active":"filter-chip"} aria-pressed={!cat} onClick={()=>selectCategory("")}>{t("menu.allDishes")}</button>{cats.map(c=><button className={cat===c.id?"filter-chip is-active":"filter-chip"} aria-pressed={cat===c.id} key={c.id} dir="auto" onClick={()=>selectCategory(c.id)}>{c.name}</button>)}</div>
    <div className="menu-view-filter" role="group" aria-label={t("menu.viewLabel")}>
     <span className="menu-view-filter__label">{t("menu.viewLabel")}</span>
     <div className="menu-view-filter__buttons">
      <button type="button" className={viewMode==="grid"?"menu-view-filter__button is-active":"menu-view-filter__button"} aria-label={t("menu.gridView")} aria-pressed={viewMode==="grid"} onClick={()=>V("grid")}><LayoutGrid size={15}/><span>{t("menu.gridView")}</span></button>
      <button type="button" className={viewMode==="list"?"menu-view-filter__button is-active":"menu-view-filter__button"} aria-label={t("menu.listView")} aria-pressed={viewMode==="list"} onClick={()=>V("list")}><List size={15}/><span>{t("menu.listView")}</span></button>
     </div>
    </div>
   </div>
  </div>
  {loadError&&<p className="error" role="alert">{t("menu.loadError",{error:localizeApiError(loadError,t)})} <button className="button button--outline button--compact" onClick={()=>{CE("");R(n=>n+1)}}>{t("common.retry")}</button></p>}
  {loading?<p className="status-message" role="status">{t("menu.loading")}</p>:!loadError&&!items.length?<p className="empty-state">{t("menu.empty")}</p>:<div className={viewMode==="list"?"product-grid product-grid--list":"product-grid"}>{items.map((p,index)=><Card key={p.id} p={p} add={add} favorite={favoriteIds?.includes(p.id)} toggleFavorite={toggleFavorite} revealDelay={index%3*70}/>)}</div>}
  <div className="pagination" aria-label={t("menu.pages")}><button className="button button--outline button--compact" disabled={page<=1||loading} onClick={()=>P(page-1)}><ArrowLeft className="directional-icon" size={16}/>{t("common.previous")}</button><span>{t("common.pageOf",{current:formatNumber(page),total:formatNumber(pages||1)})}</span><button className="button button--outline button--compact" disabled={page>=pages||loading} onClick={()=>P(page+1)}>{t("common.next")}<ArrowRight className="directional-icon" size={16}/></button></div>
 </section>
}
function Favorites({user,favoriteIds,toggleFavorite,add}){
 const{t}=useTranslation();
 const[items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const[reload,setReload]=useState(0);
 useEffect(()=>{
  let active=true;
  if(user?.role!=="CUSTOMER"){setLoading(false);return()=>{active=false}}
  setLoading(true);setError("");
  api("/favorites").then(data=>{if(active)setItems(data.items)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[user,reload]);
 useEffect(()=>setItems(current=>current.filter(item=>favoriteIds.includes(item.id))),[favoriteIds]);
 if(user?.role!=="CUSTOMER")return <section className="section page-section"><div className="page-heading"><p className="eyebrow">{t("features.favorites")}</p><ScrollReveal as="h1">{t("features.favorites")}</ScrollReveal></div><p>{t("workspace.managementRequired")} <Link to="/login">{t("workspace.signIn")}</Link></p></section>;
 return <section className="section page-section">
  <div className="page-heading"><p className="eyebrow">{t("features.favorites")}</p><ScrollReveal as="h1">{t("features.favoriteProducts")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)} <button className="button button--outline button--compact" onClick={()=>setReload(value=>value+1)}>{t("common.retry")}</button></p>}
  {loading?<p className="status-message" role="status">{t("common.loading")}</p>:!items.length&&!error?<div className="empty-state"><Heart size={24}/><h2>{t("features.noFavorites")}</h2><p>{t("features.noFavoritesDescription")}</p><Link className="button button--primary" to="/menu">{t("home.seeMenu")}</Link></div>:<div className="product-grid">{items.map((product,index)=><Card key={product.id} p={product} add={add} favorite={favoriteIds.includes(product.id)} toggleFavorite={toggleFavorite} revealDelay={index%3*70}/>)}</div>}
 </section>
}
function Contact(){
 const{t}=useTranslation();
 const[form,setForm]=useState({name:"",email:"",subject:"",message:""});
 const[busy,setBusy]=useState(false),[error,setError]=useState(""),[success,setSuccess]=useState(false);
 async function submit(event){
  event.preventDefault();
  if(busy)return;
  setBusy(true);setError("");setSuccess(false);
  try{
   await api("/contact",{method:"POST",body:JSON.stringify(form)});
   setSuccess(true);
   setForm({name:"",email:"",subject:"",message:""});
  }catch(submitError){setError(submitError.message)}
  finally{setBusy(false)}
 }
 return <section className="section page-section contact-page">
  <div className="page-heading"><p className="eyebrow">{t("contact.eyebrow")}</p><ScrollReveal as="h1">{t("contact.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("contact.intro")}</ScrollReveal></div>
  <div className="contact-layout">
   <aside className="contact-info-card" aria-label={t("contact.information")}>
    <p className="eyebrow">{t("contact.getInTouch")}</p><ScrollReveal as="h2">{t("contact.invitation")}</ScrollReveal>
    <div className="contact-info-item"><span className="contact-info-item__icon"><Phone size={18}/></span><div><h3>{t("contact.hotline")}</h3><a href="tel:1909" dir="ltr">1909</a></div></div>
    <div className="contact-info-item"><span className="contact-info-item__icon"><Clock3 size={18}/></span><div><h3>{t("contact.workingHours")}</h3><p dir="auto">{t("contact.hours")}</p></div></div>
    <div className="contact-info-item" id="branches"><span className="contact-info-item__icon"><MapPin size={18}/></span><div><h3>{t("contact.branches")}</h3><p>{t("contact.branchesInfo")}</p></div></div>
   </aside>
   <form className="form-card contact-form" onSubmit={submit} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
    <ScrollReveal as="h2">{t("contact.formTitle")}</ScrollReveal>
    <div className="contact-form__row">
     <label>{t("contact.name")}<input name="name" autoComplete="name" required minLength={2} maxLength={100} value={form.name} onChange={event=>setForm(current=>({...current,name:event.target.value}))}/></label>
     <label>{t("contact.email")}<input name="email" type="email" autoComplete="email" dir="ltr" required maxLength={254} value={form.email} onChange={event=>setForm(current=>({...current,email:event.target.value}))}/></label>
    </div>
    <label>{t("contact.subject")}<input name="subject" required minLength={3} maxLength={160} value={form.subject} onChange={event=>setForm(current=>({...current,subject:event.target.value}))}/></label>
    <label>{t("contact.message")}<textarea name="message" dir="auto" required minLength={10} maxLength={5000} rows={6} value={form.message} onChange={event=>setForm(current=>({...current,message:event.target.value}))}/></label>
    {error&&<p className="error" role="alert">{t("contact.submitError",{error:localizeApiError(error,t)})}</p>}
    {success&&<p className="success-message" role="status"><Check size={18}/>{t("contact.submitted")}</p>}
    <button className="button button--primary" type="submit" disabled={busy}>{busy?t("contact.submitting"):t("contact.submit")}{!busy&&<Send size={16}/>}</button>
   </form>
  </div>
 </section>
}
function ProductDetails({add,favoriteIds,toggleFavorite,reviewsEnabled}){
 const{t,i18n}=useTranslation();
 const{id}=useParams(),[product,setProduct]=useState(null),[error,setError]=useState(""),[reviewError,setReviewError]=useState(""),[reviews,setReviews]=useState([]),[loading,setLoading]=useState(true),[selectedAddonIds,setSelectedAddonIds]=useState([]),[selectedExtraIds,setSelectedExtraIds]=useState([]),[selectedOptionIds,setSelectedOptionIds]=useState([]),[customizationNotes,setCustomizationNotes]=useState("");
 useEffect(()=>{let active=true;setLoading(true);setError("");api(`/products/${id}`).then(data=>{if(active){setProduct(data.product);setSelectedAddonIds([]);setSelectedExtraIds([]);setSelectedOptionIds((data.product.optionGroups||[]).flatMap(group=>group.options.filter(option=>option.isDefault).map(option=>option.id)));setCustomizationNotes("")}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[id]);
 useEffect(()=>{let active=true;setReviews([]);setReviewError("");api(`/reviews/products/${id}`).then(data=>{if(active)setReviews(data.items)}).catch(e=>{if(active)setReviewError(e.message)});return()=>{active=false}},[id]);
 if(loading)return <section className="section page-section"><p className="status-message" role="status">{t("products.loading")}</p></section>;
 if(error)return <section className="section page-section"><p className="error" role="alert">{t("products.loadError",{error:localizeApiError(error,t)})}</p><Link className="text-link" to="/menu">{t("products.backToMenu")} <ArrowLeft className="directional-icon" size={16}/></Link></section>;
 const availableAddons=product.addons||[];
 const selectedAddons=availableAddons.filter(addon=>selectedAddonIds.includes(addon.id));
 const availableExtras=product.extras||[];
 const selectedExtras=availableExtras.filter(extra=>selectedExtraIds.includes(extra.id));
 const optionGroups=product.optionGroups||[];
 const selectedOptions=optionGroups.flatMap(group=>group.options.filter(option=>selectedOptionIds.includes(option.id)).map(option=>({
  ...option,groupId:group.id,kind:group.kind,groupNameEn:group.nameEn,groupNameAr:group.nameAr,
 })));
 const totalPrice=Number(product.price)+selectedAddons.reduce((sum,addon)=>sum+Number(addon.price),0)+selectedExtras.reduce((sum,extra)=>sum+Number(extra.price),0)+selectedOptions.reduce((sum,option)=>sum+Number(option.price),0);
 const mealCustomization=product.features?.mealCustomization||{};
 const favorite=favoriteIds?.includes(product.id);
 const requiredOptionsSelected=optionGroups.every(group=>{
  const count=group.options.filter(option=>selectedOptionIds.includes(option.id)).length;
  const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
  return count>=minimum&&count<=group.maxSelections;
 });
 const selectedVariant=optionGroups
  .filter(group=>group.kind==="VARIANT")
  .flatMap(group=>group.options)
  .find(option=>selectedOptionIds.includes(option.id));
 const detailImageUrl=selectedVariant?.imageUrl||product.imageUrl;
 const ratedReviews=reviews.filter(review=>review.rating!==null);
 const averageRating=ratedReviews.length?ratedReviews.reduce((sum,review)=>sum+review.rating,0)/ratedReviews.length:0;
 return <>
 <section className="section page-section product-detail">
  <ScrollReveal as="div" className="product-detail__image"><ProductImage src={detailImageUrl} alt={product.name} width={1000} height={750} fetchPriority="high"/></ScrollReveal>
  <div className="product-detail__content"><Link className="back-link" to="/menu"><ArrowLeft className="directional-icon" size={16}/>{t("products.backToMenu")}</Link>{toggleFavorite&&<button className={`favorite-toggle product-detail__favorite${favorite?" is-active":""}`} type="button" aria-pressed={favorite} onClick={()=>toggleFavorite(product.id)}>{<Heart size={17} fill={favorite?"currentColor":"none"}/>} {favorite?t("features.removeFavoriteShort"):t("features.addFavoriteShort")}</button>}<p className="eyebrow" dir="auto">{product.category?.name||t("products.fromKitchen")}</p><ScrollReveal as="h1" dir="auto">{product.name}</ScrollReveal><ScrollReveal as="p" className="product-detail__description" dir="auto" delay={70}>{product.description||t("products.freshDescription")}</ScrollReveal><p className="product-detail__price" dir="auto">{t("products.totalPrice")}: {money(totalPrice)}</p>
   {!!optionGroups.length&&<div className="product-option-groups">{optionGroups.map(group=>{
    const groupTitle=i18n.resolvedLanguage==="ar"?group.nameAr:group.nameEn;
    const selectedInGroup=selectedOptionIds.filter(optionId=>group.options.some(option=>option.id===optionId));
    const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
    return <fieldset className="addon-choice-group" key={group.id}>
     <legend>{groupTitle}{minimum>0&&<small> · {t("features.chooseAtLeast",{count:formatNumber(minimum)})}</small>}</legend>
     {!group.required&&minimum===0&&selectedInGroup.length>0&&<button className="text-button" type="button" onClick={()=>setSelectedOptionIds(ids=>ids.filter(id=>!group.options.some(option=>option.id===id)))}>{t("features.clearSelection")}</button>}
     {group.options.map(option=>{
      const selected=selectedOptionIds.includes(option.id);
      const optionName=i18n.resolvedLanguage==="ar"?option.nameAr:option.nameEn;
      const locked=group.selectionType==="MULTIPLE"&&selectedInGroup.length>=group.maxSelections&&!selected;
      const cannotRemove=selected&&selectedInGroup.length<=minimum;
      return <label className="addon-choice" key={option.id}>
       <input type={group.selectionType==="SINGLE"?"radio":"checkbox"} name={`option-group-${group.id}`} checked={selected} disabled={locked||cannotRemove} onChange={event=>{
        if(group.selectionType==="SINGLE")setSelectedOptionIds(ids=>[...ids.filter(id=>!group.options.some(item=>item.id===id)),option.id]);
        else setSelectedOptionIds(ids=>event.target.checked?[...ids,option.id]:ids.filter(id=>id!==option.id));
       }}/>
       {option.imageUrl&&<ProductImage src={option.imageUrl} alt="" className="addon-choice__image" width={100} height={100}/>}
       <span className="addon-choice__copy"><strong dir="auto">{optionName}</strong></span>
       {Number(option.price)>0&&<span className="addon-choice__price" dir="auto">+{money(option.price)}</span>}
      </label>
     })}
    </fieldset>
   })}</div>}
   {!!availableAddons.length&&<fieldset className="addon-choice-group"><legend>{t("addons.title")}</legend>{availableAddons.map(addon=><label className="addon-choice" key={addon.id}>
    <input type="checkbox" checked={selectedAddonIds.includes(addon.id)} onChange={event=>setSelectedAddonIds(ids=>event.target.checked?[...ids,addon.id]:ids.filter(id=>id!==addon.id))}/>
    {addon.imageUrl&&<ProductImage src={addon.imageUrl} alt="" className="addon-choice__image" width={100} height={100}/>}
    <span className="addon-choice__copy"><strong dir="auto">{addon.name}</strong>{addon.description&&<small dir="auto">{addon.description}</small>}</span>
    <span className="addon-choice__price" dir="auto">+{money(addon.price)}</span>
   </label>)}</fieldset>}
   {!!availableExtras.length&&<section className="product-extras" aria-labelledby="product-extras-title">
    <div className="section-heading"><h2 id="product-extras-title">{t("extras.title")}</h2>{selectedExtras.length>0&&<button className="text-button" type="button" onClick={()=>setSelectedExtraIds([])}>{t("extras.clearSelection")}</button>}</div>
    {[...new Set(availableExtras.map(extra=>`${extra.categoryNameEn}\u0000${extra.categoryNameAr}`))].map(categoryKey=>{
     const [categoryEn,categoryAr]=categoryKey.split("\u0000");
     const categoryExtras=availableExtras.filter(extra=>extra.categoryNameEn===categoryEn&&extra.categoryNameAr===categoryAr);
     return <fieldset className="addon-choice-group extras-choice-group" key={categoryKey}><legend>{i18n.resolvedLanguage==="ar"?categoryAr:categoryEn}</legend>
      {categoryExtras.map(extra=><label className="addon-choice extras-choice" key={extra.id}>
       <input type="checkbox" checked={selectedExtraIds.includes(extra.id)} onChange={event=>setSelectedExtraIds(ids=>event.target.checked?[...ids,extra.id]:ids.filter(id=>id!==extra.id))}/>
       {extra.imageUrl&&<ProductImage src={extra.imageUrl} alt="" className="addon-choice__image" width={100} height={100}/>}
       <span className="addon-choice__copy"><strong dir="auto">{i18n.resolvedLanguage==="ar"?extra.nameAr:extra.nameEn}</strong>{(i18n.resolvedLanguage==="ar"?extra.descriptionAr:extra.descriptionEn)&&<small dir="auto">{i18n.resolvedLanguage==="ar"?extra.descriptionAr:extra.descriptionEn}</small>}</span>
       <span className="addon-choice__price" dir="auto">+{money(extra.price)}</span>
      </label>)}
     </fieldset>;
    })}
   </section>}
   {mealCustomization.specialInstructionsEnabled&&<label className="product-customization-notes">{t("features.specialInstructions")}<textarea rows={3} maxLength={mealCustomization.specialInstructionsMaxLength||300} value={customizationNotes} onChange={event=>setCustomizationNotes(event.target.value)}/></label>}
   {!requiredOptionsSelected&&<p className="summary-note" role="status">{t("features.requiredOptionsMissing")}</p>}
   <p className={productCanBeOrdered(product)?"availability":"availability availability--unavailable"}>{productCanBeOrdered(product)?t("products.available"):t("products.unavailable")}</p><button className="button button--primary" disabled={!productCanBeOrdered(product)||!requiredOptionsSelected} onClick={()=>add(product,selectedAddons,selectedOptions,customizationNotes,selectedExtras)}><Plus size={17}/>{productCanBeOrdered(product)?t("products.addToCart"):t("products.outOfStock")}</button></div>
 </section>
 {(reviewsEnabled||reviews.length>0||reviewError)&&<section className="section product-reviews"><div className="section-heading"><div><p className="eyebrow">{t("features.customerReviews")}</p><h2>{t("features.reviewCount",{count:formatNumber(reviews.length)})}</h2></div>{averageRating>0&&<strong className="product-reviews__average"><Star size={17} fill="currentColor"/>{formatNumber(Number(averageRating.toFixed(1)))}</strong>}</div>
   {reviewError&&<p className="error" role="alert">{localizeApiError(reviewError,t)}</p>}
 {reviews.length?<div className="product-reviews__list">{reviews.map(review=><article className="product-review-card" key={review.id}><div><strong dir="auto">{review.user.name}</strong>{review.rating!==null&&<span className="product-review-card__rating"><Star size={14} fill="currentColor"/>{formatNumber(review.rating)}</span>}</div>{review.comment&&<p dir="auto">{review.comment}</p>}{review.adminResponse&&<p className="product-review-card__response" dir="auto"><strong>{t("features.adminResponse")}:</strong> {review.adminResponse}</p>}</article>)}</div>:!reviewError&&<p className="empty-inline">{t("features.noProductReviews")}</p>}
 </section>}
 </>
}
function Cart({cart,setCart,u}){
 const{t,i18n}=useTranslation();
 const sub=cart.reduce((sum,p)=>sum+cartItemTotal(p),0);
 return <section className="section page-section">
  <div className="page-heading"><p className="eyebrow">{t("cart.eyebrow")}</p><ScrollReveal as="h1">{t("cart.title")}</ScrollReveal></div>
  {!cart.length?<div className="empty-state empty-state--boxed"><ShoppingBag size={25}/><h2>{t("cart.emptyTitle")}</h2><p>{t("cart.emptyDescription")}</p><Link className="button button--primary" to="/menu">{t("cart.browseMenu")} <ArrowRight className="directional-icon" size={16}/></Link></div>:
   <div className="cart-layout">
    <div className="cart-items">{cart.map(p=>{const key=cartLineKey(p),productQuantity=cart.filter(item=>item.id===p.id).reduce((sum,item)=>sum+item.quantity,0);return <article className="cart-item" key={key}>
     <ProductImage src={p.imageUrl} className="cart-item__image" width={800} height={600}/>
     <div className="cart-item__details"><h2 dir="auto">{p.name}</h2><p dir="auto">{t("cart.priceEach",{price:money(p.price)})}</p>
      {!!p.addons?.length&&<><p className="cart-item__addons-title">{t("cart.selectedAddons")}</p><ul className="cart-item__addons">{p.addons.map(addon=><li key={addon.id} dir="auto"><span>{addon.name}</span><span>{money(addon.price)}</span></li>)}</ul></>}
      {!!p.extras?.length&&<><p className="cart-item__addons-title">{t("extras.title")}</p><ul className="cart-item__addons">{p.extras.map(extra=><li key={extra.id} dir="auto"><span>{i18n.resolvedLanguage==="ar"?extra.nameAr:extra.nameEn}</span><span>{money(extra.price)}</span></li>)}</ul></>}
      {!!p.selectedOptions?.length&&<><p className="cart-item__addons-title">{t("features.selectedOptions")}</p><ul className="cart-item__addons">{p.selectedOptions.map(option=><li key={option.id} dir="auto"><span>{i18n.resolvedLanguage==="ar"?option.nameAr:option.nameEn}</span><span>{money(option.price)}</span></li>)}</ul></>}
      {p.customizationNotes&&<p className="cart-item__customization" dir="auto">{t("features.specialInstructions")}: {p.customizationNotes}</p>}
      <div className="quantity-control" aria-label={t("cart.quantityFor",{name:p.name})}><button className={p.quantity===1?"quantity-control__remove":""} type="button" aria-label={p.quantity===1?t("cart.removeItem",{name:p.name}):t("cart.decrease",{name:p.name})} onClick={()=>setCart(items=>p.quantity===1?items.filter(item=>cartLineKey(item)!==key):items.map(item=>cartLineKey(item)===key?{...item,quantity:item.quantity-1}:item))}>{p.quantity===1?<Trash2 size={15}/>:<Minus size={15}/>}</button><span dir="ltr" key={p.quantity}>{formatNumber(p.quantity)}</span><button type="button" aria-label={t("cart.increase",{name:p.name})} disabled={productQuantity>=productOrderLimit(p)} onClick={()=>setCart(items=>items.map(item=>cartLineKey(item)===key?{...item,quantity:item.quantity+1}:item))}><Plus size={15}/></button></div></div>
     <div className="cart-item__end"><strong dir="auto">{money(cartItemTotal(p))}</strong></div>
    </article>})}</div>
    <aside className="order-summary"><h2>{t("cart.summaryTitle")}</h2><div className="summary-line"><span>{t("cart.subtotal")}</span><span dir="auto">{money(sub)}</span></div><div className="summary-line"><span>{t("cart.delivery")}</span><span>{t("cart.calculatedAtCheckout")}</span></div><div className="summary-total"><span>{t("cart.totalBeforeDelivery")}</span><strong dir="auto">{money(sub)}</strong></div><Link className="button button--primary button--full" to={u?"/checkout":"/login"}>{t("cart.checkout")} <ArrowRight className="directional-icon" size={16}/></Link><p className="summary-note">{t("cart.deliveryAreaHint")}</p></aside>
   </div>}
 </section>
}
function CheckoutPicker({id,label,value,options,onChange,disabled=false,placeholder="",className=""}){
 const[open,setOpen]=useState(false),pickerRef=useRef(null),triggerRef=useRef(null);
 useEffect(()=>{
  if(!open)return;
  const closeOnOutsideClick=event=>{if(!pickerRef.current?.contains(event.target))setOpen(false)};
  document.addEventListener("pointerdown",closeOnOutsideClick);
  return()=>document.removeEventListener("pointerdown",closeOnOutsideClick);
 },[open]);
 const selected=options.find(option=>option.value===value);
 return <div className={`checkout-picker-field ${className}`.trim()}>
  <span className="checkout-picker-field__label" id={`${id}-label`}>{label}</span>
  <div className="checkout-picker" ref={pickerRef} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false)}} onKeyDown={event=>{if(event.key==="Escape"&&open){setOpen(false);triggerRef.current?.focus()}}}>
   <button ref={triggerRef} className="language-switcher checkout-picker__trigger" type="button" aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`} disabled={disabled} onClick={()=>setOpen(current=>!current)}>
    <span id={`${id}-value`} dir="auto">{selected?.label||placeholder}</span>
    <ChevronDown className={open?"language-switcher__chevron is-open":"language-switcher__chevron"} size={14}/>
   </button>
   <div className="language-menu checkout-picker__menu" id={`${id}-menu`} role="menu" aria-labelledby={`${id}-label`} hidden={!open}>
    {options.map(option=><button className={`language-option checkout-picker__option${option.value===value?" is-selected":""}`} key={option.value} type="button" role="menuitemradio" aria-checked={option.value===value} onClick={()=>{onChange(option.value);setOpen(false);triggerRef.current?.focus()}}><span dir="auto">{option.label}</span>{option.value===value&&<Check size={15}/>}</button>)}
   </div>
  </div>
 </div>
}
const couponErrorMessages=new Set(["Invalid coupon code.","This coupon has expired or is no longer available."]);
const isCouponError=message=>couponErrorMessages.has(message);
function Checkout({cart,setCart,featureSettings}){
  const{t}=useTranslation();
  const [form,setForm]=useState({street:"",paymentMethod:"CASH",phoneNumber:""});
  const [zones,setZones]=useState([]),[deliveryZoneId,setDeliveryZoneId]=useState("");
  const [zonesLoading,setZonesLoading]=useState(true),[zonesError,setZonesError]=useState("");
  const [couponDraft,setCouponDraft]=useState(""),[appliedCoupon,setAppliedCoupon]=useState("");
  const [loyaltyBalance,setLoyaltyBalance]=useState(0),[redeemPoints,setRedeemPoints]=useState("0");
  const [quote,setQuote]=useState(null),[quoteLoading,setQuoteLoading]=useState(false),[quoteError,setQuoteError]=useState(""),[couponError,setCouponError]=useState("");
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[paymobOrderId,setPaymobOrderId]=useState("");
  const inFlight=useRef(false),nav=useNavigate();
  const subtotal=cart.reduce((sum,p)=>sum+cartItemTotal(p),0);
  const selectedZone=zones.find(zone=>zone.id===deliveryZoneId);
  const loyaltyFeature=featureSettings.find(feature=>feature.key==="loyalty_points"&&feature.enabled);
  const paymentOptions=[{value:"CASH",label:t("checkout.cash")},{value:"CARD",label:t("checkout.cardDemo")}];
  useEffect(()=>{
    let active=true;
    api("/delivery-zones").then(data=>{
      if(!active)return;
      setZones(data.items);
      setDeliveryZoneId(current=>data.items.some(zone=>zone.id===current)?current:data.items[0]?.id||"");
    }).catch(e=>{if(active)setZonesError(e.message)}).finally(()=>{if(active)setZonesLoading(false)});
    return()=>{active=false};
  },[]);
  useEffect(()=>{
    let active=true;
    if(!loyaltyFeature){setLoyaltyBalance(0);setRedeemPoints("0");return()=>{active=false}}
    api("/loyalty/balance").then(data=>{if(active)setLoyaltyBalance(data.points)}).catch(error=>{if(active){setLoyaltyBalance(0);setQuoteError(error.message)}});
    return()=>{active=false};
  },[loyaltyFeature]);
  useEffect(()=>{
    let active=true;
    setQuote(null);
    setQuoteError("");
    setCouponError("");
    if(!deliveryZoneId||!cart.length){setQuoteLoading(false);return()=>{active=false}}
    setQuoteLoading(true);
    const body={items:cartOrderItems(cart),deliveryZoneId};
    if(appliedCoupon)body.couponCode=appliedCoupon;
    body.loyaltyPoints=Number(redeemPoints)||0;
    api("/orders/quote",{method:"POST",body:JSON.stringify(body)}).then(data=>{
      if(active)setQuote(data.quote);
    }).catch(e=>{
      if(!active)return;
      if(isCouponError(e.message))setCouponError(e.message);
      else setQuoteError(e.message);
    }).finally(()=>{if(active)setQuoteLoading(false)});
    return()=>{active=false};
  },[cart,deliveryZoneId,appliedCoupon,redeemPoints]);
  function applyCoupon(){
    if(!couponDraft.trim()){
      setQuoteError("");
      setCouponError("Invalid coupon code.");
      return;
    }
    setQuoteError("");setCouponError("");
    setAppliedCoupon(couponDraft.trim().toUpperCase());
  }
  function removeCoupon(){
    setCouponDraft("");setAppliedCoupon("");setQuoteError("");setCouponError("");
  }
  async function submit(event){
    event.preventDefault();
    if(inFlight.current||paymobOrderId||!cart.length||!selectedZone||!quote||quoteLoading)return;
    inFlight.current=true;
    setBusy(true);
    setError("");
    try{
      const {order}=await api("/orders",{method:"POST",body:JSON.stringify({
        items:cartOrderItems(cart),
        deliveryZoneId, couponCode:appliedCoupon||undefined,
        loyaltyPoints:Number(redeemPoints)||0,
        address:{street:form.street,city:selectedZone.name},paymentMethod:form.paymentMethod,
        phoneNumber:form.phoneNumber,
      })});
      if(form.paymentMethod==="CARD"){
        setPaymobOrderId(order.id);
        const {checkoutUrl}=await api(`/orders/${order.id}/paymob-intention`,{
          method:"POST",
          body:JSON.stringify({phoneNumber:form.phoneNumber}),
        });
        setCart([]);
        window.location.assign(checkoutUrl);
        return;
      }
      setCart([]);
      nav("/orders",{replace:true,state:{orderNumber:order.orderNumber}});
    }catch(error){
      if(isCouponError(error.message)){setCouponError(error.message);setError("")}
      else setError(error.message);
    }
    finally{inFlight.current=false;setBusy(false)}
  }
  async function retryPaymob(){
    if(!paymobOrderId||busy)return;
    setBusy(true);setError("");
    try{
      const {checkoutUrl}=await api(`/orders/${paymobOrderId}/paymob-intention`,{
        method:"POST",
        body:JSON.stringify({phoneNumber:form.phoneNumber}),
      });
      setCart([]);
      window.location.assign(checkoutUrl);
    }catch(error){setError(error.message)}
    finally{setBusy(false)}
  }
  return <section className="section page-section narrow">
    <div className="page-heading"><p className="eyebrow">{t("checkout.eyebrow")}</p><ScrollReveal as="h1">{t("checkout.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("checkout.description")}</ScrollReveal></div>
    {!cart.length?<div className="empty-state"><p>{t("checkout.empty")}</p><Link className="text-link" to="/menu">{t("cart.browseMenu")} <ArrowRight className="directional-icon" size={16}/></Link></div>:
      <form className="form-card checkout-form" onSubmit={submit} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
        <label>{t("checkout.street")}<input disabled={busy} dir="auto" required minLength={4} maxLength={300} value={form.street} onChange={e=>setForm({...form,street:e.target.value})}/></label>
        <CheckoutPicker id="delivery-area" label={t("checkout.deliveryArea")} value={deliveryZoneId} options={zones.map(zone=>({value:zone.id,label:zone.name}))} onChange={setDeliveryZoneId} disabled={busy||zonesLoading||!zones.length} placeholder={zonesLoading?t("checkout.loadingAreas"):t("checkout.chooseDeliveryArea")}/>
        <label>{t("checkout.phoneNumber")}<input disabled={busy} type="tel" autoComplete="tel" dir="ltr" required minLength={7} maxLength={32} value={form.phoneNumber} onChange={e=>setForm({...form,phoneNumber:e.target.value})}/></label>
        {zonesLoading&&<p className="status-message" role="status">{t("checkout.loadingAreas")}</p>}
        {zonesError&&<p className="error" role="alert">{localizeApiError(zonesError,t)}</p>}
        {!zonesLoading&&!zonesError&&!zones.length&&<p className="error" role="alert">{t("checkout.noDeliveryAreas")}</p>}
        {selectedZone&&<p className="summary-note">{t("checkout.zonePricing",{threshold:money(selectedZone.threshold),below:money(selectedZone.feeBelowThreshold),above:money(selectedZone.feeAtOrAboveThreshold)})}</p>}
        <div className="coupon-entry">
          <label>{t("checkout.couponCode")}<input disabled={busy} autoCapitalize="characters" maxLength="32" value={couponDraft} onChange={e=>setCouponDraft(e.target.value.toUpperCase())} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();applyCoupon()}}}/></label>
          <div className="form-actions"><button className="button button--outline" type="button" disabled={busy||quoteLoading||!deliveryZoneId} onClick={applyCoupon}>{t("checkout.applyCoupon")}</button>{appliedCoupon&&<button className="button button--quiet" type="button" disabled={busy||quoteLoading} onClick={removeCoupon}>{t("checkout.removeCoupon")}</button>}</div>
        </div>
        {loyaltyFeature&&<div className="loyalty-redemption">
         <div><strong>{t("features.loyaltyPoints")}</strong><small>{t("features.availablePoints",{count:formatNumber(loyaltyBalance)})}</small></div>
         <label>{t("features.redeemPoints")}<input type="number" min="0" max={Math.min(loyaltyBalance,loyaltyFeature.config.maximumRedeemPointsPerOrder)} step="1" value={redeemPoints} disabled={busy||loyaltyBalance===0} onChange={event=>setRedeemPoints(event.target.value)}/></label>
         <small>{t("features.pointsValue",{value:money(Number(redeemPoints||0)*loyaltyFeature.config.valuePerPoint)})}</small>
        </div>}
        {couponError&&<p className="error" role="alert">{localizeApiError(couponError,t)}</p>}
        <CheckoutPicker id="payment-method" label={t("checkout.paymentMethod")} value={form.paymentMethod} options={paymentOptions} onChange={paymentMethod=>setForm(current=>({...current,paymentMethod}))} disabled={busy}/>
        <div className="summary-line"><span>{t("cart.subtotal")}</span><strong dir="auto">{money(quote?.subtotal??subtotal)}</strong></div>
        <div className="summary-line"><span>{t("cart.delivery")}</span><strong dir="auto">{quote?money(quote.deliveryFee):quoteLoading?t("common.loading"):"—"}</strong></div>
        {Number(quote?.discountAmount)>0&&<div className="summary-line"><span>{t("checkout.discount")}{quote.couponCode&&<span dir="ltr"> ({quote.couponCode})</span>}</span><strong dir="auto">−{money(quote.discountAmount)}</strong></div>}
        {Number(quote?.loyaltyDiscountAmount)>0&&<div className="summary-line"><span>{t("features.loyaltyDiscount",{count:formatNumber(quote.loyaltyPointsRedeemed)})}</span><strong dir="auto">−{money(quote.loyaltyDiscountAmount)}</strong></div>}
        <div className="checkout-total"><span>{t("checkout.estimatedTotal")}</span><strong dir="auto">{quote?money(quote.total):quoteLoading?t("common.loading"):"—"}</strong></div>
        {quoteError&&<p className="error" role="alert">{localizeApiError(quoteError,t)}</p>}
        {error&&<p className="error" role="alert">{localizeApiError(error,t)} <Link to="/cart">{t("checkout.reviewBasket")}</Link></p>}
        {paymobOrderId&&<button type="button" className="button button--outline button--full" disabled={busy} onClick={retryPaymob}>{busy?t("checkout.placingOrder"):t("checkout.retryPaymob")}</button>}
        {!paymobOrderId&&<button className="button button--primary button--full" disabled={busy||zonesLoading||!selectedZone||quoteLoading||!quote||Boolean(quoteError||couponError)}>{busy?t("checkout.placingOrder"):form.paymentMethod==="CARD"?t("checkout.startPayment"):t("checkout.placeOrder")}{!busy&&<ArrowRight className="directional-icon" size={16}/>}</button>}
      </form>}
  </section>
}
function Auth({mode,done}){
 const{t}=useTranslation();
 const[f,F]=useState({name:"",email:"",password:""}),[err,E]=useState(""),[busy,B]=useState(false);
 async function submit(event){
  event.preventDefault();B(true);E("");
  try{const data=await api("/auth/"+mode,{method:"POST",body:JSON.stringify(f)});save(data);done(data)}
  catch(error){E(error.message)}
  finally{B(false)}
 }
 return <section className="section page-section auth-section">
  <form className="form-card auth-card" onSubmit={submit} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy}>
   <p className="eyebrow">{mode==="login"?t("authentication.welcomeBack"):t("authentication.join")}</p>
   <ScrollReveal as="h1">{mode==="login"?t("authentication.signIn"):t("authentication.createAccount")}</ScrollReveal>
   <ScrollReveal as="p" className="auth-intro" delay={70}>{mode==="login"?t("authentication.loginIntro"):t("authentication.registerIntro")}</ScrollReveal>
   {mode==="register"&&<label>{t("authentication.name")}<input autoComplete="name" required minLength={2} maxLength={100} value={f.name} onChange={e=>F({...f,name:e.target.value})}/></label>}
   <label>{t("authentication.email")}<input autoComplete="email" type="email" dir="ltr" required value={f.email} onChange={e=>F({...f,email:e.target.value})}/></label>
   <label>{t("authentication.password")}<input autoComplete={mode==="login"?"current-password":"new-password"} type="password" minLength="8" required value={f.password} onChange={e=>F({...f,password:e.target.value})}/></label>
   {err&&<p className="error" role="alert">{localizeApiError(err,t)}</p>}
   <button className="button button--primary button--full" disabled={busy}>{busy?t("authentication.pleaseWait"):mode==="login"?t("authentication.signIn"):t("authentication.createAccount")}</button>
   <p className="auth-switch">{mode==="login"?t("authentication.newCustomer"):t("authentication.existingCustomer")} <Link to={mode==="login"?"/register":"/login"}>{mode==="login"?t("authentication.createAccount"):t("authentication.signIn")}</Link></p>
  </form>
 </section>
}
function AccountSettings({u,onUserUpdated,onSessionUpdated}){
 const{t}=useTranslation();
 const[details,setDetails]=useState({name:u.name||"",email:u.email||"",phone:u.phone||""});
 const[passwords,setPasswords]=useState({currentPassword:"",newPassword:"",confirmPassword:""});
 const[profilePassword,setProfilePassword]=useState("");
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const emailChanged=details.email.trim().toLowerCase()!==(u.email||"").toLowerCase();
 useEffect(()=>{
  let active=true;
  api("/auth/me").then(data=>{
   if(!data.user)throw Error("Record not found");
   if(!active)return;
   setDetails({name:data.user.name||"",email:data.user.email||"",phone:data.user.phone||""});
   onUserUpdated(data.user);
  }).catch(loadError=>{if(active)setError(loadError.message)}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[u.id,onUserUpdated]);
 async function saveProfile(event){
  event.preventDefault();
  setBusy("profile");setError("");setNotice("");
  try{
   const data=await api("/auth/profile",{method:"PATCH",body:JSON.stringify({
    name:details.name.trim(),
    email:details.email.trim(),
    phone:details.phone.trim()||null,
    ...(emailChanged?{currentPassword:profilePassword}:{}),
   })});
   setDetails({name:data.user.name,email:data.user.email,phone:data.user.phone||""});
   setProfilePassword("");
   onUserUpdated(data.user);
   setNotice(t("account.profileSaved"));
  }catch(saveError){setError(saveError.message)}
  finally{setBusy("")}
 }
 async function changePassword(event){
  event.preventDefault();
  if(passwords.newPassword!==passwords.confirmPassword){setError(t("account.passwordMismatch"));return}
  setBusy("password");setError("");setNotice("");
  try{
   const data=await api("/auth/password",{method:"PATCH",body:JSON.stringify({
    currentPassword:passwords.currentPassword,
    newPassword:passwords.newPassword,
   })});
   onSessionUpdated(data);
   setPasswords({currentPassword:"",newPassword:"",confirmPassword:""});
   setNotice(t("account.passwordSaved"));
  }catch(saveError){setError(saveError.message)}
  finally{setBusy("")}
 }
 return <section className="section page-section account-section">
  <div className="account-heading"><p className="eyebrow">{t("account.eyebrow")}</p><ScrollReveal as="h1">{t("account.title")}</ScrollReveal><p className="auth-intro">{t("account.description")}</p></div>
  {error&&<p className="error account-feedback" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message account-feedback" role="status">{notice}</p>}
  {loading?<p className="status-message" role="status">{t("account.loading")}</p>:<div className="account-settings-grid">
   <form className="form-card account-card" onSubmit={saveProfile} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy==="profile"}>
    <h2>{t("account.profileTitle")}</h2>
    <p className="account-card__description">{t("account.profileDescription")}</p>
    <label>{t("authentication.name")}<input autoComplete="name" required minLength={2} maxLength={100} value={details.name} onChange={event=>setDetails(current=>({...current,name:event.target.value}))}/></label>
    <label>{t("authentication.email")}<input autoComplete="email" type="email" dir="ltr" required maxLength={254} value={details.email} onChange={event=>setDetails(current=>({...current,email:event.target.value}))}/></label>
    {emailChanged&&<label>{t("account.currentPassword")}<input autoComplete="current-password" type="password" required maxLength={200} value={profilePassword} onChange={event=>setProfilePassword(event.target.value)}/></label>}
    <label>{t("account.phone")}<input autoComplete="tel" type="tel" maxLength={40} dir="auto" value={details.phone} onChange={event=>setDetails(current=>({...current,phone:event.target.value}))}/></label>
    <button className="button button--primary button--full" disabled={busy!==""}>{busy==="profile"?t("common.saving"):t("account.saveProfile")}</button>
   </form>
   <form className="form-card account-card" onSubmit={changePassword} onInvalid={event=>setLocalizedValidity(event,t)} onInput={clearLocalizedValidity} aria-busy={busy==="password"}>
    <h2>{t("account.passwordTitle")}</h2>
    <p className="account-card__description">{t("account.passwordDescription")}</p>
    <label>{t("account.currentPassword")}<input autoComplete="current-password" type="password" required maxLength={200} value={passwords.currentPassword} onChange={event=>setPasswords(current=>({...current,currentPassword:event.target.value}))}/></label>
    <label>{t("account.newPassword")}<input autoComplete="new-password" type="password" required minLength={8} maxLength={200} value={passwords.newPassword} onChange={event=>setPasswords(current=>({...current,newPassword:event.target.value}))}/></label>
    <label>{t("account.confirmPassword")}<input autoComplete="new-password" type="password" required minLength={8} maxLength={200} value={passwords.confirmPassword} onChange={event=>setPasswords(current=>({...current,confirmPassword:event.target.value}))}/></label>
    <button className="button button--primary button--full" disabled={busy!==""}>{busy==="password"?t("common.saving"):t("account.savePassword")}</button>
   </form>
  </div>}
 </section>
}
function Orders({cart,setCart,featureSettings}){
  const{t,i18n}=useTranslation();
  const location=useLocation();
  const nav=useNavigate();
  const confirmation=location.state?.orderNumber;
  const paymentOrderId=new URLSearchParams(location.search).get("paymentOrderId");
  const [orders,setOrders]=useState([]),[error,setError]=useState(null);
  const [reviews,setReviews]=useState([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(null);
  const inFlight=useRef(false);
  const reorderFeature=featureSettings.find(feature=>feature.key==="reorder"&&feature.enabled);
  const trackingFeature=featureSettings.find(feature=>feature.key==="order_tracking"&&feature.enabled);
  const reviewFeature=featureSettings.find(feature=>feature.key==="customer_reviews"&&feature.enabled);
  useEffect(()=>{
    let active=true,timer;
    let attempts=0;
    const load=async()=>{
      try{
        const data=await api("/orders/mine");
        if(!active)return;
        setOrders(data.orders);
        const payment=data.orders.find(order=>order.id===paymentOrderId)?.payment;
        if(paymentOrderId&&payment?.status==="PENDING"&&attempts<15){
          attempts++;
          timer=window.setTimeout(load,2000);
        }
      }catch(e){if(active)setError(e.message)}
      finally{if(active)setLoading(false)}
    };
    load();
    return()=>{active=false;window.clearTimeout(timer)};
  },[paymentOrderId]);
  useEffect(()=>{
    let active=true;
    const refreshOrders=()=>{
      api("/orders/mine").then(data=>{if(active)setOrders(data.orders)}).catch(e=>{if(active)setError(e.message)});
    };
    window.addEventListener("order:update",refreshOrders);
    return()=>{active=false;window.removeEventListener("order:update",refreshOrders)};
  },[]);
  useEffect(()=>{
    let active=true;
    if(reviewFeature)api("/reviews/mine").then(data=>{if(active)setReviews(data.items)}).catch(e=>{if(active)setError(e.message)});
    return()=>{active=false};
  },[reviewFeature]);
  async function cancel(order){
    if(inFlight.current||!window.confirm(t("orders.cancelConfirm",{orderNumber:order.orderNumber})))return;
    inFlight.current=true;
    setBusy(order.id);
    setError("");
    try{
      const {order:updated}=await api(`/orders/${order.id}/status`,{method:"PATCH",body:JSON.stringify({status:"CANCELLED"})});
      setOrders(items=>items.map(item=>item.id===updated.id?{...item,...updated}:item));
    }catch(e){
      setError(e.message);
      try{setOrders((await api("/orders/mine")).orders)}catch(refreshError){setError({key:"orders.refreshFailure",options:{error:localizeApiError(e,t),refreshError:localizeApiError(refreshError,t)}})}
    }finally{inFlight.current=false;setBusy(null)}
  }
  async function reorder(order){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(order.id);setError(null);
    try{
      const{items}=await api(`/orders/${order.id}/reorder`,{method:"POST"});
      const products=await Promise.all(items.map(item=>api(`/products/${item.productId}`).then(data=>({item,product:data.product}))));
      let next=[...cart];
      for(const{item,product}of products){
        const selectedAddons=product.addons.filter(addon=>item.addonIds.includes(addon.id));
        const selectedExtras=(product.extras||[]).filter(extra=>(item.extraIds||[]).includes(extra.id));
        const allOptions=product.optionGroups.flatMap(group=>group.options.map(option=>({...option,groupId:group.id,kind:group.kind,groupNameEn:group.nameEn,groupNameAr:group.nameAr})));
        const selectedOptions=allOptions.filter(option=>item.optionIds.includes(option.id));
        if(selectedAddons.length!==item.addonIds.length||selectedExtras.length!==(item.extraIds||[]).length||selectedOptions.length!==item.optionIds.length){setError({key:"features.reorderOptionsUnavailable"});return}
        const currentQuantity=next.filter(entry=>entry.id===product.id).reduce((sum,entry)=>sum+entry.quantity,0);
        if(currentQuantity+item.quantity>productOrderLimit(product)){setError({key:"features.reorderStockUnavailable",options:{name:product.name}});return}
        next=mergeCartItem(next,product,selectedAddons,selectedOptions,item.customizationNotes||"",item.quantity,selectedExtras);
      }
      setCart(next);nav("/cart");
    }catch(e){setError(e.message)}
    finally{inFlight.current=false;setBusy(null)}
  }
  function reviewSubmitted(review){setReviews(current=>current.some(item=>item.id===review.id)?current.map(item=>item.id===review.id?review:item):[...current,review])}
  function reviewDeleted(id){setReviews(current=>current.filter(review=>review.id!==id))}
  return <section className="section page-section">
    <div className="page-heading"><p className="eyebrow">{t("orders.eyebrow")}</p><ScrollReveal as="h1">{t("orders.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("orders.description")}</ScrollReveal></div>
    {confirmation&&<p className="success-message" role="status"><Check size={18}/>{t("orders.placed",{orderNumber:confirmation})}</p>}
    {error&&<p className="error" role="alert">{error.key?t(error.key,error.options):localizeApiError(error,t)}</p>}
    {loading?<p className="status-message" role="status">{t("orders.loading")}</p>:!orders.length&&!error?<div className="empty-state"><ShoppingBag size={24}/><h2>{t("orders.emptyTitle")}</h2><p>{t("orders.emptyDescription")}</p><Link className="text-link" to="/menu">{t("orders.browseMenu")} <ArrowRight className="directional-icon" size={16}/></Link></div>:null}
    <div className="order-list">{orders.map(order=><article className="order-card" key={order.id}>
      <div className="order-card__header"><div><p className="eyebrow">{t("orders.orderLabel")}</p><h2 dir="ltr">{order.orderNumber}</h2></div><StatusBadge status={order.status}/></div>
      <p className="order-card__items" dir="auto">{order.items.map(item=>t("orders.quantityName",{quantity:formatNumber(item.quantity),name:item.product.name})).join(", ")}</p>
      {order.status==="CONFIRMED"&&<p className="summary-note">{t("orders.cancellationClosed")}</p>}
      {order.paymentMethod==="CARD"&&order.payment&&<p className="summary-note" role={order.payment.status==="PENDING"?"status":undefined}>{t("orders.paymentStatus")}: {t(`orders.paymentStatuses.${order.payment.status}`)}</p>}
      {trackingFeature&&<OrderTimeline order={order} feature={trackingFeature} locale={i18n.resolvedLanguage}/>}
      <div className="order-card__meta"><strong dir="auto">{money(order.total)}</strong><details><summary>{t("orders.details")}</summary>
        <p>{t("orders.deliveryArea")}: {order.deliveryZone?.name||order.address?.city||t("orders.notAvailable")}</p>
        <p>{t("orders.delivery")}: {order.address?`${order.address.street}, ${order.address.city}`:t("orders.notAvailable")}</p>
        <p>{t("orders.deliveryFee")}: {money(order.deliveryFee)}</p>
        {Number(order.discountAmount)>0&&<p>{t("orders.discount")}{order.couponCode&&<span dir="ltr"> ({order.couponCode})</span>}: −{money(order.discountAmount)}</p>}
        <p>{t("orders.payment")}: {order.paymentMethod==="CARD"?t("orders.cardDemo"):t("orders.cash")}</p>
        {order.paymentMethod==="CARD"&&order.payment&&<p>{t("orders.paymentStatus")}: {t(`orders.paymentStatuses.${order.payment.status}`)}</p>}
        <ul>{order.items.map(item=><li key={item.id} dir="auto">{t("orders.lineItem",{quantity:formatNumber(item.quantity),name:item.product.name,price:money(item.lineTotal)})}
          {!!item.addons?.length&&<><span className="order-item-addons-title">{t("orders.addOns")}</span><ul className="order-item-addons">{item.addons.map(addon=><li key={addon.id} dir="auto">{addon.name} · {money(addon.price)}</li>)}</ul></>}
          {!!item.extraSnapshots?.length&&<><span className="order-item-addons-title">{t("extras.title")}</span><ul className="order-item-addons">{item.extraSnapshots.map(extra=><li key={extra.id} dir="auto">{i18n.resolvedLanguage==="ar"?extra.nameAr:extra.nameEn} · {money(extra.price)}</li>)}</ul></>}
          {!!item.optionSnapshots?.length&&<><span className="order-item-addons-title">{t("features.selectedOptions")}</span><ul className="order-item-addons">{item.optionSnapshots.map(option=><li key={option.id} dir="auto">{i18n.resolvedLanguage==="ar"?option.optionNameAr:option.optionNameEn} · {money(option.price)}</li>)}</ul></>}
          {item.customizationNotes&&<p className="cart-item__customization" dir="auto">{t("features.specialInstructions")}: {item.customizationNotes}</p>}
        </li>)}</ul>
      </details></div>
      {reorderFeature&&reorderFeature.config.showInOrderHistory&&reorderFeature.config.eligibleStatuses.includes(order.status)&&<button type="button" className="button button--outline button--compact" disabled={Boolean(busy)} onClick={()=>reorder(order)}>{busy===order.id?t("features.reordering"):t("features.reorder")}</button>}
      {reviewFeature&&reviewFeature.config.eligibleStatuses.includes(order.status)&&<div className="order-review-list">{[...new Map(order.items.map(item=>[item.productId,item])).values()].map(item=>{
        const review=reviews.find(entry=>entry.orderId===order.id&&entry.productId===item.productId);
        return <OrderReviewForm key={`${order.id}-${item.productId}`} orderId={order.id} product={item.product} feature={reviewFeature} review={review} onSubmitted={reviewSubmitted} onDeleted={reviewDeleted}/>;
      })}</div>}
      {order.status==="PENDING"&&<button type="button" className="button button--outline button--compact order-cancel" aria-busy={busy===order.id} disabled={Boolean(busy)} onClick={()=>cancel(order)}>{busy===order.id?t("orders.cancelling"):t("orders.cancelOrder")}</button>}
    </article>)}</div>
  </section>
}
function OrderReviewForm({orderId,product,feature,review,onSubmitted,onDeleted}){
 const{t}=useTranslation();
 const[rating,setRating]=useState(review?.rating||5),[comment,setComment]=useState(review?.comment||""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState("");
 const config=feature.config;
 async function submit(event){
  event.preventDefault();setBusy(true);setError("");
  try{
   const{review:saved}=await api(review?`/reviews/${review.id}`:"/reviews",{method:review?"PUT":"POST",body:JSON.stringify({
    ...(review?{}:{orderId,productId:product.id}),
    ...(config.allowRatings?{rating}:{}),
    ...(config.allowComments?{comment}:{}),
   })});
   onSubmitted(saved);setDone(review?(config.requireApproval?"reviewSavedPending":"reviewSaved"):(config.requireApproval?"reviewSubmittedPending":"reviewSubmitted"));
  }catch(e){setError(localizeApiError(e,t))}
  finally{setBusy(false)}
 }
 async function removeReview(){
  if(busy||!window.confirm(t("features.deleteReviewConfirm")))return;
  setBusy(true);setError("");
  try{await api(`/reviews/${review.id}`,{method:"DELETE"});onDeleted(review.id)}
  catch(e){setError(localizeApiError(e,t))}
  finally{setBusy(false)}
 }
 if(done)return <p className="success-message" role="status">{t(`features.${done}`)}</p>;
 if(review&&!config.allowEdit)return <article className="order-review-form">
  <h3>{t("features.reviewProduct",{name:product.name})}</h3>
  <p>{t(`features.reviewStatus.${review.status}`)}{review.rating?` · ${t("features.stars",{count:formatNumber(review.rating)})}`:""}</p>
  {review.comment&&<p dir="auto">{review.comment}</p>}
  {config.allowDelete&&<button type="button" className="button button--quiet button--compact" disabled={busy} onClick={removeReview}>{t("features.deleteReview")}</button>}
  {error&&<p className="error" role="alert">{error}</p>}
 </article>;
 return <form className="order-review-form" onSubmit={submit}>
  <h3>{t("features.reviewProduct",{name:product.name})}</h3>
  {review&&<p>{t(`features.reviewStatus.${review.status}`)}</p>}
  {config.allowRatings&&<fieldset className="review-rating">
   <legend>{t("features.rating")}</legend>
   <div className="review-rating__stars" dir="ltr">{[1,2,3,4,5].map(value=><label className={`review-rating__option${rating>=value?" is-active":""}`} key={value}>
    <input type="radio" name={`review-${orderId}-${product.id}`} value={value} checked={rating===value} aria-label={t("features.stars",{count:formatNumber(value)})} onChange={()=>setRating(value)}/>
    <Star size={25} fill={rating>=value?"currentColor":"none"} aria-hidden="true"/>
   </label>)}</div>
   <p className="review-rating__value" aria-live="polite">{t("features.stars",{count:formatNumber(rating)})}</p>
  </fieldset>}
  {config.allowComments&&<label>{t("features.reviewComment")}<textarea minLength={config.minimumCommentLength} maxLength={config.maximumCommentLength} value={comment} onChange={event=>setComment(event.target.value)}/></label>}
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="form-actions"><button className="button button--outline button--compact" disabled={busy}>{busy?t("features.submittingReview"):t(review?"features.saveReview":"features.submitReview")}</button>{review&&config.allowDelete&&<button type="button" className="button button--quiet button--compact" disabled={busy} onClick={removeReview}>{t("features.deleteReview")}</button>}</div>
 </form>
}
function Manage({u}){
 const{t,i18n}=useTranslation();
 const[orders,setOrders]=useState([]),[error,setError]=useState(""),[loading,setLoading]=useState(true),[busy,setBusy]=useState(null);
 useEffect(()=>{
  if(!["ADMIN","STAFF"].includes(u?.role)){setLoading(false);return}
  let active=true;
  api("/orders").then(data=>{if(active)setOrders(data.orders)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[u]);
 async function change(id,status){
  setBusy(id);setError("");
  try{
   const {order}=await api(`/orders/${id}/status`,{method:"PATCH",body:JSON.stringify({status})});
   setOrders(current=>current.map(item=>item.id===id?{...item,...order}:item));
  }catch(e){setError(e.message)}
  finally{setBusy(null)}
 }
 if(!["ADMIN","STAFF"].includes(u?.role))return <section className="section page-section"><div className="page-heading"><p className="eyebrow">{t("workspace.eyebrow")}</p><ScrollReveal as="h1">{t("workspace.orderManagement")}</ScrollReveal></div><p>{t("workspace.managementRequired")} <Link to="/login">{t("workspace.signIn")}</Link></p></section>;
 return <section className="section page-section workspace-page">
  <div className="page-heading"><p className="eyebrow">{t("workspace.eyebrow")}</p><ScrollReveal as="h1">{t("workspace.orderManagement")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("workspace.intro")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {loading?<p className="status-message" role="status">{t("workspace.loadingOrders")}</p>:!orders.length&&!error?<div className="empty-state"><ClipboardList size={24}/><h2>{t("workspace.emptyTitle")}</h2><p>{t("workspace.emptyDescription")}</p></div>:null}
  <div className="order-list">{orders.map(order=><article className="order-card order-card--manage" key={order.id}>
   <div className="order-card__header"><div><p className="eyebrow" dir="auto">{order.user.name}</p><h2 dir="ltr">{order.orderNumber}</h2></div><StatusBadge status={order.status}/></div>
   <details><summary>{t("workspace.orderDetails")}</summary><p>{t("workspace.customer")}: <bdi dir="ltr">{order.user.email}</bdi></p><p>{t("workspace.deliveryArea")}: {order.deliveryZone?.name||order.address?.city||t("workspace.notAvailable")}</p><p>{t("workspace.delivery")}: {order.address?`${order.address.street}, ${order.address.city}`:t("workspace.notAvailable")}</p><p>{t("workspace.deliveryFee")}: {money(order.deliveryFee)}</p>{Number(order.discountAmount)>0&&<p>{t("workspace.discount")}{order.couponCode&&<span dir="ltr"> ({order.couponCode})</span>}: −{money(order.discountAmount)}</p>}<ul>{order.items.map(item=><li key={item.id} dir="auto">{t("orders.quantityName",{quantity:formatNumber(item.quantity),name:item.product.name})} · {money(item.lineTotal)}{!!item.addons?.length&&<><span className="order-item-addons-title">{t("orders.addOns")}</span><ul className="order-item-addons">{item.addons.map(addon=><li key={addon.id} dir="auto">{addon.name} · {money(addon.price)}</li>)}</ul></>}{!!item.extraSnapshots?.length&&<><span className="order-item-addons-title">{t("extras.title")}</span><ul className="order-item-addons">{item.extraSnapshots.map(extra=><li key={extra.id} dir="auto">{i18n.resolvedLanguage==="ar"?extra.nameAr:extra.nameEn} · {money(extra.price)}</li>)}</ul></>}</li>)}</ul><p>{t("workspace.total")}: <bdi>{money(order.total)}</bdi></p></details>
   <label className="status-select">{t("workspace.updateStatusLabel")}<select aria-label={t("workspace.updateStatus",{orderNumber:order.orderNumber})} disabled={!nextOrderStatuses[order.status]?.length||busy===order.id} value={order.status} onChange={event=>change(order.id,event.target.value)}><option value={order.status}>{localizedStatus(order.status,t)}</option>{(nextOrderStatuses[order.status]||[]).map(status=><option key={status} value={status}>{localizedStatus(status,t)}</option>)}</select></label>
  </article>)}</div>
 </section>
}
function StatusBadge({status}){
 const{t}=useTranslation();
 const normalized=status.toLowerCase().replaceAll("_","-");
 return <span className={`status-badge status-badge--${normalized}`} aria-live="polite">{localizedStatus(status,t)}</span>
}
function OrderTimeline({order,feature,locale}){
 const{t}=useTranslation();
 const history=order.statusHistory?.length?order.statusHistory:[{status:order.status,createdAt:order.updatedAt||order.createdAt,isBaseline:true}];
 const visible=history.filter(item=>feature.config.statuses.find(status=>status.code===item.status)?.visible);
 return <ol className="order-status-timeline" aria-label={t("features.orderTimeline")}>{visible.map((item,index)=>{
  const config=feature.config.statuses.find(status=>status.code===item.status);
  return <li className={index===visible.length-1?"is-current":""} key={`${item.status}-${item.createdAt}`}>
   <span className={`status-badge status-badge--${item.status.toLowerCase().replaceAll("_","-")}`}>{locale==="ar"?config?.nameAr:config?.nameEn}</span>
   {item.isBaseline&&<small>{t("features.historyBaseline")}</small>}
   <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(locale==="ar"?"ar-EG":"en-EG")}</time>
  </li>
 })}</ol>
}
function Dashboard({u}){
 const{t}=useTranslation();
 const[d,D]=useState(null),[e,E]=useState(""),[loading,L]=useState(true);
 useEffect(()=>{
  if(u?.role!=="ADMIN"){L(false);return}
  let active=true;
  api("/dashboard/summary").then(data=>{if(active)D(data.summary)}).catch(error=>{if(active)E(error.message)}).finally(()=>{if(active)L(false)});
  return()=>{active=false};
 },[u]);
 if(u?.role!=="ADMIN")return <section className="section page-section"><p>{t("workspace.adminRequired")}</p></section>;
 const metrics=d?[{label:t("dashboard.totalOrders"),value:formatNumber(d.totalOrders),icon:ClipboardList},{label:t("dashboard.customers"),value:formatNumber(d.customers),icon:Users},{label:t("dashboard.activeProducts"),value:formatNumber(d.activeProducts),icon:Package},{label:t("dashboard.revenue"),value:money(d.revenue),icon:ShoppingBag}]:[];
 return <section className="section page-section workspace-page">
  <div className="page-heading"><p className="eyebrow">{t("dashboard.eyebrow")}</p><ScrollReveal as="h1">{t("dashboard.title")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("dashboard.description")}</ScrollReveal></div>
  {e&&<p className="error" role="alert">{localizeApiError(e,t)}</p>}
  {loading?<p className="status-message" role="status">{t("dashboard.loading")}</p>:d&&<>
   <div className="metrics-grid">{metrics.map(({label,value,icon:Icon},index)=><ScrollReveal as="article" className="metric-card" delay={index%3*70} key={label}><div className="metric-card__top"><span>{label}</span><Icon size={19}/></div><strong>{value}</strong></ScrollReveal>)}</div>
   <div className="dashboard-panels">
    <section className="dashboard-panel"><div className="dashboard-panel__heading"><div><p className="eyebrow">{t("dashboard.orderFlow")}</p><h2>{t("dashboard.ordersByStatus")}</h2></div></div>
     {!d.ordersByStatus.length?<p className="empty-inline">{t("dashboard.noOrders")}</p>:<ul className="status-breakdown">{d.ordersByStatus.map(({status,count})=><li key={status}><span>{localizedStatus(status,t)}</span><span className="status-breakdown__value">{formatNumber(count)}</span><span className="status-breakdown__track"><span style={{width:`${d.totalOrders?Math.max(4,count/d.totalOrders*100):0}%`}}/></span></li>)}</ul>}
    </section>
    <section className="dashboard-panel dashboard-panel--wide"><div className="dashboard-panel__heading"><div><p className="eyebrow">{t("dashboard.latestActivity")}</p><h2>{t("dashboard.recentOrders")}</h2></div><Link className="text-link" to="/manage">{t("dashboard.manageOrders")} <ArrowRight className="directional-icon" size={16}/></Link></div>
     {!d.recentOrders.length?<p className="empty-inline">{t("dashboard.recentEmpty")}</p>:<div className="table-scroll"><table className="dashboard-table"><thead><tr><th>{t("dashboard.order")}</th><th>{t("dashboard.customer")}</th><th>{t("dashboard.status")}</th><th>{t("dashboard.total")}</th></tr></thead><tbody>{d.recentOrders.map(order=><tr key={order.id}><td dir="ltr">{order.orderNumber}</td><td dir="auto">{order.user.name}</td><td><StatusBadge status={order.status}/></td><td dir="auto">{money(order.total)}</td></tr>)}</tbody></table></div>}
    </section>
   </div>
  </>}
 </section>
}
function NotFound(){
 const{t}=useTranslation();
 return <section className="section page-section"><div className="page-heading"><p className="eyebrow">{t("common.notFoundEyebrow")}</p><ScrollReveal as="h1">{t("common.notFoundTitle")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("common.notFoundDescription")}</ScrollReveal></div><Link className="button button--primary" to="/">{t("navigation.home")} <ArrowRight className="directional-icon" size={16}/></Link></section>
}
