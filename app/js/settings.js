/* Full-screen account routes. Destructive, export and sign-in prompts remain contextual. */
function rProfileEditor(){
  var user=auth?.currentUser,name=ad?.name||"";
  return v7Back("Edit profile","account")+
    '<form class="cashly-settings-form" onsubmit="saveProfile(event)">'+
    '<button class="cashly-profile-avatar" type="button" id="profilePhoto" onclick="uploadProfilePic()" aria-label="Change profile photo">'+
    accountAvatar(name.charAt(0).toUpperCase()||"C")+'</button>'+
    '<label>Display name<input name="name" value="'+esc(name)+'" minlength="2" maxlength="80" required></label>'+
    '<label>Contact mobile<input name="phone" value="'+esc(ad?.phone||"")+'" inputmode="numeric" pattern="[0-9]{10}" maxlength="10"></label>'+
    '<p>Changing this contact number does not change your Firebase sign-in number.</p>'+
    '<p>Registered email: '+esc(user?.email||"Not linked")+'</p>'+
    '<button class="cashly-action" type="submit">Save changes</button></form>'+
    (!user?.phoneNumber?preferenceGroup("Sign-in",preferenceRow("lock","Link a sign-in number","Verify with Firebase OTP","addMobileNumber()")):"");
}
function rAccountsSources(){
  var records=getAccounts();
  return v7Back("Accounts & sources","preferences")+
    preferenceGroup("Cashly accounts",records.map(function(account){
      var id=esc(account.id);
      return '<div class="cashly-account-item"><button type="button" class="preference-row" data-id="'+id+'" onclick="openAccountHistory(this.dataset.id)">'+
        '<span class="preference-icon tone-sources">'+v7Icon("wallet")+'</span><span><strong>'+esc(account.name)+'</strong><small>'+
        esc(account.type)+' · '+fF(account.balance||0)+'</small></span><span aria-hidden="true">›</span></button>'+
        '<div class="cashly-account-actions"><button class="cashly-action" data-id="'+id+'" onclick="openWalletEditor(this.dataset.id)">Edit account</button>'+
        '<button class="cashly-action" data-id="'+id+'" onclick="deleteAccount(this.dataset.id)">Remove</button></div></div>';
    }).join("")+preferenceRow("wallet","Add Account","Add cash, bank, card or wallet","openWalletEditor()"))+
    preferenceGroup("Account sources",preferenceRow("sms","SMS account mappings","Review which senders and accounts are linked","sV('smsTracking')"));
}
function openAccountHistory(id){
  if(!getAccounts().some(account=>account.id===id))return;
  sV("transactions",function(){txnAccount=id});
}
function rThemePreferences(){
  return v7Back("Theme","preferences")+preferenceGroup("Appearance",
    preferenceSwitch("Dark mode","Use the dark Cashly palette.",getTheme()==="dark","toggleTheme()"));
}
function rCurrencyPreferences(){
  var selected=getCurrency();
  return v7Back("Currency","preferences")+preferenceGroup("Ledger display currency",
    Object.entries(CURRENCIES).map(([code,data])=>'<button class="preference-row" aria-pressed="'+(code===selected)+
      '" data-code="'+esc(code)+'" onclick="setCurrency(this.dataset.code)"><span class="preference-icon tone-money">'+esc(data.s)+'</span><span><strong>'+
      esc(data.n)+'</strong><small>'+esc(code)+'</small></span><span>'+(code===selected?'✓':'')+'</span></button>').join(""))+
    '<p class="v7-sub">Currency changes the display symbol on existing amounts. It does not convert balances.</p>';
}
function rImportData(){
  return v7Back("Import data","preferences")+preferenceGroup("Statements",
    preferenceRow("document","Preview a statement","Review a CSV, workbook or extracted PDF before migration","chooseCashlyStatement()"))+
    preferenceGroup("Other sources",
      preferenceRow("sms","Paste bank SMS","Review a message before adding a transaction","openSMSImport()")+
      preferenceRow("archive","Restore Cashly backup","Use a previously downloaded Cashly JSON backup","restoreJSON()"))+
    '<div id="statement-preview"></div>';
}
function rBackupPreferences(){
  return v7Back("Backup","preferences")+preferenceGroup("Cashly data",
    preferenceRow("archive","Download backup","Save a private JSON file with your Cashly data","backupJSON()")+
    preferenceRow("document","Export statement","Choose a date range for a PDF","oM('pdfrange')")+
    preferenceRow("archive","Restore backup","Replace the ledger after review and confirmation","restoreJSON()"))+
    (!scaledRecord(uid)?preferenceGroup("Cloud ledger",preferenceRow("archive","Upgrade cloud ledger","Keep a verified backup during migration","startCashlyLedgerMigration()")):"")+
    preferenceGroup("Data removal",preferenceRow("lock","Clear transaction data","Use after downloading a backup","clearAll()"));
}
async function clearAll(){
  if(!syncOwner(uid)||!confirm("Clear this Cashly ledger across synced devices?"))return;
  if(!await sv(emptyD()))return;
  toast("Ledger cleared");rC();
}
