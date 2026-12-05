import { z } from "zod";
import type { AppConfig } from "@/lib/config";

export function safeConfig(config: AppConfig): AppConfig {
  return {
    ...config,
    localText:config.localText && {...config.localText,apiKey:config.localText.apiKey ? "********" : ""},
    openai: config.openai && {...config.openai, instances:config.openai.instances?.map(i => ({...i,apiKey:i.apiKey ? "********" : ""}))},
    gemini:config.gemini && {...config.gemini,apiKey:config.gemini.apiKey ? "********" : ""},
    azure:config.azure && {...config.azure,apiKey:config.azure.apiKey ? "********" : ""},
  };
}
export function validateProviderUrls(config: Partial<AppConfig>) {
  const urls = [...(config.openai?.instances || []).map(i => i.baseUrl), config.gemini?.baseUrl, config.azure?.endpoint,config.localText?.baseUrl].filter(Boolean);
  for (const value of urls) {
    const url = new URL(value!);
    if (!["http:","https:"].includes(url.protocol) || url.username || url.password || /^169\.254\./.test(url.hostname))
      throw new Error("模型地址无效");
  }
}
export const imageSchema = z.string().max(8_000_000).refine(value => {
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)) return false;
  const bytes = Buffer.from(value.split(",")[1], "base64");
  return (bytes[0] === 0xff && bytes[1] === 0xd8) || bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
    (bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP");
}, "请上传 JPEG、PNG 或 WebP 图片");
export const questionInput = z.object({
  requestId:z.string().uuid().optional(),
  userId:z.string().min(1).max(80), subject:z.enum(["英语","物理","数学","语文","其他"]),
  questionText:z.string().max(30000).default(""),
  originalImageUrl:imageSchema.optional(), sourceImageUrl:imageSchema.optional(),
  contextImages:z.array(imageSchema).max(3).default([]), contextText:z.string().max(60000).default(""),
  teacherAnswer:z.string().max(20000).default(""), wrongAnswerText:z.string().max(20000).default(""),
  textbook:z.string().max(300).default(""), source:z.string().max(300).default(""),
}).refine(v => v.originalImageUrl || v.questionText.trim(), "请添加题目照片或文字");
export const attemptInput = z.object({
  requestId:z.string().uuid(), answerText:z.string().max(20000).default(""),
  answerImageUrl:imageSchema.optional(), usedHint:z.boolean().default(false), exerciseId:z.string().max(80).optional(),
}).refine(v => v.answerText.trim() || v.answerImageUrl, "请填写答案或拍照上传作答");
export const gradeOutput = z.object({
  verdict:z.enum(["correct","partial","incorrect","pending"]),
  feedback:z.string().min(1).max(16000),
});
export const exerciseOutput = z.object({questionText:z.string().min(5).max(20000),answerText:z.string().min(1).max(10000),analysis:z.string().min(1).max(16000),target:z.string().min(1).max(1000)});

export const localTextInput=z.object({enabled:z.boolean(),preferLocal:z.boolean().default(false),baseUrl:z.string().max(500),model:z.string().max(200),apiKey:z.string().max(2000).default(""),timeoutMs:z.number().int().min(500).max(15000).default(6000)}).refine(v=>!v.enabled || (!!v.baseUrl.trim() && !!v.model.trim()),"请填写本地接口与模型名称");
export const reviewOutput=z.object({wrongReason:z.string().min(1).max(2000),tips:z.array(z.string().min(1).max(1000)).length(3),steps:z.string().min(1).max(10000)});
