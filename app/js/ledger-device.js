/* Durable user-scoped snapshots. The token check and replacement share one IndexedDB transaction. */
(function(root){
  "use strict";
  let opening;
  function database(){
    if(opening)return opening;
    opening=new Promise((resolve,reject)=>{
      const request=indexedDB.open("cashly-ledger-v841",2);
      request.onupgradeneeded=()=>{
        if(!request.result.objectStoreNames.contains("owners"))request.result.createObjectStore("owners");
        if(!request.result.objectStoreNames.contains("intents"))request.result.createObjectStore("intents");
      };
      request.onsuccess=()=>{
        const db=request.result;
        db.onversionchange=()=>{db.close();opening=null;};
        resolve(db);
      };
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(Error("Close older Cashly tabs before retrying device storage"));
    }).catch(error=>{opening=null;throw error;});
    return opening;
  }
  async function read(owner){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const request=db.transaction("owners","readonly").objectStore("owners").get(owner);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  async function replace(owner,expected,record,intentKey){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const transaction=db.transaction(intentKey?["owners","intents"]:["owners"],"readwrite",{durability:"strict"});
      const records=transaction.objectStore("owners");
      const request=records.get(owner);
      let replaced=false;
      transaction.oncomplete=()=>resolve(replaced);
      transaction.onabort=()=>reject(transaction.error||Error("Cashly backup storage could not be updated"));
      request.onsuccess=()=>{
        if((request.result?.token??null)!==expected)return;
        records.put(record,owner);
        if(intentKey)transaction.objectStore("intents").delete(intentKey);
        replaced=true;
      };
    });
  }
  async function recovery(owner){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const range=IDBKeyRange.bound(owner+"~",owner+"~\uffff");
      const request=db.transaction("owners").objectStore("owners").getAll(range);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  const scope=owner=>IDBKeyRange.bound(owner+"~",owner+"~\uffff");
  async function update(stores,write){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(stores,"readwrite",{durability:"strict"});
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error||Error("Local storage transaction was interrupted"));
      write(tx);
    });
  }
  function stage(intent){return update(["intents"],tx=>tx.objectStore("intents").put(intent,intent.key));}
  function clearIntent(key){return update(["intents"],tx=>tx.objectStore("intents").delete(key));}
  async function intents(owner){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const request=db.transaction("intents").objectStore("intents").getAll(scope(owner));
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  function erase(owner){
    return update(["owners","intents"],tx=>{
      tx.objectStore("owners").delete(owner);
      tx.objectStore("owners").delete(scope(owner));
      tx.objectStore("intents").delete(scope(owner));
    });
  }
  root.CashlyLedgerDevice=Object.freeze({read,replace,recovery,stage,intents,clearIntent,erase});
})(globalThis);
