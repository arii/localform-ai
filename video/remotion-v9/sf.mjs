import { chromium } from "playwright";
const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:720}});
await p.goto("https://arii.github.io/sf-promises/");await p.waitForTimeout(2000);
console.log(await p.evaluate(()=>[...document.querySelectorAll("input,select,button,a")].slice(0,40).map(e=>e.tagName+"|"+(e.id||"")+"|"+(e.placeholder||e.ariaLabel||e.textContent||"").trim().slice(0,40)+"|"+(e.getAttribute("href")||"")).join("\n")));
await b.close();
