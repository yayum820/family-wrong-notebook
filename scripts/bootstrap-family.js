const {PrismaClient} = require('@prisma/client');
const {hash} = require('bcryptjs');
const fs = require('fs');
async function main() {
  const marker='/app/data/.family_initialized';
  if (fs.existsSync(marker)) return;
  const accounts=[
    {email:'admin@localhost',name:'家长',role:'admin',password:process.env.BOOTSTRAP_ADMIN_PASSWORD},
    {email:'grade7@family.local',name:'初一',role:'user',enrollmentYear:2026,password:process.env.BOOTSTRAP_GRADE7_PASSWORD},
    {email:'grade8@family.local',name:'初二',role:'user',enrollmentYear:2025,password:process.env.BOOTSTRAP_GRADE8_PASSWORD},
  ];
  if(accounts.some(a=>!a.password || a.password.length<12)) throw new Error('Missing secure initial account passwords');
  const prisma=new PrismaClient();
  try {
    for(const account of accounts) {
      const {password,...data}=account;
      const user=await prisma.user.upsert({where:{email:data.email},create:{...data,educationStage:'junior_high',isActive:true,password:await hash(password,12)},update:{...data,isActive:true,password:await hash(password,12)}});
      if(data.role==='user') for(const name of ['英语','物理','数学','语文','其他'])
        await prisma.subject.upsert({where:{name_userId:{name,userId:user.id}},create:{name,userId:user.id},update:{}});
    }
    fs.writeFileSync(marker,new Date().toISOString(),{mode:0o600});
    console.log('Family accounts initialized. Credentials are not logged.');
  } finally {await prisma.$disconnect();}
}
main().catch(()=>{console.error('Family account initialization failed');process.exit(1);});
