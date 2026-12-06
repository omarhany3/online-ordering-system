import i18n from "./i18n";

const API=import.meta.env.VITE_API_URL||"http://localhost:5000/api/v1";
export const token=()=>localStorage.getItem("accessToken");
export const user=()=>{try{return JSON.parse(localStorage.getItem("user"))}catch{return null}};

let refreshInFlight;
const publicReadCache=new Map();
const publicReadInFlight=new Map();
const PUBLIC_READ_TTL=20000,PUBLIC_READ_LIMIT=40;
let publicReadRevision=0;

function isPublicCatalogRead(path){
 const pathname=path.split("?")[0];
 return pathname==="/categories"||pathname==="/products"||/^\/products\/[0-9a-f-]{36}$/i.test(pathname);
}
function invalidatePublicReads(){
 publicReadRevision++;
 publicReadCache.clear();
}

async function request(path,options,accessToken){
 const headers={...(options.headers||{})};
 if(typeof options.body==="string"&&!Object.keys(headers).some(name=>name.toLowerCase()==="content-type"))headers["Content-Type"]="application/json";
 if(accessToken)headers.Authorization="Bearer "+accessToken;
 const response=await fetch(API+path,{...options,headers});
 const text=await response.text();
 let data={};
 if(text){
  try{data=JSON.parse(text)}
  catch{throw Error("The server returned an invalid response")}
 }
 return {response,data};
}

async function renewSession(){
 const refreshToken=localStorage.getItem("refreshToken");
 if(!refreshToken)return false;
 if(!refreshInFlight){
  refreshInFlight=request("/auth/refresh",{method:"POST",body:JSON.stringify({refreshToken})},null)
   .then(({response,data})=>{
    if(!response.ok||!data.accessToken||!data.refreshToken||!data.user)return false;
    save(data);
    return true;
   })
   .catch(()=>false)
   .finally(()=>{refreshInFlight=undefined});
 }
 return refreshInFlight;
}

async function performApi(path,options){
 let {response,data}=await request(path,options,token());
 const mayRefresh=path!=="/auth/refresh"&&path!=="/auth/login"&&path!=="/auth/register"&&path!=="/auth/logout";
 if(response.status===401&&token()&&mayRefresh){
  if(await renewSession()){
   ({response,data}=await request(path,options,token()));
  }else{
   clear();
   window.dispatchEvent(new Event("session:expired"));
   throw Error("Your session expired. Please sign in again.");
  }
 }
 if(!response.ok){
  const error=Error(data.message||"Request failed");
  if(Array.isArray(data.errors))error.validationErrors=data.errors;
  throw error;
 }
 return data;
}

export async function api(path,options={}){
 const method=(options.method||"GET").toUpperCase();
 if(method!=="GET"){
  invalidatePublicReads();
  try{return await performApi(path,options)}
  finally{invalidatePublicReads()}
 }
 if(!isPublicCatalogRead(path))return performApi(path,options);

 const cached=publicReadCache.get(path);
 if(cached&&cached.revision===publicReadRevision&&cached.expiresAt>Date.now())return cached.data;
 if(cached)publicReadCache.delete(path);
 const key=`${publicReadRevision}:${path}`;
 const pending=publicReadInFlight.get(key);
 if(pending)return pending;

 const revision=publicReadRevision;
 const requestPromise=performApi(path,options).then(data=>{
  if(revision===publicReadRevision){
   if(publicReadCache.size>=PUBLIC_READ_LIMIT)publicReadCache.delete(publicReadCache.keys().next().value);
   publicReadCache.set(path,{data,revision,expiresAt:Date.now()+PUBLIC_READ_TTL});
  }
  return data;
 }).finally(()=>publicReadInFlight.delete(key));
 publicReadInFlight.set(key,requestPromise);
 return requestPromise;
}

export function save(data){
 localStorage.setItem("accessToken",data.accessToken);
 localStorage.setItem("refreshToken",data.refreshToken);
 localStorage.setItem("user",JSON.stringify(data.user));
}
export function saveUser(value){
 localStorage.setItem("user",JSON.stringify(value));
}
export function clear(){
 localStorage.removeItem("accessToken");
 localStorage.removeItem("refreshToken");
 localStorage.removeItem("user");
}
const locale=()=>i18n.resolvedLanguage==="ar"?"ar-EG":"en-EG";
export const formatNumber=n=>new Intl.NumberFormat(locale()).format(Number(n||0));
export const money=n=>new Intl.NumberFormat(locale(),{style:"currency",currency:"EGP",minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));