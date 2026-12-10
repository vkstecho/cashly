/* Parsing and duplicate classification shared by native, paste and share imports. */
(function (root) {
  'use strict';
  const ignored = /\b(?:(?:otp|verification code|one.time password)(?:\s+is)?\s*[:=-]?\s*\d{4,8}|(?:payment|transaction|transfer|purchase|upi)(?:\s+(?:was|is|has|been|attempt|status))*\s*[:=-]?\s*(?:failed|declined|unsuccessful|pending)|collect request|payment request|(?:bank|card)\s+declined|otp\s+for\s+(?:card|bank|upi|payment)|loan offer|pre.approved)\b/i;
  const notice = /(?:^|[.!;]\s*|\s)(?:do not|don't|never|if (?:not|you)|in case (?:of|you)|for (?:help|support)|(?:statement |payment |next )?due date|minimum due)\b/i;
  const incoming = /\b(?:credited|deposited|received|salary credit|refunded)\b/i;
  const outgoing = /\b(?:debited|spent|paid|withdrawn|sent|purchase(?:d)?)\b/i;
  const financial = /\b(?:upi|neft|imps|rtgs|atm|bank|account|a\/c|card|wallet|transaction|refund|reversal|salary)\b/i;

  function paise(value) {
    const text=String(value ?? '').trim().replace(/^(?:inr|rs\.?|₹)\s*/i,'').replace(/\s*(?:inr|rs\.?)$/i,'');
    const match=/^(\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text);
    if(!match)return null;
    const cents=Number(match[1].replace(/,/g,''))*100+Number((match[2]||'').padEnd(2,'0'));
    return Number.isSafeInteger(cents)&&cents>0&&cents<=999999999999 ? cents : null;
  }
  function dateKey(year,month,day) {
    const value=String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
    const parsed=new Date(value+'T00:00:00Z');
    return Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===value?value:'';
  }
  function dateFromText(text) {
    const iso=/\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
    if(iso)return dateKey(iso[1],iso[2],iso[3]);
    const local=/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})\b/.exec(text);
    return local?dateKey(local[3].length===2?'20'+local[3]:local[3],local[2],local[1]):'';
  }
  function localDay(timestamp) {
    if(!Number.isFinite(timestamp)||timestamp<=0)return '';
    const date=new Date(timestamp);
    return Number.isFinite(date.valueOf())?dateKey(date.getFullYear(),date.getMonth()+1,date.getDate()):'';
  }
  function senderKey(sender) {
    return String(sender||'').trim().toUpperCase().replace(/^[A-Z]{2}-(?=[A-Z0-9]{4,})/,'').replace(/[^A-Z0-9-]/g,'').slice(0,32);
  }
  function merchantKey(merchant) {
    return String(merchant||'').normalize('NFKC').toLocaleLowerCase('en-IN').trim().replace(/\s+/g,' ');
  }
  function categoryFor(direction,merchant,salary=false) {
    if(direction==='income')return salary?'salary':'family';
    if(/\b(swiggy|zomato|restaurant|cafe|food|dominos|pizza)\b/i.test(merchant))return 'food';
    if(/\b(indian oil|indianoil|bharat petroleum|hindustan petroleum|hpcl|bpcl|fuel)\b/i.test(merchant))return 'fuel';
    if(/\b(uber|ola|rapido|irctc|metro)\b/i.test(merchant))return 'transport';
    if(/\b(bigg?basket|blinkit|zepto|dmart|reliance fresh|jiomart)\b/i.test(merchant))return 'groceries';
    if(/\b(airtel|jio fiber|bsnl|vi recharge|broadband|electricity)\b/i.test(merchant))return 'bills';
    if(/\b(apollo pharmacy|medplus|pharmeasy|netmeds|pharmacy)\b/i.test(merchant))return 'health';
    if(/\b(bookmyshow|pvr|inox|netflix|spotify)\b/i.test(merchant))return 'entertainment';
    return /\b(amazon|flipkart|myntra|ajio|meesho)\b/i.test(merchant)?'shopping':'other';
  }
  function clockMinutes(value) {
    const match=/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i.exec(value||'');
    if(!match)return null;
    let hour=+match[1];
    if(match[3])hour=hour%12+(match[3].toUpperCase()==='PM'?12:0);
    return hour*60+Number(match[2]);
  }
  function parse(body,{sender='',timestamp=null}={}) {
    if(typeof body!=='string')return null;
    const text=body.replace(/\s+/g,' ').trim().split(notice,1)[0].trim();
    if(!text||ignored.test(text))return null;
    const credit=incoming.test(text),debit=outgoing.test(text);
    const adjustments=/\b(refund(?:ed)?|reversal|reversed)\b/i.test(text);
    if(!credit&&!debit&&!adjustments&&!financial.test(text))return null;
    const amounts=[...text.matchAll(/(?:₹|\bINR\b|\bRs\.?\s*)(\s*\d[\d,]*(?:\.\d{1,2})?)(?![\d.])/gi)]
      .filter(hit=>!/(?:\bbal(?:ance)?|\bavailable(?:\s+(?:limit|credit|balance|bal))?|\blimit)\s*[:=.-]?\s*$/i.test(text.slice(Math.max(0,hit.index-35),hit.index)))
      .map(hit=>paise(hit[1])).filter(Boolean);
    if(!amounts.length)return null;
    const distinct=[...new Set(amounts)];
    const amount=distinct.length===1?distinct[0]:null;
    const bill=/\b(?:credit card bill|card repayment|card payment received|payment towards (?:your )?(?:credit )?card|bill payment to (?:your )?(?:credit )?card)\b/i.test(text);
    const own=/\b(?:own[- ]account|self[- ]transfer|between your accounts)\b/i.test(text);
    const withdrawal=/\b(?:atm|cash)\s*(?:cash\s*)?(?:withdrawal|withdrawn)\b|\bwithdrawn\b.*\batm\b/i.test(text);
    const kind=bill?'card-settlement':own?'own-transfer':withdrawal?'cash-withdrawal':adjustments
      ? (/\brefund(?:ed)?\b/i.test(text)?'refund':'reversal'):'payment';
    const direction=credit===debit?null:credit?'income':'expense';
    let counterparty=(/(?:\b(?:at|to|from|towards)\s+|\binfo:\s*)(?!a\/c\b|a\/c\s|acct\b|account\b|card\b|your\b|upi\b|bank\b|inr\b|rs\b|₹|\d{2,}\b)([\p{L}\p{N}@&._ -]{3,64})/iu.exec(text)?.[1]||'')
      .split(/\s+(?:on|via|using|ref|utr|rrn|neft|imps|rtgs|avl|balance|call|if)\b/i)[0].trim().replace(/[. -]+$/,'');
    const instrument=/\b(a\/c|account|acct|(?:credit|debit) card|card|wallet)\s*(?:ending(?: in)?\s*)?[:.-]?\s*(?:x{1,}|\*{1,}|•{1,})?\s*(\d{3,4})(?!\d)/i.exec(text);
    const token=senderKey(sender),last4=instrument?.[2]||'';
    const label=instrument?.[1]?.toLowerCase()||'';
    const sourceType=label.includes('card')?(label.startsWith('credit')?'credit-card':label.startsWith('debit')?'debit-card':'card')
      : label==='wallet'?'wallet':label?'bank':'unknown';
    const ref=(/\b(?:upi(?:\s*(?:ref(?:erence)?|txn))?|utr|rrn|ref(?:erence)?|txn\s*id)\s*(?:no\.?|number|id)?\s*[:#.-]?\s*([a-z0-9]{8,24})\b/i.exec(text)?.[1]||'').toUpperCase();
    const reference=/\d/.test(ref)?ref:'';
    const explicitDate=dateFromText(text),date=explicitDate||localDay(timestamp);
    const time=/\b(?:at\s+)?((?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s*[AP]M)?)\b/i.exec(text)?.[1]||'';
    const category=categoryFor(direction,counterparty,/\bsalary\b/i.test(text));
    return {amountPaise:amount,type:direction,kind,merchant:counterparty,merchantKey:merchantKey(counterparty),
      sender:token,masked:last4,sourceType,sourceKey:token&&last4?token+'|'+sourceType+'|'+last4:'',
      reference,date,time,messageTimestamp:timestamp,category,currency:'INR',
      confirmed:!!(amount&&direction&&date&&financial.test(text)&&kind==='payment')};
  }

  function suggestedAccount(event,accounts){
    if(!event.issuer||!/^\d{3,4}$/.test(event.masked||""))return "";
    const aliases=[["hdfc","hdfc"],["icici","icici"],["state bank","sbi"],["sbi","sbi"],["axis","axis"],
      ["kotak","kotak"],["idfc","idfc"],["yes bank","yes"]];
    function bankOf(name){return aliases.find(([token])=>new RegExp("\\b"+token+"\\b","i").test(name))?.[1]||"";}
    const issuer=bankOf(event.issuer);
    if(!issuer)return "";
    const allowed={bank:["bank","savings"],"credit-card":["credit"],"debit-card":["debit"],card:["credit","debit"],wallet:["wallet"]};
    const choices=accounts.filter(a=>String(a.masked)===event.masked&&bankOf(a.name)===issuer&&allowed[event.sourceType]?.includes(a.type));
    return choices.length===1?choices[0].id:"";
  }

  const dateAmount=(date,type,amount)=>[date,type,amount].join("|");
  function index(transactions){
    const byEvent=new Set(),byRef=new Map(),byAmount=new Map();
    const push=(map,key,row)=>{
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(row);
    };
    const add=row=>{
      if(row.smsEventId)byEvent.add(row.smsEventId);
      if(row.transactionRef)push(byRef,String(row.transactionRef).toUpperCase(),row);
      push(byAmount,dateAmount(row.date,row.type,paise(row.amount)),row);
    };
    transactions.forEach(add);
    return {byEvent,byRef,byAmount,add};
  }
  function decide(event,accountId,transactions){
    const ledger=Array.isArray(transactions)?index(transactions):transactions;
    if(event.eventId&&ledger.byEvent.has(event.eventId))return 'duplicate';
    if(event.reference&&event.amountPaise&&event.type){
      const notices=ledger.byRef.get(event.reference)||[];
      if(notices.length){
        const equivalent=notices.filter(t=>accountId&&t.accountId===accountId&&
          paise(t.amount)===event.amountPaise&&t.type===event.type&&(t.financialKind||'payment')===event.kind);
        return notices.length===1&&equivalent.length===1?'duplicate':'review';
      }
    }
    if(!event.confirmed||!accountId||event.historical||!event.eventId)return 'review';
    const eligibleWithoutReference=!!(event.issuer&&event.sourceKey&&event.merchant&&event.messageTimestamp);
    if(!event.reference&&!eligibleWithoutReference)return 'review';
    const nearby=ledger.byAmount.get(dateAmount(event.date,event.type,event.amountPaise))||[];
    const overlaps=nearby.some(t=>{
      if(event.reference&&t.transactionRef)return false;
      if(t.financialKind&&t.financialKind!==event.kind)return false;
      const left=clockMinutes(event.time),right=clockMinutes(t.transactionTime);
      // Distinct transaction times are useful where both messages report them explicitly.
      if(t.accountId===accountId&&left!==null&&right!==null&&Math.abs(left-right)>=15)return false;
      return true;
    });
    return overlaps?'review':'record';
  }

  root.CashlySms=Object.freeze({parse,paise,dateKey,dateFromText,merchantKey,categoryFor,suggestedAccount,index,decide});
})(globalThis);
