/* Parsing and duplicate classification shared by native, paste and share imports. */
(function (root) {
  'use strict';
  const ignored = /\b(?:otp|verification code|one.time password|failed|declined|unsuccessful|payment request|collect request|loan offer|due date|minimum due|credit limit has been|pre.approved)\b/i;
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
  function parse(body,{sender='',timestamp=null}={}) {
    if(typeof body!=='string')return null;
    const text=body.replace(/\s+/g,' ').trim();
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
    const category=direction==='income'?(/\bsalary\b/i.test(text)?'salary':'family'):
      /\b(swiggy|zomato|restaurant|cafe|food|dominos|pizza)\b/i.test(counterparty)?'food':
      /\b(uber|ola|rapido|irctc|metro|fuel)\b/i.test(counterparty)?'transport':
      /\b(amazon|flipkart|myntra|ajio|meesho)\b/i.test(counterparty)?'shopping':'other';
    return {amountPaise:amount,type:direction,kind,merchant:counterparty,merchantKey:merchantKey(counterparty),
      sender:token,masked:last4,sourceType,sourceKey:token&&last4?token+'|'+sourceType+'|'+last4:'',
      reference,date,time,messageTimestamp:timestamp,category,currency:'INR',
      confirmed:!!(amount&&direction&&date&&financial.test(text)&&kind==='payment')};
  }

  function decide(event,accountId,transactions) {
    if(transactions.some(t=>t.smsEventId===event.eventId))return 'duplicate';
    if(event.reference&&event.amountPaise&&event.type){
      const notices=transactions.filter(t=>String(t.transactionRef||'').toUpperCase()===event.reference);
      if(notices.length){
        const equivalent=notices.filter(t=>accountId&&t.accountId===accountId&&
          paise(t.amount)===event.amountPaise&&t.type===event.type&&(t.financialKind||'payment')===event.kind);
        return notices.length===1&&equivalent.length===1?'duplicate':'review';
      }
    }
    const overlaps=event.amountPaise&&event.date&&transactions.some(t=>t.date===event.date&&
      t.type===event.type&&paise(t.amount)===event.amountPaise&&!t.transactionRef);
    return event.confirmed&&accountId&&event.reference&&!event.historical&&!overlaps?'record':'review';
  }

  root.CashlySms=Object.freeze({parse,paise,dateKey,dateFromText,merchantKey,decide});
})(globalThis);
