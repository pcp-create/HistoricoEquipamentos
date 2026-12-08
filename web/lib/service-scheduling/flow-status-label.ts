/** Normalize ERP labels that already include (or repeat) their numeric code. */
export function flowStatusLabel(name:unknown,id?:unknown){
 let text=String(name||'').trim();
 while(/^(\d+)\s*[-–—:]\s*\1\s*[-–—:]/.test(text))text=text.replace(/^(\d+)\s*[-–—:]\s*\1\s*[-–—:]\s*/, '$1 - ');
 if(text&&/^\d+\s*[-–—:]/.test(text))return text;
 return [id,text].filter(v=>v!==undefined&&v!==null&&v!=='').join(' - ')||'Não informado';
}
