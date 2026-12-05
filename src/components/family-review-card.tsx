"use client";
import {useState} from "react";
import {Textarea} from "./ui/textarea";
import {Input} from "./ui/input";
import {MarkdownRenderer} from "./markdown-renderer";
type Card={wrongReason:string;tips:string[];steps:string;source?:string};
export function FamilyReviewCard({raw,history,admin,save}:{raw?:string;history?:string;admin:boolean;save:(card:Card)=>Promise<void>}){
  const [card,setCard]=useState<Card|null>(()=>raw?JSON.parse(raw):null),[editing,setEditing]=useState(false),[notice,setNotice]=useState("");
  if(!card)return <p className="my-3 text-sm">尚无复习卡。先生成，再核对错因、三句提醒和正确步骤。</p>;
  return <div className="mt-3 space-y-3 rounded border p-3">
    {editing?<><label className="block">当时的错因<Textarea value={card.wrongReason} onChange={e=>setCard({...card,wrongReason:e.target.value})}/></label>{card.tips.map((t,i)=><label className="block" key={i}>避坑提醒{i+1}<Input value={t} onChange={e=>setCard({...card,tips:card.tips.map((x,n)=>n===i?e.target.value:x)})}/></label>)}<label className="block">正确步骤<Textarea rows={6} value={card.steps} onChange={e=>setCard({...card,steps:e.target.value})}/></label><button className="underline" onClick={async()=>{try{await save(card);setEditing(false);setNotice("复习卡修订已保存");}catch(e){setNotice(e instanceof Error?e.message:"保存失败");}}}>保存复习卡修订</button></>:<><h3 className="font-bold">当时的错因</h3><MarkdownRenderer content={card.wrongReason}/><h3 className="font-bold">三句避坑指南</h3><ol className="list-decimal pl-5">{card.tips.map((t,i)=><li key={i}>{t}</li>)}</ol><h3 className="font-bold">正确步骤</h3><MarkdownRenderer content={card.steps}/><p className="text-sm">{card.source||"AI建议，请核对"}</p>{admin&&<button className="underline" onClick={()=>setEditing(true)}>家长修订复习卡</button>}</>}
    {history && JSON.parse(history).length>0 && <details><summary>历史复习卡（最近10版）</summary>{(JSON.parse(history) as Card[]).map((previous,i)=><section className="my-3 border-t pt-3" key={i}><p>{previous.source||"旧版AI建议"}</p><MarkdownRenderer content={previous.wrongReason}/><ol>{previous.tips.map((t,n)=><li key={n}>{t}</li>)}</ol><MarkdownRenderer content={previous.steps}/>{admin&&<button className="underline" onClick={async()=>{try{await save(previous);}catch(e){setNotice(e instanceof Error?e.message:"恢复失败");}}}>恢复此版为当前复习卡</button>}</section>)}</details>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
