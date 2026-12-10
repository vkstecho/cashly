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
    const adjustment=/refund|revers|settle|repay|own-transfer|card-bill|withdrawal|cash-deposit/.test(kind);
    const movement=/settle|repay|own-transfer|card-bill|withdrawal|cash-deposit/.test(kind);
    let reason="",reviewable=false;
    if(status&&!/^(?:posted|completed|settled|successful|success)$/.test(status))reason="Verify transaction status";
    else if(unmappedAccounts.length||unmappedCategories.length)reason="Map the source labels";
    else if(!accountId||(type==="transfer"&&(!toAccountId||toAccountId===accountId)))reason="Confirm source and destination";
    else if(movement&&type!=="transfer")reason="Record this movement as a transfer between its accounts";
    else if(adjustment||type==="transfer"){reason="Confirm how this movement affects the ledger";reviewable=true;}
    return {id,raw,transaction,unmappedAccounts,unmappedCategories,state:reason?"review":"candidate",reason,reviewable};
  }
  function matchIndex(existing){
    const ids=new Set(),refs=new Map(),amounts=new Set(),unreferencedAmounts=new Set();
    const amountKey=t=>[t.date,t.type,CashlySms.paise(t.amount)].join("|");
    const addTo=(map,key,t)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(t);};
    const add=t=>{
      ids.add(t.id);
      const ref=reference(t.transactionRef);
      if(ref)addTo(refs,ref,t);
      const key=amountKey(t);
      amounts.add(key);
      if(!ref)unreferencedAmounts.add(key);
    };
    existing.forEach(add);
    return {add,match(t){
      if(ids.has(t.id))return ["matched","This row was already imported",false];
      const ref=reference(t.transactionRef);
      const shared=ref&&ref.length>=8&&/\d/.test(ref)?refs.get(ref)||[]:[];
      const exact=shared.filter(entry=>entry.accountId&&entry.accountId===t.accountId&&entry.type===t.type&&
        CashlySms.paise(entry.amount)===CashlySms.paise(t.amount)&&
        (entry.financialKind||"payment")===(t.financialKind||"payment")&&
        (t.type!=="transfer"||entry.toAccountId===t.toAccountId));
      if(exact.length===1&&shared.length===1)return ["matched","Existing account, direction, movement and reference agree",false];
      if(shared.length)return ["review","Conflicting or repeated reference. Check the original statement.",false];
      if((ref?unreferencedAmounts:amounts).has(amountKey(t))){
        return ["review","Possible overlap in the ledger. Confirm only if this is a separate transaction.",true];
      }
      return null;
    }};
  }
  function preview({digest,rows,columns,accounts={},categories={},edits={},decisions={},existing=[]}){
    const batch=batchId(digest),known=matchIndex(existing),items=[];
    const maps={accounts,categories};
    const counts={candidate:0,matched:0,review:0,invalid:0,skipped:0},totals={expense:0,income:0,transfer:0};
    const unmappedAccounts=new Set(),unmappedCategories=new Set();
    let from="",to="";
    rows.forEach((row,index)=>{
      if(!row.some(value=>text(value)))return;
      const raw=inputRow(row,columns,edits[index]||{});
      const item=rowResult(raw,maps,batch+"_"+index),decision=decisions[index];
      item.index=index;
      if(item.transaction){
        const t=item.transaction;
        totals[t.type]+=CashlySms.paise(t.amount);
        if(!from||t.date<from)from=t.date;
        if(!to||t.date>to)to=t.date;
        item.unmappedAccounts.forEach(value=>unmappedAccounts.add(value));
        item.unmappedCategories.forEach(value=>unmappedCategories.add(value));
        const match=known.match(t);
        if(match&&(match[0]==="matched"||item.state==="candidate"||item.reviewable)){
          [item.state,item.reason,item.reviewable]=match;
        }
        if(item.state==="review"&&item.reviewable&&decision==="confirm"){
          item.state="candidate";item.reason="Confirmed during review";
        }
        if(decision==="skip"&&item.state!=="matched"){item.state="skipped";item.reason="Excluded from this batch";}
        if(item.state==="candidate")known.add(t);
      }else if(decision==="skip"){item.state="skipped";item.reason="Excluded from this batch";}
      counts[item.state]++;
      items.push(item);
    });
    // Keep the legacy counts shape when there are no skipped rows.
    if(!counts.skipped)delete counts.skipped;
    return {batch,items,counts,totals,from,to,unmappedAccounts:[...unmappedAccounts],unmappedCategories:[...unmappedCategories],
      baseline:JSON.stringify(existing)};
  }
  function canonical(value){
    if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
    if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+canonical(value[key])).join(",")+"}";
    return JSON.stringify(value);
  }
  function pdfTable(pages){
    const headers=["date","transaction date","value date","posting date","txn date"];
    const money=/^(?:amount|debit|credit|withdrawal|deposit)(?:\s*\(inr\))?$/i;
    let positions,columns,rows=[];
    for(const page of pages){
      let active=false;
      for(const row of page){
        const cells=row.filter(cell=>text(cell.text));
        if(cells.length<2)continue;
        const labels=cells.map(cell=>text(cell.text).toLowerCase());
        if(headers.includes(labels[0])&&labels.some(label=>money.test(label))){
          if(columns&&JSON.stringify(columns)!==JSON.stringify(labels))return null;
          positions=cells.map(cell=>cell.x-4);columns=labels;active=true;continue;
        }
        if(!active)continue;
        if(/^page\s+\d|^total\b|^closing balance\b/i.test(cells[0].text))break;
        const fields=columns.map(()=>"");
        for(const cell of cells){
          let index=positions.length-1;
          while(index>=0&&cell.x<positions[index])index--;
          if(index<0)return null;
          fields[index]=[fields[index],text(cell.text)].filter(Boolean).join(" ");
        }
        if(!dateValue(fields[0])||!fields.some((value,index)=>money.test(columns[index])&&CashlySms.paise(value.replace(/^-/,""))))return null;
        rows.push(fields);
      }
      if(!active)return null;
    }
    return columns&&rows.length?{columns,rows}:null;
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
    if(!batch||batch.rolledBackAt||batch.awaitingSync)throw Error("No active batch found");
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
  async function compact(ledger,id,digest){
    const history=ledger.statementImportBatches||[],batch=history.find(entry=>entry.id===id);
    if(!batch?.rows)throw Error("Import batch was not found");
    const proofs=await Promise.all(batch.rows.map(async row=>
      row.id.slice(id.length+1)+"."+await digest(canonical(row))));
    const packed={id:batch.id,at:batch.at,proofs};
    return {...ledger,statementImportBatches:history.map(entry=>entry===batch?packed:entry)};
  }
  async function rollbackBatch(ledger,id,digest){
    const history=ledger.statementImportBatches||[],batch=history.find(entry=>entry.id===id);
    if(!batch||batch.rolledBackAt||batch.awaitingSync)throw Error("No active batch found");
    if(!Array.isArray(batch.proofs))return rollback(ledger,id);
    const owned=new Map(batch.proofs.map(proof=>{const [index,hash]=proof.split(".");return [id+"_"+index,hash];}));
    const checked=await Promise.all(ledger.transactions.filter(row=>owned.has(row.id)).map(async row=>[
      row.id,row.importBatchId===id&&await digest(canonical(row))===owned.get(row.id)
    ]));
    const removed=checked.filter(([,same])=>same).map(([key])=>key);
    const changed=checked.filter(([,same])=>!same).map(([key])=>key);
    const removedSet=new Set(removed),updated={...batch,rolledBackAt:Date.now(),removedCount:removed.length,preservedCount:changed.length};
    return {ledger:{...ledger,transactions:ledger.transactions.filter(row=>!removedSet.has(row.id)),
      statementImportBatches:history.map(entry=>entry===batch?updated:entry)},removed,changed};
  }
  root.CashlyStatement=Object.freeze({fields,preview,apply,rollback,compact,rollbackBatch,canonical,pdfTable});
})(globalThis);
