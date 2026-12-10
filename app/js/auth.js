/* Cashly – auth.js */
// AUTH
var AK="mf_auth",ad=null;try{var x=localStorage.getItem(AK);if(x)ad=JSON.parse(x)}catch(e){}
var lPh="",oTm=0,oInt=null,lSt="phone",sending=false,verifying=false;
function profileKey(userId){return AK+"_"+userId}
function persistCashlyProfile(){
  var user=auth?.currentUser;
  if(user&&ad?.uid===user.uid)localStorage.setItem(profileKey(user.uid),JSON.stringify(ad));
}
function loadCashlyProfile(user){
  var previous=ad;
  try{previous=previous||JSON.parse(localStorage.getItem(AK)||"null")}catch(error){}
  var phone=(user.phoneNumber||"").replace(/^\+91/,""),email=user.email||"";
  var stored;
  try{stored=JSON.parse(localStorage.getItem(profileKey(user.uid))||"null")}catch(error){}
  var ownsLegacy=previous&&((phone&&previous.phone===phone)||(email&&(previous.phone===email||previous.email===email)));
  if(ownsLegacy)for(var pref of ["cashly_launch","cashly_hide_income"]){
    var oldValue=localStorage.getItem(pref);
    if(oldValue!==null&&localStorage.getItem(pref+"_"+user.uid)===null)localStorage.setItem(pref+"_"+user.uid,oldValue);
  }
  if(ownsLegacy&&!localStorage.getItem("mf_custom_cats_"+user.uid)){
    var legacy=localStorage.getItem("mf_custom_cats");
    if(legacy)localStorage.setItem("mf_custom_cats_"+user.uid,legacy);
  }
  ad={...(stored||(ownsLegacy?previous:{})),uid:user.uid,in:true};
  ad.name=ad.name||user.displayName||"User";
  ad.phone=typeof stored?.phone==="string"?stored.phone:phone||ad.phone||"";
  ad.email=email;
  persistCashlyProfile();
}
function svA(p,n){
  var user=auth?.currentUser;
  if(!user)return;
  if(ad?.uid!==user.uid)loadCashlyProfile(user);
  if(ad.name==="User"&&n)ad.name=n;
  persistCashlyProfile();
}
function clearCashlySession(){
  if(typeof clearStatementPreview==="function")clearStatementPreview();
  if(uid)SmsBridge.pause(uid).catch(()=>{});
  if(typeof cachedScaledLedgers!=="undefined")cachedScaledLedgers.delete(uid);
  unlockedUid=null;itrUnlocked=false;uid=null;ad=null;D=emptyD();DK="mf_v5";
  cashlyOpening=null;cashlyLedgerReady=false;
  syncConflict=null;syncSeenToken=null;showSyncStatus("local");
  closePinModal();
  clearPhoneVerifier();
  document.querySelectorAll("[data-cashly-owned-dialog],.receipt-modal").forEach(element=>element.remove());
  document.querySelectorAll("dialog[open]").forEach(dialog=>dialog.close());
  document.getElementById("onbOv")?.remove();
  $("AS").classList.add("hidden");$("LS").classList.remove("hidden");$("OV").classList.add("hidden");
  cleanLearnPlayer();
  calculatorDrafts.clear();
  $("CT").replaceChildren();$("AH").replaceChildren();$("ML").replaceChildren();
  lSt="phone";cRes=null;lPh="";mS={};window._smsParsed=[];window.cashlyOtpAbort?.abort();
  CATS=BASE_CATS.slice();
  resetCashlyRoutes();
}
async function logout(){
  if(!fbOk)return;
  try{await SmsBridge.pause(uid)}catch(error){toast("Pause SMS tracking before signing out.");return;}
  clearCashlySession();
  try{await auth.signOut()}catch(error){toast("Unable to sign out. Please retry.");goApp();}
}
function toast(m){var t=$("TT");t.textContent=m;t.classList.remove("hidden");clearTimeout(t._t);t._t=setTimeout(function(){t.classList.add("hidden")},2200)}

