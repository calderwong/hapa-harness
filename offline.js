// Public prototype: original interface with no live service.
window.fetch=async function(path,init={}){
 const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
 const url=new URL(path,location.href), method=init.method||'GET';
 if(url.origin!==location.origin)return reply({message:'No external requests in this preview.'},403);
 if(url.pathname==='/session'&&method==='POST')return reply({});
 if(method==='GET'){
  if(url.pathname==='/v1/harness/snapshot')return reply({mounts:[],conversations:[],tasks:[],chat_turns:[],red_conversations:[]});
  if(url.pathname==='/v1/harness/events')return reply({events:[]});
  if(url.pathname==='/capabilities')return reply({preview:'Offline; no live data, models or actions.'});
 }
 return reply({message:'Unavailable in this offline preview.'},403);
};
document.addEventListener('DOMContentLoaded',()=>{
 const status=document.querySelector('#connection'); if(!status)return;
 const mark=()=>{const value='Offline preview · no live services or data';if(status.textContent!==value)status.textContent=value;};
 new MutationObserver(mark).observe(status,{childList:true,characterData:true,subtree:true});mark();
});
