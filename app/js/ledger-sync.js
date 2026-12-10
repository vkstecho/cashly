/* Integrates the revisioned ledger with Cashly's existing UI and export model. */
const cachedScaledLedgers=new Map(),scaledSaveQueues=new Map();
function scaledRecord(owner){return cachedScaledLedgers.get(owner);}
function scaledProfile(data){return CashlyLedger.dataOf(CashlyLedger.flatten(data));}
function guardScaledOwner(owner){
  if(!syncOwner(owner))throw Error("Account changed during ledger sync");
}
async function replaceScaled(owner,expected,record,intentKey){
  guardScaledOwner(owner);
  if(!await CashlyLedgerDevice.replace(owner,expected,record,intentKey)){
    // An open tab may have won the compare-and-swap. Preserve both instead of overwriting it.
    showSyncStatus("conflict");
    throw Object.assign(Error("Device ledger changed"),{ledgerConflict:true});
  }
  guardScaledOwner(owner);
  cachedScaledLedgers.set(owner,record);
  syncSeenToken=record.token;
}
function queueScaledSave(owner,source,options={}){
  const before=scaledRecord(owner),data=structuredClone(source),displayed=D;
  const profile=options.profile??ad?.name??"";
  const intent=options.intent||cashlyIntent(owner,before,data,profile);
  cashlyLocalWrites++;
  showSyncStatus("saving");
  const prior=scaledSaveQueues.get(owner)||Promise.resolve();
  const work=prior.catch(()=>{}).then(async ()=>{
    await CashlyLedgerDevice.stage(intent);
    guardScaledOwner(owner);
    const current=scaledRecord(owner);
    const carried=current.token===before.token?{data}:prepareCashlyRecovery(intent,current);
    if(carried.conflicts?.length)throw Object.assign(Error("A newer ledger change needs review"),{ledgerConflict:true});
    const updated={...current,data:carried.data,profile,hasLocal:true,token:crypto.randomUUID()};
    await replaceScaled(owner,current.token,updated,intent.key);
    forgetFailedIntent(intent);
    if(D===displayed)D=structuredClone(carried.data);
    showSyncStatus("local");
    cloudLoad();
    return true;
  }).catch(error=>{
    if(!cashlyDeletingOwners.has(owner))rememberFailedIntent(intent);
    if(syncOwner(owner)){
      showSyncStatus(error.ledgerConflict?"conflict":"savefailed");
      toast("Device save failed. Open sync status to recover the change.");
    }
    return false;
  }).finally(()=>{cashlyLocalWrites--;if(scaledSaveQueues.get(owner)===work)scaledSaveQueues.delete(owner);});
  scaledSaveQueues.set(owner,work);
  return work;
}
function saveLedgerDurably(data=D){return Promise.resolve(sv(data));}
async function returnToLegacy(ref,record,marker){
  const owner=ref.id;
  if(!record.base?.scaled||record.base.generation!==marker.generation||record.operation||
    record.base.revision>marker.cutoverRevision||!cashlySyncModel.equal(record.base.data,record.data)){
    showSyncStatus("conflict");
    return;
  }
  const legacy=(await ref.get({source:"server"})).data();
  guardScaledOwner(owner);
  validateCashlyData(legacy?.data);
  const base={data:legacy.data,profile:legacy.name||"",revision:legacy.cashlyRevision||0};
  const restored={version:1,base,data:base.data,profile:base.profile,hasLocal:true,token:crypto.randomUUID()};
  persistSyncRecord(DK,restored);
  guardScaledOwner(owner);
  if(!await CashlyLedgerDevice.replace(owner,record.token,{token:restored.token,scaled:false}))
    throw Object.assign(Error("Device ledger changed"),{ledgerConflict:true});
  guardScaledOwner(owner);
  cachedScaledLedgers.delete(owner);
  syncSeenToken=restored.token;
  D=structuredClone(base.data);
  ensureAccounts();
  redrawSyncedLedger();
  finishCashlySync(owner);
}
async function syncScaled(ref,proposed,first,resolution){
  const owner=ref.id,guard=()=>guardScaledOwner(owner),equal=cashlySyncModel.equal;
  const displayed=structuredClone(D);
  guard();
  if(first?.phase==="rolledBack"&&proposed.scaled)return returnToLegacy(ref,proposed,first);
  if(first?.phase!=="active"){showSyncStatus("migration");return;}
  if(first.operation?.id&&proposed.operation!==first.operation.id){showSyncStatus("bulk");return;}
  if(proposed.operation&&first.abandonedOperations?.includes(proposed.operation)&&!resolution){
    const {base:remote}=await CashlyLedger.read(ref,proposed.base,guard,first);
    syncConflict={remote,conflicts:["An interrupted bulk write was released. Review the device and cloud copies."]};
    showSyncStatus("conflict");
    return;
  }
  if(proposed.base?.scaled&&proposed.base.generation!==first.generation){
    showSyncStatus("conflict");
    return;
  }
  // Shape and ordering are canonicalized before the first migrated three-way merge.
  const base=proposed.base?.scaled?proposed.base:proposed.base?{...proposed.base,data:scaledProfile(proposed.base.data)}:
    first.enrolled&&proposed.hasLocal?{data:scaledProfile(emptyD()),profile:"",revision:0}:null;
  const local=proposed.scaled?proposed.data:scaledProfile(proposed.data);
  const record={...proposed,base,data:local};
  const {base:remote,state}=await CashlyLedger.read(ref,base,guard,first,count=>{
    if(count>=750&&!cashlyLocalWrites)showSyncStatus("loading","Loading cloud ledger · "+count.toLocaleString("en-IN")+" records");
  });
  guard();
  if(!remote||state?.phase!=="active"){showSyncStatus("migration");return;}
  if(state.operation?.id&&state.operation.id!==record.operation){showSyncStatus("bulk");return;}
  let merged=first.enrolled&&remote.revision===1&&!remote.data.accounts
    ?{data:proposed.hasLocal?local:scaledProfile(emptyD()),profile:proposed.profile||remote.profile}
    :cashlySyncModel.decide(record,remote);
  if(resolution){
    if(remote.generation!==resolution.remote.generation||remote.revision!==resolution.remote.revision||
       !equal(remote.data,resolution.remote.data))merged={conflicts:["Cloud data changed again"]};
    else merged=resolution.choice==="remote"?remote:{data:local,profile:record.profile};
  }
  if(merged.conflicts?.length){
    syncConflict={conflicts:merged.conflicts,remote};
    showSyncStatus("conflict");
    return;
  }
  // Keep a durable full local intent before making the first remote write.
  let current=scaledRecord(owner);
  if((current||readSyncRecord(DK)).token!==proposed.token)return "retry";
  const desired=CashlyLedger.flatten(merged.data);
  const confirmed=CashlyLedger.flatten(remote.data);
  let edits=CashlyLedger.changes(confirmed,desired,equal);
  const initialPage=CashlyLedger.boundedPage(owner,edits);
  const priorOperation=state.abandonedOperations?.includes(record.operation)?null:record.operation;
  const operation=priorOperation||(initialPage.length<edits.length?crypto.randomUUID():null);
  if(!current||current.operation!==operation||!equal(current.data,merged.data)||current.profile!==merged.profile){
    const next={...record,scaled:true,data:merged.data,profile:merged.profile,base:remote,operation,token:crypto.randomUUID()};
    await replaceScaled(owner,current?.token??null,next);
    current=next;
  }
  // Freeze the baseline during writes so local edits can be reconciled if they arrive mid-commit.
  const intended=current.data;
  let control=state;
  while(edits.length||control.profile!==merged.profile||control.operation){
    guard();
    if(scaledRecord(owner).token!==current.token){
      await retainScaledProgress(owner,current,intended,displayed,remote,control,confirmed);
      return "retry";
    }
    const part=CashlyLedger.boundedPage(owner,edits);
    const remaining=edits.length-part.length;
    const next=await CashlyLedger.write(db,ref,control,part,merged.profile,guard,remaining?{id:operation}:null);
    if(!next){
      await retainScaledProgress(owner,current,intended,displayed,remote,control,confirmed);
      return "retry";
    }
    control=next;
    CashlyLedger.apply(confirmed,part);
    edits=edits.slice(part.length);
  }
  return retainScaledProgress(owner,current,intended,displayed,remote,control,confirmed,true);
}
async function retainScaledProgress(owner,original,intended,displayed,remote,control,confirmed,done=false){
  guardScaledOwner(owner);
  const current=scaledRecord(owner);
  const data=control.revision===remote.revision?remote.data:CashlyLedger.dataOf(confirmed);
  const base={data,profile:control.profile,revision:control.revision,generation:control.generation,scaled:true};
  // Every successful page is represented by the new baseline. New local edits remain pending.
  const clean=current.token===original.token;
  const local=clean&&done?data:current.data;
  if(!done&&control.revision===remote.revision)return;
  const equal=cashlySyncModel.equal;
  const alreadyStored=done&&clean&&!current.operation&&current.base?.revision===base.revision&&
    current.base.generation===base.generation&&current.profile===base.profile&&
    equal(current.data,local)&&equal(current.base.data,base.data);
  let next=current;
  if(!alreadyStored){
    next={...current,base,data:local,profile:clean&&done?control.profile:current.profile,
      operation:done?null:current.operation,token:crypto.randomUUID()};
    await replaceScaled(owner,current.token,next);
  }
  if(scaledRecord(owner).token!==next.token)return "retry";
  // A durable no-op can still need to publish the ledger. Compare after the IndexedDB wait.
  const redraw=!equal(D,local);
  const living=redraw&&!equal(D,displayed)&&!equal(D,original.data)&&!equal(D,intended)&&!equal(D,current.data);
  if(living){
    if(done&&clean)showSyncStatus("pending");
  }else{
    const profileChanged=ad&&next.profile&&ad.name!==next.profile;
    if(profileChanged){ad.name=next.profile;persistCashlyProfile();}
    if(redraw){D=structuredClone(local);ensureAccounts();}
    if(redraw||profileChanged)redrawSyncedLedger();
    if(done&&clean)finishCashlySync(owner);
  }
  if(!clean)return "retry";
}
