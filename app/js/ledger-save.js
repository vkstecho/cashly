/* User changes are applied to private drafts, then published only after durable storage. */
const cashlyDeviceChanges=new Map(),cashlyFailedIntents=new Map();
let cashlyLocalWrites=0;
window.addEventListener("beforeunload",event=>{
  if(cashlyLocalWrites>0||cashlyFailedIntents.get(uid)?.size){
    event.preventDefault();
    event.returnValue="";
  }
});
function cashlyIntent(owner,before,data,profile){
  const prior=CashlyLedger.flatten(before.data),next=CashlyLedger.flatten(data);
  const edits=CashlyLedger.changes(prior,next,cashlySyncModel.equal)
    .map(row=>({...row,previous:prior.get(row.id)||null}));
  return {key:owner+"~"+crypto.randomUUID(),owner,edits,profile,previousProfile:before.profile||"",
    generation:before.base?.generation||null,createdAt:Date.now()};
}
function prepareCashlyRecovery(intent,record){
  const equal=cashlySyncModel.equal,rows=CashlyLedger.flatten(record.data),conflicts=[];
  if(intent.generation&&intent.generation!==record.base?.generation)conflicts.push("Ledger generation changed");
  for(const {id,kind,value,deleted,previous} of intent.edits){
    const actual=rows.get(id)||null,desired=deleted?null:{kind,value};
    if(equal(actual,desired))continue;
    if(!equal(actual,previous)){conflicts.push(id);continue;}
    if(deleted)rows.delete(id);else rows.set(id,desired);
  }
  if(record.profile!==intent.profile&&record.profile!==intent.previousProfile)conflicts.push("Profile changed");
  return {data:CashlyLedger.dataOf(rows),conflicts};
}
function rememberFailedIntent(intent){
  if(!cashlyFailedIntents.has(intent.owner))cashlyFailedIntents.set(intent.owner,new Map());
  cashlyFailedIntents.get(intent.owner).set(intent.key,intent);
  // The durable outbox is authoritative. This small fallback covers an unavailable IDB transaction.
  try{
    const json=JSON.stringify(intent);
    if(json.length<=240000)localStorage.setItem("cashly_intent_"+intent.key,json);
  }catch(_){}
}
function forgetFailedIntent(intent){
  cashlyFailedIntents.get(intent.owner)?.delete(intent.key);
  try{localStorage.removeItem("cashly_intent_"+intent.key);}catch(_){}
}
async function savedIntents(owner){
  const intents=new Map(cashlyFailedIntents.get(owner)||[]);
  for(const item of await CashlyLedgerDevice.intents(owner).catch(()=>[]))intents.set(item.key,item);
  try{
    for(let index=0;index<localStorage.length;index++){
      const key=localStorage.key(index);
      if(!key?.startsWith("cashly_intent_"+owner+"~"))continue;
      const item=JSON.parse(localStorage.getItem(key));
      if(item?.owner===owner&&item.key)intents.set(item.key,item);
    }
  }catch(_){}
  return [...intents.values()].sort((a,b)=>a.createdAt-b.createdAt);
}
function changeCashlyData(change){
  const owner=uid;
  if(!owner||!syncOwner(owner))return Promise.resolve(false);
  const pending=cashlyDeviceChanges.get(owner)||Promise.resolve();
  cashlyLocalWrites++;
  const work=pending.catch(()=>{}).then(async ()=>{
    if(!syncOwner(owner))return false;
    const draft=structuredClone(D);
    if(change(draft)===false)return false;
    const saved=await sv(draft);
    return saved&&syncOwner(owner);
  }).catch(error=>{
    if(syncOwner(owner))toast(error.message||"Cashly could not save that change.");
    return false;
  }).finally(()=>{cashlyLocalWrites--;if(cashlyDeviceChanges.get(owner)===work)cashlyDeviceChanges.delete(owner);});
  cashlyDeviceChanges.set(owner,work);
  return work;
}
async function reviewCashlyIntents(owner,intents){
  if(!syncOwner(owner))return;
  const dialog=document.createElement("dialog");
  dialog.className="ledger-dialog";
  dialog.innerHTML='<div class="ledger-heading"><h2>Unsaved changes</h2><button class="cashly-action" data-action="close">Close</button></div>'+
    '<p>Cashly kept a recovery copy. Retrying compares it with the latest saved ledger and stops if a newer edit would be replaced.</p>'+
    '<button class="cashly-action" data-action="retry">Retry device save</button> <button class="cashly-action" data-action="export">Download recovery</button>'+
    '<p class="ledger-error" role="status"></p>';
  dialog.onclick=async event=>{
    if(!syncOwner(owner))return;
    const action=event.target.dataset.action;
    if(action==="close"){dialog.close();return;}
    if(action==="export"){downloadCashlyRecovery(intents);return;}
    if(action!=="retry")return;
    event.target.disabled=true;
    try{
      await (cashlyDeviceChanges.get(owner)||Promise.resolve());
      await (scaledSaveQueues.get(owner)||Promise.resolve());
      if(!syncOwner(owner))return;
      const actual=await CashlyLedgerDevice.read(owner).catch(()=>null);
      if(!syncOwner(owner))return;
      if(actual?.scaled){
        cachedScaledLedgers.set(owner,actual);
        syncSeenToken=actual.token;
        D=structuredClone(actual.data);
      }
      for(const intent of intents){
        if(!syncOwner(owner))return;
        const record=readSyncRecord(DK),recovery=prepareCashlyRecovery(intent,record);
        if(recovery.conflicts.length)throw Error("A newer edit conflicts with this recovery. Download the recovery copy for review.");
        if(!await sv(recovery.data,{intent,profile:intent.profile}))throw Error("Cashly still could not save the change.");
      }
      dialog.close();
      rC(true);
      toast("Changes saved on device");
    }catch(error){
      if(dialog.isConnected)dialog.querySelector(".ledger-error").textContent=error.message;
    }finally{if(event.target.isConnected)event.target.disabled=false;}
  };
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
}

const cashlySavingForms=new WeakSet();
async function cashlyFormSave(form,action){
  if(cashlySavingForms.has(form))return false;
  cashlySavingForms.add(form);
  const controls=[...form.querySelectorAll("button:not(:disabled)")];
  controls.forEach(button=>button.disabled=true);
  try{return await action();}
  finally{cashlySavingForms.delete(form);controls.forEach(button=>button.disabled=false);}
}
