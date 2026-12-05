require("dotenv").config();
const http=require("http"),{Server}=require("socket.io"),jwt=require("jsonwebtoken"),app=require("./app");
const accessSecret=process.env.JWT_ACCESS_SECRET,refreshSecret=process.env.JWT_REFRESH_SECRET;
if(!accessSecret||accessSecret.length<32||accessSecret.startsWith("replace_with_")){
 throw new Error("Set JWT_ACCESS_SECRET to a unique random value of at least 32 characters");
}
if(!refreshSecret||refreshSecret.length<32||refreshSecret.startsWith("replace_with_")||refreshSecret===accessSecret){
 throw new Error("Set JWT_REFRESH_SECRET to a different random value of at least 32 characters");
}
const server=http.createServer(app);
const io=new Server(server,{cors:{origin:(process.env.CLIENT_URL||"http://localhost:5173").split(",")}});
io.use((s,n)=>{try{s.user=jwt.verify(s.handshake.auth.token,accessSecret,{algorithms:["HS256"]});n()}catch{n(new Error("Unauthorized"))}});
io.on("connection",s=>s.join("user:"+s.user.sub));
app.set("io",io);
server.listen(process.env.PORT||5000,()=>console.log("API running on port "+(process.env.PORT||5000)));
