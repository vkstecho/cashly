/* Statement preview, reconciliation and additive migration planning. No I/O or ledger writes. */
(function(root){
  "use strict";
  const fields=["date","time","amount","debit","credit","type","currency","merchant","description","category",
    "account","destination","card","reference","tags","note","kind","status"];
  const text=value=>String(value??"").trim();
  const lookup=(map,key)=>Object.hasOwn(map,key)?map[key]:"";
  const reference=value=>text(value).replace(/\s/g,"").toUpperCase();
  const batchId=digest=>{
    if(!/^[a-f0-9]{64}$/.test(digest))throw Error("Invalid file signature");
    return "statement_"+digest;
  };
  function dateValue(value){
    if(value instanceof Date)return CashlySms.dateKey(value.getFullYear(),value.getMonth()+1,value.getDate());
    const source=text(value);
    const named=/^(\d{1,2})[ -]([a-z]{3,9})[ -](\d{4})$/i.exec(source);
    if(named){
      const month=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(named[2].slice(0,3).toLowerCase())+1;
      return month?CashlySms.dateKey(named[3],month,named[1]):"";
    }
    return /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.test(source)
      ?CashlySms.dateFromText(source.split(/[ T]/,1)[0]):"";
  }
  function timeValue(value,date){
    if(typeof value==="number"&&value>=0&&value<1){
      const seconds=Math.min(86399,Math.round(value*86400));
      return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(part=>String(part).padStart(2,"0")).join(":");
    }
    const embedded=text(date).match(/[ T](\d{1,2}:\d{2}(?::\d{2})?)$/)?.[1]||"";
    if(value instanceof Date){
      return [value.getHours(),value.getMinutes(),value.getSeconds()].map(part=>String(part).padStart(2,"0")).join(":");
    }
    if(!text(value)&&date instanceof Date&&(date.getHours()||date.getMinutes()||date.getSeconds()))return timeValue(date,"");
    return text(value)||embedded;
  }
  function inputRow(row,columns,edit){
    return Object.fromEntries(fields.map(key=>[key,Object.hasOwn(edit,key)?edit[key]:row[columns[key]]]));
  }
  function rowResult(raw,maps,id){
    const date=dateValue(raw.date),time=timeValue(raw.time,raw.date),reported=text(raw.type).toLowerCase();
    const kind=text(raw.kind).toLowerCase().replace(/[ -]+/g,"-");
    const status=text(raw.status).toLowerCase();
    const numeric=value=>CashlySms.paise(text(value).replace(/^-/,""));
    const debit=numeric(raw.debit),credit=numeric(raw.credit),stated=numeric(raw.amount);
    const direction=/^(?:expense|debit|dr)$/.test(reported)?"expense":
      /^(?:income|credit|cr)$/.test(reported)?"income":reported==="transfer"?"transfer":"";
    const side=debit?"expense":credit?"income":"";
    const type=direction||side,amountPaise=stated||debit||credit;
    const currency=text(raw.currency).toUpperCase();
    if(!date||!amountPaise||!type||(reported&&!direction)||(debit&&credit)||
      (text(raw.debit)&&!debit&&!/^0(?:\.0+)?$/.test(text(raw.debit)))||
      (text(raw.credit)&&!credit&&!/^0(?:\.0+)?$/.test(text(raw.credit)))||
      (text(raw.amount)&&!stated)||(stated&&side&&stated!==(debit||credit))||
      (side&&direction&&direction!=="transfer"&&side!==direction)||
      (currency&&!["INR","₹","RS","RS."].includes(currency))||
      (time&&!/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s*[AP]M)?$/i.test(time))||
      (typeof raw.reference==="number"&&!Number.isSafeInteger(raw.reference))){
      return {id,raw,state:"invalid",reason:"Check date, amount, direction, time, currency or reference precision"};
    }
    const account=text(raw.account),destination=text(raw.destination),category=text(raw.category);
    const accountId=lookup(maps.accounts,account),toAccountId=lookup(maps.accounts,destination);
    const categoryId=lookup(maps.categories,category);
    const transaction={id,date,type,amount:amountPaise/100,currency:"INR",category:categoryId||"other",
      accountId,toAccountId:type==="transfer"?toAccountId:"",merchant:text(raw.merchant),
      note:text(raw.note)||text(raw.description)||text(raw.merchant),description:text(raw.description),
      transactionTime:time,transactionRef:text(raw.reference),cardHint:text(raw.card),financialKind:kind,
      tags:text(raw.tags).split(/[;,]/).map(tag=>tag.trim()).filter(Boolean),provenance:"statement",
      sourceAccount:account,sourceCategory:category,sourceDirection:text(raw.type)||side,sourceStatus:status,excluded:false};
    const unmappedAccounts=[...new Set([account,destination].filter(label=>label&&!lookup(maps.accounts,label)))];
    const unmappedCategories=category&&!categoryId?[category]:[];
    const adjustment=/refund|revers|settle|repay|own-transfer|card-bill|withdrawal/.test(kind);
    let reason="";
    if(status&&!/^(?:posted|completed|settled|successful|success)$/.test(status))reason="Verify transaction status";
    else if(unmappedAccounts.length||unmappedCategories.length)reason="Map the source labels";
    else if(!accountId||(type==="transfer"&&(!toAccountId||toAccountId===accountId)))reason="Confirm source and destination";
    else if(adjustment||type==="transfer")reason="Confirm how this movement affects the ledger";
    return {id,raw,transaction,unmappedAccounts,unmappedCategories,state:reason?"review":"candidate",reason};
  }
  function matches(item,known){
    const t=item.transaction,ref=reference(t.transactionRef);
    if(ref&&ref.length>=8&&/\d/.test(ref)){
      const shared=known.filter(entry=>reference(entry.transactionRef)===ref);
      const exact=shared.filter(entry=>entry.accountId&&entry.accountId===t.accountId&&
        entry.type===t.type&&CashlySms.paise(entry.amount)===CashlySms.paise(t.amount)&&
        (entry.financialKind||"payment")===(t.financialKind||"payment"));
      if(exact.length===1)return ["matched","Existing account, direction, movement and reference agree"];
      if(shared.length)return ["review","Conflicting or repeated reference"];
    }
    return known.some(entry=>entry.date===t.date&&entry.type===t.type&&
      CashlySms.paise(entry.amount)===CashlySms.paise(t.amount)&&
      (!ref||!reference(entry.transactionRef)))
      ?["review","Possible overlap in the ledger. Verify both records."]:null;
  }
  function preview({digest,rows,columns,accounts={},categories={},edits={},existing=[]}){
    const batch=batchId(digest),known=existing.slice(),items=[];
    const maps={accounts,categories};
    const counts={candidate:0,matched:0,review:0,invalid:0},totals={expense:0,income:0,transfer:0};
    const unmappedAccounts=new Set(),unmappedCategories=new Set();
    let from="",to="";
    rows.forEach((row,index)=>{
      if(!row.some(value=>text(value)))return;
      const item=rowResult(inputRow(row,columns,edits[index]||{}),maps,batch+"_"+index);
      item.index=index;
      if(item.transaction){
        const t=item.transaction;
        totals[t.type]+=CashlySms.paise(t.amount);
        if(!from||t.date<from)from=t.date;
        if(!to||t.date>to)to=t.date;
        item.unmappedAccounts.forEach(value=>unmappedAccounts.add(value));
        item.unmappedCategories.forEach(value=>unmappedCategories.add(value));
        const previous=known.find(entry=>entry.id===item.id);
        const match=previous?["matched","This row was already imported"]:matches(item,known);
        if(match&&(match[0]==="matched"||item.state==="candidate"))[item.state,item.reason]=match;
        if(item.state==="candidate")known.push(t);
      }
      counts[item.state]++;
      items.push(item);
    });
    return {batch,items,counts,totals,from,to,unmappedAccounts:[...unmappedAccounts],unmappedCategories:[...unmappedCategories],
      baseline:JSON.stringify(existing)};
  }
  function apply(ledger,plan,{backupVerified,approvedIds,stamp=Date.now()}){
    if(!backupVerified)throw Error("Confirm a readable backup before applying a migration");
    const history=ledger.statementImportBatches||[];
    if(history.some(batch=>batch.id===plan.batch))throw Error("This batch has already been applied");
    if(JSON.stringify(ledger.transactions)!==plan.baseline)throw Error("The ledger changed. Preview this batch again.");
    const approved=new Set(approvedIds);
    const additions=plan.items.filter(item=>approved.has(item.id)&&item.state==="candidate")
      .map(item=>({...item.transaction,importBatchId:plan.batch,createdAt:stamp}));
    if(!additions.length||additions.length!==approved.size)throw Error("Approve only reviewed, valid candidates");
    const batch={id:plan.batch,at:stamp,rows:additions};
    return {...ledger,transactions:additions.concat(ledger.transactions),statementImportBatches:history.concat(batch)};
  }
  function rollback(ledger,id){
    const history=ledger.statementImportBatches||[],batch=history.find(entry=>entry.id===id);
    if(!batch||batch.rolledBackAt)throw Error("No active batch found");
    const owned=new Map(batch.rows.map(row=>[row.id,row]));
    const changed=[],removed=[];
    const transactions=ledger.transactions.filter(row=>{
      if(!owned.has(row.id))return true;
      if(row.importBatchId!==id||!cashlySyncModel.equal(owned.get(row.id),row)){changed.push(row.id);return true;}
      removed.push(row.id);
      return false;
    });
    const updated={...batch,rolledBackAt:Date.now(),preservedIds:changed,removedIds:removed};
    return {ledger:{...ledger,transactions,statementImportBatches:history.map(entry=>entry===batch?updated:entry)},changed,removed};
  }
  root.CashlyStatement=Object.freeze({fields,preview,apply,rollback});
})(globalThis);
