/** Only local links to an individual task open the shared drawer. */
export function taskIdFromLink(href:string,base:string):string|null {
 try{const url=new URL(href,base),origin=new URL(base).origin;
 const id=url.searchParams.get('task');
 return url.origin===origin&&/^\/tarefas\/?$/.test(url.pathname)&&id&&/^[1-9]\d*$/.test(id)?id:null;
 }catch{return null;}
}