function rL(){
  var c=$("LC");if(!c)return;


  if(ad&&ad.phone&&ad["in"]&&lSt==="phone"&&fbOk&&auth.currentUser){goApp();return}
  if(ad&&ad.phone&&lSt==="phone")lSt="returning";
  if(lSt==="phone"){
    c.innerHTML='<div style="font-size:17px;font-weight:700;margin-bottom:4px">Welcome!</div><div style="font-size:13px;color:#999;margin-bottom:20px">Enter your phone number to get started</div><div class="xpw"><span class="xpp">🇮🇳 +91</span><input class="xpi" id="PI" type="tel" maxlength="10" placeholder="Phone number" inputmode="numeric"></div><div id="LE" class="xerr" style="display:none"></div><button class="xbtn xbp" id="SB" onclick="sOTP()">Get OTP →</button><div style=\"display:flex;align-items:center;gap:10px;margin:18px 0 8px\"><div style=\"flex:1;height:1px;background:#eee\"></div><span style=\"color:#999;font-size:11px;font-weight:600\">OR</span><div style=\"flex:1;height:1px;background:#eee\"></div></div><button class=\"xbtn xbo\" id=\"GB\" onclick=\"signInGoogle()\" style=\"display:flex;align-items:center;justify-content:center;gap:10px;border:2px solid #DCFCE7;background:#fff;color:#16A34A\"><svg width=\"18\" height=\"18\" viewBox=\"0 0 48 48\"><path fill=\"#EA4335\" d=\"M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.8-6.8C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z\"/><path fill=\"#4285F4\" d=\"M47 24.5c0-1.6-.2-3.1-.4-4.5H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 7.1-10.4 7.1-17.7z\"/><path fill=\"#FBBC05\" d=\"M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z\"/><path fill=\"#34A853\" d=\"M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z\"/></svg>Sign in with Google</button>';
    setTimeout(function(){var p=$("PI");if(p){p.focus();p.oninput=function(){this.value=this.value.replace(/[^0-9]/g,"")}}},100);
  }else if(lSt==="otp"){
    var mk=lPh.slice(0,2)+"******"+lPh.slice(8);
    c.innerHTML='<div style="font-size:17px;font-weight:700;margin-bottom:4px">Verify OTP</div><div style="text-align:center;font-size:14px;color:#888;margin-bottom:4px">Sent to <strong>+91 '+mk+'</strong></div><div style="color:#16A34A;font-size:13px;cursor:pointer;text-align:center;font-weight:600;margin-bottom:12px" onclick="lSt=\'phone\';cRes=null;rL()">Change number</div><div class="xow" id="OW"></div><div id="OTT" class="xotm"></div><div id="OE" class="xerr" style="display:none"></div><button class="xbtn xbp" id="VB" onclick="vOTP()">Verify & Continue</button>';
    var ow=$("OW");
    for(var i=1;i<=6;i++){
      var b=document.createElement("input");
      b.className="xob";
      b.id="O"+i;
      b.maxLength=6;
      b.inputMode="numeric";
      b.type="text";
      b.setAttribute("pattern","[0-9]*");
      b.setAttribute("data-idx",i);
      b.setAttribute("autocomplete", i===1 ? "one-time-code" : "off");
      b.setAttribute("autocorrect","off");
      b.setAttribute("autocapitalize","off");
      b.setAttribute("spellcheck","false");
      ow.appendChild(b);
    }
    // Handle single digit typing + auto advance
    ow.addEventListener("input",function(e){
      var el=e.target;
      if(!el.classList.contains("xob"))return;
      var val=el.value.replace(/[^0-9]/g,"");
      // If user pastes or browser autofills full code into one box
      if(val.length>1){
        fillOtpBoxes(val);
        return;
      }
      el.value=val;
      var idx=parseInt(el.getAttribute("data-idx"));
      if(el.value&&idx<6){var nx=$("O"+(idx+1));if(nx)nx.focus()}
      if(idx===6&&el.value)vOTP();
    });
    // Better paste support (full 6-digit code)
    ow.addEventListener("paste",function(e){
      e.preventDefault();
      var text=(e.clipboardData||window.clipboardData).getData("text")||"";
      var digits=text.replace(/[^0-9]/g,"").slice(0,6);
      if(digits)fillOtpBoxes(digits);
    });
    ow.addEventListener("keydown",function(e){
      var el=e.target;
      if(!el.classList.contains("xob"))return;
      if(e.key==="Backspace"&&!el.value){
        var idx=parseInt(el.getAttribute("data-idx"));
        if(idx>1){var pv=$("O"+(idx-1));if(pv){pv.focus();pv.value=""}}
      }
    });
    setTimeout(function(){var o=$("O1");if(o)o.focus()},80);
    sTm();
    // Try WebOTP API for automatic SMS read (Chrome/Android)
    tryWebOTP();
  }else if(lSt==="returning"){
    c.innerHTML='<div style="text-align:center;padding:20px 0"><div style="font-size:18px;font-weight:700;color:#16A34A">Welcome back, '+esc(ad.name)+'!</div><div style="color:#888;font-size:13px;margin-top:4px">+91 '+ad.phone+'</div></div><button class="xbtn xbp" onclick="lSt=\'phone\';lPh=ad.phone;rL()">Login with OTP</button><button class="xbtn xbo" onclick="lSt=\'phone\';lPh=\'\';ad=null;localStorage.removeItem(AK);rL()">Use Different Number</button>';
  }
}

function fillOtpBoxes(code){
  var digits=(code||"").replace(/[^0-9]/g,"").slice(0,6);
  for(var i=0;i<6;i++){
    var box=$("O"+(i+1));
    if(box)box.value=digits[i]||"";
  }
  if(digits.length===6){
    setTimeout(function(){vOTP()},120);
  }else if(digits.length>0){
    var next=$("O"+(digits.length+1));
    if(next)next.focus();
  }
}
function tryWebOTP(){
  if(!window.isSecureContext || !("OTPCredential" in window) || !navigator.credentials || !navigator.credentials.get)return;
  var ac=new AbortController();
  // Abort after 60s or when user navigates away
  setTimeout(function(){try{ac.abort()}catch(e){}},55000);
  if(window.cashlyOtpAbort){try{window.cashlyOtpAbort.abort()}catch(e){}}
  window.cashlyOtpAbort=ac;
  navigator.credentials.get({
    otp:{transport:["sms"]},
    signal:ac.signal
  }).then(function(cred){
    if(cred && cred.code){
      fillOtpBoxes(cred.code);
    }
  }).catch(function(err){
    // Silently ignore - user can still type manually
  });
}

