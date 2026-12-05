import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({message:"请先登录"},{status:401});
  const user = await prisma.user.findFirst({where:{email:session.user.email,isActive:true}});
  if (!user) return NextResponse.json({message:"请先登录"},{status:401});
  const where = user.role === "admin" ? {} : {userId:user.id};
  const items = await prisma.errorItem.findMany({where,include:{subject:true,tags:true,familyExercises:user.role === "admin" ? true : {where:{status:"published"}},familyAttempts:true}});
  if (user.role !== "admin") for (const item of items) for (const exercise of item.familyExercises) {
    if (!item.familyAttempts.some(a => a.exerciseId === exercise.id)) {exercise.answerText="";exercise.analysis="";}
  }
  const profiles = await prisma.user.findMany({where:user.role === "admin" ? {role:"user"} : {id:user.id},select:{id:true,name:true,email:true,enrollmentYear:true,educationStage:true,learningProfile:true,curriculumOverrides:true}});
  return new NextResponse(JSON.stringify({version:"family-1",exportedAt:new Date().toISOString(),profiles,items}),{headers:{"Content-Type":"application/json","Content-Disposition":"attachment; filename=family-notebook.json","Cache-Control":"no-store"}});
}
