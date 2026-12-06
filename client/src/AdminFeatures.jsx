import{useCallback,useEffect,useState}from"react";
import{Link}from"react-router-dom";
import{useTranslation}from"react-i18next";
import{Check,Eye,EyeOff,Star}from"lucide-react";
import{api,formatNumber}from"./api";
import ScrollReveal from"./ScrollReveal";
import{localizeApiError}from"./translationUtils";
const statusCodes=["PENDING","CONFIRMED","PREPARING","READY","OUT_FOR_DELIVERY","DELIVERED","CANCELLED"];
const arrayToggle=(values,value)=>values.includes(value)?values.filter(item=>item!==value):[...values,value];

export default function AdminFeatures({user}){
 const{t}=useTranslation();
 const[features,setFeatures]=useState([]),[reviews,setReviews]=useState([]),[reviewResponses,setReviewResponses]=useState({});
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const[settings,reviewData]=await Promise.all([
    api("/features/settings"),api("/reviews/all"),
   ]);
   setFeatures(settings.features);setReviews(reviewData.items);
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
   window.dispatchEvent(new Event("forkflame:features-updated"));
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
 const commonStatuses=statusCodes.map(code=>({code,label:t(`statuses.${code}`)}));
 const customerFeatures=features.filter(feature=>feature.key!=="order_tracking");
 const featureColumns=[
  customerFeatures.filter((_,index)=>index%2===0),
  customerFeatures.filter((_,index)=>index%2===1),
 ];
 const trackingFeature=features.find(feature=>feature.key==="order_tracking");
 const renderFeatureCard=feature=><article className={`feature-setting-card feature-setting-card--${feature.key}`} key={feature.key}>
  <div className="feature-setting-card__heading"><div><h3>{t(`features.featureTitles.${feature.key}`)}</h3><p>{t(`features.featureDescriptions.${feature.key}`)}</p></div>
   <button className={`button button--compact ${feature.enabled?"button--primary":"button--outline"}`} type="button" disabled={busy} aria-pressed={feature.enabled} onClick={()=>toggleFeature(feature)}>{feature.enabled?<><Eye size={15}/>{t("features.enabled")}</>:<><EyeOff size={15}/>{t("features.disabled")}</>}</button>
  </div>
  <FeatureConfig feature={feature} updateConfig={updateConfig} onSave={()=>saveFeature(feature,{config:feature.config})} busy={busy} t={t} statuses={commonStatuses}/>
 </article>;

 return <section className="section page-section workspace-page">
  <div className="page-heading"><p className="eyebrow">{t("features.adminEyebrow")}</p><ScrollReveal as="h1">{t("features.adminTitle")}</ScrollReveal><ScrollReveal as="p" delay={70}>{t("features.adminDescription")}</ScrollReveal></div>
  {error&&<p className="error" role="alert">{localizeApiError(error,t)}</p>}
  {notice&&<p className="success-message" role="status">{t(`features.${notice}`)}</p>}
  {loading?<p className="status-message" role="status">{t("features.loading")}</p>:<>
   <section className="feature-settings-section">
    <h2>{t("features.settingsHeading")}</h2>
    <div className="feature-settings-layout">
     <div className="feature-switch-grid">{featureColumns.map((column,index)=><div className="feature-switch-column" key={index}>{column.map(renderFeatureCard)}</div>)}</div>
     {trackingFeature&&<div className="feature-switch-wide">{renderFeatureCard(trackingFeature)}</div>}
    </div>
   </section>

   <section className="feature-settings-section">
    <div className="section-heading"><div><p className="eyebrow">{t("features.reviewsEyebrow")}</p><h2>{t("features.reviewsTitle")}</h2><p className="feature-reviews-help">{t("features.reviewsHelp")}</p></div></div>
    {!reviews.length?<p className="empty-inline">{t("features.noReviews")}</p>:<div className="feature-review-list">{reviews.map(review=><article className="dashboard-panel" key={review.id}>
     <div className="dashboard-panel__heading"><div><h3 dir="auto">{review.product.name}</h3><p>{review.user.name} · {review.order.orderNumber}</p></div><span className={`availability${review.status==="PUBLISHED"?"":" availability--unavailable"}`}>{t(`features.reviewStatus.${review.status}`)}</span></div>
     {review.rating?<p className="feature-review-rating"><span className="feature-review-rating__stars" aria-hidden="true">{Array.from({length:5},(_,index)=><Star key={index} size={15} fill={index<review.rating?"currentColor":"none"}/>)}</span><span>{formatNumber(review.rating)} {t("features.stars",{count:formatNumber(review.rating)})}</span></p>:<p>{t("features.noRating")}</p>}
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
 if(feature.key==="customer_reviews")controls=<div className="feature-config-grid">{checkbox("requireApproval","features.requireApproval")}{checkbox("allowRatings","features.allowRatings")}{checkbox("allowComments","features.allowComments")}{checkbox("allowEdit","features.allowReviewEdits")}{checkbox("allowDelete","features.allowReviewDeletes")}{input("minimumCommentLength","features.minimumCommentLength")}{input("maximumCommentLength","features.maximumCommentLength")}<p className="feature-review-eligibility">{t("features.reviewEligibility")}: {t("statuses.DELIVERED")}</p></div>;
 if(feature.key==="order_tracking")controls=<div className="feature-status-config">{config.statuses.map((status,index)=><div className="feature-status-config__row" key={status.code}>
  <strong>{t(`statuses.${status.code}`)}</strong><label>{t("features.statusNameEn")}<input value={status.nameEn} onChange={event=>updateConfig(feature,"statuses",config.statuses.map((item,i)=>i===index?{...item,nameEn:event.target.value}:item))}/></label>
  <label>{t("features.statusNameAr")}<input dir="rtl" value={status.nameAr} onChange={event=>updateConfig(feature,"statuses",config.statuses.map((item,i)=>i===index?{...item,nameAr:event.target.value}:item))}/></label>
  <label className="feature-checkbox"><input type="checkbox" checked={status.visible} onChange={event=>updateConfig(feature,"statuses",config.statuses.map((item,i)=>i===index?{...item,visible:event.target.checked}:item))}/>{t("features.statusVisible")}</label>
 </div>)}</div>;
 if(!controls)return null;
 return <div className="feature-config-editor">{controls}<button className="button button--outline button--compact" type="button" disabled={busy} onClick={onSave}>{t("common.save")}</button></div>;
}