async function sOTP(){
  if(sending||!fbOk||!$("PI"))return;
  lPh=$("PI").value.trim();
  if(!/^\d{10}$/.test(lPh)){shE("LE","Enter a valid 10-digit number");return;}
  const phone=lPh,button=$("SB");
  sending=true;button.disabled=true;button.textContent="Sending…";hiE("LE");
  try{
    const verifier=await mkRc();
    const confirmation=await auth.signInWithPhoneNumber("+91"+phone,verifier);
    if(lSt!=="phone"||auth.currentUser)return;
    cRes=confirmation;lSt="otp";rL();sTm();
  }catch(error){
    clearPhoneVerifier();
    const copy={"auth/too-many-requests":"Too many attempts. Try again later.",
      "auth/invalid-phone-number":"Check the mobile number.",
      "auth/network-request-failed":"Check your connection and try again.",
      "auth/captcha-check-failed":"Phone verification failed. Try again."};
    shE("LE",copy[error.code]||"Unable to send the OTP. Please try again.");
  }finally{
    sending=false;
    if(button.isConnected){button.disabled=false;button.textContent="Get OTP →";}
  }
}
function vOTP(){if(verifying||!cRes)return;var code="";for(var i=1;i<=6;i++){var b=$("O"+i);code+=b?b.value:""}if(code.length<6){shE("OE","Enter complete 6-digit OTP");return}verifying=true;var btn=$("VB");btn.disabled=true;btn.innerHTML='<span class="xspn"></span> Verifying...';hiE("OE");cRes.confirm(code).then(function(){if(window.cashlyOtpAbort)window.cashlyOtpAbort.abort();verifying=false;clearInterval(oInt);svA(lPh,ad&&ad.name?ad.name:"");goApp()}).catch(function(e){verifying=false;btn.disabled=false;btn.innerHTML="Verify & Continue";shE("OE",e.code==="auth/code-expired"?"OTP expired.":"Invalid OTP.");for(var i=1;i<=6;i++){var b=$("O"+i);if(b){b.value="";b.classList.add("err");setTimeout(function(b){b.classList.remove("err")},400,b)}}$("O1").focus()})}
function sTm(){oTm=60;clearInterval(oInt);uTm();oInt=setInterval(function(){oTm--;uTm();if(oTm<=0)clearInterval(oInt)},1000)}
function uTm(){var e=$("OTT");if(!e)return;e.innerHTML=oTm>0?"Resend in <b>"+oTm+"s</b>":"<b onclick='rsO()'>Resend OTP</b>"}
function rsO(){lSt="phone";rL();setTimeout(function(){var p=$("PI");if(p)p.value=lPh;sOTP()},300)}
function shE(id,m){var e=$(id);if(e){e.textContent=m;e.style.display="block"}}
function hiE(id){var e=$(id);if(e)e.style.display="none"}
// CURRENCY SUPPORT


// TAGS HELPERS
function getAllTags(){var s={};D.transactions.forEach(function(t){if(t.tags&&t.tags.length)t.tags.forEach(function(tg){s[tg]=(s[tg]||0)+1})});return Object.keys(s).sort(function(a,b){return s[b]-s[a]})}

// ACCOUNTS (Axio-style multi-account)
async function addAccount(){
  var name=prompt("Account name (e.g. HDFC, Paytm, Cash):");
  if(!name||!name.trim())return;
  ensureAccounts();
  var icons={cash:"💵",bank:"🏦",credit:"💳",wallet:"📱",savings:"🐷",loan:"📉"};
  var type=prompt("Type: cash / bank / credit / wallet / savings / loan","bank")||"bank";
  type=type.toLowerCase().trim();
  if(!icons[type])type="bank";
  var colors={cash:"#2E7D32",bank:"#1565C0",credit:"#E65100",wallet:"#16A34A",savings:"#00897B",loan:"#C62828"};
  if(!await changeCashlyData(draft=>{draft.accounts.push({id:genId(),name:name.trim().slice(0,24),type,balance:0,color:colors[type]||"#16A34A",icon:icons[type]});}))return;toast("Account added");rC();
}
async function editAccount(id){
  ensureAccounts();
  var a=null;for(var i=0;i<D.accounts.length;i++)if(D.accounts[i].id===id){a=D.accounts[i];break}
  if(!a)return;
  var bal=prompt("Update balance for "+a.name+" ("+getCurrSym()+"):",a.balance||0);
  if(bal===null)return;
  if(!await changeCashlyData(draft=>{const account=draft.accounts.find(row=>row.id===id);if(!account)return false;account.balance=Number(bal)||0;}))return;toast("Balance updated");rC();
}
async function deleteAccount(id){
  ensureAccounts();
  if(D.accounts.length<=1){toast("Keep at least one account");return}
  if(!confirm("Delete this account?"))return;
  if(!await changeCashlyData(draft=>{if(draft.accounts.length<=1)return false;draft.accounts=draft.accounts.filter(row=>row.id!==id);}))return;toast("Account removed");rM();rC();
}

