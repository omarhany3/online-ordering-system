const jwt=require("jsonwebtoken"), crypto=require("crypto");
const sign=(user)=>jwt.sign({sub:user.id,role:user.role,email:user.email},process.env.JWT_ACCESS_SECRET,{expiresIn:"15m",algorithm:"HS256"});
const refresh=(user)=>jwt.sign({sub:user.id,type:"refresh"},process.env.JWT_REFRESH_SECRET,{expiresIn:"7d",algorithm:"HS256"});
const hash=t=>crypto.createHash("sha256").update(t).digest("hex");
function auth(req,res,next){const header=req.headers.authorization;if(!header)return res.status(401).json({message:"Authentication required"});const match=/^Bearer ([^\s]+)$/i.exec(header);if(!match)return res.status(401).json({message:"Invalid authorization header"});try{req.user=jwt.verify(match[1],process.env.JWT_ACCESS_SECRET,{algorithms:["HS256"]});next()}catch{return res.status(401).json({message:"Invalid or expired token"})}}
const roles=(...allowed)=>(req,res,next)=>allowed.includes(req.user?.role)?next():res.status(403).json({message:"Forbidden"});
module.exports={sign,refresh,hash,auth,roles};