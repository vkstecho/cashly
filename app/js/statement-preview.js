/* Read files locally and commit only an explicitly reviewed and backed-up batch. */
var cashlyStatementPreview=null,statementBackup=null,statementBusy=false;
function clearStatementPreview(){cashlyStatementPreview=null;statementBackup=null;}
function statementDigest(data){return smsDigest(CashlyStatement.canonical(JSON.parse(JSON.stringify(data))));}
function freshStatementPlan(state){return CashlyStatement.preview({...state,existing:D.transactions});}
function chooseCashlyStatement(){
  if(!syncOwner(uid))return;
  var owner=uid,input=document.createElement("input");
  input.type="file";input.accept=".csv,.xls,.xlsx,.pdf";
  input.onchange=async function(){
    var file=input.files[0];
    if(!file)return;
    try{
      if(file.size>20*1024*1024)throw Error("Choose a file smaller than 20 MB");
      var format=file.name.split(".").at(-1).toLowerCase(),bytes=await file.arrayBuffer();
      var state={owner,name:file.name,format,edits:{},page:0,
        fileDigest:[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))]
          .map(byte=>byte.toString(16).padStart(2,"0")).join("")};
      if(format==="pdf"){
        if(!window.pdfjsLib)throw Error("PDF reader unavailable");
        var task=pdfjsLib.getDocument({data:bytes,isEvalSupported:false});
        try{
          var pdf=await task.promise;
          if(pdf.numPages>150)throw Error("Split large PDFs into smaller files for text review");
          state.pages=[];
          const tables=[];
          for(var index=1;index<=pdf.numPages;index++){
            var page=await pdf.getPage(index),content=await page.getTextContent();
            state.pages.push(content.items.map(item=>item.str+(item.hasEOL?"\n":" ")).join(""));
            const grouped=[];
            for(const item of content.items){
              if(!item.str?.trim()||!item.transform)continue;
              const [,,,,x,y]=item.transform;
              const line=grouped.find(entry=>Math.abs(entry.y-y)<2);
              const cell={text:item.str,x};
              if(line)line.cells.push(cell);else grouped.push({y,cells:[cell]});
            }
            tables.push(grouped.sort((a,b)=>b.y-a.y).map(entry=>entry.cells.sort((a,b)=>a.x-b.x)));
          }
          const table=CashlyStatement.pdfTable(tables);
          if(table){state.pdfTable=table;delete state.pages;}
        }finally{await task.destroy();}
      }else{
        if(!["csv","xls","xlsx"].includes(format)||!window.XLSX)throw Error("CSV or workbook reader unavailable");
        state.workbook=XLSX.read(bytes,{type:"array",cellDates:true,raw:format==="csv",cellFormula:false,sheets:null});
      }
      if(!syncOwner(owner)||cV!=="importData")return;
      cashlyStatementPreview=state;
      if(state.pdfTable||state.workbook)await selectStatementSheet(state.pdfTable?"PDF table":state.workbook.SheetNames[0]);
      else drawStatementPreview();
    }catch(error){if(syncOwner(owner))toast(error.message||"Could not read this file");}
  };
  input.click();
}
async function selectStatementSheet(name){
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner)||!(state.pdfTable?name==="PDF table":state.workbook?.SheetNames.includes(name)))return;
  try{
    let rows;
    if(state.pdfTable)rows=[state.pdfTable.columns,...state.pdfTable.rows];
    else{
      const sheet=state.workbook.Sheets[name];
      if(!sheet?.["!ref"])throw Error("This sheet has no rows");
      const range=XLSX.utils.decode_range(sheet["!ref"]);
      if(range.e.r-range.s.r>50000||range.e.c-range.s.c>=80)throw Error("Use a sheet with up to 50,000 records and 80 columns");
      rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:true,blankrows:true});
    }
    var header=rows.findIndex(row=>row.some(value=>String(value??"").trim()));
    if(header<0)throw Error("This sheet has no rows");
    var digest=await smsDigest(state.fileDigest+"\n"+name);
    if(cashlyStatementPreview!==state||!syncOwner(state.owner)||cV!=="importData")return;
    Object.assign(state,{nameOfSheet:name,digest,headers:rows[header],rows:rows.slice(header+1),
      accounts:{},categories:{},edits:{},columns:{},decisions:{},page:0});
    drawStatementPreview();
  }catch(error){toast(error.message);}
}
function statementOption(value,label,selected){
  return '<option value="'+esc(value)+'" '+(String(value)===String(selected)?"selected":"")+'>'+esc(label)+'</option>';
}
function statementMapping(title,labels,targets,mappings,group){
  if(!labels.length)return "";
  return '<fieldset><legend>'+title+'</legend>'+labels.map(label=>'<label>'+esc(label)+'<select data-group="'+group+'" data-label="'+
    esc(label)+'" onchange="updateStatementMapping(this)">'+statementOption("","Choose a Cashly match",Object.hasOwn(mappings,label)?mappings[label]:"")+
    targets.map(target=>statementOption(target.id,target.name,Object.hasOwn(mappings,label)?mappings[label]:"")).join("")+'</select></label>').join("")+'</fieldset>';
}
function updateStatementMapping(select){
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  var key=select.dataset.label,map=state[select.dataset.group];
  if(select.value)Object.defineProperty(map,key,{value:select.value,writable:true,enumerable:true,configurable:true});
  else delete map[key];
  state.decisions={};
  drawStatementPreview();
}
function updateStatementColumns(event){
  event.preventDefault();
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  state.columns=Object.fromEntries([...new FormData(event.target)].filter(([,index])=>index!=="").map(([key,index])=>[key,Number(index)]));
  state.edits={};state.decisions={};state.page=0;drawStatementPreview();
}
function updateStatementRow(event,index){
  event.preventDefault();
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  state.edits[index]=Object.fromEntries(new FormData(event.target));
  delete state.decisions[index];
  drawStatementPreview();
}
function decideStatementRow(index,value){
  const state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  const row=freshStatementPlan(state).items.find(item=>item.index===index);
  if(!row||value==="confirm"&&!(row.state==="review"&&row.reviewable))return;
  if(value==="reset")delete state.decisions[index];
  else if(value==="confirm"||value==="skip")state.decisions[index]=value;
  drawStatementPreview();
}
function statementBackupControls(label){
  return '<div class="finance-actions"><button class="cashly-action" type="button" onclick="downloadStatementBackup()">Download ledger backup</button>'+
    '<button class="cashly-action" type="button" onclick="verifyStatementBackup()">Verify backup file</button></div>'+
    '<p role="status">'+(statementBackup?.owner===uid?"Backup verified. Cashly will recheck it before the write.":esc(label))+'</p>';
}
async function downloadStatementBackup(){
  if(!syncOwner(uid))return;
  const owner=uid,data=JSON.parse(JSON.stringify(D));
  const backup={owner,data,user:ad?.name||"",exported:new Date().toISOString(),version:"8.4"};
  backup.digest=await statementDigest(data);
  if(!syncOwner(owner))return;
  const name="Cashly_Ledger_"+tdy()+".json",content=JSON.stringify(backup);
  if(window.Capacitor?.isPluginAvailable?.("CashlyBackup")){
    try{await window.Capacitor.Plugins.CashlyBackup.saveLedger({name,content});}
    catch(error){if(syncOwner(owner))toast(error.message);return;}
  }else{
    const url=URL.createObjectURL(new Blob([content],{type:"application/json"}));
    const anchor=document.createElement("a");anchor.href=url;anchor.download=name;
    anchor.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  if(!syncOwner(owner))return;
  toast("Backup downloaded. Reopen the file to verify it.");
}
function verifyStatementBackup(){
  if(!syncOwner(uid))return;
  const owner=uid,input=document.createElement("input");
  statementBackup=null;
  input.type="file";input.accept=".json";
  input.onchange=async()=>{
    try{
      const file=input.files[0];
      if(!file||file.size>32*1024*1024)throw Error("Choose the current Cashly ledger backup");
      const backup=JSON.parse(await file.text());
      validateCashlyData(backup.data);
      const digest=await statementDigest(D);
      if(!syncOwner(owner))return;
      if(backup.owner!==owner||backup.digest!==digest||await statementDigest(backup.data)!==digest)
        throw Error("Backup does not match this account and its current ledger");
      if(!syncOwner(owner))return;
      statementBackup={owner,digest};drawStatementPreview();toast("Backup verified");
    }catch(error){if(syncOwner(owner)){drawStatementPreview();toast(error.message);}}
  };
  input.click();
}
async function requireStatementBackup(owner){
  const verified=statementBackup;
  if(!verified||verified.owner!==owner)throw Error("Download and verify a current ledger backup");
  const digest=await statementDigest(D);
  if(!syncOwner(owner)||digest!==verified.digest)throw Error("Ledger changed. Download and verify a new backup.");
  return digest;
}
async function scanStatementCapacity(owner,proposed){
  const record=readSyncRecord(DK);
  const reference=window.CASHLY_DEVICE_TEST===true?null:db.collection("users").doc(owner);
  if(record.scaled){
    const checkpoint=await CashlyLedger.state(reference);
    if(!syncOwner(owner)||record.token!==syncSeenToken||checkpoint?.phase!=="active"||checkpoint.operation||
      !record.base||record.base.generation!==checkpoint.generation||record.base.revision!==checkpoint.revision){
      throw Error("Sync your ledger before importing or rolling back");
    }
    const edits=CashlyLedger.changes(CashlyLedger.flatten(record.base.data),CashlyLedger.flatten(proposed),cashlySyncModel.equal);
    const bytes=edits.reduce((size,row)=>size+CashlyLedger.checkRow(owner,row),0);
    return {fits:true,safe:true,bytes,scaled:true,count:edits.length};
  }
  const snapshot=reference?await reference.get({source:"server"}):null;
  if(!syncOwner(owner)||record.token!==syncSeenToken)throw Error("The active ledger changed during preflight");
  const stored=snapshot?.exists?snapshot.data():{};
  const revision=Number(stored.cashlyRevision)||0;
  if(snapshot?.exists&&(!record.base||record.base.revision!==revision))throw Error("Sync your ledger before importing or rolling back");
  if(snapshot&&!snapshot.exists&&record.base)throw Error("The cloud ledger changed. Review sync before importing.");
  return CashlyCapacity.inspect(owner,ledgerCloudFields(proposed,ad?.name||"",revision+1),stored);
}
function statementTotals(rows){
  const totals={expense:0,income:0,transfer:0};
  for(const transaction of rows)totals[transaction.type]+=CashlySms.paise(transaction.amount)||0;
  return totals;
}
function statementMoney(value){return "₹"+(value/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});}
function describeStatementTotals(row){
  return "Expenses "+statementMoney(row.expense)+" · Income "+statementMoney(row.income)+" · Transfers "+statementMoney(row.transfer);
}
function statementHistory(){
  const rows=(D.statementImportBatches||[]).slice().reverse().map(batch=>
    '<div class="cashly-account-actions"><span>'+esc(new Date(batch.at).toLocaleString())+' · '+(batch.proofs||batch.rows||[]).length+
    ' added'+(batch.rolledBackAt?' · Rolled back':batch.awaitingSync?' · Sync pending':'')+'</span>'+
    (batch.rolledBackAt||batch.awaitingSync?'':'<button class="cashly-action" data-batch="'+esc(batch.id)+'" onclick="reviewStatementRollback(this.dataset.batch)">Review rollback</button>')+'</div>').join("");
  return '<section class="cashly-settings-form"><h3>Import history</h3>'+(rows||'<p>No statement imports yet.</p>')+
    (rows?statementBackupControls("A fresh verified backup is required before rollback."):"")+'</section>';
}
async function reviewStatementRollback(batch){
  if(statementBusy||!syncOwner(uid))return;
  const owner=uid;statementBusy=true;
  try{
    const digest=await requireStatementBackup(owner);
    const result=await CashlyStatement.rollbackBatch(D,batch,smsDigest);
    const capacity=await scanStatementCapacity(owner,result.ledger);
    if(!capacity.fits)throw Error("The rollback would exceed Firestore capacity");
    if(!syncOwner(owner)||await statementDigest(D)!==digest)throw Error("The ledger changed. Verify a new backup.");
    if(!confirm("Remove "+result.removed.length+" unchanged imported rows and preserve "+result.changed.length+" edited rows?"))return;
    if(await commitStatementLedger(result.ledger)){drawStatementPreview();toast("Rollback saved. Check sync status.");}
  }catch(error){if(syncOwner(owner))toast(error.message);}
  finally{statementBusy=false;}
}
async function commitStatementLedger(ledger){
  if(!await saveLedgerDurably(ledger))throw Error("The ledger was not updated. Review local storage or sync status.");
  statementBackup=null;
  return true;
}
async function importStatementBatch(){
  const state=cashlyStatementPreview;
  if(!state||statementBusy||!syncOwner(state.owner))return;
  const owner=state.owner;statementBusy=true;
  try{
    const digest=await requireStatementBackup(owner),plan=freshStatementPlan(state);
    if(plan.counts.review||plan.counts.invalid)throw Error("Review or explicitly exclude unresolved rows");
    const approved=plan.items.filter(item=>item.state==="candidate").map(item=>item.id);
    const stamp=Date.now();
    const full=CashlyStatement.apply(D,plan,{backupVerified:true,approvedIds:approved,stamp});
    const ledger=await CashlyStatement.compact(full,plan.batch,smsDigest),capacity=await scanStatementCapacity(owner,ledger);
    if(!capacity.safe)throw Error(capacity.reason||"This batch would use "+capacity.bytes.toLocaleString()+" bytes. Keep at least 16 KiB available in the ledger document.");
    if(!syncOwner(owner)||cashlyStatementPreview!==state||await statementDigest(D)!==digest||
      JSON.stringify(freshStatementPlan(state))!==JSON.stringify(plan))throw Error("The preview or ledger changed. Review again.");
    if(!confirm("Import "+approved.length+" transactions? "+describeStatementTotals(statementTotals(full.statementImportBatches.at(-1).rows))+
      (capacity.scaled?". "+capacity.count+" cloud records after reconciliation.":". Firestore document: "+
      capacity.bytes.toLocaleString()+" of "+capacity.limit.toLocaleString()+" bytes.")))return;
    if(await commitStatementLedger(ledger)){drawStatementPreview();toast("Import saved. Check sync status.");}
  }catch(error){if(syncOwner(owner))toast(error.message);}
  finally{statementBusy=false;}
}
function adjustStatementPage(offset){
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  state.page=Math.max(0,state.page+offset);drawStatementPreview();
}
function drawStatementPreview(){
  var state=cashlyStatementPreview,box=$("statement-preview");
  if(!box||!syncOwner(uid))return;
  if(!state||state.owner!==uid){box.innerHTML=statementHistory();return;}
  var heading='<h3>'+esc(state.name)+'</h3><p>'+esc(state.format.toUpperCase())+' · Local preview</p>';
  if(state.pages){
    box.innerHTML='<section class="cashly-settings-form">'+heading+
      '<p>Review extracted text. A verified layout adapter is required before PDF rows can be previewed as transactions.</p>'+
      (state.pages.some(page=>page.trim())?state.pages.map((page,index)=>'<details><summary>Page '+(index+1)+
        '</summary><pre>'+esc(page||"No text found")+'</pre></details>').join(""):'<p>No selectable text was found. Use a CSV or workbook if available.</p>')+'</section>'+statementHistory();
    return;
  }
  var template='<section class="cashly-settings-form">'+heading+'<label>Worksheet<select onchange="selectStatementSheet(this.value)">'+
    (state.pdfTable?["PDF table"]:state.workbook.SheetNames).map(name=>statementOption(name,name,state.nameOfSheet)).join("")+'</select></label>'+
    '<form onsubmit="updateStatementColumns(event)"><details '+(Object.keys(state.columns).length?"":"open")+'><summary>Map source columns</summary>'+
    CashlyStatement.fields.map(field=>'<label>'+esc(field)+'<select name="'+field+'">'+statementOption("","Unavailable",state.columns[field])+
      state.headers.map((label,index)=>statementOption(index,String(label||"Column "+(index+1)),state.columns[field])).join("")+'</select></label>').join("")+
    '<button class="cashly-action">Preview mapped rows</button></details></form>';
  if(!Object.keys(state.columns).length){box.innerHTML=template+"</section>"+statementHistory();return;}
  var plan=freshStatementPlan(state);
  var money=value=>"₹"+(value/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  template+='<p>'+plan.items.length+' source rows · '+esc(plan.from||"Unknown")+' to '+esc(plan.to||"Unknown")+'</p>'+
    '<p>Source expenses '+money(plan.totals.expense)+' · Income '+money(plan.totals.income)+' · Transfers '+money(plan.totals.transfer)+'</p>'+
    '<p>'+plan.counts.candidate+' new · '+plan.counts.matched+' matched · '+plan.counts.review+' need review · '+plan.counts.invalid+' invalid'+(plan.counts.skipped?' · '+plan.counts.skipped+' excluded':'')+'</p>'+
    '<p>'+plan.unmappedAccounts.length+' unmapped accounts · '+plan.unmappedCategories.length+' unmapped categories</p>'+
    statementMapping("Accounts",[...new Set(Object.keys(state.accounts).concat(plan.unmappedAccounts))],getAccounts(),state.accounts,"accounts")+
    statementMapping("Categories",[...new Set(Object.keys(state.categories).concat(plan.unmappedCategories))],[...new Map(eCats().concat(iCats()).map(item=>[item.id,{id:item.id,name:item.l}])).values()],state.categories,"categories");
  var maxPage=Math.max(0,Math.ceil(plan.items.length/12)-1);
  state.page=Math.min(maxPage,state.page);
  template+=plan.items.slice(state.page*12,state.page*12+12).map(item=>{
    var t=item.transaction;
    var label=t?[t.date,t.merchant||t.description||"Transaction",money(CashlySms.paise(t.amount))].join(" · "):"Row "+(item.index+1);
    var fields=["date","time","amount","debit","credit","type","currency","merchant","description","account","destination","category","card","reference","tags","note","kind","status"];
    return '<details><summary>'+esc(label)+' · '+esc(item.state)+'</summary><p>'+esc(item.reason||"Ready for review")+'</p>'+
      '<form onsubmit="updateStatementRow(event,'+item.index+')">'+fields.map(field=>{
        var value=item.raw[field];
        if(value instanceof Date)value=localDateKey(value);
        return '<label>'+esc(field)+'<input name="'+field+'" value="'+esc(value??"")+'"></label>';
      }).join("")+'<button class="cashly-action">Update preview row</button></form>'+
      (item.reviewable&&item.state==="review"?'<button class="cashly-action" onclick="decideStatementRow('+item.index+',\'confirm\')">Confirm reviewed row</button>':'')+
      (item.state==="skipped"?'<button class="cashly-action" onclick="decideStatementRow('+item.index+',\'reset\')">Restore row</button>':
        item.state!=="matched"?'<button class="cashly-action" onclick="decideStatementRow('+item.index+',\'skip\')">Exclude this row</button>':'')+
      '</details>';
  }).join("");
  template+='<div class="cashly-account-actions"><button class="cashly-action" '+(state.page?"":"disabled")+
    ' onclick="adjustStatementPage(-1)">Previous rows</button><button class="cashly-action" '+(state.page<maxPage?"":"disabled")+
    ' onclick="adjustStatementPage(1)">Next rows</button></div></section>';
  const eligible=plan.items.filter(item=>item.state==="candidate").map(item=>item.transaction);
  const consumed=(D.statementImportBatches||[]).some(item=>item.id===plan.batch);
  let estimate="";
  if(eligible.length&&!consumed){
    try{
      if(readSyncRecord(DK).scaled){
        estimate='<p>Each changed Firestore record is checked before saving. Large batches sync in pages.</p>';
      }else{
      const preview=CashlyStatement.apply(D,plan,{backupVerified:true,approvedIds:eligible.map(item=>item.id)});
      const metadata=preview.statementImportBatches.map(batch=>batch.id===plan.batch?
        {id:batch.id,at:batch.at,proofs:batch.rows.map(row=>row.id.split("_").at(-1)+"."+ "0".repeat(64))}:batch);
      const fields=ledgerCloudFields({...preview,statementImportBatches:metadata},ad?.name||"",1);
      const capacity=CashlyCapacity.inspect(uid,fields);
      estimate=capacity.reason?'<p>'+esc(capacity.reason)+'</p>':'<p>Ledger estimate '+capacity.bytes.toLocaleString()+' / '+capacity.limit.toLocaleString()+
        ' bytes. Cashly checks the exact cloud document before saving.</p>';
      }
    }catch(error){estimate='<p>'+esc(error.message)+'</p>';}
  }
  box.innerHTML=template+'<section class="cashly-settings-form"><h3>Confirm import</h3><p>'+esc(describeStatementTotals(statementTotals(eligible)))+
    '</p>'+estimate+(consumed?'<p>This source sheet already has a recorded batch.</p>':
      statementBackupControls("Verify a backup of the current ledger.")+
      '<button class="cashly-action" onclick="importStatementBatch()" '+(!eligible.length||plan.counts.review||plan.counts.invalid?"disabled":"")+
      '>Import reviewed transactions</button>')+'</section>'+statementHistory();
}