// ANALYTICS HELPERS
function getMonthData(year,month){
  var key=year+"-"+String(month+1).padStart(2,"0");
  var txns=D.transactions.filter(function(t){return t.date&&t.date.indexOf(key)===0});
  const summary=cashlyLedgerSummary(txns);
  const category=Object.fromEntries(Object.entries(summary.categories).map(([id,paise])=>[id,paise/100]));
  return {txns,inc:summary.income/100,exp:summary.expense/100,cat:category,nws:getNWS(txns)};
}
function getDayAvg(txns){
  if(!txns.length)return 0;
  var dates=Object.create(null);txns.forEach(function(t){if(t.type==="expense"&&!t.excluded)dates[t.date]=(dates[t.date]||0)+financePaise(t.amount)});
  var keys=Object.keys(dates);
  if(!keys.length)return 0;
  var total=0;keys.forEach(function(d){total+=dates[d]});
  return total/keys.length/100;
}
function getTopMerchants(txns,limit){
  const groups=new Map();
  for(const t of txns){
    if(t.type!=="expense"||t.excluded)continue;
    const label=displayMerchant(t);
    if(!label)continue;
    const key=CashlySms.merchantKey(label),row=groups.get(key)||{name:label,paise:0};
    row.paise+=financePaise(t.amount);groups.set(key,row);
  }
  return [...groups.values()].sort((a,b)=>b.paise-a.paise).slice(0,limit||5).map(row=>({name:row.name,amt:row.paise/100}));
}

// PUSH NOTIFICATIONS
function getNotifPerm(){return "Notification" in window ? Notification.permission : "unsupported"}
function requestNotifPerm(){
  if(!("Notification" in window)){toast("Notifications not supported");return}
  Notification.requestPermission().then(function(p){
    if(p==="granted"){toast("Notifications enabled!");scheduleReminder()}
    else toast("Permission denied");
    if(cV==="notificationPrefs")rC(true);
    else rM();
  });
}
function scheduleReminder(){
  // Schedule daily reminder at 8 PM
  if(getNotifPerm()!=="granted")return;
  var lastReminder=localStorage.getItem("mf_last_reminder");
  var today=tdy();
  if(lastReminder===today)return;
  var now=new Date();var hour=now.getHours();
  if(hour>=20){
    new Notification("Cashly Reminder",{body:"Don't forget to log today's expenses!",icon:"/assets/icon-192.png",badge:"/assets/icon-192.png"});
    localStorage.setItem("mf_last_reminder",today);
  }
}
function checkBudgetAlert(){
  if(getNotifPerm()!=="granted")return;
  var cm=tMo();
  var spent=0;D.transactions.forEach(function(t){if(t.type==="expense"&&t.date&&t.date.indexOf(cm)===0)spent+=t.amount});
  var pct=D.monthlyBudget>0?spent/D.monthlyBudget*100:0;
  var lastAlert=localStorage.getItem("mf_last_budget_alert")||"";
  if(pct>=90&&lastAlert!==cm+"-90"){
    new Notification("Budget Alert!",{body:"You've used "+pct.toFixed(0)+"% of your monthly budget",icon:"/assets/icon-192.png"});
    localStorage.setItem("mf_last_budget_alert",cm+"-90");
  }
}

// REFERRAL TRACKING
function getReferralStats(){return JSON.parse(localStorage.getItem("mf_referrals")||'{"shared":0,"installed":0}')}
function trackShare(){var s=getReferralStats();s.shared++;localStorage.setItem("mf_referrals",JSON.stringify(s))}

// PREMIUM (placeholder)
// THEME
function getTheme(){return localStorage.getItem("mf_theme")||"light"}
function applyNativeTheme(theme){
  if(window.Capacitor?.isPluginAvailable?.("CashlySystemBars")){
    window.Capacitor.Plugins.CashlySystemBars.setAppearance({dark:theme==="dark"}).catch(()=>{});
    return;
  }
  var bar=window.Capacitor?.Plugins?.StatusBar;
  if(!bar)return;
  bar.setStyle({style:theme==="dark"?"DARK":"LIGHT"}).catch(()=>{});
  bar.setBackgroundColor({color:theme==="dark"?"#141d23":"#f3f6f4"}).catch(()=>{});
}
function setTheme(t){applyNativeTheme(t);localStorage.setItem("mf_theme",t);document.documentElement.setAttribute("data-theme",t);var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute("content",t==="dark"?"#141d23":"#f3f6f4")}
function toggleTheme(){setTheme(getTheme()==="dark"?"light":"dark");if(mT)rM();rH();rC()}
// Apply on load
setTheme(getTheme());

