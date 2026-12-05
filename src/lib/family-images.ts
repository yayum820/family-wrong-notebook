import sharp from "sharp";
/** Server enforcement also covers direct API clients, not just the upload UI. */
export async function normalizeImage(value?:string|null){
  if(!value)return undefined;
  const input=Buffer.from(value.split(",")[1],"base64");
  let output:Buffer;
  try{output=await sharp(input,{limitInputPixels:50_000_000}).rotate().resize({width:2000,height:2000,fit:"inside",withoutEnlargement:true}).jpeg({quality:85}).toBuffer();}catch{throw new Error("图片无法解码或像素过大，请换用清晰的JPEG／PNG照片");}
  if(output.length>1.5*1024*1024)throw new Error("图片压缩后仍过大，请缩小拍摄范围");
  return "data:image/jpeg;base64,"+output.toString("base64");
}
