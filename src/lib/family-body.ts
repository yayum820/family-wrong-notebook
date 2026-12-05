/** Bound bytes while reading, including chunked requests without Content-Length. */
export async function readJsonLimited(req:Request,limit=24*1024*1024){
  if(Number(req.headers.get("content-length"))>limit)throw new Error("请求过大");
  const reader=req.body?.getReader();if(!reader)throw new Error("请求内容为空");
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Error("请求过大");}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
