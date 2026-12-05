import {defineConfig} from "vite";import react from "@vitejs/plugin-react";
export default defineConfig({plugins:[react()],server:{host:"0.0.0.0",port:8080,allowedHosts:[process.env.RAILWAY_PUBLIC_DOMAIN].filter(Boolean),proxy:{"/api":"http://localhost:5000","/socket.io":{target:"http://localhost:5000",ws:true}}}});
