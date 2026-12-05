import {getServerSession} from "next-auth";
import {NextResponse} from "next/server";
import {authOptions} from "@/lib/auth";
import {prisma} from "@/lib/prisma";
import {printEntries} from "@/lib/family-print";
import {z} from "zod";
export async function POST(req:Request){
  const session=await getServerSession(authOptions);
  const user=session?.user?.email ? await prisma.user.findFirst({where:{email:session.user.email,isActive:true}}):null;
  if(!user)return NextResponse.json({message:"请先登录"},{status:401});
  try{
    const {ids,mode,imagesReviewed}=z.object({ids:z.array(z.string().min(1).max(80)).min(1).max(30),mode:z.enum(["blank","review"]),imagesReviewed:z.boolean().default(false)}).parse(await req.json());
    const unique=[...new Set(ids)];
    const items=await prisma.errorItem.findMany({where:{id:{in:unique},...(user.role==="admin"?{}:{userId:user.id})},include:{familyExercises:{where:{status:"published"}}}});
    if(items.length!==unique.length || new Set(items.map(i=>i.userId)).size!==1)return NextResponse.json({message:"只能打印同一个孩子有权访问的题目"},{status:403});
    return NextResponse.json({mode,entries:printEntries(items,mode,imagesReviewed)},{headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({message:"打印参数无效"},{status:400});}
}
