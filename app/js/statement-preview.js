/* Read files locally. The owner will validate the real format before applying any migration. */
var cashlyStatementPreview=null;
function clearStatementPreview(){cashlyStatementPreview=null}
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
      var state={owner,name:file.name,format,edits:{},page:0};
      if(format==="pdf"){
        if(!window.pdfjsLib)throw Error("PDF reader unavailable");
        var task=pdfjsLib.getDocument({data:bytes,isEvalSupported:false});
        try{
          var pdf=await task.promise;
          if(pdf.numPages>150)throw Error("Split large PDFs into smaller files for text review");
          state.pages=[];
          for(var index=1;index<=pdf.numPages;index++){
            var page=await pdf.getPage(index),content=await page.getTextContent();
            state.pages.push(content.items.map(item=>item.str+(item.hasEOL?"\n":" ")).join(""));
          }
        }finally{await task.destroy();}
      }else{
        if(!["csv","xls","xlsx"].includes(format)||!window.XLSX)throw Error("CSV or workbook reader unavailable");
        state.fileDigest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))]
          .map(byte=>byte.toString(16).padStart(2,"0")).join("");
        state.workbook=XLSX.read(bytes,{type:"array",cellDates:true,raw:format==="csv",cellFormula:false,sheets:null});
      }
      if(!syncOwner(owner)||cV!=="importData")return;
      cashlyStatementPreview=state;
      if(state.workbook)await selectStatementSheet(state.workbook.SheetNames[0]);
      else drawStatementPreview();
    }catch(error){if(syncOwner(owner))toast(error.message||"Could not read this file");}
  };
  input.click();
}
async function selectStatementSheet(name){
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner)||!state.workbook?.SheetNames.includes(name))return;
  try{
    var sheet=state.workbook.Sheets[name];
    if(!sheet?.["!ref"])throw Error("This sheet has no rows");
    var range=XLSX.utils.decode_range(sheet["!ref"]);
    if(range.e.r-range.s.r>10000||range.e.c-range.s.c>=80)throw Error("Use a sheet with up to 10,000 records and 80 columns");
    var rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:true,blankrows:true});
    var header=rows.findIndex(row=>row.some(value=>String(value??"").trim()));
    if(header<0)throw Error("This sheet has no rows");
    var digest=await smsDigest(state.fileDigest+"\n"+name);
    if(cashlyStatementPreview!==state||!syncOwner(state.owner)||cV!=="importData")return;
    Object.assign(state,{nameOfSheet:name,digest,headers:rows[header],rows:rows.slice(header+1),
      accounts:{},categories:{},edits:{},columns:{},page:0});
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
  drawStatementPreview();
}
function updateStatementColumns(event){
  event.preventDefault();
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  state.columns=Object.fromEntries([...new FormData(event.target)].filter(([,index])=>index!=="").map(([key,index])=>[key,Number(index)]));
  state.edits={};state.page=0;drawStatementPreview();
}
function updateStatementRow(event,index){
  event.preventDefault();
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  state.edits[index]=Object.fromEntries(new FormData(event.target));
  drawStatementPreview();
}
function adjustStatementPage(offset){
  var state=cashlyStatementPreview;
  if(!state||!syncOwner(state.owner))return;
  state.page=Math.max(0,state.page+offset);drawStatementPreview();
}
function drawStatementPreview(){
  var state=cashlyStatementPreview,box=$("statement-preview");
  if(!state||!box||!syncOwner(state.owner))return;
  var heading='<h3>'+esc(state.name)+'</h3><p>'+esc(state.format.toUpperCase())+' · Local preview</p>';
  if(state.pages){
    box.innerHTML='<section class="cashly-settings-form">'+heading+
      '<p>Review extracted text. A verified layout adapter is required before PDF rows can be previewed as transactions.</p>'+
      (state.pages.some(page=>page.trim())?state.pages.map((page,index)=>'<details><summary>Page '+(index+1)+
        '</summary><pre>'+esc(page||"No text found")+'</pre></details>').join(""):'<p>No selectable text was found. Use a CSV or workbook if available.</p>')+'</section>';
    return;
  }
  var template='<section class="cashly-settings-form">'+heading+'<label>Worksheet<select onchange="selectStatementSheet(this.value)">'+
    state.workbook.SheetNames.map(name=>statementOption(name,name,state.nameOfSheet)).join("")+'</select></label>'+
    '<form onsubmit="updateStatementColumns(event)"><details '+(Object.keys(state.columns).length?"":"open")+'><summary>Map source columns</summary>'+
    CashlyStatement.fields.map(field=>'<label>'+esc(field)+'<select name="'+field+'">'+statementOption("","Unavailable",state.columns[field])+
      state.headers.map((label,index)=>statementOption(index,String(label||"Column "+(index+1)),state.columns[field])).join("")+'</select></label>').join("")+
    '<button class="cashly-action">Preview mapped rows</button></details></form>';
  if(!Object.keys(state.columns).length){box.innerHTML=template+"</section>";return;}
  var plan=CashlyStatement.preview({...state,existing:D.transactions});
  var money=value=>"₹"+(value/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  template+='<p>'+plan.items.length+' source rows · '+esc(plan.from||"Unknown")+' to '+esc(plan.to||"Unknown")+'</p>'+
    '<p>Source expenses '+money(plan.totals.expense)+' · Income '+money(plan.totals.income)+' · Transfers '+money(plan.totals.transfer)+'</p>'+
    '<p>'+plan.counts.candidate+' new · '+plan.counts.matched+' matched · '+plan.counts.review+' need review · '+plan.counts.invalid+' invalid</p>'+
    '<p>'+plan.unmappedAccounts.length+' unmapped accounts · '+plan.unmappedCategories.length+' unmapped categories</p>'+
    statementMapping("Accounts",[...new Set(Object.keys(state.accounts).concat(plan.unmappedAccounts))],getAccounts(),state.accounts,"accounts")+
    statementMapping("Categories",[...new Set(Object.keys(state.categories).concat(plan.unmappedCategories))],CATS.map(item=>({id:item.id,name:item.l})),state.categories,"categories");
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
      }).join("")+'<button class="cashly-action">Update preview row</button></form></details>';
  }).join("");
  template+='<div class="cashly-account-actions"><button class="cashly-action" '+(state.page?"":"disabled")+
    ' onclick="adjustStatementPage(-1)">Previous rows</button><button class="cashly-action" '+(state.page<maxPage?"":"disabled")+
    ' onclick="adjustStatementPage(1)">Next rows</button></div><p>Ledger changes require a validated export, a readable backup and approval.</p></section>';
  box.innerHTML=template;
}
