/* The backend obtains the UID from the Firebase session. The browser sends only an action. */
const cashlyDeletingOwners=new Set();
const cashlyAccountEndpoint="https://asia-south1-moneyflow-vkstech.cloudfunctions.net/cashlyAccountAction";
function accountActionEndpoint(){
  if(["127.0.0.1","localhost"].includes(location.hostname)&&window.CASHLY_ACCOUNT_ACTION_ENDPOINT){
    const endpoint=new URL(window.CASHLY_ACCOUNT_ACTION_ENDPOINT);
    if(endpoint.protocol==="http:"&&endpoint.hostname==="127.0.0.1")return endpoint.href;
  }
  const project=typeof firebase!=="undefined"?firebase.app().options.projectId:"";
  return /^[a-z][a-z0-9-]{4,29}$/.test(project)? "https://asia-south1-"+project+".cloudfunctions.net/cashlyAccountAction":cashlyAccountEndpoint;
}
async function requestCashlyAccountAction(action){
  const user=auth?.currentUser,owner=user?.uid;
  if(!owner||uid!==owner)throw Error("Sign in to your Cashly account.");
  const token=await user.getIdToken(true);
  if(uid!==owner||auth.currentUser?.uid!==owner)throw Error("The active account changed.");
  const response=await fetch(accountActionEndpoint(),{
    method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify(action==="delete"?{action,confirm:"DELETE"}:{action}),
    signal:AbortSignal.timeout(16000),redirect:"error",cache:"no-store"
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok){
    const messages={REAUTHENTICATE:"Sign out and sign in again, then return here within five minutes.",
      SIGN_IN_REQUIRED:"Sign in with your existing Cashly account.",
      MIGRATION_IN_PROGRESS:"Wait for ledger migration to finish before requesting deletion.",
      MIGRATION_REVIEW_REQUIRED:"This ledger needs operator review before migration.",
      SERVICE_DISABLED:"Account service is unavailable. Contact Cashly support for verified assistance.",
      ACCOUNT_REMOVAL_PENDING:"This account has a deletion request in progress."};
    throw Error(messages[result.code]||"Unable to complete the request. Try again.");
  }
  if(uid!==owner||auth.currentUser?.uid!==owner)throw Error("The active account changed.");
  return result;
}
function rDeleteCashlyAccount(){
  return v7Back("Delete Cashly account","account")+
    '<section class="wk-card"><h2>Delete your account and data</h2>'+
    '<p>Signed in as '+esc(auth?.currentUser?.email||auth?.currentUser?.phoneNumber||ad?.name||"this Cashly account")+'</p>'+
    '<p>This requests deletion of your Firebase sign-in, synchronized ledger, uploaded documents and migration backup. Download any records you want to keep first.</p>'+
    '<p>You must have signed in within the last five minutes. Sign in again with your usual method if needed.</p>'+
    '<button type="button" class="cashly-action" onclick="reauthenticateForCashlyDeletion()">Sign in again</button>'+
    '<form data-cashly-delete-form onsubmit="submitCashlyDeletion(event)"><label>Type DELETE to confirm <input class="inp" name="confirmation" required autocomplete="off" autocapitalize="characters" pattern="DELETE"></label>'+
    '<button class="cashly-action" type="submit">Request account deletion</button>'+
    '<p role="status" class="ledger-error" id="cashly-account-action-status"></p></form></section>';
}
async function reauthenticateForCashlyDeletion(){
  if(!confirm("Sign out to sign in again and verify your account?"))return;
  sessionStorage.setItem("cashly_account_route",uid);
  await logout();
}
async function submitCashlyDeletion(event){
  event.preventDefault();
  const form=event.target,owner=uid;
  if(new FormData(form).get("confirmation")!=="DELETE"||!syncOwner(owner))return;
  const status=form.querySelector('[role="status"]');
  await cashlyFormSave(form,async ()=>{
    status.textContent="Verifying your identity…";
    try{
      const result=await requestCashlyAccountAction("delete");
      if(!["queued","running","complete","review"].includes(result.state))throw Error("Cashly could not verify the request.");
      await eraseCashlyDevice(owner);
      return true;
    }catch(error){
      if(form.isConnected)status.textContent=error.message;
      return false;
    }
  });
}
async function startCashlyLedgerMigration(){
  const owner=uid;
  if(!syncOwner(owner)||!confirm("Move your existing cloud ledger to the new layout? Cashly will retain a private backup and verify counts and totals before switching."))return;
  try{
    await cloudLoad();
    const record=readSyncRecord(DK);
    if(!syncOwner(owner)||!record.base||!cashlySyncModel.equal(record.data,record.base.data)||syncStatus!=="synced")
      throw Error("Finish synchronizing this ledger before requesting migration.");
    const response=await requestCashlyAccountAction("migrate");
    if(!["complete","queued","running","review"].includes(response.state))throw Error("Cashly could not verify the request.");
    toast(response.state==="complete"?"Cloud ledger is already enrolled":response.state==="review"?"Migration needs operator review":"Migration requested. Keep your existing backup until Cashly finishes verification.");
    cloudLoad();
  }catch(error){if(syncOwner(owner))toast(error.message);}
}
function cashlyOwnerStorageKey(key,owner){
  const base="mf_data_v5_"+owner;
  const ownerKeys=["mf_auth_","mf_custom_cats_","cashly_sms_v82_","cashly_launch_","cashly_hide_income_",
    "cashly_learn_saved_","cashly_learn_prefs_","cashly_learn_alerts_",
    "cashly_learn_seen_articles_","cashly_learn_seen_videos_"];
  return key===base||key===base+"_v81"||key.startsWith(base+"_recovery_")||key.startsWith("cashly_intent_"+owner+"~")||
    ownerKeys.some(prefix=>key===prefix+owner);
}
async function eraseCashlyDevice(owner){
  if(!owner||auth.currentUser?.uid!==owner||cashlyDeletingOwners.has(owner))return;
  cashlyDeletingOwners.add(owner);
  let clean=true;
  try{
    await Promise.allSettled([cashlyDeviceChanges.get(owner),scaledSaveQueues.get(owner)]);
    const ops=[CashlyLedgerDevice.erase(owner)];
    if(SmsBridge.isNative())ops.push(SmsBridge.call("erase",{owner}));
    const results=await Promise.allSettled(ops);
    clean=results.every(result=>result.status==="fulfilled");
    cachedScaledLedgers.delete(owner);
    cashlyFailedIntents.delete(owner);
    for(let index=localStorage.length-1;index>=0;index--){
      const key=localStorage.key(index);
      if(key&&cashlyOwnerStorageKey(key,owner))localStorage.removeItem(key);
    }
    for(const key of ["mf_auth","mf_bio_user"]){
      try{
        const legacy=JSON.parse(localStorage.getItem(key)||"null");
        if(legacy&&(legacy.uid===owner||(ad?.uid===owner&&
          ((ad.email&&ad.email===legacy.email)||(ad.phone&&ad.phone===legacy.phone))))){
          localStorage.removeItem(key);
          if(key==="mf_bio_user")localStorage.removeItem("mf_bio_id");
        }
      }catch(_){clean=false;}
    }
    sessionStorage.removeItem("cashly_account_route");
  }catch(_){clean=false;}
  if(auth.currentUser?.uid!==owner)return;
  try{await auth.signOut();}
  catch(_){if(uid===owner)clearCashlySession();}
  if(uid&&uid!==owner)return;
  safeRL();
  const note=$("cashly-account-notice");
  if(note){
    note.textContent=clean?"Account deletion requested. The data cached by Cashly on this device was removed.":
      "Account deletion requested. Clear Cashly’s site or app storage on this device to finish local cleanup.";
    note.hidden=false;
  }
}
async function checkCashlyDeletion(owner){
  if(!syncOwner(owner)||!db?.collection)return false;
  try{
    const mark=await db.collection("cashlyDeletedOwners").doc(owner).get({source:"server"});
    if(!syncOwner(owner)||!mark.exists||!mark.data()?.deleted)return false;
    await eraseCashlyDevice(owner);
    return true;
  }catch(_){return false;}
}