// CUSTOM CATEGORIES
function customCatsKey(){return "mf_custom_cats"+(uid?"_"+uid:"")}
function getCustomCats(){
  try{
    var entries=JSON.parse(localStorage.getItem(customCatsKey())||"[]");
    return Array.isArray(entries)?entries.filter(c=>typeof c?.l==="string"&&/^cust_[a-zA-Z0-9_-]+$/.test(c.id)&&
      ["e","i"].includes(c.t)).map(c=>({...c,c:/^#[a-f0-9]{6}$/i.test(c.c)?c.c:"#526b69"})):[];
  }catch(error){return [];}
}
function saveCustomCats(arr){localStorage.setItem(customCatsKey(),JSON.stringify(arr));rebuildCats();}
function rebuildCats(){
  // Reload CATS to include custom ones
  CATS=BASE_CATS.concat(getCustomCats());
}
function addCustomCategory(){
  var name=prompt("Category name (e.g. Pet Care):");
  if(!name||name.length<2)return;
  var icons=["🐶","🎮","🎨","✈️","🏋️","☕","🎵","🌱","💼","🎁","📱","🎸"];
  var icon=prompt("Choose icon: "+icons.join(" "),icons[0]);
  if(!icon)return;
  var grp=prompt("Group? Type: need / want / savings","want");
  if(["need","want","savings"].indexOf(grp)===-1)grp="want";
  var colors=["#FF6B6B","#4CAF50","#2196F3","#FF9800","#9C27B0","#E91E63","#00BCD4","#FFC107"];
  var color=colors[Math.floor(Math.random()*colors.length)];
  var custom=getCustomCats();
  var id="cust_"+Date.now();
  custom.push({id:id,l:name,i:icon,c:color,t:"e",g:grp,custom:true});
  saveCustomCats(custom);
  toast("Category added!");rM();
}
function deleteCustomCategory(id){
  if(!confirm("Delete this category?"))return;
  var custom=getCustomCats().filter(function(c){return c.id!==id});
  saveCustomCats(custom);toast("Deleted");rM();
}

// Device-local app lock. Account sign-in is handled by Firebase.
var PIN_KEY="mf_pin", PIN_ROUNDS=210000, pinPromptState=null,pinFailures=0,pinRetryAfter=0;
function isPinSet(){return localStorage.getItem(PIN_KEY)!==null}
async function deriveDevicePin(pin,salt){
  var key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pin),{name:"PBKDF2"},false,["deriveBits"]);
  var bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",iterations:PIN_ROUNDS,salt:salt},key,256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
async function persistDevicePin(pin){
  var salt=crypto.getRandomValues(new Uint8Array(16));
  var hash=await deriveDevicePin(pin,salt);
  localStorage.setItem(PIN_KEY,JSON.stringify({version:1,salt:btoa(String.fromCharCode(...salt)),hash:hash}));
}
async function checkDevicePin(pin){
  var saved=localStorage.getItem(PIN_KEY);
  if(!saved)return false;
  if(/^\d{4}$/.test(saved)){
    if(saved!==pin)return false;
    if(crypto.subtle)await persistDevicePin(pin);
    return true;
  }
  var record=JSON.parse(saved);
  if(record?.version!==1||typeof record.hash!=="string"||typeof record.salt!=="string")return false;
  var salt=Uint8Array.from(atob(record.salt),function(char){return char.charCodeAt(0)});
  return await deriveDevicePin(pin,salt)===record.hash;
}
function refreshPinView(){
  if(!$("OV").classList.contains("hidden"))rM();
  else rC(true);
}
function setupPin(){
  if(!crypto.subtle){toast("Open Cashly over HTTPS to set a device PIN");return}
  showPinModal("set",function(first){
    showPinModal("confirm",async function(second){
      if(first!==second){toast("PINs did not match");return}
      try{
        await persistDevicePin(second);
        if(auth?.currentUser)unlockedUid=auth.currentUser.uid;
        refreshPinView();
        toast("Device PIN set");
      }catch(error){toast("Unable to save the device PIN")}
    });
  });
}
function disablePin(){
  verifyPin(function(){
    localStorage.removeItem(PIN_KEY);
    refreshPinView();
    toast("Device PIN removed");
  });
}
function verifyPin(callback){showPinModal("verify",callback)}
function showPinModal(mode,onSuccess){
  closePinModal();
  var titles={set:"Create 4-digit PIN",confirm:"Confirm your PIN",verify:"Enter your PIN"};
  var panel=document.createElement("div");
  panel.id="pinPrompt";
  panel.className="bio-prompt";
  var html='<div class="bio-card" role="dialog" aria-modal="true" aria-labelledby="pinTitle"><span class="pin-symbol">'+v7Icon("lock")+
    '</span><h2 id="pinTitle">'+titles[mode]+'</h2><p id="pinMsg" role="status">Enter 4 digits</p><div class="pin-dots" id="pinDots"></div><div class="pin-pad">';
  for(var i=1;i<=9;i++)html+='<button class="pin-key" onclick="pinPress('+i+')">'+i+'</button>';
  html+=mode==="verify"&&$("AS").classList.contains("hidden")?'<span></span>':
    '<button class="pin-key" aria-label="Cancel PIN entry" onclick="closePinModal()">×</button>';
  html+='<button class="pin-key" onclick="pinPress(0)">0</button>';
  html+='<button class="pin-key" aria-label="Erase digit" onclick="pinBack()">⌫</button></div></div>';
  panel.innerHTML=html;
  document.body.appendChild(panel);
  pinPromptState={mode:mode,onSuccess:onSuccess,value:"",busy:false,panel:panel};
  var app=$("AS");
  app.inert=true;
  updatePinDots();
  panel.querySelector("button").focus();
}
async function pinPress(digit){
  var state=pinPromptState;
  if(!state||state.busy||state.value.length>=4)return;
  if(state.mode==="verify"&&Date.now()<pinRetryAfter){$("pinMsg").textContent="Wait before trying again.";return;}
  state.value+=digit;
  updatePinDots();
  if(state.value.length!==4)return;
  $("pinMsg").textContent="Enter 4 digits";
  state.busy=true;
  var accepted=false;
  try{
    accepted=state.mode!=="verify"||await checkDevicePin(state.value);
  }catch(error){
    if(state===pinPromptState)$("pinMsg").textContent="Unable to verify this device PIN";
  }
  if(state!==pinPromptState)return;
  if(accepted){
    pinFailures=0;pinRetryAfter=0;
    closePinModal();
    state.onSuccess(state.value);
  }else{
    if(++pinFailures>=5)pinRetryAfter=Date.now()+Math.min(300000,1000*2**Math.min(8,pinFailures-3));
    var message=$("pinMsg");
    if(message.textContent==="Enter 4 digits")message.textContent="Wrong PIN. Try again.";
    state.value="";
    state.busy=false;
    updatePinDots();
  }
}
function pinBack(){
  if(!pinPromptState||pinPromptState.busy)return;
  pinPromptState.value=pinPromptState.value.slice(0,-1);
  updatePinDots();
}
function updatePinDots(){
  var dots=$("pinDots");
  if(!dots||!pinPromptState)return;
  dots.innerHTML=Array.from({length:4},function(_,index){
    return '<span class="pin-dot'+(index<pinPromptState.value.length?' f':'')+'"></span>';
  }).join("");
}
function closePinModal(){
  var panel=$("pinPrompt");
  if(panel)panel.remove();
  var app=$("AS");
  if(app)app.inert=false;
  pinPromptState=null;
}
function lockCashly(){
  var user=auth?.currentUser;
  if(!user||!isPinSet()||$("AS").classList.contains("hidden"))return;
  unlockedUid=null;
  itrUnlocked=false;
  document.querySelectorAll("dialog[open]").forEach(function(dialog){dialog.close()});
  $("OV").classList.add("hidden");
  $("AS").classList.add("hidden");
  closePinModal();
  verifyPin(function(){
    if(auth.currentUser?.uid!==user.uid)return;
    unlockedUid=user.uid;
    $("AS").classList.remove("hidden");
    rC(true);
  });
}

// ONBOARDING TOUR
var onbStep=0;
var onbSlides=[
  {i:"💰",t:"Welcome to Cashly!",d:"Track every rupee effortlessly. Add expenses and income with just a tap."},
  {i:"📊",t:"Need / Want / Savings",d:"Every expense is auto-tagged so you understand where your money really goes."},
  {i:"🔐",t:"Your Data, Your Control",d:"Enable fingerprint login, backup to cloud, and export PDF statements anytime."}
];
function startOnboarding(owner=uid){
  if(!syncOwner(owner)||syncStatus!=="synced"||D.transactions.length||$("AS").classList.contains("hidden")||
    !$("OV").classList.contains("hidden")||document.querySelector("#onbOv, dialog[open], #CT form"))return;
  const name=String(ad?.name||"").trim();
  if(!name||name==="User"){oM("name");return;}
  if(localStorage.getItem("mf_onboarded"))return;
  onbStep=0;showOnbStep();
}
function showOnbStep(){
  var s=onbSlides[onbStep];
  var dots="";for(var i=0;i<onbSlides.length;i++)dots+='<div class="onb-dot'+(i===onbStep?" a":"")+'"></div>';
  var html='<div class="onb-overlay" id="onbOv"><div class="onb-card"><div class="onb-icon">'+s.i+'</div><div class="onb-title">'+s.t+'</div><div class="onb-text">'+s.d+'</div><div class="onb-dots">'+dots+'</div><div class="onb-btns"><button class="onb-skip" onclick="finishOnboarding()">Skip</button><button class="onb-next" onclick="nextOnb()">'+(onbStep===onbSlides.length-1?"Get Started":"Next →")+'</button></div></div></div>';
  var existing=document.getElementById("onbOv");if(existing)existing.remove();
  var div=document.createElement("div");div.innerHTML=html;document.body.appendChild(div.firstChild);
}
function nextOnb(){onbStep++;if(onbStep>=onbSlides.length)finishOnboarding();else showOnbStep()}
function finishOnboarding(){localStorage.setItem("mf_onboarded","1");var ov=document.getElementById("onbOv");if(ov)ov.remove()}

function shareApp(){
  var shareData={
    title:"Cashly - Track Every Rupee",
    text:"Hey! Check out Cashly - a free personal finance tracker. Auto-tracks expenses from bank SMS, supports Need/Want/Savings categories, and works completely offline. By VKS Tech.",
    url:"https://cashly.vkstech.com"
  };
  if(navigator.share){
    navigator.share(shareData).then(function(){trackShare();toast("Thanks for sharing!")}).catch(function(e){if(e.name!=="AbortError")toast("Share failed")});
  }else{
    // Fallback: copy link
    var msg=shareData.text+" "+shareData.url;
    if(navigator.clipboard){
      navigator.clipboard.writeText(msg).then(function(){toast("Link copied to clipboard!")});
    }else{
      var ta=document.createElement("textarea");ta.value=msg;document.body.appendChild(ta);ta.select();document.execCommand("copy");document.body.removeChild(ta);toast("Link copied!");
    }
  }
}

function editProfile(){sV("profileEdit")}
async function saveProfile(event){
  event.preventDefault();
  if(!syncOwner(uid))return;
  var fields=new FormData(event.target),name=String(fields.get("name")||"").trim(),phone=String(fields.get("phone")||"").trim();
  if(name.length<2||name.length>80||phone&&!/^\d{10}$/.test(phone)){toast("Check name and contact number");return;}
  ad.name=name;ad.phone=phone;
  persistCashlyProfile();if(!await cloudSync())return;
  toast("Profile updated");rH();goBackRoute("account");
}

// PROFILE PICTURE
function uploadProfilePic(){
  var owner=uid;
  var inp=document.createElement("input");
  inp.type="file";inp.accept="image/*";inp.capture="user";
  inp.onchange=function(e){
    var f=e.target.files[0];if(!f)return;
    if(f.size>2*1024*1024){toast("Image too large (max 2MB)");return}
    var r=new FileReader();
    r.onload=async function(ev){
      if(!syncOwner(owner))return;
      ad.pic=ev.target.result;
      persistCashlyProfile();
      if(!await cloudSync())return;toast("Profile updated!");rH();if($("profilePhoto"))$("profilePhoto").innerHTML=accountAvatar(ad.name.charAt(0).toUpperCase());
    };
    r.readAsDataURL(f);
  };
  inp.click();
}

// BIOMETRIC LOGIN (WebAuthn)
function isBiometricSupported(){return window.PublicKeyCredential!==undefined&&navigator.credentials!==undefined}
function isBiometricEnabled(){return localStorage.getItem("mf_bio_id")!==null}
function setupBiometric(){
  if(!isBiometricSupported()){toast("Biometric not supported on this device");return}
  if(!ad||!ad.phone){toast("Please login first");return}
  var challenge=new Uint8Array(32);crypto.getRandomValues(challenge);
  var userId=new TextEncoder().encode(ad.phone);
  navigator.credentials.create({
    publicKey:{
      challenge:challenge,
      rp:{name:"Cashly",id:window.location.hostname},
      user:{id:userId,name:ad.phone,displayName:ad.name||"User"},
      pubKeyCredParams:[{alg:-7,type:"public-key"},{alg:-257,type:"public-key"}],
      authenticatorSelection:{authenticatorAttachment:"platform",userVerification:"required"},
      timeout:60000,
      attestation:"none"
    }
  }).then(function(cred){
    var idArr=Array.from(new Uint8Array(cred.rawId));
    localStorage.setItem("mf_bio_id",JSON.stringify(idArr));
    localStorage.setItem("mf_bio_user",JSON.stringify(ad));
    toast("\u{1F510} Fingerprint enabled!");rC();
  }).catch(function(e){toast("Setup failed: "+(e.message||"cancelled"))});
}
function loginBiometric(){
  toast("Sign in with your phone or Google first.");
}
function disableBiometric(){
  if(confirm("Disable fingerprint login?")){
    localStorage.removeItem("mf_bio_id");
    localStorage.removeItem("mf_bio_user");
    toast("Fingerprint disabled");rC();
  }
}

// ADD MOBILE NUMBER (for Google users) - proper Firebase account linking
function addMobileNumber(){
  if(!fbOk||!auth.currentUser){toast("Please login first");return}
  oM("linkphone");
}
function rLinkPhoneModal(){
  var h='<div class="mh"><span class="xmt">Link Mobile Number</span><button class="xmc" onclick="cM()">\u00D7</button></div>';
  h+='<div id="lrcc"></div>';
  if(mS.linkStep==="otp"){
    var mk=(mS.linkPhoneFull||"").slice(0,2)+"******"+(mS.linkPhoneFull||"").slice(8);
    h+='<div style="text-align:center;color:var(--text-muted);font-size:13px;margin-bottom:14px">Enter the 6-digit code sent to <strong>+91 '+esc(mk)+'</strong></div>';
    h+='<div class="ig"><label class="il">OTP Code</label><input class="inp" id="lotpInp" maxlength="6" inputmode="numeric" value="'+esc(mS.linkOtp||"")+'" oninput="mS.linkOtp=this.value.replace(/[^0-9]/g,\'\').slice(0,6)" placeholder="6-digit code"></div>';
    h+='<button class="sub" id="lvBtn" onclick="confirmLinkOTP()">Verify & Link</button>';
    h+='<button class="eb" style="width:100%;margin-top:8px;padding:10px" onclick="mS.linkStep=\'num\';mS.linkOtp=\'\';rM()">\u2190 Change number</button>';
  }else{
    h+='<div style="text-align:center;color:var(--text-muted);font-size:13px;margin-bottom:14px">Link your phone so you can sign in with either Google or your mobile number \u2014 your data stays in one account.</div>';
    h+='<div class="ig"><label class="il">Mobile Number</label><div class="xpw"><span class="xpp">+91</span><input class="xpi" id="lphInp" inputmode="numeric" value="'+esc(mS.linkPhone||"")+'" oninput="mS.linkPhone=this.value.replace(/[^0-9]/g,\'\').slice(0,10)" placeholder="10-digit number"></div></div>';
    h+='<button class="sub" id="lsBtn" onclick="sendLinkOTP()">Send OTP</button>';
  }
  return h;
}
function sendLinkOTP(){
  var num=(mS.linkPhone||"").replace(/[^0-9]/g,"");
  if(num.length!==10){toast("Enter a valid 10-digit number");return}
  if(!auth.currentUser){toast("Session expired, please login again");return}
  var btn=$("lsBtn");if(btn){btn.disabled=true;btn.innerHTML='<span class="xspn"></span> Sending...'}
  var rc=mkLinkRc();
  auth.currentUser.linkWithPhoneNumber("+91"+num,rc).then(function(cr){
    mS.linkConf=cr;mS.linkPhoneFull=num;mS.linkStep="otp";mS.linkOtp="";rM();
  }).catch(function(e){
    if(btn){btn.disabled=false;btn.innerHTML="Send OTP"}
    var m="Failed to send OTP";
    if(e.code==="auth/credential-already-in-use"||e.code==="auth/account-exists-with-different-credential"||e.code==="auth/phone-number-already-exists")m="This number is already linked to a different account.";
    else if(e.code==="auth/provider-already-linked")m="A mobile number is already linked to this account.";
    else if(e.code==="auth/too-many-requests")m="Too many attempts. Try again later.";
    else if(e.code==="auth/invalid-phone-number")m="Invalid phone number.";
    else if(e.message)m=e.message;
    toast(m);
    if(lrcv){try{lrcv.clear()}catch(_){}lrcv=null}
  });
}
function confirmLinkOTP(){
  var owner=uid;
  var code=(mS.linkOtp||"").replace(/[^0-9]/g,"");
  if(code.length!==6){toast("Enter the complete 6-digit OTP");return}
  if(!mS.linkConf){toast("Please request a new OTP");mS.linkStep="num";rM();return}
  var btn=$("lvBtn");if(btn){btn.disabled=true;btn.innerHTML='<span class="xspn"></span> Linking...'}
  mS.linkConf.confirm(code).then(async function(){
    if(!syncOwner(owner))return;
    if(ad){ad.phone=mS.linkPhoneFull;persistCashlyProfile()}
    if(!await cloudSync())return;
    cM();toast("\u2705 Mobile number linked!");rH();
    if(lrcv){try{lrcv.clear()}catch(_){}lrcv=null}
  }).catch(function(e){
    if(btn){btn.disabled=false;btn.innerHTML="Verify & Link"}
    toast(e.code==="auth/code-expired"?"OTP expired, request a new one":"Invalid OTP, try again");
  });
}
// Styled confirmation dialog (replaces native confirm)
function showConfirm(title,msg,onYes,yesLabel,danger){
  var wrap=document.createElement("div");
  wrap.dataset.cashlyOwnedDialog="";
  wrap.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px";
  var card=document.createElement("div");
  card.style.cssText="background:#fff;border-radius:20px;padding:24px;width:100%;max-width:320px;text-align:center;animation:fadeUp .25s ease";
  card.innerHTML='<div style="font-weight:700;font-size:17px;color:#1a1a1a;margin-bottom:8px">'+esc(title)+'</div><div style="color:#888;font-size:13px;margin-bottom:20px">'+esc(msg||"")+'</div>';
  var row=document.createElement("div");row.style.cssText="display:flex;gap:10px";
  var no=document.createElement("button");no.textContent="Cancel";
  no.style.cssText="flex:1;padding:12px;border:1.5px solid #E0E0E0;background:#fff;color:#666;border-radius:12px;font-size:14px;font-weight:600;cursor:pointer";
  var yes=document.createElement("button");yes.textContent=yesLabel||"Confirm";
  yes.style.cssText="flex:1;padding:12px;border:none;background:"+(danger===false?"linear-gradient(135deg,#16A34A,#16A34A)":"linear-gradient(135deg,#E53935,#C62828)")+";color:#fff;border-radius:12px;font-size:14px;font-weight:700;cursor:pointer";
  no.onclick=function(){document.body.removeChild(wrap)};
  yes.onclick=function(){document.body.removeChild(wrap);if(onYes)onYes()};
  row.appendChild(no);row.appendChild(yes);card.appendChild(row);wrap.appendChild(card);
  wrap.onclick=function(e){if(e.target===wrap)document.body.removeChild(wrap)};
  document.body.appendChild(wrap);
}

async function signInGoogle(){
  if(!fbOk)return;
  const button=$("GB");
  if(button?.disabled)return;
  if(button)button.disabled=true;
  try{
    const cap=window.Capacitor;
    let result;
    if(cap?.getPlatform?.()==="android"){
      if(!cap.isPluginAvailable?.("CashlyGoogle"))throw Object.assign(Error(),{code:"NOT_CONFIGURED"});
      const credential=await cap.Plugins.CashlyGoogle.signIn();
      if(!credential?.customToken)throw Error();
      result=await auth.signInWithCustomToken(credential.customToken);
    }else result=await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    svA(result.user.phoneNumber||result.user.email||"",result.user.displayName||"User");
    goApp();
  }catch(error){
    const messages={NOT_CONFIGURED:"Native Google sign-in needs owner setup. Use phone sign-in if it is already linked.",
      ACCOUNT_NOT_LINKED:"This Google account is not linked to Cashly. Sign in with your existing method.",
      CANCELLED:"Google sign-in cancelled."};
    shE("LE",messages[error.code]||"Unable to sign in with Google. Please try again.");
  }finally{if(button?.isConnected)button.disabled=false;}
}
async function checkRecurring(){
  if(!D.recurring||!D.recurring.length)return;
  var t=new Date();var today=tdy();
  var added=0;
  const saved=await changeCashlyData(draft=>{
  draft.recurring.forEach(function(r){
    if(r.reminderOnly)return;
    var lastAdded=r.lastAdded||"";
    var thisMonthKey=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0");
    // Only add if today >= due day this month, and we haven't added this month
    if(t.getDate()>=r.dayOfMonth&&!lastAdded.startsWith(thisMonthKey)){
      var dueDate=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(r.dayOfMonth).padStart(2,"0");
      const id="rec_"+r.id+"_"+dueDate;
      if(!draft.transactions.some(row=>row.id===id))draft.transactions.unshift({id,type:"expense",amount:r.amount,category:r.category,note:r.name+" (auto)",date:dueDate,createdAt:Date.now(),recurring:true});
      r.lastAdded=today;added++;
    }
  });
  if(!added)return false;
  draft.transactions.sort((a,b)=>(b.date||"").localeCompare(a.date||""));
  });
  if(saved)toast("Added "+added+" recurring bill(s)");
}
