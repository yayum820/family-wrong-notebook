"use client";
import {useEffect,useState} from "react";
import {Input} from "./ui/input";
import {Textarea} from "./ui/textarea";
import {readProgress,readOverrides} from "@/lib/family-curriculum";
type Profile={id:string;name:string;gradeLabel?:string;learningProfile?:string|null;curriculumOverrides?:string|null};
export function FamilyProgress({profile,save}:{profile:Profile;save:(body:unknown)=>Promise<void>}){
  const [subject,setSubject]=useState("英语"),[form,setForm]=useState({book:"",chapter:"",learnedTopics:"",extraRules:""}),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  useEffect(()=>{
    const p=readProgress(profile)[`${subject}:${profile.gradeLabel}`];
    setForm({book:p?.book||({英语:"牛津译林版",物理:"苏科版",数学:"苏科版"} as Record<string,string>)[subject]||"",chapter:p?.chapter||"",learnedTopics:p?.learnedTopics||"",extraRules:p?.extraRules||""});setNotice(p?"本学期已有确认记录":"新学期或尚未确认，请按实际进度填写");
  },[profile,subject]);
  return <details className="mb-4 rounded border bg-white p-4"><summary>教材与学习进度 · {profile.gradeLabel}（家长确认）</summary>
    <p className="my-3 text-sm">按入学年份每年9月升年级，2月切换下学期；新学期不沿用上学期的已学确认。旧题年级不改。教材默认值来自家庭设置，实际章节以课堂为准。</p>
    <label>学科<select aria-label="进度学科" className="m-2 rounded border p-2" value={subject} onChange={e=>setSubject(e.target.value)}>{["英语","物理","数学","语文","其他"].map(s=><option key={s}>{s}</option>)}</select></label>
    {([['book','教材版本'],['chapter','当前章节'],['learnedTopics','已经学过的知识与方法'],['extraRules','暂未学／额外限制']] as const).map(([k,label])=><label className="my-2 block" key={k}>{label}{k==='learnedTopics'||k==='extraRules'?<Textarea aria-label={label} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/>:<Input aria-label={label} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/>}</label>)}
    <button className="my-2 rounded bg-slate-900 px-4 py-2 text-white" disabled={busy} onClick={async()=>{setBusy(true);try{await save({action:"progress",userId:profile.id,subject,...form});setNotice("已确认本学期进度");}catch(e){setNotice(e instanceof Error?e.message:"保存失败");}finally{setBusy(false);}}}>确认并保存进度</button><p role="status">{notice}</p>
  </details>;
}

export function FamilyFutureRules({profile,save}:{profile:Profile;save:(body:unknown)=>Promise<void>}){
  const [subject,setSubject]=useState("数学"),[grade,setGrade]=useState(profile.gradeLabel?.startsWith("初一")?"初二":"初三"),[form,setForm]=useState({book:"苏科版",rules:""}),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{const saved=readOverrides(profile)[`${subject}:${grade}`];setForm({book:saved?.book||({英语:"牛津译林版",数学:"苏科版",物理:"苏科版"} as Record<string,string>)[subject]||"",rules:saved?.rules||""});},[profile,subject,grade]);
  return <details className="mb-4 rounded border bg-white p-4"><summary>预设以后年级的教材与限制（不代表已经学过）</summary><p className="my-3 text-sm">规则在系统升到对应年级时自动生效；每学期的已学章节仍需单独确认，当前进度与旧题不改。</p>
    <label>学科<select className="m-2 rounded border p-2" value={subject} onChange={e=>setSubject(e.target.value)}>{["英语","物理","数学","语文","其他"].map(s=><option key={s}>{s}</option>)}</select></label>
    <label>适用年级<select aria-label="预设年级" className="m-2 rounded border p-2" value={grade} onChange={e=>setGrade(e.target.value)}>{["初一","初二","初三"].map(g=><option key={g}>{g}</option>)}</select></label>
    <label className="block">该年级教材<Input aria-label="预设教材" value={form.book} onChange={e=>setForm({...form,book:e.target.value})}/></label>
    <label className="my-2 block">该年级额外限制<Textarea aria-label="预设年级限制" value={form.rules} onChange={e=>setForm({...form,rules:e.target.value})} placeholder="例如：升初三后先确认章节，再使用新知识；不用高中方法"/></label>
    <button className="rounded bg-slate-900 px-4 py-2 text-white" disabled={busy} onClick={async()=>{setBusy(true);try{await save({action:"future-rules",userId:profile.id,subject,grade,...form});setNotice("分年级规则已保存，不会标记为已学");}catch(e){setNotice(e instanceof Error?e.message:"保存失败");}finally{setBusy(false);}}}>保存分年级预设</button><p role="status">{notice}</p>
  </details>;
}
