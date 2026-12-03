import React from "react";
import {OffthreadVideo, Composition, Sequence, Audio, Img, staticFile, useCurrentFrame, AbsoluteFill, interpolate} from "remotion";
import fw from "./fwords5.json";
const FPS=25;
const BG="#070b14";
const WORDS:any[]=fw as any;
const STARTS:Record<string,number>={s1:0,s2:9.4,s3:22.5,s4:28.4,s5:36.8,s6:43.0};
const ORDER=["s1","s2","s3","s4","s5","s6"];
const END_T=49.0;
const blocks=()=>{const out:any[]=[];let cur:any[]=[];for(const w of WORDS){cur.push(w);if(/[.,]$/.test(w.w)||cur.length>=8){out.push(cur);cur=[];}}if(cur.length)out.push(cur);return out;};
const BL=blocks();
const Cap:React.FC=()=>{
  const f=useCurrentFrame();const t=f/FPS;
  let b=BL.find((bl,i)=>t>=bl[0].s-0.05&&t<(BL[i+1]?BL[i+1][0].s-0.05:bl[bl.length-1].e+0.6));
  if(!b) return null;
  return <div style={{position:"absolute",left:80,right:80,bottom:34,textAlign:"center",fontSize:44,lineHeight:1.2,fontFamily:"Inter,Arial,sans-serif",fontWeight:600,textShadow:"0 2px 8px #000"}}>{b.map((w:any,i:number)=><span key={i} style={{color:(t>=w.s&&t<w.e+0.12)?"#B0DDFF":"#fff"}}>{w.w}{i<b.length-1?" ":""}</span>)}</div>;
};
const Shot:React.FC<{src:string,x:number,y:number,z0:number,z1:number,w:number,h:number,oy?:number}>=({src,x,y,z0,z1,w,h,oy})=>{
  const f=useCurrentFrame();
    const z=interpolate(f,[0,200],[z0,z1],{extrapolateRight:"clamp"});
  return <div style={{position:"absolute",left:x,top:y,width:w,height:h,overflow:"hidden",borderRadius:14,border:"1px solid #2a3350",boxShadow:"0 10px 40px #000a"}}><Img src={staticFile(src)} style={{width:"100%",marginTop:-(oy||0),transformOrigin:"50% 0%",transform:`scale(${z})`}}/></div>;
};
const Title:React.FC<{t:string,sub?:string}>=({t,sub})=><div style={{position:"absolute",left:70,top:46,color:"#fff",fontFamily:"Inter,Arial,sans-serif"}}><div style={{fontSize:46,fontWeight:800}}>{t}</div>{sub&&<div style={{fontSize:26,color:"#9fb0d6",marginTop:6}}>{sub}</div>}</div>;
const Box:React.FC<{x:number,y:number,w:number,h:number,c:string,children:any}>=({x,y,w,h,c,children})=><div style={{position:"absolute",left:x,top:y,width:w,height:h,border:`2px solid ${c}`,borderRadius:14,background:"#0e1424",color:"#fff",fontSize:28,fontFamily:"Inter,Arial,sans-serif",display:"flex",alignItems:"center",justifyContent:"center",textAlign:"center",padding:16,boxSizing:"border-box"}}>{children}</div>;
const Arrow:React.FC<{x:number,y:number}>=({x,y})=><div style={{position:"absolute",left:x,top:y,color:"#9fb0d6",fontSize:54}}>→</div>;
const Bullets:React.FC<{items:string[]}>=({items})=><div style={{position:"absolute",left:90,top:190,right:90,color:"#e8eeff",fontSize:31,lineHeight:1.4,fontFamily:"Inter,Arial,sans-serif"}}>{items.map((s,i)=><div key={i} style={{marginBottom:18}}>• {s}</div>)}</div>;
const Live:React.FC<{x:number,from:number}>=({x,from})=><div style={{position:"absolute",left:x,top:150,width:560,height:480,overflow:"hidden",borderRadius:14,border:"1px solid #2a3350",boxShadow:"0 10px 40px #000a"}}><OffthreadVideo src={staticFile("v/fui.mp4")} startFrom={Math.round(from*FPS)} muted style={{width:560,height:600}}/></div>;
const Tag:React.FC<{x:number,t:string}>=({x,t})=><div style={{position:"absolute",left:x,top:636,width:560,textAlign:"center",color:"#9fb0d6",fontSize:22,fontFamily:"Inter,Arial,sans-serif"}}>{t}</div>;
const Scene:React.FC<{k:string}>=({k})=>{
  return <AbsoluteFill style={{background:BG}}>
   {k==="s1"&&<><Title t="LocalForm AI" sub="Chrome extension: draft form answers from a profile you control"/><Shot src="ff/cloud.png" x={240} y={165} z0={1} z1={1.0} w={800} h={400}/></>}
   {k==="s2"&&<><Title t="An example from a test page" sub="Screen capture of the extension"/><Shot src="ff/cloud.png" x={0} y={150} z0={1.0} z1={1.0} w={1280} h={400} oy={248}/></>}
   {k==="s3"&&<><Title t="Your profile" sub="Live recording of the extension"/><Live x={360} from={3}/></>}
   {k==="s4"&&<><Title t="Hybrid flow"/><Box x={70} y={250} w={260} h={110} c="#6366f1">Each prompt</Box><Arrow x={345} y={262}/><Box x={430} y={230} w={360} h={150} c="#10b981">1. Try on-device<br/>Gemini Nano</Box><Arrow x={805} y={262}/><Box x={890} y={230} w={320} h={150} c="#f59e0b">2. If unavailable:<br/>Firebase AI Logic cloud</Box></>}
   {k==="s5"&&<><Title t="Consent before any cloud request" sub="Screen capture of the extension"/><Shot src="ff/consent.png" x={0} y={170} z0={1.0} z1={1.0} w={1280} h={250} oy={90}/></>}
   {k==="s6"&&<div style={{position:"absolute",left:0,right:0,top:230,textAlign:"center",color:"#fff",fontFamily:"Inter,Arial,sans-serif"}}><div style={{fontSize:72,fontWeight:800}}>LocalForm AI</div><div style={{fontSize:32,color:"#9fb0d6",marginTop:14}}>Your profile, your review, less repetitive form filling</div></div>}
   
   
  </AbsoluteFill>;
};
export const FEND=END_T;
const Main:React.FC=()=><AbsoluteFill style={{background:BG}}>{ORDER.map((k,i)=>{const a=STARTS[k],b=ORDER[i+1]?STARTS[ORDER[i+1]]:END_T;return <Sequence key={k} from={Math.round(a*FPS)} durationInFrames={Math.round((b-a)*FPS)}><Scene k={k}/></Sequence>;})}<Cap/><Audio src={staticFile("fa6.wav")}/></AbsoluteFill>;
export const RootF:React.FC=()=><Composition id="Formai" component={Main} durationInFrames={Math.ceil(FEND*FPS)} fps={FPS} width={1280} height={720}/>;
