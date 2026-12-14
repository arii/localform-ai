import { chromium } from "playwright";
import { writeFileSync, mkdirSync, rmSync, readdirSync, renameSync } from "node:fs";
const base="http://localhost:8765/app/";
const SIZE={width:1280,height:720};
const browser=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]});
const raw="public/f/g1-raw"; rmSync(raw,{recursive:true,force:true});
const ctx=await browser.newContext({viewport:SIZE,recordVideo:{dir:raw,size:SIZE}});
await ctx.addInitScript(()=>{
 try{const s={onboarded:1,ackVersion:1,firstRunDone:true,setupDone:true,breathIntroShown:true,consent:{version:1,at:"2026-01-01T00:00:00.000Z"}};localStorage.setItem("posture-guard:v1",JSON.stringify(s));}catch{}
 window.__ev=[]; const T0=performance.now(); const log=(k,x)=>window.__ev.push([Math.round(performance.now()-T0),k,x]);
 const oc=AudioNode.prototype.connect; const taps=new WeakMap();
 AudioNode.prototype.connect=function(d,...r){
   try{ if(d instanceof AudioDestinationNode){ const c=this.context; if(!taps.has(c)){const md=c.createMediaStreamDestination(); taps.set(c,md); const rec=new MediaRecorder(md.stream); window.__chunks=[]; rec.ondataavailable=e=>window.__chunks.push(e.data); rec.start(); window.__rec=rec; window.__recStart=performance.now()-T0; log("rec-start",0);} oc.call(this,taps.get(c)); } }catch(e){log("tapErr",String(e))}
   return oc.call(this,d,...r);};
 const os=AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start=function(...a){log("buffer-start",this.buffer?this.buffer.duration.toFixed(2):"nobuf");return os.apply(this,a);};
 const sp=window.speechSynthesis&&speechSynthesis.speak; if(sp) speechSynthesis.speak=function(u){log("speak",u.text);return sp.call(speechSynthesis,u)};
});
const page=await ctx.newPage(); const t0=Date.now();
page.on("console",m=>{if(/cue|voice|audio/i.test(m.text()))console.log("console",m.text().slice(0,120))});
await page.goto(base+"?v="+Date.now()); await page.waitForTimeout(1200);
await page.click("#start-demo");
await page.waitForFunction(()=>getComputedStyle(document.getElementById("start-overlay")).display==="none",null,{timeout:30000});
const tStart=(Date.now()-t0)/1000; console.log("demo started at video t",tStart);
await page.waitForTimeout(42000);
const ev=await page.evaluate(()=>window.__ev); console.log(JSON.stringify(ev));
const b64=await page.evaluate(async()=>{ if(!window.__rec) return null; await new Promise(r=>{window.__rec.onstop=r; window.__rec.stop();}); const b=new Blob(window.__chunks); const buf=new Uint8Array(await b.arrayBuffer()); let s=""; for(let i=0;i<buf.length;i+=32768)s+=String.fromCharCode(...buf.subarray(i,i+32768)); return btoa(s);});
if(b64) writeFileSync("public/f/g1-audio.webm",Buffer.from(b64,"base64")); console.log("audio bytes",b64?b64.length:0);
await ctx.close(); await browser.close();
const f=readdirSync(raw).filter(x=>x.endsWith(".webm"))[0]; renameSync(`${raw}/${f}`,`public/f/g1.webm`);
