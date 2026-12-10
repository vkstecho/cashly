/* Financial drill-downs share the ledger used by Spends, Trends and Weekly Summary. */
var detailTransactionId="",cashlyInfoPage="support";
const cashlyInfoTitles={support:"Help and FAQ",privacy:"Privacy policy",terms:"Terms and conditions","delete-account":"Delete account"};
function openCashlyInfo(key){if(Object.hasOwn(cashlyInfoTitles,key))sV("cashlyInfo",()=>{cashlyInfoPage=key});}
function rCashlyInfo(){
  return v7Back(cashlyInfoTitles[cashlyInfoPage],"account")+
    '<iframe class="cashly-info-frame" title="'+esc(cashlyInfoTitles[cashlyInfoPage])+'" sandbox="allow-same-origin allow-popups" src="'+esc(cashlyInfoPage)+'.html"></iframe>';
}
function displayMerchant(t){return t.merchant||(t.note&&!/^axio import$/i.test(t.note.trim())?t.note:"");}
function transactionSource(t){
  if(t.provenance==="sms"||t.smsEventId||t.smsImportId)return "Bank SMS";
  if(t.provenance==="statement"||t.imported||/^axio import$/i.test(t.note?.trim()||""))return "Statement import";
  return t.recurring?"Recurring entry":"Manual entry";
}
function openTransactionDetails(id){sV("transactionDetail",()=>{detailTransactionId=id});}
function rTransactionDetail(){
  var t=D.transactions.find(item=>item.id===detailTransactionId);
  if(!t)return v7Back("Transaction","transactions")+'<p class="v7-sub">This record is unavailable.</p>';
  var account=getAccounts().find(item=>item.id===t.accountId),destination=getAccounts().find(item=>item.id===t.toAccountId);
  var label=displayMerchant(t)||"Unknown merchant";
  var fields=[["Type",t.type],["Date and time",[t.date,t.transactionTime].filter(Boolean).join(" · ")],
    ["Category",t.type==="transfer"?"Transfer":gC(t.category).l],["Account",account?.name],
    ["Destination",destination?.name],["Source",transactionSource(t)],["Bank or issuer",t.smsIssuer],
    ["Reference",t.transactionRef],["Tags",(t.tags||[]).join(", ")],["Note",t.note!==label?t.note:""]];
  return v7Back("Transaction","transactions")+'<section class="wk-card transaction-detail"><span class="ti">'+categoryIcon(t.category)+
    '</span><h2>'+esc(label)+'</h2><strong class="transaction-total">'+(t.type==="income"&&hideIncome()?"Hidden":fF(t.amount))+
    '</strong><dl>'+fields.filter(([,v])=>v).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join("")+
    '</dl><button class="cashly-action" data-id="'+esc(t.id)+'" onclick="editT(this.dataset.id)">Edit transaction</button></section>';
}
function walletAccountSubtitle(account){
  const hint=account.masked?" · •••• "+account.masked:"";
  return account.type+(account.type==="credit"?" card":"")+hint;
}
function walletSnapshot(account){
  if(account.type==="credit"){
    return account.outstanding==null?["Outstanding","Not recorded"]:["Recorded outstanding",fF(account.outstanding)];
  }
  const observation=D.transactions.filter(t=>t.accountId===account.id&&Number.isFinite(t.observedBalance)&&t.balanceObservedAt)
    .sort((a,b)=>b.balanceObservedAt-a.balanceObservedAt)[0];
  if(observation&&(!account.balanceAsOf||localDateKey(new Date(observation.balanceObservedAt))>account.balanceAsOf)&&getCurrency()==="INR"){
    return ["SMS observation · "+localDateKey(new Date(observation.balanceObservedAt)), fF(observation.observedBalance)];
  }
  return [account.balanceAsOf?"Manual · "+account.balanceAsOf:"Saved balance",account.balance==null?"Not recorded":fF(account.balance)];
}
function walletCards(credit){
  const accounts=getAccounts().filter(a=>(a.type==="credit")===credit);
  return accounts.length?'<div class="wallet-grid">'+accounts.map(account=>{
    const [source,balance]=walletSnapshot(account);
    const action=credit?"openCreditCard(this.dataset.id)":"openAccountHistory(this.dataset.id)";
    return '<button class="wallet-tile'+(credit?" credit":"")+'" data-id="'+esc(account.id)+'" onclick="'+action+'">'+
      '<span class="wallet-mark">'+bankLogoHtml(account.name,30)+'</span><strong>'+esc(account.name)+'</strong>'+
      '<small>'+esc(walletAccountSubtitle(account))+'</small><b>'+esc(balance)+'</b><small>'+esc(source)+'</small>'+
      (credit&&account.paymentDue?'<small>Payment due '+esc(account.paymentDue)+'</small>':'')+'</button>';
  }).join("")+'</div>':'<p class="v7-sub">No '+(credit?"credit cards":"accounts")+' recorded.</p>';
}
function openCreditCard(id){sV("cardDetail",()=>{detailTransactionId=id});}
function rCardDetail(){
  const account=getAccounts().find(a=>a.id===detailTransactionId&&a.type==="credit");
  if(!account)return v7Back("Credit card","creditCards")+'<p class="v7-sub">This card is unavailable.</p>';
  const [source,balance]=walletSnapshot(account),id=esc(account.id);
  return v7Back(account.name,"creditCards")+'<section class="wk-card"><h2 class="wk-card-title">'+esc(source)+'</h2><strong>'+esc(balance)+
    '</strong><p class="v7-sub">Billing '+esc(account.billingDate||"not recorded")+' · Payment due '+esc(account.paymentDue||"not recorded")+'</p>'+
    '<div class="finance-actions"><button class="cashly-action" data-id="'+id+'" onclick="openAccountHistory(this.dataset.id)">Card history</button>'+
    '<button class="cashly-action" data-id="'+id+'" onclick="openWalletEditor(this.dataset.id)">Edit card</button>'+
    '<button class="cashly-action" data-id="'+id+'" onclick="startCardRepayment(this.dataset.id)">Record repayment</button></div></section>';
}
function startCardRepayment(id){oM("add");mS.type="transfer";mS.toAccountId=id;mS.note="Credit card repayment";rM();}
function openWalletEditor(id){
  const saved=getAccounts().find(account=>account.id===id),dialog=document.createElement("dialog");
  dialog.className="ledger-dialog";
  const types=[["bank","Bank account"],["cash","Cash"],["wallet","Wallet"],["credit","Credit card"],["debit","Debit card"],["savings","Savings"],["loan","Loan account"]];
  dialog.innerHTML='<form><div class="ledger-heading"><h2>'+(saved?"Edit account":"Add account")+'</h2><button class="cashly-action" type="button" onclick="this.closest(\'dialog\').close()">Cancel</button></div>'+
    '<label>Name<input name="label" maxlength="60" value="'+esc(saved?.name||"")+'" required></label><label>Type<select name="type">'+
    types.map(([value,label])=>'<option value="'+value+'" '+(saved?.type===value?"selected":"")+'>'+label+'</option>').join("")+'</select></label>'+
    '<label>Last four digits<input name="masked" inputmode="numeric" pattern="[0-9]{3,4}" maxlength="4" value="'+esc(saved?.masked||"")+'"></label>'+
    '<label>Manual balance<input name="balance" type="number" step="0.01" value="'+esc(saved?.balance??"")+'"></label>'+
    '<label>Balance as of<input name="balanceAsOf" type="date" max="'+tdy()+'" value="'+esc(saved?.balanceAsOf||"")+'"></label>'+
    '<details><summary>Credit card details</summary><label>Outstanding<input name="outstanding" type="number" min="0" step="0.01" value="'+esc(saved?.outstanding??"")+'"></label>'+
    '<label>Billing date<input name="billingDate" type="date" value="'+esc(saved?.billingDate||"")+'"></label>'+
    '<label>Payment due<input name="paymentDue" type="date" value="'+esc(saved?.paymentDue||"")+'"></label></details>'+
    '<button class="sub">Save account</button></form>';
  dialog.querySelector("form").onsubmit=async event=>{
    event.preventDefault();
    const values=new FormData(event.target),type=values.get("type"),name=values.get("label").trim();
    if(!name||!types.some(([value])=>value===type))return;
    const account={...(saved||{id:genId()}),name,type,masked:values.get("masked"),
      balance:values.get("balance")===""?null:financePaise(values.get("balance"))/100,balanceAsOf:values.get("balanceAsOf"),
      outstanding:type==="credit"&&values.get("outstanding")!==""?financePaise(values.get("outstanding"))/100:null,
      billingDate:type==="credit"?values.get("billingDate"):"",paymentDue:type==="credit"?values.get("paymentDue"):""};
    if(!await cashlyFormSave(event.target,()=>changeCashlyData(draft=>{
      if(saved&&!draft.accounts.some(item=>item.id===id))throw Error("This account no longer exists.");
      draft.accounts=saved?draft.accounts.map(item=>item.id===id?account:item):draft.accounts.concat(account);
    })))return;
    dialog.close();rC(true);
  };
  document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
}
function nextBillDate(item,today=new Date()){
  const now=localDateKey(today),start=item.startDate||"";
  if(start&&item.frequency==="Once")return start;
  if(start>now)return start;
  const day=Math.max(1,Math.min(31,Number(item.dayOfMonth)||1));
  if(item.frequency==="Weekly"&&start){
    const first=new Date(start+"T12:00:00");
    const next=new Date(today);next.setDate(next.getDate()+(first.getDay()-today.getDay()+7)%7);
    return localDateKey(next);
  }
  if(item.frequency==="Yearly"&&start){
    const month=Number(start.slice(5,7))-1;
    const dateForYear=year=>localDateKey(new Date(year,month,Math.min(day,new Date(year,month+1,0).getDate())));
    const current=dateForYear(today.getFullYear());
    return current>=now?current:dateForYear(today.getFullYear()+1);
  }
  const year=today.getFullYear(),month=today.getMonth();
  const dueForMonth=offset=>localDateKey(new Date(year,month+offset,Math.min(day,new Date(year,month+offset+1,0).getDate())));
  const current=dueForMonth(0);
  return current>=now?current:dueForMonth(1);
}
function dueRows(dashboard){
  const rows=(D.recurring||[]).map(item=>[item,nextBillDate(item)]).sort((a,b)=>a[1].localeCompare(b[1]));
  const list=dashboard?rows.slice(0,3):rows;
  return list.map(([item,date])=>{
    const paid=(item.paidDates||[]).includes(date),account=getAccounts().find(a=>a.id===item.accountId);
    return '<div class="cashly-row"><span class="ti">'+categoryIcon(item.category)+'</span><div class="cashly-row-main"><strong>'+esc(item.name)+
      '</strong><small>'+esc([date,account?.name,paid?"Paid":"Unpaid"].filter(Boolean).join(" · "))+'</small></div><b>'+fF(item.amount)+'</b>'+
      '<button class="cashly-action" data-id="'+esc(item.id)+'" onclick="editBillReminder(this.dataset.id)">'+(dashboard?"Open":"Edit")+'</button></div>';
  }).join("")||'<p class="v7-sub">No reminders scheduled.</p>';
}
function editBillReminder(id){
  const prior=(D.recurring||[]).find(item=>item.id===id),dialog=document.createElement("dialog");
  dialog.className="ledger-dialog";
  const next=prior?nextBillDate(prior):"";
  const paid=prior&&(prior.paidDates||[]).includes(next);
  const freqs=["Once","Weekly","Monthly","Yearly"];
  dialog.innerHTML='<form><div class="ledger-heading"><h2>'+(prior?"Edit reminder":"Add reminder")+'</h2><button class="cashly-action" type="button" onclick="this.closest(\'dialog\').close()">Cancel</button></div>'+
    '<label>Name<input name="label" maxlength="60" value="'+esc(prior?.name||"")+'" required></label>'+
    '<label>Amount<input name="amount" type="number" step="0.01" min="0.01" value="'+esc(prior?.amount||"")+'" required></label>'+
    '<label>First due date<input name="date" type="date" value="'+esc(prior?.startDate||next||tdy())+'" required></label>'+
    '<label>Repeat<select name="frequency">'+freqs.map(value=>'<option '+(value===(prior?.frequency||"Once")?"selected":"")+'>'+value+'</option>').join("")+'</select></label>'+
    '<label>Account<select name="account"><option value="">None</option>'+getAccounts().map(a=>'<option value="'+esc(a.id)+'" '+(a.id===prior?.accountId?"selected":"")+'>'+esc(a.name)+'</option>').join("")+'</select></label>'+
    '<p class="v7-sub">Mark paid to update this reminder. Enter a payment separately if it is missing from the ledger.</p>'+
    '<button class="sub">Save reminder</button>'+
    (prior?'<div class="finance-actions"><button class="cashly-action" type="button" data-paid>'+(paid?"Mark unpaid":"Mark paid")+
      '</button><button class="cashly-action" type="button" data-remove>Remove</button></div>':'')+'</form>';
  async function update(edit){
    if(!await cashlyFormSave(dialog.querySelector("form"),()=>changeCashlyData(draft=>{
      draft.recurring=edit(draft.recurring);
    })))return;
    dialog.close();rC(true);
  }
  dialog.querySelector("form").onsubmit=event=>{
    event.preventDefault();
    const values=new FormData(event.target),name=values.get("label").trim(),amount=financePaise(values.get("amount"));
    const startDate=values.get("date");
    if(!name||!amount||!/^\d{4}-\d\d-\d\d$/.test(startDate))return;
    const bill={...(prior||{id:genId(),category:"bills",reminderOnly:true}),name,amount:amount/100,
      startDate,dayOfMonth:Number(startDate.slice(8)),frequency:values.get("frequency"),accountId:values.get("account")};
    update(items=>prior?items.map(item=>item.id===id?bill:item):items.concat(bill));
  };
  if(prior){
    dialog.querySelector("[data-paid]").onclick=()=>update(items=>items.map(item=>item.id===id?
      {...item,paidDates:paid?(item.paidDates||[]).filter(d=>d!==next):[...(item.paidDates||[]),next]}:item));
    dialog.querySelector("[data-remove]").onclick=()=>{if(confirm("Remove this reminder?"))update(items=>items.filter(item=>item.id!==id));};
  }
  document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
}
function rCreditHistory(){
  if(hideIncome())return "";
  const today=new Date(),rows=[];
  for(let offset=5;offset>=0;offset--){
    const date=new Date(today.getFullYear(),today.getMonth()-offset,1),key=localDateKey(date).slice(0,7);
    const count=D.transactions.filter(t=>t.type==="income"&&!t.excluded&&t.date?.startsWith(key)&&matchesTransactionScope(t)&&
      (catFilter==="all"||t.category===catFilter)&&(!txnMerchant||merchantName(t)===txnMerchant)&&transactionQueryMatch(t))
      .reduce((sum,t)=>sum+financePaise(t.amount),0);
    rows.push([date,count,key]);
  }
  const max=Math.max(1,...rows.map(row=>row[1])),total=rows.reduce((sum,row)=>sum+row[1],0);
  return '<section class="wk-card credit-history"><div class="week-day-summary"><h2 class="wk-card-title">Income across six months</h2><strong>'+
    fF(total/100)+'</strong></div><div class="credit-bars">'+rows.map(([date,amount,key])=>'<button class="cashly-action credit-month" data-month="'+key+
    '" onclick="openCreditMonth(this.dataset.month)" aria-label="'+MOFULL[date.getMonth()]+' '+fF(amount/100)+'"><span><i style="height:'+
    Math.round(100*amount/max)+'%"></i></span><small>'+MO[date.getMonth()]+'</small></button>').join("")+'</div></section>';
}
function openCreditMonth(key){
  const [year,month]=key.split("-").map(Number);
  dateFrom=key+"-01";dateTo=localDateKey(new Date(year,month,0));rC();
}
