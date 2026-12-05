import {useLayoutEffect,useRef} from "react";

let revealObserver;

function getRevealObserver(){
 if(!revealObserver){
  revealObserver=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(!entry.isIntersecting)continue;
    entry.target.classList.remove("scroll-reveal--pending");
    entry.target.classList.add("scroll-reveal--visible");
    revealObserver.unobserve(entry.target);
   }
  },{rootMargin:"0px 0px 96px 0px",threshold:0});
 }
 return revealObserver;
}

export default function ScrollReveal({as:Element="div",delay=0,children,className="",style,...props}){
 const ref=useRef(null);
 useLayoutEffect(()=>{
  const node=ref.current;
  if(!node||typeof IntersectionObserver==="undefined"||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return;
  const observer=getRevealObserver();
  observer.observe(node);
  node.classList.add("scroll-reveal--pending");
  return()=>observer.unobserve(node);
 },[]);
 const revealDelay=Math.min(Math.max(Number(delay)||0,0),140);
 return <Element {...props} ref={ref} className={`scroll-reveal${className?` ${className}`:""}`} style={{...style,"--scroll-reveal-delay":`${revealDelay}ms`}}>{children}</Element>;
}
