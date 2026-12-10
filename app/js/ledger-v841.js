/* Owner-scoped record layout and a revision cursor for Firestore. */
(function(root){
  "use strict";
  const entities={transactions:"tx",accounts:"acct",splits:"split",recurring:"rec",statementImportBatches:"batch"};
  const recordFields=Object.fromEntries(Object.entries(entities).map(([field,kind])=>[kind,field]));
  const pageSize=750,writeLimit=80,proofPage=100;
  const validId=id=>typeof id==="string"&&/^[\w.-]{1,150}$/.test(id);
  const compare=(a,b)=>a<b?-1:a>b?1:0;
  function canonical(value){
    if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
    if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+canonical(value[key])).join(",")+"}";
    return JSON.stringify(value);
  }
  function records(data){
    const rows=new Map(),shape=[];
    const put=(id,kind,value)=>{
      if(rows.has(id))throw Error("Duplicate ledger record");
      rows.set(id,{kind,value});
    };
    for(const [field,value] of Object.entries(data)){
      if(!validId(field))throw Error("Invalid ledger field");
      const kind=Object.hasOwn(entities,field)?entities[field]:null;
      if(!kind){put("field_"+field,"field",value);continue;}
      if(!Array.isArray(value))throw Error("Invalid "+field);
      shape.push(field);
      for(const entry of value){
        if(!validId(entry?.id))throw Error("Invalid "+field+" ID");
        if(kind!=="batch"){put(kind+"_"+entry.id,kind,entry);continue;}
        if(Array.isArray(entry.proofs)){
          const {proofs,...batch}=entry;
          put("batch_"+entry.id,"batch",{...batch,proofCount:proofs.length});
          for(let index=0;index<proofs.length;index+=proofPage){
            put("proof_"+entry.id+"_"+String(index).padStart(8,"0"),"proof",
              {batch:entry.id,index,proofs:proofs.slice(index,index+proofPage)});
          }
        }else if(Array.isArray(entry.rows)){
          // Old backups predate fingerprint-only history, so preserve their full rollback evidence.
          const {rows:legacyRows,...batch}=entry;
          put("batch_"+entry.id,"batch",{...batch,legacyRowCount:legacyRows.length});
          for(const [index,row] of legacyRows.entries()){
            put("legacyproof_"+entry.id+"_"+String(index).padStart(8,"0"),"legacyproof",{batch:entry.id,index,row});
          }
        }else put("batch_"+entry.id,"batch",entry);
      }
    }
    put("shape","shape",shape.sort());
    return rows;
  }
  function dataOf(rows){
    const result={transactions:[]},batches=new Map(),proofs=new Map();
    let accountOrder;
    for(const [id,row] of rows){
      const {kind,value}=row;
      if(kind==="field")Object.defineProperty(result,id.slice(6),{value,writable:true,configurable:true,enumerable:true});
      else if(kind==="shape")for(const field of value)result[field]??=[];
      else if(kind==="order")accountOrder=value;
      else if(kind==="proof"||kind==="legacyproof"){
        if(!proofs.has(value.batch))proofs.set(value.batch,[]);
        proofs.get(value.batch).push(value);
      }else if(kind==="batch")batches.set(value.id,value);
      else if(Object.hasOwn(recordFields,kind))(result[recordFields[kind]]??=[]).push(value);
      else throw Error("Unknown ledger record kind");
    }
    if(batches.size)result.statementImportBatches=Array.from(batches.values(),entry=>{
      const {proofCount,legacyRowCount,...batch}=entry;
      const entries=(proofs.get(batch.id)||[]).sort((a,b)=>a.index-b.index);
      if(proofCount!==undefined)batch.proofs=entries.flatMap(entry=>entry.proofs||[]);
      if(legacyRowCount!==undefined)batch.rows=entries.map(entry=>entry.row).filter(Boolean);
      if((proofCount!==undefined&&batch.proofs.length!==proofCount)||
        (legacyRowCount!==undefined&&batch.rows.length!==legacyRowCount))batch.awaitingSync=true;
      return batch;
    });
    // Stable ordering across fresh devices, migrations and change pages.
    result.transactions.sort((a,b)=>compare(String(b.date||""),String(a.date||""))||
      (Number(b.createdAt)||0)-(Number(a.createdAt)||0)||compare(a.id,b.id));
    for(const field of ["splits","recurring","statementImportBatches"]){
      result[field]?.sort((a,b)=>(Number(a.at||a.createdAt)||0)-(Number(b.at||b.createdAt)||0)||compare(a.id,b.id));
    }
    const accounts=result.accounts;
    if(accounts&&Array.isArray(accountOrder)){
      const order=new Map(accountOrder.map((id,index)=>[id,index]));
      accounts.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity)||compare(a.id,b.id));
    }
    return result;
  }
  function flatten(data){
    const rows=records(data);
    if(data.accounts)rows.set("account_order",{kind:"order",value:data.accounts.map(row=>row.id)});
    return rows;
  }
  function changes(base,next,equal){
    const entries=[];
    for(const [id,value] of next)if(!equal(value,base.get(id)))entries.push({id,...value,deleted:false});
    for(const [id,{kind}] of base)if(!next.has(id))entries.push({id,kind,deleted:true,value:null});
    // Finish rollback evidence before publishing new statement rows. For rollback, mark the
    // batch only after deleting selected rows, so an interrupted reversal remains recoverable.
    const weight=entry=>entry.kind==="proof"||entry.kind==="legacyproof"?0:
      entry.kind==="batch"?(entry.deleted||entry.value?.rolledBackAt?3:1):2;
    return entries.sort((a,b)=>weight(a)-weight(b));
  }
  function apply(rows,edits){
    for(const {id,kind,deleted,value} of edits){
      if(deleted)rows.delete(id);
      else rows.set(id,{kind,value});
    }
    return rows;
  }
  function checkRow(owner,row){
    const path="users/"+owner+"/ledgerRows/"+row.id;
    const {id,...document}=row;
    const size=root.CashlyCapacity.measure(path,{...document,revision:1});
    if(size>root.CashlyCapacity.limit-root.CashlyCapacity.reserve)throw Error("Ledger record exceeds the Firestore limit");
    return size;
  }
  function meta(ref){return ref.collection("ledgerMeta").doc("state");}
  async function state(ref){
    const document=await meta(ref).get({source:"server"});
    return document.exists?document.data():null;
  }
  async function enroll(db,ref,profile,guard){
    const control=meta(ref),generation=crypto.randomUUID(),updated=Date.now();
    try{
      return await db.runTransaction(async tx=>{
        guard();
        const existing=await tx.get(control),user=await tx.get(ref);
        guard();
        if(existing.exists)return existing.data();
        if(user.exists)return null;
        const name=String(profile||"").slice(0,80);
        const marker={phase:"active",revision:1,generation,profile:name,updated,operation:null,enrolled:true};
        tx.set(ref,{cashlySchema:82,cashlyRevision:1,updated});
        tx.set(control,marker);
        return marker;
      });
    }catch(error){
      if(error.code!=="permission-denied")throw error;
      guard();
      // Firestore can evaluate the create condition against the winner before retrying the transaction.
      const existing=await state(ref);
      guard();
      if(existing)return existing;
      if((await ref.get({source:"server"})).exists)return null;
      throw error;
    }
  }
  async function read(ref,baseline,guard,first,progress=()=>{}){
    let start=first;
    for(let retry=0;retry<4;retry++){
      guard();
      start??=await state(ref);
      if(!start||start.phase!=="active")return {state:start};
      if(!Number.isSafeInteger(start.revision)||start.revision<1)throw Error("Invalid ledger revision");
      const previous=baseline?.scaled&&baseline.generation===start.generation&&baseline.revision<=start.revision?baseline:null;
      if(previous?.revision===start.revision)return {state:start,base:previous,reads:0};
      const rows=previous?flatten(previous.data):new Map();
      let cursor=null,reads=0,changed=false;
      const range=ref.collection("ledgerRows").where("revision",">",previous?.revision||0)
        .where("revision","<=",start.revision).orderBy("revision");
      for(;;){
        guard();
        const page=await (cursor?range.startAfter(cursor):range).limit(pageSize).get({source:"server"});
        reads+=page.size;
        progress(reads);
        apply(rows,page.docs.map(doc=>({id:doc.id,...doc.data()})));
        if(page.size<pageSize)break;
        cursor=page.docs.at(-1);
        // Avoid reading an entire outdated bootstrap under sustained writes.
        if(reads%(pageSize*3)===0&&(await state(ref))?.revision!==start.revision){changed=true;break;}
      }
      const end=await state(ref);
      if(!changed&&end?.phase==="active"&&end.generation===start.generation&&end.revision===start.revision){
        return {state:end,base:{data:dataOf(rows),profile:end.profile,revision:end.revision,
          generation:end.generation,scaled:true},reads};
      }
      start=end;
    }
    throw Error("Cloud ledger is changing. Retry sync.");
  }
  async function write(db,ref,current,edits,profile,guard,operation=null){
    if(edits.length>writeLimit)throw Error("Ledger transaction exceeds its page limit");
    let bytes=0;
    for(const row of edits)bytes+=checkRow(ref.id,row);
    if(bytes>4*1024*1024)throw Error("Ledger transaction exceeds its byte limit");
    const control=meta(ref);
    return db.runTransaction(async tx=>{
      guard();
      const before=(await tx.get(control)).data();
      guard();
      if(before?.phase!=="active"||before.generation!==current.generation||before.revision!==current.revision||
        (before.operation?.id||null)!==(current.operation?.id||null))
        return null;
      const revision=before.revision+1;
      for(const {id,...row} of edits)tx.set(ref.collection("ledgerRows").doc(id),{...row,revision});
      tx.update(control,{revision,profile,operation,updated:Date.now()});
      return {...before,revision,profile,operation};
    });
  }
  function boundedPage(owner,edits){
    const page=[];
    let bytes=0;
    for(const row of edits){
      bytes+=checkRow(owner,row);
      if(page.length>=writeLimit||bytes>4*1024*1024)break;
      page.push(row);
    }
    return page;
  }
  function audit(rows,paise){
    const totals={},counts={};
    for(const {kind,value} of rows.values()){
      counts[kind]=(counts[kind]||0)+1;
      if(kind!=="tx")continue;
      const month=/^\d{4}-\d\d/.test(value.date||"")?value.date.slice(0,7):"undated";
      const tally=totals[month]??={count:0,excluded:0,expense:0,income:0,transfer:0};
      tally.count++;
      if(value.excluded)tally.excluded++;
      else tally[value.type]=(tally[value.type]||0)+paise(value.amount);
    }
    return {counts,totals};
  }
  root.CashlyLedger=Object.freeze({meta,state,enroll,read,write,boundedPage,flatten,dataOf,changes,apply,checkRow,audit,canonical,pageSize,writeLimit});
})(globalThis);
