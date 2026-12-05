import {describe,it,expect} from "vitest";
import {curriculum,currentPeriod} from "@/lib/family-curriculum";
import {fitImage} from "@/lib/image-utils";
import {normalizeImage} from "@/lib/family-images";
import {printEntries} from "@/lib/family-print";
import {safeConfig,localTextInput,reviewOutput} from "@/lib/family-validation";
import sharp from "sharp";
import {exerciseTask} from "@/lib/family-exercises";
import {readJsonLimited} from "@/lib/family-body";
const child={educationStage:"junior_high",enrollmentYear:2026};
describe("weekend acceptance boundaries",()=>{
 it("advances grade each September and invalidates old progress without deleting history",()=>{
  const record={subject:"数学",book:"苏科版",chapter:"有理数",learnedTopics:"一元一次方程",extraRules:"",period:"初一上"};
  const learner={...child,learningProfile:JSON.stringify({"数学:初一上":record})};
  expect(curriculum(learner,"数学",new Date(2026,9,19)).progress?.chapter).toBe("有理数");
  expect(curriculum(learner,"数学",new Date(2027,1,10)).needsConfirmation).toBe(true);
  expect(currentPeriod({...learner,enrollmentYear:2025},new Date(2027,8,1))).toBe("初三上");
  expect(currentPeriod(learner,new Date(2027,8,1))).toBe("初二上");
  expect(currentPeriod(learner,new Date(2028,8,1))).toBe("初三上");
  expect(JSON.parse(learner.learningProfile)["数学:初一上"].chapter).toBe("有理数");
 });
 it("injects correct textbook and grade limits rather than inferring grade from login",()=>{
  expect(curriculum(child,"数学",new Date(2026,9,19)).instruction).toContain("严禁相似三角形、二次函数");
  expect(curriculum(child,"英语",new Date(2026,9,19)).book).toBe("牛津译林版");
  expect(curriculum({...child,enrollmentYear:2025},"物理",new Date(2026,9,19)).instruction).toContain("严禁高中物理公式");
  expect(curriculum(child,"物理",new Date(2028,9,19)).instruction).not.toContain("当前八年级上册");
 });
 it("does not leak answers, review cards, drafts or history into blank print projection",()=>{
  const item={id:"q",questionText:"Compute speed",contextText:"",originalImageUrl:"diagram",contextImages:"[]",cleanImageUrl:null,reviewCard:JSON.stringify({steps:"SECRET"}),answerText:"SECRET",explanationHistory:"SECRET",familyExercises:[{id:"draft",questionText:"secret draft",status:"draft",imageMode:"independent",imageSnapshot:"[]"},{id:"published",questionText:"reverse question",status:"published",answerText:"SECRET",imageMode:"shared_original",imageSnapshot:'["frozen-diagram"]'}]};
  const pending=printEntries([item],"blank");expect(pending[0].images).toEqual([]);expect(pending[0].imagesWithheld).toBe(true);
  const entries=printEntries([item],"blank",true);
  expect(entries).toHaveLength(2);expect(JSON.stringify(entries)).not.toContain("SECRET");expect(JSON.stringify(entries)).not.toContain("secret draft");
  item.originalImageUrl="changed diagram";
  expect(entries[1].images).toEqual(["frozen-diagram"]);
 });
 it("limits the longest edge for portrait and landscape images",()=>{
  expect(fitImage(1200,3600)).toEqual({width:667,height:2000});expect(fitImage(3600,1200)).toEqual({width:2000,height:667});expect(fitImage(600,900)).toEqual({width:600,height:900});
 });
 it("server normalizes EXIF orientation once and strips metadata",async()=>{
  const source=await sharp({create:{width:600,height:900,channels:3,background:"white"}}).withMetadata({orientation:6}).jpeg().toBuffer();
  const image=await normalizeImage('data:image/jpeg;base64,'+source.toString('base64'));
  const metadata=await sharp(Buffer.from(image!.split(',')[1],'base64')).metadata();
  expect(metadata.width).toBe(900);expect(metadata.height).toBe(600);expect(metadata.orientation).toBeUndefined();
  const again=await normalizeImage(image);const repeated=await sharp(Buffer.from(again!.split(',')[1],'base64')).metadata();expect(repeated.width).toBe(900);expect(repeated.height).toBe(600);
 });
 it("masks local credentials and constrains timeout and three tips",()=>{
  expect(JSON.stringify(safeConfig({aiProvider:"openai",localText:{enabled:true,preferLocal:false,baseUrl:"http://lan/v1",model:"text",apiKey:"secret-local",timeoutMs:6000}}))).not.toContain("secret-local");
  expect(localTextInput.safeParse({enabled:true,baseUrl:"",model:""}).success).toBe(false);
  expect(reviewOutput.safeParse({wrongReason:"待确认",tips:["one"],steps:"steps"}).success).toBe(false);
 });
});

it("bounds actual body bytes even without a Content-Length header",async()=>{
 const req=new Request("http://test",{method:"POST",body:JSON.stringify({large:"1234567890"})});
 await expect(readJsonLimited(req,8)).rejects.toThrow("请求过大");
 const small=new Request("http://test",{method:"POST",body:'{"ok":true}'});
 await expect(readJsonLimited(small,100)).resolves.toEqual({ok:true});
});

it("activates future grade rules without marking future topics learned",()=>{
 const learner={...child,curriculumOverrides:JSON.stringify({"数学:初二":{subject:"数学",grade:"初二",book:"家长确认的苏科新版",rules:"新学期先确认辅助线进度"}})};
 const before=curriculum(learner,"数学",new Date(2026,9,19));expect(before.book).toBe("苏科版");
 const later=curriculum(learner,"数学",new Date(2027,8,1));expect(later.book).toBe("家长确认的苏科新版");expect(later.instruction).toContain("新学期先确认辅助线进度");expect(later.needsConfirmation).toBe(true);expect(later.progress).toBeUndefined();
});
it("does not contradict shared-image generation with independent-question instructions",()=>{
 const shared=exerciseTask("shared_original"),independent=exerciseTask("independent");
 expect(shared).toContain("引用共用原图的完整设问");expect(shared).not.toContain("独立文字题");
 expect(independent).toContain("全部必要条件");expect(independent).not.toContain("必须共用提供的原图");
});
