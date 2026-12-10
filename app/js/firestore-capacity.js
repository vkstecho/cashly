/* Document accounting uses Firestore's field, value and document storage sizes. */
(function(root){
  const limit=1048576, reserve=16384;
  const encoder=new TextEncoder();
  const stringBytes=value=>encoder.encode(String(value)).byteLength+1;
  const mapBytes=(map,depth)=>32+Object.entries(map).reduce((total,[field,value])=>{
    const nameBytes=stringBytes(field);
    if(nameBytes>1501)throw Error("A Firestore field name exceeds 1,500 UTF-8 bytes");
    const bytes=valueBytes(value,depth);
    if(bytes>limit-89)throw Object.assign(Error("A Firestore field value exceeds its size limit"),{fieldBytes:bytes});
    return total+nameBytes+bytes;
  },0);
  function valueBytes(value,depth,insideArray=false){
    if(value===null||typeof value==="boolean")return 1;
    if(typeof value==="number"){
      if(!Number.isFinite(value))throw Error("Firestore ledger values must be finite");
      return 8;
    }
    if(typeof value==="string")return stringBytes(value);
    if(value instanceof Date||typeof value?.toMillis==="function")return 8;
    if(typeof value?.toUint8Array==="function")return value.toUint8Array().byteLength;
    if(value instanceof Uint8Array)return value.byteLength;
    if(value&&Number.isFinite(value.latitude)&&Number.isFinite(value.longitude)&&
      value.constructor?.name==="GeoPoint")return 16;
    if(typeof value?.path==="string"&&value.firestore&&typeof value.get==="function")return documentNameBytes(value.path);
    if(depth>20)throw Error("Firestore supports at most 20 nested array or map levels");
    if(Array.isArray(value)){
      if(insideArray)throw Error("Firestore cannot store directly nested arrays");
      return value.reduce((sum,item)=>sum+valueBytes(item,depth+1,true),0);
    }
    if(value&&typeof value==="object")return mapBytes(value,depth+1);
    throw Error("Unsupported Firestore ledger value");
  }
  function documentNameBytes(path){
    const segments=path.split("/");
    if(segments.length%2||segments.some(segment=>!segment||stringBytes(segment)>1501))throw Error("Invalid Firestore document path");
    return segments.reduce((size,segment)=>size+stringBytes(segment),16);
  }
  function measure(path,document){return documentNameBytes(path)+mapBytes(document,1);}
  function inspect(owner,fields,stored={}){
    let bytes;
    try{bytes=measure("users/"+owner,{...stored,...fields});}
    catch(error){
      if(!error.fieldBytes)throw error;
      return {bytes:null,limit,reserve,remaining:null,fits:false,safe:false,reason:error.message};
    }
    return {bytes,limit,reserve,remaining:limit-bytes,fits:bytes<=limit,safe:bytes<=limit-reserve};
  }
  root.CashlyCapacity=Object.freeze({inspect,measure,limit,reserve});
})(globalThis);
