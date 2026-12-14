import { chromium } from "playwright";
import { writeFileSync, rmSync, readdirSync, renameSync } from "node:fs";
const base="http://localhost:8765/app/";
const SIZE={width:1280,height:720};
const browser=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]});
const raw="public/f/g4-raw"; rmSync(raw,{recursive:true,force:true});
const ctx=await browser.newContext({viewport:SIZE,recordVideo:{dir:raw,size:SIZE}});
const chunks=[]; let info={};
await ctx.exposeBinding("pcm",(src,b64,perfMs,ctime,sr)=>{ if(!chunks.length) info={firstPerf:perfMs,firstCtime:ctime,sr}; chunks.push(Buffer.from(b64,"base64")); });
await ctx.addInitScript(()=>{
 try{const s={onboarded:1,ackVersion:1,firstRunDone:true,setupDone:true,breathIntroShown:true,consent:{version:1,at:"2026-01-01T00:00:00.000Z"}};localStorage.setItem("posture-guard:v1",JSON.stringify(s));}catch{}
 window.__ev=[]; const log=(k,x,c)=>window.__ev.push([Math.round(performance.now()),k,x,c?+c.currentTime.toFixed(3):null]);
 const oc=AudioNode.prototype.connect; const taps=new WeakSet();
 AudioNode.prototype.connect=function(d,...r){
   try{ if(d instanceof AudioDestinationNode){ const c=this.context; if(!taps.has(c)){taps.add(c); const sp=c.createScriptProcessor(4096,1,1); sp.onaudioprocess=e=>{const a=e.inputBuffer.getChannelData(0); const i16=new Int16Array(a.length); for(let i=0;i<a.length;i++)i16[i]=Math.max(-1,Math.min(1,a[i]))*32767; let s="";const u=new Uint8Array(i16.buffer); for(let i=0;i<u.length;i++)s+=String.fromCharCode(u[i]); window.pcm(btoa(s),performance.now(),c.currentTime,c.sampleRate);}; window.__sp=sp; oc.call(sp,c.destination); log("tap-start",c.sampleRate,c);} oc.call(this,window.__sp?window.__sp:d); } }catch(e){log("tapErr",String(e))}
   return oc.call(this,d,...r);};
 const os=AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start=function(...a){log("buffer-start",this.buffer?this.buffer.duration.toFixed(2):"nobuf",this.context);return os.apply(this,a);};
 const oo=OscillatorNode.prototype.start; OscillatorNode.prototype.start=function(...a){log("osc-start",this.frequency.value,this.context);return oo.apply(this,a);};
 const sp0=window.speechSynthesis&&speechSynthesis.speak; if(sp0) speechSynthesis.speak=function(u){log("speak",u.text);return sp0.call(speechSynthesis,u)};
});
const page=await ctx.newPage();
await page.goto(base+"?v="+Date.now()); await page.waitForTimeout(1200);
await page.click("#start-demo");
await page.waitForFunction(()=>getComputedStyle(document.getElementById("start-overlay")).display==="none",null,{timeout:30000});
await page.waitForTimeout(6000);
const t0=await page.evaluate(()=>Math.round(performance.now()));
await page.click("#break-btn");await page.waitForTimeout(5500);
const tb=await page.evaluate(()=>{window.__ev.push([Math.round(performance.now()),"click-breathe"]);return 1});
await page.click("#breathe-with-me");
await page.waitForTimeout(26000);
console.log("t0",t0);
const ev=await page.evaluate(()=>window.__ev); writeFileSync("public/f/g4-events.json",JSON.stringify({info,ev}));
const pcm=Buffer.concat(chunks); const sr=info.sr||48000;
const h=Buffer.alloc(44); h.write("RIFF",0);h.writeUInt32LE(36+pcm.length,4);h.write("WAVEfmt ",8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(sr,24);h.writeUInt32LE(sr*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write("data",36);h.writeUInt32LE(pcm.length,40);
writeFileSync("public/f/g4-audio.wav",Buffer.concat([h,pcm]));
console.log(JSON.stringify(info), "chunks",chunks.length, JSON.stringify(ev.filter(e=>e[1]!=="osc-start").slice(0,12)), "osc count", ev.filter(e=>e[1]==="osc-start").length);
console.log(JSON.stringify(ev.filter(e=>e[1]==="osc-start").map(e=>[e[0],e[2],e[3]])));
await ctx.close(); await browser.close();
const f=readdirSync(raw).filter(x=>x.endsWith(".webm"))[0]; renameSync(`${raw}/${f}`,`public/f/g4.webm`);
