import { chromium } from "playwright";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const base="https://arii.github.io/backup/app/";
const SIZE={width:1280,height:720};
async function rec(name, script){
  const browser=await chromium.launch();
  const raw=`public/f/${name}-raw`; rmSync(raw,{recursive:true,force:true});
  const ctx=await browser.newContext({viewport:SIZE,recordVideo:{dir:raw,size:SIZE}});
  await ctx.addInitScript(()=>{try{const s=JSON.parse(localStorage.getItem("posture-guard:v1"))||{};s.onboarded=Math.max(s.onboarded||0,1);s.ackVersion=Math.max(s.ackVersion||0,1);s.firstRunDone=true;s.setupDone=true;s.breathIntroShown=true;s.consent=s.consent||{version:1,at:"2026-01-01T00:00:00.000Z"};localStorage.setItem("posture-guard:v1",JSON.stringify(s));}catch{}});
  const page=await ctx.newPage(); const t0=Date.now(); const now=()=>Math.round((Date.now()-t0)/100)/10;
  let marks={}; try{marks=await script(page,now)}catch(e){console.log(name,"ERR",e.message)} finally{await ctx.close();await browser.close();}
  const f=readdirSync(raw).filter(x=>x.endsWith(".webm"))[0]; renameSync(`${raw}/${f}`,`public/f/${name}.webm`); rmSync(raw,{recursive:true,force:true});
  console.log(name,marks);
}
const start=async(page)=>{await page.goto(base+"?v="+Date.now());await page.waitForTimeout(1200);await page.click("#start-demo");await page.waitForFunction(()=>getComputedStyle(document.getElementById("start-overlay")).display==="none",null,{timeout:30000});await page.waitForTimeout(1500);};
const sleepTo=async(page,now,r,t)=>{const d=(r+t-now())*1000;if(d>0)await page.waitForTimeout(d)};
await rec("e1",async(page,now)=>{await start(page);const r=now();await sleepTo(page,now,r,11);return {r};});
await rec("e6",async(page,now)=>{await start(page);const r=now();await sleepTo(page,now,r,1.8);await page.click("#break-btn");await sleepTo(page,now,r,2.3);await page.click("#breathe-with-me");await sleepTo(page,now,r,4.6);await page.click("text=End breathing");await sleepTo(page,now,r,4.9);await page.click("#settings-btn");await sleepTo(page,now,r,5.2);await page.click("#row-shoulders-open");await sleepTo(page,now,r,5.7);await page.click("#breath-check");await sleepTo(page,now,r,9.8);return {r};});
