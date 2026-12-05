// Browser-native drafts keep photos out of synchronous localStorage and its small quota.
function database():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("weekend-notebook-drafts",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("drafts");
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
export async function draft<T>(key:string, action:"read"|"write"|"delete",value?:T):Promise<T|undefined> {
  const db=await database();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction("drafts",action==="read"?"readonly":"readwrite");
      const store=tx.objectStore("drafts");
      const request=action==="read"?store.get(key):action==="delete"?store.delete(key):store.put(value,key);
      let result:T|undefined;
      request.onsuccess=()=>{result=action==="read"?request.result:undefined;};
      tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
