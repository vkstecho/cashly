/* Cashly – export.js */
// PDF EXPORT
function exportPDF(fromD,toD){
  toast("Generating statement...");
  setTimeout(function(){try{
    var jsPDF=window.jspdf.jsPDF;
    var doc=new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});
    var W=210,H=297,M=15;
    var PURPLE=[62,39,122],GREEN=[46,125,50],RED=[197,40,40],GREY=[120,120,120],LILAC=[214,198,240];

    // Filter: date range + exclude non-counted transactions
    var txns=D.transactions.filter(function(t){
      if(t.excluded)return false;
      if(!t.date)return false;
      if(fromD&&t.date<fromD)return false;
      if(toD&&t.date>toD)return false;
      return true;
    });
    function fmtD(s){try{return new Date(s).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"})}catch(e){return s}}
    var periodTxt=(fromD||toD)?((fromD?fmtD(fromD):"Start")+"  -  "+(toD?fmtD(toD):"Today")):"All Time";

    // ---- HEADER BAND ----
    doc.setFillColor(PURPLE[0],PURPLE[1],PURPLE[2]);
    doc.rect(0,0,W,40,"F");
    try{doc.addImage(MF_LOGO,"JPEG",M,7,26,26)}catch(e){}
    doc.setTextColor(255,255,255);
    doc.setFont("helvetica","bold");doc.setFontSize(20);
    doc.text("Cashly",M+31,16.5);
    doc.setFont("helvetica","normal");doc.setFontSize(8.5);
    doc.setTextColor(LILAC[0],LILAC[1],LILAC[2]);
    doc.text("Powered by VKS Tech",M+31,22);
    var pbw=doc.getTextWidth("Powered by VKS Tech");
    try{doc.addImage(VKS_LOGO,"JPEG",M+31+pbw+1.8,18.6,4.6,4.6)}catch(e){}
    doc.setTextColor(255,255,255);doc.setFontSize(10);doc.setFont("helvetica","bold");
    doc.text("Account Statement",M+31,29);
    // right-side account info
    doc.setFontSize(9.5);doc.setFont("helvetica","bold");doc.setTextColor(255,255,255);
    doc.text(ad&&ad.name?ad.name:"User",W-M,11.5,{align:"right"});
    doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(LILAC[0],LILAC[1],LILAC[2]);
    var ry=16;
    if(ad&&ad.phone&&/^[0-9]{10}$/.test(ad.phone)){doc.text("+91 "+ad.phone,W-M,ry,{align:"right"});ry+=4.3}
    doc.text("Period: "+periodTxt,W-M,ry,{align:"right"});ry+=4.3;
    doc.text("Generated: "+fmtD(new Date()),W-M,ry,{align:"right"});ry+=4.3;
    doc.text(txns.length+" transaction"+(txns.length===1?"":"s"),W-M,ry,{align:"right"});

    // ---- SUMMARY ----
    var inc=0,exp=0;
    txns.forEach(function(t){if(t.type==="income")inc+=t.amount;else if(t.type==="expense")exp+=t.amount});
    var net=inc-exp;
    var nws=getNWS(txns);
    var y=52;
    var cardW=(W-2*M-12)/3,cardH=22,gap=6;
    function sumCard(x,label,value,col){
      doc.setFillColor(248,246,252);
      doc.roundedRect(x,y,cardW,cardH,2.5,2.5,"F");
      doc.setFont("helvetica","normal");doc.setFontSize(7.5);doc.setTextColor(GREY[0],GREY[1],GREY[2]);
      doc.text(label,x+cardW/2,y+8,{align:"center"});
      doc.setFont("helvetica","bold");doc.setFontSize(12.5);doc.setTextColor(col[0],col[1],col[2]);
      doc.text(value,x+cardW/2,y+16,{align:"center"});
    }
    sumCard(M,"TOTAL INCOME",fP(inc),GREEN);
    sumCard(M+cardW+gap,"TOTAL EXPENSE",fP(exp),RED);
    sumCard(M+2*(cardW+gap),"NET BALANCE",(net<0?"-":"")+fP(net),net<0?RED:PURPLE);
    y+=cardH+8;
    doc.setDrawColor(232,228,240);doc.setFillColor(252,251,254);
    doc.roundedRect(M,y,W-2*M,12,2,2,"FD");
    doc.setFontSize(8.5);doc.setFont("helvetica","bold");
    var seg=(W-2*M)/3;
    doc.setTextColor(GREEN[0],GREEN[1],GREEN[2]);
    doc.text("Needs  "+fP(nws.need),M+seg*0.5,y+7.5,{align:"center"});
    doc.setTextColor(230,81,0);
    doc.text("Wants  "+fP(nws.want),M+seg*1.5,y+7.5,{align:"center"});
    doc.setTextColor(21,101,192);
    doc.text("Savings  "+fP(nws.savings),M+seg*2.5,y+7.5,{align:"center"});
    y+=19;

    // ---- TRANSACTION TABLE ----
    if(txns.length>0){
      var sorted=txns.slice().sort(function(a,b){return(b.date||"").localeCompare(a.date||"")});
      var rows=sorted.map(function(t){
        var c=gC(t.category),isInc=t.type==="income";
        return[t.date||"-",t.note||c.l,c.l,c.g||"-",isInc?"CR":"DR",isInc?fP(t.amount):"",!isInc?fP(t.amount):""];
      });
      doc.autoTable({
        startY:y,
        head:[["Date","Description","Category","Group","Dr/Cr","Income","Expense"]],
        body:rows,
        foot:[["","","","","TOTAL",fP(inc),fP(exp)]],
        styles:{fontSize:7.5,cellPadding:2,lineColor:[236,236,236],lineWidth:0.1,textColor:[45,45,45],valign:"middle"},
        headStyles:{fillColor:PURPLE,textColor:[255,255,255],fontStyle:"bold",fontSize:7.5},
        footStyles:{fillColor:[237,231,246],textColor:PURPLE,fontStyle:"bold",fontSize:8},
        alternateRowStyles:{fillColor:[250,249,252]},
        columnStyles:{
          0:{cellWidth:20},
          2:{cellWidth:26},
          3:{cellWidth:18,halign:"center"},
          4:{cellWidth:14,halign:"center"},
          5:{cellWidth:25,halign:"right"},
          6:{cellWidth:25,halign:"right"}
        },
        margin:{left:M,right:M,bottom:18},
        didParseCell:function(data){
          if(data.section==="body"){
            if(data.column.index===4){data.cell.styles.textColor=data.cell.raw==="CR"?GREEN:RED;data.cell.styles.fontStyle="bold"}
            if(data.column.index===5&&data.cell.raw)data.cell.styles.textColor=GREEN;
            if(data.column.index===6&&data.cell.raw)data.cell.styles.textColor=RED;
          }
        }
      });
    }else{
      doc.setFontSize(10);doc.setFont("helvetica","normal");doc.setTextColor(GREY[0],GREY[1],GREY[2]);
      doc.text("No transactions in the selected period.",W/2,y+12,{align:"center"});
    }

    // ---- FOOTER (every page) ----
    var pages=doc.internal.getNumberOfPages();
    for(var p=1;p<=pages;p++){
      doc.setPage(p);
      var fy=H-9;
      doc.setDrawColor(232,228,240);doc.line(M,fy-4.5,W-M,fy-4.5);
      doc.setFontSize(7.5);doc.setFont("helvetica","bold");doc.setTextColor(PURPLE[0],PURPLE[1],PURPLE[2]);
      var bw=doc.getTextWidth("Cashly");
      doc.text("Cashly",M,fy);
      doc.setFont("helvetica","normal");doc.setTextColor(GREY[0],GREY[1],GREY[2]);
      doc.text(" - Powered by VKS Tech",M+bw,fy);
      doc.text("cashly.vkstech.com",W/2,fy,{align:"center"});
      doc.text("Page "+p+" of "+pages,W-M,fy,{align:"right"});
    }

    doc.save("Cashly_Statement_"+(fromD||"all")+"_to_"+(toD||"now")+".pdf");
    toast("Statement downloaded!");
  }catch(e){toast("Error: "+(e.message||e))}},300);
}

// PDF IMPORT (Axio format)
function backupJSON(){
  var data={data:D,exported:new Date().toISOString(),user:ad?ad.name:"User",version:"5"};
  var blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  var url=URL.createObjectURL(blob);
  var a=document.createElement("a");a.href=url;
  a.download="Cashly_Backup_"+new Date().toISOString().slice(0,10)+".json";
  a.click();URL.revokeObjectURL(url);
  toast("Backup downloaded!");
}
function restoreJSON(){
  var owner=uid;
  var inp=document.createElement("input");inp.type="file";inp.accept=".json";
  inp.onchange=function(e){
    var f=e.target.files[0];if(!f)return;
    var r=new FileReader();
    r.onload=function(ev){
      try{
        if(!syncOwner(owner))return;
        var imp=JSON.parse(ev.target.result);
        validateCashlyData(imp.data);
        if(!confirm("Replace all current data with backup? This cannot be undone."))return;
        localStorage.setItem(DK+"_recovery_"+crypto.randomUUID(),JSON.stringify(D));
        D=imp.data;sv();toast("Restored "+D.transactions.length+" transactions!");cM();rC();
      }catch(err){toast("Error: "+err.message)}
    };
    r.readAsText(f);
  };
  inp.click();
}
