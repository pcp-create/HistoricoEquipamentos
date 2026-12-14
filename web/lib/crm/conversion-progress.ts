type Progress = {state:string;linkId?:string;nextItem?:number;message?:string|null;[key:string]:unknown};
/** Only resume a persisted, definitely rejected step. Ambiguous writes must never be retried. */
export function canResumePartial(result:Progress){
 return result.state==='partial' && !/faturad|não permite alteração|HTTP (403|422)\b/i.test(result.message||'');
}
export async function finishConversion(
 initial:Progress,
 advance:(id:string)=>Promise<Progress>,
 wait:(ms:number)=>Promise<void> = ms=>new Promise(resolve=>setTimeout(resolve,ms)),
){
 let result=initial, retries=0, step=result.nextItem;
 while(result.linkId && (result.state==='ready'||canResumePartial(result))){
  if(result.state==='partial'){
   if(retries>=2)break;
   retries++;
   await wait(retries*1500);
  }
  result=await advance(result.linkId);
  // Reset the retry budget only when the persisted item index actually advances.
  if(typeof result.nextItem==='number' && typeof step==='number' && result.nextItem>step)retries=0;
  if(typeof result.nextItem==='number')step=result.nextItem;
 }
 return result;
}
