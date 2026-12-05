import { addDays } from "date-fns";
import {exerciseTask} from "@/lib/family-exercises";
import {readJsonLimited} from "@/lib/family-body";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveOpenAIConfig, getAppConfig } from "@/lib/config";
import { questionInput, attemptInput, gradeOutput, exerciseOutput, reviewOutput, imageSchema } from "@/lib/family-validation";
import { familyAI, parseAIJson } from "@/lib/family-ai";
import { calculateGrade } from "@/lib/grade-calculator";
import { z } from "zod";
import {curriculum,currentPeriod,progressInput,readProgress,futureRulesInput,readOverrides} from "@/lib/family-curriculum";
import {normalizeImage} from "@/lib/family-images";
import type {Dialogue} from "@/lib/family-ai";

export const dynamic = "force-dynamic";
const json = (data:unknown,status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function currentUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return null;
  return prisma.user.findFirst({where:{email:session.user.email,isActive:true}});
}
const identity = {id:true,name:true,email:true,educationStage:true,enrollmentYear:true,learningProfile:true,curriculumOverrides:true,role:true} as const;

export async function GET(req:Request) {
  const user = await currentUser();
  if (!user) return json({message:"请先登录"},401);
  const query = new URL(req.url).searchParams;
  const id = query.get("id");
  if (id) {
    const item = await prisma.errorItem.findFirst({where:{id,...(user.role === "admin" ? {} : {userId:user.id})},include:{subject:true,tags:true}});
    if (!item) return json({message:"题目不存在或无权访问"},404);
    const exercises = await prisma.familyExercise.findMany({where:{errorItemId:id,...(user.role === "admin" ? {} : {status:"published"})},orderBy:{createdAt:"desc"}});
    const attempts = await prisma.familyAttempt.findMany({where:{errorItemId:id},orderBy:{createdAt:"desc"},take:50});
    // Reference answers remain hidden until a matching exercise has been attempted.
    const visibleExercises = exercises.map(e => user.role === "admin" || attempts.some(a => a.exerciseId === e.id)
      ? e : {...e,answerText:"",analysis:""});
    return json({item,exercises:visibleExercises,attempts});
  }
  const profiles = await prisma.user.findMany({where:user.role === "admin" ? {isActive:true,role:"user"} : {id:user.id,isActive:true},select:identity,orderBy:{enrollmentYear:"desc"}});
  const childId = query.get("userId") || profiles[0]?.id;
  if (childId && !profiles.some(p => p.id === childId)) return json({message:"无权访问该账号"},403);
  const cursor = query.get("cursor");
  if (cursor && !(await prisma.errorItem.findFirst({where:{id:cursor,userId:childId}}))) return json({message:"分页位置无效"},400);
  const filterSubject = query.get("subject")?.trim();
  const filterUnit = query.get("unit")?.trim();
  const filterStageRaw = query.get("stage")?.trim();
  const filterQ = query.get("q")?.trim();
  const whereClause: Record<string, unknown> = { userId: childId };
  if (filterSubject && filterSubject !== "全部") {
    whereClause.subject = { name: filterSubject };
  }
  if (filterUnit && filterUnit !== "全部") {
    whereClause.unit = filterUnit;
  }
  if (filterStageRaw && ["0", "1", "2", "3"].includes(filterStageRaw)) {
    whereClause.weekendStage = Number(filterStageRaw);
  }
  if (filterQ) {
    whereClause.OR = [
      { questionText: { contains: filterQ } },
      { topicTag: { contains: filterQ } },
      { unit: { contains: filterQ } },
    ];
  }
  const itemsRaw = childId ? await prisma.errorItem.findMany({where:whereClause,select:{id:true,questionText:true,createdAt:true,subject:{select:{name:true}},textbook:true,unit:true,topicTag:true,weekendStage:true,nextWeekendAt:true,source:true,teacherAnswer:true,_count:{select:{familyAttempts:true}}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:150,...(cursor ? {cursor:{id:cursor},skip:1} : {})}) : [];
  const itemIds = itemsRaw.map((i) => i.id);
  const diagramRows = itemIds.length ? await prisma.errorItem.findMany({where:{id:{in:itemIds},OR:[{cleanImageUrl:{not:null}},{originalImageUrl:{not:""}}]},select:{id:true}}) : [];
  const diagramSet = new Set(diagramRows.map((d) => d.id));
  const items = itemsRaw.map((i) => ({ ...i, hasDiagram: diagramSet.has(i.id) }));

  const stageCounts = childId ? await prisma.errorItem.groupBy({by:["weekendStage"],where:{userId:childId},_count:true}) : [];
  const stageMap = Object.fromEntries(stageCounts.map((s) => [s.weekendStage, s._count]));
  const stats = {
    total: stageCounts.reduce((acc, s) => acc + s._count, 0),
    newCount: stageMap[0] || 0,
    reviewingCount: stageMap[1] || 0,
    checkCount: stageMap[2] || 0,
    masteredCount: stageMap[3] || 0,
  };
  const unitRows = childId ? await prisma.errorItem.findMany({where:{userId:childId,unit:{not:null}},distinct:["unit"],select:{unit:true}}) : [];
  const units = unitRows.map((u) => u.unit!).filter(Boolean).sort((a, b) => a.localeCompare(b, "zh-CN"));
  const subjRows = childId ? await prisma.errorItem.groupBy({by:["subjectId"],where:{userId:childId},_count:true}) : [];
  const userSubjects = childId ? await prisma.subject.findMany({where:{userId:childId},select:{id:true,name:true}}) : [];
  const subjNameById = Object.fromEntries(userSubjects.map((s) => [s.id, s.name]));
  const subjectCounts: Record<string, number> = {};
  for (const r of subjRows) {
    const nm = (r.subjectId && subjNameById[r.subjectId]) || "其他";
    subjectCounts[nm] = (subjectCounts[nm] || 0) + r._count;
  }
  const attempts = childId ? await prisma.familyAttempt.findMany({where:{errorItem:{userId:childId}},select:{id:true,errorItemId:true,createdAt:true,usedHint:true,verdict:true,confirmedVerdict:true},orderBy:{createdAt:"desc"},take:300}) : [];
  const active = getActiveOpenAIConfig();
  const local=getAppConfig().localText;
  return json({user:{id:user.id,name:user.name,role:user.role,email:user.email},profiles:profiles.map(p=>({...p,gradeLabel:currentPeriod(p)})),localAvailable:!!local?.enabled,preferLocal:!!local?.enabled&&!!local?.preferLocal,items,attempts,stats,units,subjectCounts,modelReady:!!(active?.apiKey && active?.model),selectedUserId:childId,hasMore:itemsRaw.length===150});
}

export async function POST(req:Request) {
  const user = await currentUser();
  if (!user) return json({message:"请先登录"},401);
  let operation = "unknown";
  try {
    const body = await readJsonLimited(req);
    operation = typeof body.action === "string" ? body.action.slice(0,30) : "invalid";
    const action = z.enum(["create","update","analyze","explain","generate","submit","publish","confirm","delete","progress","review","review-update","clean-image","clear-chat","future-rules","set-stage"]).parse(body.action);
    if(action === "future-rules"){
      if(user.role!=="admin")return json({message:"请家长设置分年级规则"},403);
      const userId=z.string().min(1).max(80).parse(body.userId),data=futureRulesInput.parse(body);
      const child=await prisma.user.findFirst({where:{id:userId,isActive:true,role:"user"}});
      if(!child)return json({message:"请选择孩子"},404);
      await prisma.user.update({where:{id:userId},data:{curriculumOverrides:JSON.stringify({...readOverrides(child),[`${data.subject}:${data.grade}`]:data})}});return json({ok:true});
    }
    if(action === "progress"){
      if(user.role!=="admin")return json({message:"请家长确认课程进度"},403);
      const userId=z.string().min(1).max(80).parse(body.userId);
      const child=await prisma.user.findFirst({where:{id:userId,isActive:true,role:"user"}});
      if(!child)return json({message:"请选择孩子"},404);
      const data=progressInput.parse(body),period=currentPeriod(child);
      await prisma.user.update({where:{id:userId},data:{learningProfile:JSON.stringify({...readProgress(child),[`${data.subject}:${period}`]:{...data,period}})}});
      return json({ok:true,period});
    }
    if (action === "create") {
      const data = questionInput.parse(body);
      if (user.role !== "admin" && data.userId !== user.id) return json({message:"无权操作"},403);
      const child = await prisma.user.findFirst({where:{id:data.userId,isActive:true}});
      if (!child || child.role !== "user") return json({message:"请选择孩子账号"},400);
      if (data.requestId) {
        const existing = await prisma.errorItem.findUnique({where:{id:data.requestId}});
        if (existing) return existing.userId === child.id ? json({id:existing.id}) : json({message:"提交编号冲突"},409);
      }
      const main=await normalizeImage(data.originalImageUrl);
      const source=data.sourceImageUrl===data.originalImageUrl ? main : await normalizeImage(data.sourceImageUrl);
      const supplemental=await Promise.all(data.contextImages.map(i=>normalizeImage(i)));
      const subject = await prisma.subject.upsert({where:{name_userId:{name:data.subject,userId:child.id}},update:{},create:{name:data.subject,userId:child.id}});
      const item = await prisma.errorItem.create({data:{id:data.requestId,userId:child.id,subjectId:subject.id,questionText:data.questionText,originalImageUrl:main || "",sourceImageUrl:source,contextText:data.contextText,contextImages:JSON.stringify(supplemental),teacherAnswer:data.teacherAnswer,wrongAnswerText:data.wrongAnswerText,textbook:data.textbook,source:data.source,gradeSemester:child.educationStage && child.enrollmentYear ? calculateGrade(child.educationStage,child.enrollmentYear,new Date(),"zh") : undefined}});
      return json({id:item.id},201);
    }
    const id = z.string().min(1).max(80).parse(body.id);
    const item = await prisma.errorItem.findFirst({where:{id,...(user.role === "admin" ? {} : {userId:user.id})},include:{subject:true,tags:true}});
    if (!item) return json({message:"题目不存在或无权访问"},404);
    if(action === "clear-chat"){
      await prisma.errorItem.update({where:{id},data:{explanationHistory:null}});return json({ok:true});
    }
    if(action === "clean-image"){
      const clean=await normalizeImage(imageSchema.parse(body.image));
      await prisma.errorItem.update({where:{id},data:{cleanImageUrl:clean}});return json({ok:true});
    }
    const previousReviews=()=>[...JSON.parse(item.reviewHistory||"[]"),...(item.reviewCard?[JSON.parse(item.reviewCard)]:[])].slice(-10);
    if(action === "review-update"){
      if(user.role!=="admin")return json({message:"请家长修订复习卡"},403);
      const card=reviewOutput.parse(body.card);
      await prisma.errorItem.update({where:{id},data:{reviewCard:JSON.stringify({...card,source:"家长修订",model:item.reviewCard?JSON.parse(item.reviewCard).model:undefined,updatedAt:new Date().toISOString()}),reviewHistory:JSON.stringify(previousReviews())}});return json({ok:true});
    }
    if (action === "delete") {
      if (user.role !== "admin") return json({message:"请由家长删除"},403);
      await prisma.errorItem.delete({where:{id}});
      return json({ok:true});
    }
    if (action === "set-stage") {
      if (user.role !== "admin") return json({message:"请由家长调整掌握状态"},403);
      const stage = z.number().int().min(0).max(3).parse(body.weekendStage);
      const now = new Date();
      const nextWeekendAt = stage === 3 ? null : stage === 2 ? addDays(now, 21) : stage === 1 ? addDays(now, 7) : now;
      const masteryLevel = stage >= 3 ? 2 : stage > 0 ? 1 : 0;
      await prisma.errorItem.update({where:{id},data:{weekendStage:stage,masteryLevel,nextWeekendAt}});
      return json({ok:true,weekendStage:stage});
    }
    if (action === "update") {
      const data = z.object({questionText:z.string().max(30000),contextText:z.string().max(60000),teacherAnswer:z.string().max(20000),wrongAnswerText:z.string().max(20000),textbook:z.string().max(300)}).parse(body);
      await prisma.errorItem.update({where:{id},data});
      return json({ok:true});
    }
    if (action === "confirm") {
      if (user.role !== "admin") return json({message:"请由家长确认"},403);
      const data = z.object({attemptId:z.string().max(80),verdict:z.enum(["correct","partial","incorrect","pending"])}).parse(body);
      const result = await prisma.familyAttempt.updateMany({where:{id:data.attemptId,errorItemId:id},data:{confirmedVerdict:data.verdict}});
      return json({ok:result.count === 1});
    }
    if (action === "publish") {
      if (user.role !== "admin") return json({message:"请由家长审核新题后发布"},403);
      const exerciseId = z.string().min(1).max(80).parse(body.exerciseId);
      await prisma.familyExercise.updateMany({where:{id:exerciseId,errorItemId:id},data:{status:"published"}});
      return json({ok:true});
    }
    const owner=await prisma.user.findFirst({where:{id:item.userId,isActive:true}});
    if(!owner)return json({message:"孩子账号已停用"},404);
    const course=curriculum(owner,item.subject?.name||"其他");
    const aiOptions={instruction:course.instruction};
    const context = {currentGrade:course.period,grade:item.gradeSemester,subject:item.subject?.name,textbook:item.textbook,question:item.questionText,context:item.contextText,studentOriginalAnswer:item.wrongAnswerText,teacherReference:item.teacherAnswer,aiReference:item.answerText};
    const images = [item.originalImageUrl,...JSON.parse(item.contextImages || "[]")].filter(Boolean) as string[];
    if (action === "analyze") {
      const result = await familyAI(user.id,'只转录题干和图表信息，不解题。返回严格 JSON：{"questionText":"完整题干；无法辨认处标[待核对]","wrongAnswerText":"可见的学生原始作答；不能确定则留空"}。英语阅读原文可写入题干，保留题号和选项。图片有多题时只处理框选题；不确定时请用户补充。',{grade:item.gradeSemester,subject:item.subject?.name,textbook:item.textbook},images,req.signal,true,aiOptions);
      const data = z.object({questionText:z.string().min(1).max(30000),wrongAnswerText:z.string().max(20000)}).parse(parseAIJson(result.content));
      await prisma.errorItem.update({where:{id},data});
      return json({message:"已转录，请对照原图核对题干、选项、单位和原作答。"});
    }
    if (!item.questionText?.trim()) return json({message:"请先识别或填写题干，并核对完整材料。"},400);
    if (action === "explain") {
      const data = z.object({mode:z.enum(["hint","explain","example"]),question:z.string().max(2000).default(""),channel:z.enum(["online","local"]).default("online")}).parse(body);
      const task = data.mode === "hint" ? "只给一个最小提示或一个诊断问题，不直接给完整答案。" : data.mode === "example" ? "用简单例子解释相关概念，再说明怎样回到原题。" : "先说明题目要解决什么，再分步解释；有老师答案时对照，若不一致明确标出。最后给一个检查理解的小问题。";
      const history:Dialogue[]=JSON.parse(item.explanationHistory||"[]");
      const result = await familyAI(user.id,task,{...context,studentQuestion:data.question},images,req.signal,false,{...aiOptions,channel:data.channel,history});
      const turns=[...history,{role:"user",content:data.question||task},{role:"assistant",content:result.content}].slice(-8);
      await prisma.errorItem.update({where:{id},data:{explanationHistory:JSON.stringify(turns)}});
      return json({...result,history:turns});
    }
    if(action === "review"){
      if(user.role!=="admin")return json({message:"请由家长生成或替换复习卡"},403);
      const result=await familyAI(user.id,'制作返校复习卡。只依据可见原作答与明确证据提炼错因；无法确认时必须写“原始错因待确认”，禁止猜测粗心。返回JSON：{"wrongReason":"可确认的原始错因或待确认","tips":["一句避坑提醒","一句避坑提醒","一句避坑提醒"],"steps":"正确标准步骤，含单位和检查；若与老师答案不一致明确标出"}。',context,images,req.signal,true,aiOptions);
      const card=reviewOutput.parse(parseAIJson(result.content));
      await prisma.errorItem.update({where:{id},data:{reviewCard:JSON.stringify({...card,source:"AI建议，需核对",model:result.model,updatedAt:new Date().toISOString()}),reviewHistory:JSON.stringify(previousReviews())}});
      return json({card});
    }
    if (action === "generate") {
      if (user.role !== "admin") return json({message:"请家长生成并审核新题"},403);
      const target = z.string().min(2).max(1000).parse(body.target);
      const mode=z.enum(["shared_original","independent"]).parse(body.imageMode || (images.length && ["物理","数学"].includes(item.subject?.name||"") ? "shared_original" : "independent"));
      if(mode==="shared_original" && !images.length)return json({message:"共用原图需要先提供图片"},400);
      const result = await familyAI(user.id,exerciseTask(mode),{...context,target},images,req.signal,true,aiOptions);
      const data = exerciseOutput.parse(parseAIJson(result.content));
      const exercise = await prisma.familyExercise.create({data:{...data,errorItemId:id,model:result.model,imageMode:mode,imageSnapshot:JSON.stringify(mode==="shared_original" ? images : [])}});
      return json({id:exercise.id,message:"新题已存草稿，请审核题目和答案后发布。"});
    }
    if (action === "submit") {
      const data = attemptInput.parse(body);
      const existing = await prisma.familyAttempt.findUnique({where:{id:data.requestId}});
      if (existing) return existing.errorItemId === id && existing.userId === item.userId ? json({attempt:existing}) : json({message:"提交编号冲突"},409);
      const exercise = data.exerciseId ? await prisma.familyExercise.findFirst({where:{id:data.exerciseId,errorItemId:id,status:"published"}}) : null;
      if (data.exerciseId && !exercise) return json({message:"练习不存在或尚未发布"},400);
      const assessmentImages=exercise ? (exercise.imageMode==="shared_original" ? JSON.parse(exercise.imageSnapshot) as string[] : []) : images;
      const answerImage=await normalizeImage(data.answerImageUrl);
      const attempt = await prisma.familyAttempt.create({data:{id:data.requestId,errorItemId:id,exerciseId:exercise?.id,userId:item.userId,answerText:data.answerText,answerImageUrl:answerImage,usedHint:data.usedHint,feedback:"作答已保存，等待反馈。"}});
      try {
        const result = await familyAI(user.id,'只评估 currentSubmission（本次新作答）。历史原始错答和题目图片上的旧笔迹不是本次答案，不得因它们与本次作答不同而判 pending。图片中前 sourceImageCount 张只是原题资料；若 hasCurrentAnswerImage 为 true，最后一张才是本次答题照片。若正在做变式，以 practiceQuestion 和 reference 为准，不能用原题答案判变式。区分已知参考答案和AI参考。英语允许等价表达，物理检查过程和单位；只有最终答案时不能假装已检查过程。若参考不足、材料缺失或无法可靠判断，verdict必须为pending。不要仅凭字符串包含判对。返回严格 JSON：{"verdict":"correct|partial|incorrect|pending","feedback":"给出依据、首个可确认问题和下一步；这是AI建议，家长可复核"}。',{grade:context.grade,subject:context.subject,textbook:context.textbook,context:context.context,practiceQuestion:exercise?.questionText || item.questionText,reference:exercise?.answerText || item.teacherAnswer || item.answerText,referenceSource:exercise ? "AI生成、家长已发布的变式参考" : item.teacherAnswer ? "家长提供的老师参考答案" : "AI参考答案",currentSubmission:{answerText:data.answerText,hasCurrentAnswerImage:!!data.answerImageUrl},sourceImageCount:assessmentImages.length,usedHint:data.usedHint},[...assessmentImages,...(answerImage ? [answerImage] : [])],req.signal,true,aiOptions);
        const grade = gradeOutput.parse(parseAIJson(result.content));
        const updated = await prisma.familyAttempt.update({where:{id:attempt.id},data:{...grade,model:result.model}});
        return json({attempt:updated});
      } catch {
        const updated = await prisma.familyAttempt.update({where:{id:attempt.id},data:{verdict:"pending",feedback:"作答已保存。AI 暂未完成可靠判断，请稍后由家长核对；不会记为答错。"}});
        return json({attempt:updated});
      }
    }
    return json({message:"操作无效"},400);
  } catch (error) {
    if(error instanceof Error && error.message==="请求过大")return json({message:"上传内容超过24MB，请减少图片"},413);
    if(error instanceof Error && /^图片/.test(error.message))return json({message:error.message},400);
    if (error instanceof z.ZodError) return json({message:error.issues.map(i => i.message).join("；")},400);
    // Safe operational categories only: never log bodies, prompts, credentials or provider messages.
    const category = error instanceof Error ? error.name : "UnknownError";
    const upstreamStatus = typeof (error as {status?:unknown})?.status === "number" ? (error as {status:number}).status : undefined;
    console.warn("[family-operation]", {operation,category,upstreamStatus});
    // Never echo provider error bodies, prompts, or credentials into logs/responses.
    const known = error instanceof Error && /请先由家长配置|已有一个 AI 请求|模型没有返回|模型输出被截断/.test(error.message);
    return json({message:known ? (error as Error).message : "处理未完成。已有记录会保留，请检查模型配置或稍后重试。",code:category},503);
  }
}
