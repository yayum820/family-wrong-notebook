import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({create:vi.fn(),local:{enabled:false,preferLocal:false,baseUrl:"http://mac.test/v1",model:"local-text",apiKey:"local-secret",timeoutMs:500}}));
vi.mock("openai",()=>({default:class {chat={completions:{create:mocks.create}}}}));
vi.mock("@/lib/config",()=>({getAppConfig:()=>({localText:mocks.local}),getActiveOpenAIConfig:()=>({apiKey:"unit-test-placeholder",baseUrl:"https://example.invalid/v1",model:"k3-256k"})}));
import {familyAI} from "@/lib/family-ai";
beforeEach(()=>{vi.resetAllMocks();mocks.local.enabled=false;mocks.create.mockResolvedValue({choices:[{finish_reason:"stop",message:{content:'{"questionText":"test"}'}}]});});
describe("structured family model calls",()=>{
 it("requests JSON mode for structured output",async()=>{
  await familyAI("a","返回JSON",{},[],undefined,true);
  expect(mocks.create.mock.calls[0][0].response_format).toEqual({type:"json_object"});
 });
 it("leaves explanations as normal text",async()=>{
  await familyAI("a","讲解",{},[]);
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty("response_format");
 });
 it("rejects truncated model output instead of treating it as a complete exercise",async()=>{
  mocks.create.mockResolvedValue({choices:[{finish_reason:"length",message:{content:'{"questionText":"truncated'}}]});
  await expect(familyAI("a","返回JSON",{},[],undefined,true)).rejects.toThrow("模型输出被截断");
 });
});

describe("local explanation fallback",()=>{
 for(const failure of ["timeout","empty","error"]){
  it(`falls back on local ${failure} and never sends images to local text model`,async()=>{
   mocks.local.enabled=true;
   if(failure==="empty")mocks.create.mockResolvedValueOnce({choices:[{finish_reason:"stop",message:{content:""}}]});
   else mocks.create.mockRejectedValueOnce(new Error(failure));
   const result=await familyAI("child","讲解",{question:"Q"},["data:image/jpeg;base64,abcd"],undefined,false,{channel:"local",history:Array.from({length:14},()=>({role:"user" as const,content:"prior"}))});
   expect(result.fellBack).toBe(true);expect(result.channel).toBe("online");
   const local=mocks.create.mock.calls[0][0],online=mocks.create.mock.calls[1][0];
   expect(typeof local.messages.at(-1).content).toBe("string");expect(JSON.stringify(local)).not.toContain("data:image");expect(local.messages.length).toBe(10);expect(JSON.stringify(online)).toContain("data:image");
  });
 }
 it("does not fall back after cancellation and releases the in-flight guard",async()=>{
  mocks.local.enabled=true;const controller=new AbortController();
  mocks.create.mockImplementationOnce(async()=>{controller.abort();throw new Error("cancelled");});
  await expect(familyAI("child","讲解",{},[],controller.signal,false,{channel:"local"})).rejects.toThrow("cancelled");
  expect(mocks.create).toHaveBeenCalledTimes(1);
  await expect(familyAI("child","讲解",{},[])).resolves.toHaveProperty("channel","online");
 });
 it("structured OCR/grading never selects local even when requested",async()=>{
  mocks.local.enabled=true;await familyAI("child","返回JSON",{},[],undefined,true,{channel:"local"});
  expect(mocks.create.mock.calls[0][0].model).toBe("k3-256k");
 });
});
