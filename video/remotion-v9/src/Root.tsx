import React from "react";
import {Composition, Sequence, Audio, OffthreadVideo, staticFile, useCurrentFrame, AbsoluteFill, interpolate} from "remotion";
import words from "./words.json";
const FPS=25, GAP=0.4;
const ids=["b1","b2","b3","b4","b5","b6","b7","b8","b9"];
const W:any=words;
const starts:Record<string,number>={}; let t=0.3;
for(const k of ids){starts[k]=t; t+=W[k].dur+GAP;}
const TOTAL=Math.ceil((t+0.6)*FPS);
// script text per clip (what the audio says) to show caption words; ASR slips are corrected here.
const SCRIPT:Record<string,string>={
b1:"BackUp: Posture to Die For. A browser wellness coach for posture, breathing, and eye breaks. It runs locally: your camera video is processed in your browser, never uploaded. Built for the Kiroween hackathon's Frankenstein track.",
b2:"Slouch, and the gauge moves from upright to drifting, and a cue tells you what to fix.",
b3:"Keep slouching, and it goes red.",
b4:"Sit back up, and it returns to looking good.",
b5:"Eye breaks arrive on their own after 20 minutes at the screen. You can also start one yourself from Take a break. Look 20 feet away for 20 seconds.",
b6:"Breathing is optional. Tap Breathe with me for a one-minute guide.",
b7:"The Frankenstein stitching. MediaPipe Pose finds landmarks in your browser. JavaScript decides when to speak up. Recorded voice lines say the fix.",
b8:"Built with Kiro: specs, steering rules, and a hook configured to run tests on save.",
b9:"Try BackUp free in your browser. It is a wellness tool, not medical advice."};
// map script words to ASR timings by proportional index alignment (difflib-like fallback): ASR word count may differ, so align by normalized text, then interpolate.
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
function align(k:string){
  const sw=SCRIPT[k].split(/\s+/); const aw=W[k].words as {w:string,s:number,e:number}[];
  const out:{w:string,s:number}[]=new Array(sw.length).fill(null);
  let j=0;
  sw.forEach((w,i)=>{const n=norm(w); for(let q=j;q<Math.min(aw.length,j+4);q++){ if(norm(aw[q].w)===n){out[i]={w,s:aw[q].s}; j=q+1; return;}}});
  // interpolate gaps
  for(let i=0;i<sw.length;i++){ if(!out[i]){
    let a=i-1; while(a>=0&&!out[a])a--; let b=i+1; while(b<sw.length&&!out[b])b++;
    const ta=a>=0?out[a].s:0, tb=b<sw.length?out[b].s:W[k].dur;
    out[i]={w:sw[i],s:ta+(tb-ta)*(i-a)/(b-a)};}}
  return out;
}
const Caption:React.FC<{k:string}>=({k})=>{
  const f=useCurrentFrame()/FPS; const al=align(k);
  // phrases: break after sentence or comma punctuation, or at 8 words
  const ph:number[][]=[]; let cur:number[]=[];
  al.forEach((x,i)=>{cur.push(i); if(/[.,:;!?]$/.test(x.w)||cur.length>=8){ph.push(cur);cur=[];}}); if(cur.length)ph.push(cur);
  let ci=-1; al.forEach((x,i)=>{if(f>=x.s)ci=i;});
  const p=ph.find(g=>g.includes(Math.max(ci,0)))||ph[0];
  return <div style={{position:"absolute",left:0,right:0,bottom:0,height:142,background:"#070b14",display:"flex",alignItems:"center",justifyContent:"center",padding:"0 90px"}}>
    <div style={{fontFamily:"Inter, Helvetica, Arial, sans-serif",fontSize:44,lineHeight:1.25,color:"#e8edf5",textAlign:"center"}}>
      {p.map(i=><span key={i} style={{background:i===ci?"rgba(96,165,250,0.45)":"transparent",borderRadius:6,padding:"0 5px"}}>{al[i].w}{" "}</span>)}
    </div></div>;
};
const Card:React.FC<{children:React.ReactNode}>=({children})=><div style={{position:"absolute",left:0,top:0,width:1280,height:578,background:"linear-gradient(135deg,#0b1220,#13203a)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"Inter, Helvetica, Arial, sans-serif",color:"#f1f5f9"}}>{children}</div>;
const useT=()=>useCurrentFrame()/FPS;
const fade=(t:number,at:number)=>interpolate(t,[at,at+0.4],[0,1],{extrapolateLeft:"clamp",extrapolateRight:"clamp"});
const Title:React.FC=()=>{const t=useT();return <Card>
  <div style={{fontSize:92,fontWeight:800}}>BackUp</div>
  <div style={{fontSize:44,marginTop:8,color:"#cbd5e1"}}>Posture to Die For.</div></Card>;};
const B1:React.FC=()=>{const t=useT();return <>
  <Sequence from={135}><div style={{position:"absolute",left:126,top:0,width:1028,height:578,overflow:"hidden"}}><OffthreadVideo src={staticFile("v/b1.mp4")} style={{width:1028,height:578}} muted/></div></Sequence>
  {t<5.4?<Title/>:null}</>;};
const Box:React.FC<{label:string,sub:string,t:number,at:number}>=({label,sub,t,at})=><div style={{opacity:fade(t,at),width:330,padding:"26px 18px",borderRadius:16,border:"2px solid #60a5fa",background:"rgba(96,165,250,0.10)",textAlign:"center"}}><div style={{fontSize:36,fontWeight:700}}>{label}</div><div style={{fontSize:24,color:"#9fb3cf",marginTop:8}}>{sub}</div></div>;
const Pipe:React.FC=()=>{const t=useT();return <Card><div style={{display:"flex",gap:40,alignItems:"center"}}>
  <Box label="MediaPipe Pose" sub="landmarks in your browser" t={t} at={2.0}/><span style={{fontSize:44,opacity:fade(t,5.2)}}>→</span>
  <Box label="JavaScript" sub="decides when to speak" t={t} at={5.4}/><span style={{fontSize:44,opacity:fade(t,8.2)}}>→</span>
  <Box label="Recorded voice" sub="says the fix" t={t} at={8.4}/></div></Card>;};
const Kiro:React.FC=()=>{const t=useT();const row=(l:string,s:string,at:number)=><div style={{opacity:fade(t,at),display:"flex",gap:24,alignItems:"baseline",fontSize:38,margin:"12px 0"}}><code style={{color:"#93c5fd",width:420}}>{l}</code><span style={{color:"#cbd5e1"}}>{s}</span></div>;
  return <Card><div style={{fontSize:56,fontWeight:800,marginBottom:20,opacity:fade(t,0.5)}}>Built with Kiro</div>
  {row(".kiro/specs/","specs",1.7)}{row(".kiro/steering/","steering rules",2.5)}{row(".kiro/hooks/","hook: run tests on save",3.6)}</Card>;};
const Close:React.FC=()=>{const t=useT();return <Card><div style={{fontSize:64,fontWeight:800}}>Try BackUp free in your browser</div>
  <div style={{fontSize:36,marginTop:24,color:"#93c5fd"}}>arii.github.io/backup/app</div>
  <div style={{fontSize:26,marginTop:36,color:"#9fb3cf",opacity:fade(t,2.5)}}>A wellness tool, not medical advice.</div></Card>;};
const Clip:React.FC<{src:string}>=({src})=><div style={{position:"absolute",left:126,top:0,width:1028,height:578,overflow:"hidden"}}><OffthreadVideo src={staticFile(src)} style={{width:1028,height:578}} muted/></div>;
const vis:Record<string,React.ReactNode>={b1:<B1/>,b2:<Clip src="v/b2.mp4"/>,b3:<Clip src="v/b3.mp4"/>,b4:<Clip src="v/b4.mp4"/>,b5:<Clip src="v/b5.mp4"/>,b6:<Clip src="v/b6.mp4"/>,b7:<Pipe/>,b8:<Kiro/>,b9:<Close/>};
const Main:React.FC=()=><AbsoluteFill style={{background:"#070b14"}}>
  {ids.map(k=>{const from=Math.round(starts[k]*FPS), d=Math.ceil(W[k].dur*FPS)+Math.round(GAP*FPS*0.8);
    return <Sequence key={k} from={from} durationInFrames={d}>{vis[k]}<Caption k={k}/><Audio src={staticFile(`a/${k}.wav`)}/></Sequence>;})}
</AbsoluteFill>;
export const Root:React.FC=()=><Composition id="Main" component={Main} durationInFrames={TOTAL} fps={FPS} width={1280} height={720}/>;
