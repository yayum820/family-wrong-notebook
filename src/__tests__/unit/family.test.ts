import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeConfig, imageSchema, questionInput } from "@/lib/family-validation";
const mocks = vi.hoisted(() => ({
  session:vi.fn(), ai:vi.fn(),
  prisma:{user:{findFirst:vi.fn(),findMany:vi.fn()},errorItem:{findFirst:vi.fn(),findMany:vi.fn(),update:vi.fn()},familyAttempt:{findUnique:vi.fn(),create:vi.fn(),update:vi.fn(),findMany:vi.fn(),updateMany:vi.fn()},familyExercise:{findMany:vi.fn(),updateMany:vi.fn()}},
}));
vi.mock("next-auth",()=>({getServerSession:mocks.session}));
vi.mock("@/lib/auth",()=>({authOptions:{}}));
vi.mock("@/lib/prisma",()=>({prisma:mocks.prisma}));
vi.mock("@/lib/family-ai",()=>({familyAI:mocks.ai,parseAIJson:JSON.parse}));
vi.mock("@/lib/config",()=>({getAppConfig:()=>({}),getActiveOpenAIConfig:()=>undefined}));
import {POST as printPost} from "@/app/api/family/print/route";
import {GET,POST} from "@/app/api/family/route";
const user={id:"child-a",email:"a@family.local",role:"user",isActive:true};
const item={id:"item-a",userId:user.id,questionText:"2.5 m/s 是多少 km/h？",contextImages:"[]",originalImageUrl:"",subject:{name:"物理"}};
const request=(body:unknown)=>new Request("https://family.test/api/family",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
beforeEach(()=>{vi.resetAllMocks();mocks.session.mockResolvedValue({user:{email:user.email}});mocks.prisma.user.findFirst.mockResolvedValue(user);mocks.prisma.errorItem.findFirst.mockResolvedValue(item);});
describe("family learning trust boundaries",()=>{
  it("does not return any stored provider key",()=>{
    const config={aiProvider:"openai" as const,openai:{instances:[{id:"1",name:"model",apiKey:"real-key",baseUrl:"https://test",model:"test"}]},gemini:{apiKey:"second-key"},azure:{apiKey:"third-key"}};
    const serialized=JSON.stringify(safeConfig(config));
    expect(serialized).not.toContain("real-key");expect(serialized).not.toContain("second-key");expect(serialized).not.toContain("third-key");expect(config.openai.instances[0].apiKey).toBe("real-key");
  });
  it("rejects SVG and a non-image disguised as JPEG",()=>{
    expect(imageSchema.safeParse("data:image/svg+xml;base64,PHN2Zz4=").success).toBe(false);
    expect(imageSchema.safeParse("data:image/jpeg;base64,aGVsbG8=").success).toBe(false);
    expect(questionInput.safeParse({userId:"a",subject:"英语",questionText:""}).success).toBe(false);
  });
  it("requires authentication before exposing data",async()=>{
    mocks.session.mockResolvedValue(null);expect((await GET(new Request("https://family.test/api/family"))).status).toBe(401);
    expect(mocks.prisma.errorItem.findFirst).not.toHaveBeenCalled();
  });
  it("scopes child detail lookup to its owner",async()=>{
    mocks.prisma.errorItem.findFirst.mockResolvedValue(null);
    expect((await GET(new Request("https://family.test/api/family?id=foreign-item"))).status).toBe(404);
    expect(mocks.prisma.errorItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:"foreign-item",userId:user.id}}));
  });
  it("does not let a child publish AI exercise drafts",async()=>{
    expect((await POST(request({action:"publish",id:item.id,exerciseId:"draft"}))).status).toBe(403);
    expect(mocks.prisma.familyExercise.updateMany).not.toHaveBeenCalled();
  });
  it("preserves an answer as pending when AI fails, never grades it by string",async()=>{
    const id="b199ef6b-bfe5-44b5-ac5a-cb6be951e077";
    mocks.prisma.familyAttempt.findUnique.mockResolvedValue(null);
    mocks.prisma.familyAttempt.create.mockResolvedValue({id});
    mocks.prisma.familyAttempt.update.mockImplementation(async({data})=>({id,...data}));
    mocks.ai.mockRejectedValue(new Error("unavailable"));
    const response=await POST(request({action:"submit",id:item.id,requestId:id,answerText:"9 km/h"}));
    const data=await response.json();expect(response.status).toBe(200);expect(data.attempt.verdict).toBe("pending");
    expect(mocks.prisma.familyAttempt.create).toHaveBeenCalledWith({data:expect.objectContaining({errorItemId:item.id,userId:user.id,answerText:"9 km/h"})});
  });
  it("repeated submission returns existing attempt without another paid request",async()=>{
    const id="b199ef6b-bfe5-44b5-ac5a-cb6be951e077";
    mocks.prisma.familyAttempt.findUnique.mockResolvedValue({id,errorItemId:item.id,userId:user.id,verdict:"pending"});
    const response=await POST(request({action:"submit",id:item.id,requestId:id,answerText:"9 km/h"}));
    expect(response.status).toBe(200);expect(mocks.ai).not.toHaveBeenCalled();expect(mocks.prisma.familyAttempt.create).not.toHaveBeenCalled();
  });
});

describe("new family endpoint isolation",()=>{
 it("prevents children changing curriculum or correcting parent review cards",async()=>{
  expect((await POST(request({action:"progress",userId:"child-b",subject:"数学"}))).status).toBe(403);
  expect((await POST(request({action:"review-update",id:item.id,card:{}}))).status).toBe(403);
  expect((await POST(request({action:"review",id:item.id}))).status).toBe(403);
  expect((await POST(request({action:"future-rules",userId:"child-b",subject:"数学",grade:"初三"}))).status).toBe(403);
 });
 it("rejects foreign print IDs and scopes the query to the logged-in child",async()=>{
  mocks.prisma.errorItem.findMany.mockResolvedValue([]);
  const response=await printPost(request({ids:["foreign"],mode:"blank"}));
  expect(response.status).toBe(403);
  expect(mocks.prisma.errorItem.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{id:{in:["foreign"]},userId:user.id}}));
 });
 it("rejects even a parent's mixed-child worksheet",async()=>{
  mocks.prisma.user.findFirst.mockResolvedValue({...user,role:"admin"});
  mocks.prisma.errorItem.findMany.mockResolvedValue([{id:"a",userId:"a"},{id:"b",userId:"b"}]);
  expect((await printPost(request({ids:["a","b"],mode:"blank"}))).status).toBe(403);
 });
 it("requires login for print data",async()=>{
  mocks.session.mockResolvedValue(null);
  expect((await printPost(request({ids:["a"],mode:"review"}))).status).toBe(401);
 });
});

it("archives parent-corrected review material before a parent regenerates it",async()=>{
 mocks.prisma.user.findFirst.mockResolvedValue({...user,role:"admin"});
 const prior={wrongReason:"家长核对的真实错因",tips:["a","b","c"],steps:"保留的正确步骤",source:"家长修订",model:"old-model"};
 mocks.prisma.errorItem.findFirst.mockResolvedValue({...item,reviewCard:JSON.stringify(prior)});
 mocks.ai.mockResolvedValue({content:JSON.stringify({wrongReason:"新草稿",tips:["1","2","3"],steps:"新步骤"}),model:"new-model"});
 expect((await POST(request({action:"review",id:item.id}))).status).toBe(200);
 const data=mocks.prisma.errorItem.update.mock.calls[0][0].data;
 expect(JSON.parse(data.reviewHistory)).toEqual([prior]);expect(JSON.parse(data.reviewCard).model).toBe("new-model");
});
