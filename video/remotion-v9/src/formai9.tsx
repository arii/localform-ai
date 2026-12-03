import React from "react";
import {OffthreadVideo, Composition, Sequence, Audio, Img, staticFile, useCurrentFrame, AbsoluteFill, interpolate} from "remotion";
import fw from "./fwords8c.json";
const FPS=25;
const BG="#070b14";
const WORDS:any[]=fw as any;
const STARTS:Record<string,number>={s1:0,a:9.4,b:14.7,c:18.9,d:24.3,e:30.4,e2:32.5,f:34.6};
const ORDER=["s1","a","b","c","d","e","e2","f"];
const END_T=41.9;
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
const Rec:React.FC<{start:number,x:number,y:number,w:number,h:number,s:number,top?:number,pr?:number}>=({start,x,y,w,h,s,top,pr})=><div style={{position:"absolute",left:640-w*s/2,top:top??24,width:w*s,height:h*s,overflow:"hidden",borderRadius:14,border:"1px solid #2a3350",boxShadow:"0 10px 40px #000a"}}><div style={{position:"absolute",left:-x*s,top:-y*s,width:1280*s,height:782*s}}><OffthreadVideo src={staticFile("v/oe.mp4")} startFrom={Math.round(start*FPS)} playbackRate={pr??1} muted style={{width:1280*s,height:782*s}}/></div></div>;
const Scene:React.FC<{k:string}>=({k})=>{
  return <AbsoluteFill style={{background:BG}}>
   {k==="s1"&&<><Title t="LocalForm AI" sub="Chrome extension: draft form answers from a profile you control"/><Shot src="ff/cloud.png" x={240} y={165} z0={1} z1={1.0} w={800} h={400}/></>}
   {k==="a"&&<Rec start={11.0} x={0} y={0} w={1280} h={782} s={0.72} pr={0.72}/>}
   {k==="b"&&<Rec start={8.0} x={783} y={300} w={497} h={120} s={2.0}/>}
   {k==="c"&&<Rec start={15.8} x={783} y={80} w={497} h={260} s={2.1}/>}
   {k==="d"&&<Rec start={41.0} x={783} y={470} w={497} h={312} s={1.8}/>}
   {k==="e"&&<Rec start={47.8} x={783} y={80} w={497} h={400} s={1.4}/>}
   {k==="e2"&&<Rec start={49.0} x={0} y={474} w={783} h={132} s={1.6} top={190}/>}
   {k==="f"&&<div style={{position:"absolute",left:0,right:0,top:200,textAlign:"center",color:"#fff",fontFamily:"Inter,Arial,sans-serif"}}><div style={{fontSize:76,fontWeight:800}}>LocalForm AI</div><div style={{fontSize:34,color:"#9fb0d6",marginTop:16}}>Open source, MIT licensed</div><div style={{fontSize:30,color:"#9fb0d6",marginTop:10}}>Built for the Firebase Hybrid AI hackathon</div></div>}
   
   
  </AbsoluteFill>;
};
export const FEND=END_T;
const Main:React.FC=()=><AbsoluteFill style={{background:BG}}>{ORDER.map((k,i)=>{const a=STARTS[k],b=ORDER[i+1]?STARTS[ORDER[i+1]]:END_T;return <Sequence key={k} from={Math.round(a*FPS)} durationInFrames={Math.round((b-a)*FPS)}><Scene k={k}/></Sequence>;})}<Cap/><Audio src={staticFile("fa8.wav")}/></AbsoluteFill>;
export const RootF:React.FC=()=><Composition id="Formai" component={Main} durationInFrames={Math.ceil(FEND*FPS)} fps={FPS} width={1280} height={720}/>;
