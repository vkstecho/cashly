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
function smsLedgerReady(owner){
  return smsOwner(owner)&&(cashlyLedgerReady||window.CASHLY_DEVICE_TEST===true)&&
    syncStatus!=="migration"&&syncStatus!=="bulk";
}
function smsRememberedCategory(state,event){
  if(!event.merchantKey)return "";
  const stored=state.categories[event.type+":"+event.merchantKey]||state.categories[event.merchantKey];
  const choices=event.type==="income"?iCats():eCats();
  return choices.some(item=>item.id===stored)?stored:"";
}
function smsState(owner){
  var empty={review:{},ignored:{},mappings:{},categories:{},lastDetected:0,recorded:0,duplicates:0};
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
    merchant:fields.note&&fields.note!=="Bank SMS"?fields.note:"",note:"",smsIssuer:event.issuer||"",
    ...(Number.isSafeInteger(event.balancePaise)?{observedBalance: event.balancePaise/100,balanceObservedAt:event.messageTimestamp}:{}),
    tags:["sms-tracked"],excluded:false,provenance:"sms"};
}
async function commitSmsBatch(owner,records){
  if(!smsOwner(owner)||!records.length)return false;
  const saved=await changeCashlyData(draft=>{
    const existing=new Set(draft.transactions.map(item=>item.id));
    const added=records.filter(item=>!existing.has(item.id)&&existing.add(item.id));
    draft.transactions=added.concat(draft.transactions);
  });
  if(saved&&smsOwner(owner)&&["spends","home","weekly","reports","budgets","transactions","accountsSources","creditCards"].includes(cV))rC(true);
  return saved;
}
async function drainSmsQueue(owner){
  if(!smsLedgerReady(owner)||!SmsBridge.isNative()||smsOperation)return;
  smsOperation=owner;
  let continueDrain=false;
  try{
    // Read one immutable owner lease per scan. Stop immediately if the app switches or locks.
    var status=await SmsBridge.call("status",{owner});
    if(!smsLedgerReady(owner)||!status.enabled||status.permission!=="granted")return;
    let knownLedger=null,indexed=null;
    for(var page=0;page<12&&smsLedgerReady(owner);page++){
      // Finish the previous page's cloud sync before starting another local commit.
      // Both can update the same IndexedDB snapshot. Offline scans use the loaded device ledger.
      if(navigator.onLine)await cashlyWrites.get(owner)?.task;
      if(!smsLedgerReady(owner))break;
      var messages=(await SmsBridge.call("pending",{owner})).messages||[];
      if(!messages.length||!smsLedgerReady(owner))break;
      var state=smsState(owner),token=syncSeenToken,staged=[],ack=[],autoIds=[];
      if(knownLedger!==D.transactions){indexed=CashlySms.index(D.transactions);knownLedger=D.transactions;}
      const matchesLedger=()=>{
        if(!smsLedgerReady(owner))return false;
        if(syncSeenToken===token)return true;
        // This page was classified against an older ledger. Read it again before acknowledging.
        continueDrain=true;
        return false;
      };
      for(var message of messages){
        if(!matchesLedger())return;
        if(!/^[0-9a-f]{64}$/.test(message.eventId))continue;
        var event=message.event?{...message.event}:CashlySms.parse(message.body,{sender:message.address,timestamp:message.date});
        if(event&&message.event){
          event.merchantKey=CashlySms.merchantKey(event.merchant);
          event.category=CashlySms.categoryFor(event.type,event.merchant,event.salary===true);
        }
        if(!event||state.ignored[message.eventId]||state.review[message.eventId]){ack.push(message.eventId);continue;}
        event.eventId=message.eventId;event.historical=!!message.historical;
        state.lastDetected=Math.max(state.lastDetected,message.date||0);
        var mapped=state.mappings[event.sourceKey]||["T","S","G"].map(suffix=>state.mappings[String(event.sourceKey||"").replace("|","-"+suffix+"|")]).filter(Boolean);
        if(Array.isArray(mapped))mapped=new Set(mapped).size===1?mapped[0]:undefined;
        if(!getAccounts().some(account=>account.id===mapped))mapped="";
        var result=CashlySms.decide(event,mapped,indexed);
        if(result==="duplicate"){state.duplicates++;ack.push(message.eventId);continue;}
        if(result==="record"&&getCurrency()==="INR"){
          var fields={type:event.type,accountId:mapped,amountPaise:event.amountPaise,date:event.date,
            category:smsRememberedCategory(state,event)||event.category,note:event.merchant||"Bank SMS"};
          const transaction=await smsTransaction(event,fields);
          indexed.add(transaction);
          staged.push(transaction);
          autoIds.push(event.eventId);
        }else{state.review[message.eventId]=event;ack.push(message.eventId);}
      }
      if(!matchesLedger())return;
      saveSmsState(owner,state);
      if(staged.length&&await commitSmsBatch(owner,staged)){
        if(!smsOwner(owner))return;
        knownLedger=D.transactions;
        state.recorded+=staged.length;
        saveSmsState(owner,state);
        ack.push(...autoIds);
      }
      if(ack.length&&smsOwner(owner))await SmsBridge.call("acknowledge",{owner,ids:ack});
      if(ack.length<messages.length)break;
      if(page===11)continueDrain=true;
    }
  }finally{
    if(smsOperation===owner)smsOperation=null;
    if(continueDrain&&smsLedgerReady(owner))setTimeout(()=>drainSmsQueue(owner).catch(()=>{}),250);
  }
}
async function resumeSmsTracking(){
  var owner=uid;
  if(!smsLedgerReady(owner)||!SmsBridge.isNative())return;
  try{await SmsBridge.call("reconcile",{owner});await drainSmsQueue(owner);}
  catch(error){if(cV==="smsTracking")toast("SMS reconciliation is unavailable. The inbox is retained.");}
  refreshSmsViews();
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
function smsRangeFields(){
  return '<label>Inbox range<select name="days" onchange="this.form.querySelector(\'.sms-custom\').hidden=this.value!==\'-2\'">'+
    [[0,"Since last scan"],[7,"Last 7 days"],[30,"Last 30 days"],[90,"Last 90 days"],[365,"Last year"],[-2,"Custom date range"],[-1,"All available history"]]
      .map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join("")+'</select></label>'+
    '<div class="sms-custom" hidden><label>From<input type="date" name="from" max="'+tdy()+'"></label>'+
    '<label>Through<input type="date" name="through" max="'+tdy()+'"></label></div>';
}
async function rescanSms(event){
  event.preventDefault();
  var owner=uid,form=new FormData(event.target),days=Number(form.get("days"));
  if(!smsOwner(owner)||!SmsBridge.isNative()||![0,7,30,90,365,-1,-2].includes(days))return;
  var args={owner,days};
  if(days===-2){
    var from=form.get("from"),to=form.get("through");
    if(!from||!to||from>to||to>tdy()){toast("Select a valid date range through today.");return;}
    args.start=Date.parse(from+"T00:00:00");args.end=Date.parse(to+"T23:59:59.999");
  }
  if(days!==0&&!confirm("Review older SMS for this Cashly account? Historical matches will stay in review."))return;
  try{
    await SmsBridge.call("rescan",args);
    var state=smsState(owner);state.recorded=0;state.duplicates=0;saveSmsState(owner,state);
    toast("Inbox scan scheduled");
  }catch(error){toast("Enable tracking and allow SMS access before scanning");}
  refreshSmsViews();
}
function rSmsTracking(){
  return v7Back("Automatic SMS tracking","preferences")+
    '<div id="smsTrackingStatus" aria-live="polite"></div>'+
    preferenceGroup("Setup",'<ol class="sms-steps"><li>Enable tracking and grant SMS access.</li>'+
      '<li>Rescan a range of your choice to find financial messages.</li>'+
      '<li>Review a candidate and approve its sender and masked account mapping.</li></ol>')+
    preferenceGroup("Privacy",'<p class="v7-sub sms-privacy">Message text stays on this device. Approved ledger entries can sync with your Cashly account. You can revoke SMS permission in Android settings.</p>'+
      preferenceRow("sms","Paste bank SMS","","openSMSImport()")+
      preferenceRow("book","Report undetected SMS","","sV(\'smsReview\')"));
}
function rSmsRescan(){
  return v7Back("Rescan SMS inbox","smsTracking")+(SmsBridge.isNative()
    ?'<form class="cashly-settings-form" onsubmit="rescanSms(event)">'+smsRangeFields()+
      '<button class="cashly-action">Rescan SMS</button></form><div id="smsScanProgress" aria-live="polite"></div>'
    :preferenceGroup("Inbox access",'<p class="v7-sub sms-privacy">The Android app can scan authorized SMS. You can paste a message or preview a statement here.</p>'+
      preferenceRow("sms","Paste bank SMS","","openSMSImport()")+preferenceRow("document","Import data","","sV(\'importData\')")));
}
function rSmsReview(){
  return v7Back("Report undetected SMS","account")+(SmsBridge.isNative()
    ?'<form class="cashly-settings-form" onsubmit="event.preventDefault();renderSmsReviewList()">'+
      '<label>Search financial candidates<input type="search" name="query" oninput="renderSmsReviewList()"></label>'+
      '<label>Sender<select name="sender" onchange="renderSmsReviewList()"><option value="">All senders</option>'+
      [...new Set(Object.values(smsState(uid).review).map(item=>item.sender).filter(Boolean))].sort()
        .map(name=>'<option>'+esc(name)+'</option>').join("")+'</select></label>'+
      '<div class="cashly-form-row"><label>From<input name="from" type="date" onchange="renderSmsReviewList()"></label>'+
      '<label>Through<input name="to" type="date" onchange="renderSmsReviewList()"></label></div></form><div id="smsReviewList"></div>'
    :preferenceGroup("Inbox access",'<p class="v7-sub sms-privacy">Chrome and installed PWAs cannot read the Android inbox. Paste a financial SMS or preview a statement to add a missing transaction.</p>'+
      preferenceRow("sms","Paste bank SMS","","openSMSImport()")+preferenceRow("document","Import data","","sV(\'importData\')")));
}
function renderSmsReviewList(){
  var root=$("smsReviewList");
  if(!root||!smsOwner(uid))return;
  var data=new FormData(root.previousElementSibling),query=String(data.get("query")||"").toLowerCase();
  var sender=data.get("sender"),from=data.get("from"),to=data.get("to");
  var items=Object.values(smsState(uid).review).filter(item=>
    (!sender||item.sender===sender)&&(!from||item.date>=from)&&(!to||item.date<=to)&&
    [item.merchant,item.sender,item.issuer,item.masked,item.kind,item.status].join(" ").toLowerCase().includes(query)
  ).sort((a,b)=>b.messageTimestamp-a.messageTimestamp);
  root.innerHTML=preferenceGroup("Financial candidates",items.slice(0,120).map(item=>preferenceRow("sms",
    item.merchant||item.issuer||"Unrecognized financial alert",
    [item.sender,item.amountPaise?fF(item.amountPaise/100):"Check amount",item.date,item.status==="unrecognized"?"Needs details":""].filter(Boolean).join(" · "),
    "editSmsReview('"+item.eventId+"')")).join("")||'<p class="v7-sub sms-privacy">No matching candidates.</p>');
}
async function refreshSmsViews(){
  if(cV==="smsTracking")await refreshSmsTracking();
  if(cV==="smsReview")renderSmsReviewList();
  const progress=$("smsScanProgress"),owner=uid;
  if(!progress||!smsOwner(owner)||!SmsBridge.isNative())return;
  try {
    const status=await SmsBridge.call("status",{owner}),scan=status.progress||{},state=smsState(owner);
    if(progress!==$("smsScanProgress")||!smsOwner(owner))return;
    progress.innerHTML=preferenceGroup(scan.running?"Scan in progress":"Latest requested scan",
      '<div class="sms-status"><dl>'+[["Inspected",scan.inspected],["Financial candidates",scan.candidates],["Duplicate messages",scan.duplicates],
      ["Unrecognized",scan.unrecognized],["Device queue",status.pending],["Pending review",Object.keys(state.review).length],
      ["Ledger additions since request",state.recorded],["Ledger duplicates since request",state.duplicates]]
        .map(([label,count])=>'<dt>'+label+'</dt><dd>'+Number(count||0)+'</dd>').join("")+'</dl></div>');
  }catch(error){progress.textContent="Scan status is unavailable.";}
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
    var synced=new Set(base.map(item=>item.id)),waiting=window.CASHLY_DEVICE_TEST===true?0:
      D.transactions.filter(item=>item.smsEventId&&!synced.has(item.id)).length;
    var active=status.enabled&&status.permission==="granted";
    var heading=!status.supported?"Android SMS tracking unavailable":active?"Tracking active":status.enabled?"SMS access denied or revoked":"Tracking paused";
    root.innerHTML=preferenceGroup("On this device",
      '<div class="sms-status"><strong>'+esc(heading)+'</strong><dl><dt>Permission</dt><dd>'+esc(status.permission)+'</dd>'+
      '<dt>Last completed inbox scan</dt><dd>'+esc(smsTimestamp(status.lastScan))+'</dd><dt>Last financial message</dt><dd>'+esc(smsTimestamp(state.lastDetected))+'</dd>'+
      '<dt>Native queue</dt><dd>'+status.pending+'</dd><dt>Pending review</dt><dd>'+review.length+'</dd><dt>Awaiting sync</dt><dd>'+waiting+'</dd></dl>'+
      (status.supported?'<button class="cashly-action" onclick="setSmsTracking('+!status.enabled+')">'+(status.enabled?'Pause tracking':'Enable tracking')+'</button>'+
        (status.enabled&&!active?'<button class="cashly-action" onclick="setSmsTracking(true)">Allow SMS access</button>':''):'')+'</div>')+
      (active?'<form class="cashly-settings-form" onsubmit="rescanSms(event)">'+smsRangeFields()+
        '<button class="cashly-action">Rescan SMS</button><button type="button" class="cashly-action" onclick="sV(\'smsRescan\')">Scan progress</button></form>':'')+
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
  var types=["expense","income","transfer"],isTransfer=["card-settlement","own-transfer","cash-withdrawal","cash-deposit"].includes(item.kind);
  var initialType=isTransfer?"transfer":item.type;
  if(isTransfer)types=["transfer"];
  var accounts=getAccounts();
  const linked=state.mappings[item.sourceKey]||"";
  const suggested=linked?"":CashlySms.suggestedAccount(item,accounts);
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
    '<label>Account<select name="account" required>'+options(accounts.map(account=>[account.id,account.name]),linked||suggested)+'</select></label>'+
    (suggested?'<p class="v7-sub">Suggested from issuer, instrument type and masked digits. Check the account before saving.</p>':'')+
    '<label>Destination account for transfers<select name="destination">'+options(accounts.map(account=>[account.id,account.name]))+'</select></label>'+
    '<label>Category<select name="category" required>'+options([...cats],isTransfer?"transfer":item.category)+'</select></label>'+
    '<label>Merchant or note<input name="note" maxlength="120" value="'+esc(item.merchant)+'"></label>'+
    (item.sourceKey?'<label><span><input type="checkbox" name="remember"> Remember sender and masked account</span></label>':'')+
    (item.merchantKey?'<label><span><input type="checkbox" name="categorize"> Remember merchant category</span></label>':'')+
    '<button class="cashly-action" type="button" data-redact>Copy redacted template</button>'+
    '<button class="cashly-action" type="button" data-report>Email redacted template</button>'+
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
    if(!await commitSmsBatch(owner,[transaction])){error.textContent="The ledger could not be saved. This review is still pending.";return;}
    var latest=smsState(owner);delete latest.review[id];
    if(item.sourceKey&&data.has("remember"))latest.mappings[item.sourceKey]=accountId;
    if(item.merchantKey&&data.has("categorize")&&type!=="transfer")latest.categories[type+":"+item.merchantKey]=category;
    try{saveSmsState(owner,latest);dialog.close();refreshSmsViews();}
    catch(problem){error.textContent="The transaction was saved. Retry to update the review list.";}
  });
  function redactedTemplate(){
    return "Finance SMS template: "+(item.type||"[direction]")+" INR [amount] on [date] for [merchant], [masked account], [reference if present].";
  }
  form.querySelector("[data-redact]").onclick=async function(){
    if(!smsOwner(owner))return;
    const template=redactedTemplate();
    try{await navigator.clipboard.writeText(template);error.textContent="Redacted template copied.";}
    catch(problem){error.textContent=template;}
  };
  form.querySelector("[data-report]").onclick=()=>{
    if(smsOwner(owner))location.href="mailto:Cashly@vkstech.com?subject=Undetected%20financial%20SMS&body="+encodeURIComponent(redactedTemplate());
  };
  form.querySelector("[data-ignore]").onclick=function(){
    if(!smsOwner(owner))return;
    var latest=smsState(owner);delete latest.review[id];latest.ignored[id]=true;
    saveSmsState(owner,latest);dialog.close();refreshSmsViews();
  };
  document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
}
