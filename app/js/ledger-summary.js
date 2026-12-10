/* Totals are integer paise; account movement and cash-flow reporting are separate. */
function cashlyLedgerSummary(transactions,account=""){
  const total={income:0,expense:0,transferIn:0,transferOut:0,categories:Object.create(null)};
  for(const item of transactions){
    if(item.excluded)continue;
    const amount=financePaise(item.amount);
    if(item.type==="transfer"){
      if(account&&item.accountId===account)total.transferOut+=amount;
      if(account&&item.toAccountId===account)total.transferIn+=amount;
    }else if(!account||item.accountId===account){
      if(item.type==="income")total.income+=amount;
      if(item.type==="expense"){
        total.expense+=amount;
        const category=item.category||"other";
        total.categories[category]=(total.categories[category]||0)+amount;
      }
    }
  }
  total.net=total.income-total.expense+total.transferIn-total.transferOut;
  return total;
}
