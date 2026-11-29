/* Automatic SMS tracking uses the Android queue. Paste and share remain available on the web. */
var SmsBridge={
  isNative:function(){
    var cap=window.Capacitor;
    return cap?.getPlatform?.()==="android"&&cap?.isPluginAvailable?.("SmsInbox")===true;
  },
  call:function(method,args){
    if(!this.isNative())return Promise.reject(Error("Android SMS tracking unavailable"));
    return window.Capacitor.Plugins.SmsInbox[method](args||{});
  },
  pause:function(owner){
    if(!owner||!this.isNative())return Promise.resolve();
    return this.call("pause",{owner});
  }
};
var smsOperation=null;
function smsOwner(owner){return !!owner&&syncOwner(owner)&&!$("AS").classList.contains("hidden")}
function smsState(owner){
  var empty={review:{},ignored:{},mappings:{},categories:{},lastDetected:0};
  return {...empty,...JSON.parse(localStorage.getItem("cashly_sms_v82_"+owner)||"{}")};
}
function saveSmsState(owner,state){localStorage.setItem("cashly_sms_v82_"+owner,JSON.stringify(state))}
async function smsDigest(value){
  var digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
}
async function smsTransaction(event,fields){
  var type=fields.type,accountId=fields.accountId,to=type==="transfer"?fields.toAccountId:"";
  var transactionRef=event.reference||"";
  var identity=transactionRef&&type!=="transfer"?
    JSON.stringify([type,event.kind,accountId,fields.amountPaise,transactionRef]):event.eventId;
  return {id:"sms_"+await smsDigest(identity),smsEventId:event.eventId,transactionRef,financialKind:event.kind,
    type,accountId,toAccountId:to,amount:fields.amountPaise/100,currency:"INR",date:fields.date,
    createdAt:event.messageTimestamp||Date.now(),transactionTime:event.time||"",category:fields.category,
    note:fields.note,tags:["sms-tracked"],excluded:false,provenance:"sms"};
}
function commitSmsBatch(owner,records){
  if(!smsOwner(owner)||!records.length)return false;
  var previous=D.transactions,existing=new Set(previous.map(item=>item.id));
  var added=records.filter(item=>!existing.has(item.id)&&existing.add(item.id));
  if(!added.length)return true;
  D.transactions=added.concat(previous);
  if(sv())return true;
  D.transactions=previous;
  return false;
}
async function drainSmsQueue(owner){
  if(!smsOwner(owner)||!SmsBridge.isNative()||smsOperation)return;
  smsOperation=owner;
  try{
    // Read one immutable owner lease per scan. Stop immediately if the app switches or locks.
    var status=await SmsBridge.call("status",{owner});
    if(!smsOwner(owner)||!status.enabled||status.permission!=="granted")return;
    for(var page=0;page<4&&smsOwner(owner);page++){
      var messages=(await SmsBridge.call("pending",{owner})).messages||[];
      if(!messages.length||!smsOwner(owner))break;
      var state=smsState(owner),token=syncSeenToken,base=D.transactions,staged=[],ack=[],autoIds=[];
      var baselineKnown=!!readSyncRecord(DK).base||syncStatus==="synced";
      for(var message of messages){
        if(!smsOwner(owner)||syncSeenToken!==token)return;
        if(!/^[0-9a-f]{64}$/.test(message.eventId))continue;
        var event=CashlySms.parse(message.body,{sender:message.address,timestamp:message.date});
        if(!event||state.ignored[message.eventId]||state.review[message.eventId]){ack.push(message.eventId);continue;}
        event.eventId=message.eventId;event.historical=!!message.historical;
        state.lastDetected=Math.max(state.lastDetected,message.date||0);
        var mapped=state.mappings[event.sourceKey];
        if(!getAccounts().some(account=>account.id===mapped))mapped="";
        var result=CashlySms.decide(event,mapped,base.concat(staged));
        if(result==="duplicate"){ack.push(message.eventId);continue;}
        if(result==="record"&&baselineKnown&&getCurrency()==="INR"){
          var fields={type:event.type,accountId:mapped,amountPaise:event.amountPaise,date:event.date,
            category:state.categories[event.merchantKey]||event.category,note:event.merchant||"Bank SMS"};
          staged.push(await smsTransaction(event,fields));
          autoIds.push(event.eventId);
        }else{state.review[message.eventId]=event;ack.push(message.eventId);}
      }
      if(!smsOwner(owner)||syncSeenToken!==token)return;
      saveSmsState(owner,state);
      if(staged.length&&commitSmsBatch(owner,staged))ack.push(...autoIds);
      if(ack.length&&smsOwner(owner))await SmsBridge.call("acknowledge",{owner,ids:ack});
      if(ack.length<messages.length)break;
    }
  }finally{if(smsOperation===owner)smsOperation=null}
}
async function resumeSmsTracking(){
  var owner=uid;
  if(!smsOwner(owner)||!SmsBridge.isNative())return;
  try{await SmsBridge.call("reconcile",{owner});await drainSmsQueue(owner);}
  catch(error){if(cV==="smsTracking")toast("SMS reconciliation is unavailable. The inbox is retained.");}
  if(cV==="smsTracking")refreshSmsTracking();
}
async function setSmsTracking(enabled){
  var owner=uid;
  if(!smsOwner(owner)||!SmsBridge.isNative())return;
  try{
    if(enabled){
      if(!confirm("Allow Cashly to read and receive SMS to detect financial transactions? Message text is processed on this device. Only confirmed or approved transaction details enter your Cashly ledger."))return;
      var permission=await SmsBridge.call("requestPermission");
      if(!smsOwner(owner))return;
      if(permission.status!=="granted"){toast("SMS permission denied");return;}
      await SmsBridge.call("enable",{owner});
      if(!smsOwner(owner)){await SmsBridge.pause(owner);return;}
    }else await SmsBridge.pause(owner);
  }catch(error){toast("Unable to change SMS tracking");}
  finally{refreshSmsTracking();}
}
async function rescanSms(event){
  event.preventDefault();
  var owner=uid,days=Number(new FormData(event.target).get("days"));
  if(!smsOwner(owner)||!SmsBridge.isNative()||![0,30,90,365,-1].includes(days))return;
  if(days!==0&&!confirm("Review older SMS for this Cashly account? Historical matches will stay in review."))return;
  try{await SmsBridge.call("rescan",{owner,days});toast("Inbox scan scheduled");}
  catch(error){toast("Enable tracking and allow SMS access before scanning");}
  refreshSmsTracking();
}
function rSmsTracking(){
  return v7Back("Automatic SMS tracking","preferences")+
    '<div id="smsTrackingStatus" aria-live="polite"></div>'+
    preferenceGroup("Privacy",'<p class="v7-sub sms-privacy">Message text stays on this device. Approved transaction details sync with your Cashly account. Android permissions can be removed in system settings.</p>'+
      preferenceRow("sms","Paste bank SMS","Review a message without granting permissions","openSMSImport()")+
      preferenceRow("book","Report undetected SMS","Share only a redacted pattern with support","location.href=\'support.html\'"));
}
function smsTimestamp(value){return value?new Date(value).toLocaleString("en-IN"):"None yet"}
async function refreshSmsTracking(){
  var root=$("smsTrackingStatus"),owner=uid;
  if(!root||!root.isConnected)return;
  var status={supported:false,enabled:false,permission:"unavailable",pending:0,lastScan:0};
  try{if(smsOwner(owner)&&SmsBridge.isNative())status=await SmsBridge.call("status",{owner});}
  catch(error){status={...status,permission:"unavailable"};}
  if(root!==$("smsTrackingStatus")||owner!==uid)return;
  try{
    var state=owner?smsState(owner):{review:{},mappings:{},lastDetected:0};
    var review=Object.values(state.review),mapped=Object.entries(state.mappings);
    var base=owner?readSyncRecord(DK).base?.data?.transactions||[]:[];
    var synced=new Set(base.map(item=>item.id)),waiting=D.transactions.filter(item=>item.smsEventId&&!synced.has(item.id)).length;
    var active=status.enabled&&status.permission==="granted";
    var heading=!status.supported?"Android SMS tracking unavailable":active?"Tracking active":status.enabled?"SMS access denied or revoked":"Tracking paused";
    root.innerHTML=preferenceGroup("On this device",
      '<div class="sms-status"><strong>'+esc(heading)+'</strong><dl><dt>Permission</dt><dd>'+esc(status.permission)+'</dd>'+
      '<dt>Last completed inbox scan</dt><dd>'+esc(smsTimestamp(status.lastScan))+'</dd><dt>Last financial message</dt><dd>'+esc(smsTimestamp(state.lastDetected))+'</dd>'+
      '<dt>Native queue</dt><dd>'+status.pending+'</dd><dt>Pending review</dt><dd>'+review.length+'</dd><dt>Awaiting sync</dt><dd>'+waiting+'</dd></dl>'+
      (status.supported?'<button class="cashly-action" onclick="setSmsTracking('+!status.enabled+')">'+(status.enabled?'Pause tracking':'Enable tracking')+'</button>'+
        (status.enabled&&!active?'<button class="cashly-action" onclick="setSmsTracking(true)">Allow SMS access</button>':''):'')+'</div>')+
      (active?'<form class="cashly-settings-form" onsubmit="rescanSms(event)"><label>Inbox range<select name="days"><option value="0">Since last scan</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option><option value="-1">All available history</option></select></label><button class="cashly-action">Rescan SMS</button></form>':'')+
      preferenceGroup("Detected account mappings",mapped.map(([key,id])=>'<div class="sms-status"><strong>'+esc(key.replaceAll("|"," · "))+'</strong> · '+
        esc(getAccounts().find(account=>account.id===id)?.name||"Account removed")+' <button class="cashly-action" data-key="'+esc(key)+'" onclick="removeSmsMapping(this.dataset.key)">Remove mapping</button></div>').join("")||'<p class="v7-sub sms-privacy">Approve a mapping when reviewing a message.</p>')+
      preferenceGroup("Review detected transactions",review.slice(0,120).map(event=>'<div class="cashly-account-item">'+
        preferenceRow("sms",event.merchant||event.kind,(event.amountPaise?"₹"+(event.amountPaise/100).toFixed(2):"Check amount")+
          " · "+(event.date||"Date unknown")+(event.historical?" · Historical":""),"editSmsReview('"+event.eventId+"')")+
        '</div>').join("")||'<p class="v7-sub sms-privacy">No messages to review.</p>');
  }catch(error){root.textContent="SMS tracking details could not be read. Pending messages have been retained.";}
}
function removeSmsMapping(key){
  if(!smsOwner(uid))return;
  var state=smsState(uid);delete state.mappings[key];saveSmsState(uid,state);refreshSmsTracking();
}
function editSmsReview(id){
  var owner=uid;
  if(!smsOwner(owner))return;
  var state=smsState(owner),item=state.review[id];
  if(!item)return;
  var types=["expense","income","transfer"],isTransfer=["card-settlement","own-transfer","cash-withdrawal"].includes(item.kind);
  var initialType=isTransfer?"transfer":item.type;
  var accounts=getAccounts();
  function options(entries,selected){return '<option value="">Choose</option>'+entries.map(([value,label])=>
    '<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+esc(label)+'</option>').join("");}
  var cats=new Map(eCats().concat(iCats()).map(category=>[category.id,category.l]));
  cats.set("transfer","Transfer");
  var dialog=document.createElement("dialog");dialog.className="ledger-dialog";dialog.dataset.cashlyOwnedDialog="";
  dialog.innerHTML='<form class="cashly-settings-form"><div class="ledger-heading"><h2>Review bank SMS</h2><button class="cashly-action" type="button" onclick="this.closest(\'dialog\').close()">Close</button></div>'+
    '<p>'+esc([item.sender,item.sourceType,item.masked?"••"+item.masked:"",item.kind,item.reference].filter(Boolean).join(" · "))+'</p>'+
    '<label>Amount (INR)<input name="amount" inputmode="decimal" value="'+(item.amountPaise?item.amountPaise/100:"")+'" required></label>'+
    '<label>Date<input name="date" type="date" value="'+esc(item.date)+'" required></label>'+
    '<label>Type<select name="type" required>'+options(types.map(type=>[type,type]),initialType)+'</select></label>'+
    '<label>Account<select name="account" required>'+options(accounts.map(account=>[account.id,account.name]),state.mappings[item.sourceKey])+'</select></label>'+
    '<label>Destination account for transfers<select name="destination">'+options(accounts.map(account=>[account.id,account.name]))+'</select></label>'+
    '<label>Category<select name="category" required>'+options([...cats],isTransfer?"transfer":item.category)+'</select></label>'+
    '<label>Merchant or note<input name="note" maxlength="120" value="'+esc(item.merchant)+'"></label>'+
    (item.sourceKey?'<label><span><input type="checkbox" name="remember"> Remember sender and masked account</span></label>':'')+
    (item.merchantKey?'<label><span><input type="checkbox" name="categorize"> Remember merchant category</span></label>':'')+
    '<p role="alert"></p><button class="cashly-action" type="submit">Record transaction</button><button class="cashly-action" type="button" data-ignore>Ignore message</button></form>';
  var form=dialog.querySelector("form"),error=form.querySelector('[role="alert"]');
  form.addEventListener("submit",async function(event){
    event.preventDefault();
    if(!smsOwner(owner))return;
    if(getCurrency()!=="INR"){error.textContent="Set the ledger display currency to INR before recording this SMS.";return;}
    var data=new FormData(form),type=String(data.get("type")),amountPaise=CashlySms.paise(data.get("amount")),date=String(data.get("date"));
    var accountId=String(data.get("account")),toAccountId=String(data.get("destination")),category=String(data.get("category"));
    if(!types.includes(type)||!amountPaise||!/^\d{4}-\d\d-\d\d$/.test(date)||!cats.has(category)||
      !getAccounts().some(a=>a.id===accountId)||(type==="transfer"&&(toAccountId===accountId||!getAccounts().some(a=>a.id===toAccountId)))){
      error.textContent="Check amount, date, category and accounts.";return;
    }
    var transaction=await smsTransaction(item,{type,amountPaise,date,accountId,toAccountId,category,note:String(data.get("note")).trim()});
    if(!smsOwner(owner))return;
    if(!commitSmsBatch(owner,[transaction])){error.textContent="The ledger could not be saved. This review is still pending.";return;}
    var latest=smsState(owner);delete latest.review[id];
    if(item.sourceKey&&data.has("remember"))latest.mappings[item.sourceKey]=accountId;
    if(item.merchantKey&&data.has("categorize"))latest.categories[item.merchantKey]=category;
    try{saveSmsState(owner,latest);dialog.close();refreshSmsTracking();}
    catch(problem){error.textContent="The transaction was saved. Retry to update the review list.";}
  });
  form.querySelector("[data-ignore]").onclick=function(){
    if(!smsOwner(owner))return;
    var latest=smsState(owner);delete latest.review[id];latest.ignored[id]=true;
    saveSmsState(owner,latest);dialog.close();refreshSmsTracking();
  };
  document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
}
