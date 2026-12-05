/** Decode once with the browser's EXIF orientation, then strip metadata into JPEG. */
function loadImage(blob:Blob):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(blob),img=new Image();
    img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("图片解码失败"));};
    img.src=url;
  });
}
export function fitImage(width:number,height:number,longEdge=2000){
  const scale=Math.min(1,longEdge/Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
export async function compressImage(file:File,maxSizeMB=1.5,maxWidth=2000,quality=.85):Promise<string>{
  if(file.size>25*1024*1024)throw new Error("图片超过25MB，请缩小后再试。");
  let img:HTMLImageElement;
  try{img=await loadImage(file);}catch{
    if(!/heic|heif/i.test(file.type+file.name))throw new Error("无法读取图片，请换用JPEG或PNG。");
    try{
      const {default:convert}=await import("heic2any");
      const result=await convert({blob:file,toType:"image/jpeg",quality:.95});
      img=await loadImage(Array.isArray(result)?result[0]:result);
    }catch{throw new Error("这张HEIC照片无法转换，请在相册中导出JPEG后重试；原文件没有上传。");}
  }
  const canvas=document.createElement("canvas"),size=fitImage(img.naturalWidth,img.naturalHeight,Math.min(maxWidth,2000));
  canvas.width=size.width;canvas.height=size.height;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("当前浏览器无法处理图片");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,size.width,size.height);ctx.drawImage(img,0,0,size.width,size.height);
  const value=canvas.toDataURL("image/jpeg",Math.min(quality,.85));
  if(value.length*3/4>maxSizeMB*1024*1024)throw new Error("照片压缩后仍过大，请缩小拍摄范围后重试。");
  return value;
}
export async function processImageFile(file:File){return compressImage(file);}
