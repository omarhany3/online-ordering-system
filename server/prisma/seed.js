require("dotenv").config();
const {PrismaClient}=require("@prisma/client"); const bcrypt=require("bcryptjs"); const db=new PrismaClient();
async function main(){
 const hash=await bcrypt.hash("Demo12345!",12);
 for(const [email,name,role] of [["admin@example.com","Demo Admin","ADMIN"],["staff@example.com","Demo Staff","STAFF"],["customer@example.com","Demo Customer","CUSTOMER"]]){
  await db.user.upsert({where:{email},update:{},create:{email,name,role,passwordHash:hash}});
 }
 const cats=[["Burgers","burgers"],["Pizza","pizza"],["Drinks","drinks"],["Desserts","desserts"]];
 for(const [name,slug] of cats){const c=await db.category.upsert({where:{slug},update:{},create:{name,slug}});
  const samples={burgers:[["Classic Beef Burger",145],["Crispy Chicken Burger",125]],pizza:[["Margherita Pizza",180],["Pepperoni Pizza",220]],drinks:[["Fresh Orange Juice",55]],desserts:[["Chocolate Cake",85]]}[slug];
  for(const [n,p] of samples){if(!await db.product.findFirst({where:{name:n}})) await db.product.create({data:{name:n,price:p,description:"Freshly prepared with quality ingredients.",categoryId:c.id}});}
 }
 console.log("Seeded demo users. Password: Demo12345!");
}
main().finally(()=>db.$disconnect());
