/** Explicit projections: blank worksheet responses must never carry solution fields. */
export type PrintItem={id:string;questionText:string|null;contextText:string|null;originalImageUrl:string;contextImages:string|null;cleanImageUrl:string|null;reviewCard:string|null;familyExercises:{id:string;questionText:string;status:string;imageMode:string;imageSnapshot:string}[]};
export function printEntries(items:PrintItem[],mode:"blank"|"review",imagesReviewed=false){
  const entries=items.flatMap(item=>{
    const original={id:item.id,kind:"原题",question:item.questionText||"题干待核对，请看配图",context:item.contextText||"",images:item.cleanImageUrl?[item.cleanImageUrl]:[item.originalImageUrl,...JSON.parse(item.contextImages||"[]")].filter(Boolean),needsImageCheck:!item.cleanImageUrl && !!(item.originalImageUrl || JSON.parse(item.contextImages||"[]").length),imagesWithheld:false};
    if(mode==="review")return [{...original,card:item.reviewCard?JSON.parse(item.reviewCard):null}];
    return [original,...item.familyExercises.filter(e=>e.status==="published").map(e=>({id:e.id,kind:"已审核变式",question:e.questionText,context:"",images:e.imageMode==="shared_original"?JSON.parse(e.imageSnapshot):[],needsImageCheck:e.imageMode==="shared_original",imagesWithheld:false}))];
  });
  return entries.map(e=>mode==="blank" && e.needsImageCheck && e.images.length && !imagesReviewed ? {...e,images:[],imagesWithheld:true}:e);
}
