"use client";
import {useEffect,useRef,useState} from "react";
import {MarkdownRenderer} from "@/components/markdown-renderer";
type Entry={id:string;kind:string;question:string;context:string;images:string[];needsImageCheck:boolean;imagesWithheld?:boolean;card?:{wrongReason:string;tips:string[];steps:string;source?:string;model?:string}|null};
export default function FamilyPrint(){
  const [entries,setEntries]=useState<Entry[]>([]),[chosen,setChosen]=useState<string[]>([]),[mode,setMode]=useState("blank"),[notice,setNotice]=useState("正在准备打印材料…"),[checked,setChecked]=useState(false),[printing,setPrinting]=useState(false);
  const initialized=useRef(false);
  useEffect(()=>{
    const p=new URLSearchParams(location.search),m=p.get("mode")==="review"?"review":"blank";setMode(m);
    fetch("/api/family/print",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids:(p.get("ids")||"").split(",").filter(Boolean),mode:m,imagesReviewed:checked})}).then(async r=>{const data=await r.json();if(!r.ok)throw new Error(data.message);setEntries(data.entries);if(!initialized.current){setChosen(data.entries.map((e:Entry)=>e.id));initialized.current=true;}setNotice("");}).catch(e=>setNotice(e.message));
  },[checked]);
  const selected=entries.filter(e=>chosen.includes(e.id));
  const missing=mode==="review" && selected.some(e=>!e.card);
  const needsCheck=mode==="blank" && selected.some(e=>e.needsImageCheck);
  async function print(){
    setPrinting(true);setNotice("");
    try{
      await document.fonts.ready;
      await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>(".print-sheet img")).map(async img=>{if(img.decode)await img.decode();else if(!img.complete)await new Promise<void>((ok,bad)=>{img.onload=()=>ok();img.onerror=()=>bad(new Error("配图未能加载"));});if(!img.naturalWidth)throw new Error("配图未能加载，请重试");}));
      window.print();
    }catch{setNotice("配图尚未加载成功，暂不打印，请重试。");}finally{setPrinting(false);}
  }
  return <main className="print-root mx-auto max-w-5xl p-4 text-slate-900">
    <section className="print-controls space-y-3 rounded border bg-white p-4">
      <h1 className="text-xl font-bold">{mode==="blank"?"周六清障空白卷":"周日返校口袋复习页"}</h1>
      <p>只选择当前孩子的材料，最多30道原题。打印对话框选择 A4，也可“存储为PDF”。</p>
      {entries.map(e=><label className="block" key={e.id}><input type="checkbox" checked={chosen.includes(e.id)} onChange={v=>{setChecked(false);setChosen(v.target.checked?[...chosen,e.id]:chosen.filter(id=>id!==e.id));}}/> {e.kind}：{e.question.slice(0,70)}</label>)}
      {needsCheck && <label className="block rounded bg-amber-50 p-3"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> 我已在原题详情逐张确认本页所有可选配图不含旧作答、答案或批注。勾选后才加载原始配图；如有批注，请先返回详情上传干净配图。</label>}
      {missing && <p role="alert">有题目尚无复习卡，请返回详情生成并核对后再打印。</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={printing||!selected.length||!!missing||(needsCheck&&(!checked||selected.some(e=>e.imagesWithheld)))} onClick={print}>{printing?"检查图片与字体…":"打印／存为PDF"}</button> <a href="/family" className="underline">返回错题本</a>
    </section>
    <div className={`print-sheet ${mode}`}>
      <h1>{mode==="blank"?"周六清障空白卷":"周日返校口袋复习页"}</h1>
      <p className="sheet-heading">姓名：____________　日期：____________</p>
      <div className="paper-columns">{selected.map((e,i)=><article key={e.id} className="paper-question">
        <h2>{i+1}. {e.kind}</h2><MarkdownRenderer disallowImages content={e.question}/>{e.context && <MarkdownRenderer disallowImages content={e.context}/>}
        {(e.imagesWithheld||(mode==="blank"&&e.needsImageCheck&&!checked))&&<p className="text-sm">配图尚未加载：请先到原题详情核对，再勾选上方确认。</p>}
        {(mode==="review"||!e.needsImageCheck||checked) && e.images.map((src,n)=><img src={src} alt={`第${i+1}题配图${n+1}`} key={n}/>)}
        {mode==="blank"?<div className="writing-space">作答：</div>:e.card?<div className="review-card"><h3>当时的错因</h3><MarkdownRenderer disallowImages content={e.card.wrongReason}/><h3>三句避坑指南</h3><ol>{e.card.tips.map((t,n)=><li key={n}>{t}</li>)}</ol><h3>正确步骤</h3><MarkdownRenderer disallowImages content={e.card.steps}/><small>{e.card.source||"AI建议，需核对"}</small></div>:<p>尚未生成复习卡</p>}
      </article>)}</div>
    </div>
    <style>{`
      .print-sheet {background:white;margin:20px auto;padding:12mm;max-width:210mm;font-size:11pt;line-height:1.5}
      .print-sheet h1{font-size:16pt;font-weight:bold}.sheet-heading{margin:5mm 0}.paper-columns{columns:2;column-gap:9mm}
      .paper-question{break-inside:avoid;page-break-inside:avoid;border-bottom:1px solid #bbb;padding:3mm 0 5mm;margin-bottom:4mm;overflow-wrap:anywhere}
      .paper-question h2,.paper-question h3{font-weight:bold;margin:2mm 0}.paper-question img{max-width:100%;max-height:65mm;object-fit:contain;margin:2mm 0}
      .paper-question ol{list-style:decimal;padding-left:5mm}.writing-space{min-height:48mm;padding-top:3mm}.review-card{font-size:10pt}
      @page{size:A4 portrait;margin:10mm}
      @media print{.print-controls{display:none!important}.print-root{margin:0!important;padding:0!important;max-width:none!important}.print-sheet{margin:0!important;padding:0!important;max-width:none!important;color:black}.paper-question{box-shadow:none}.katex{font-size:1em}a{color:black}}
    `}</style>
  </main>;
}
