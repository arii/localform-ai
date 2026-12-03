import json,subprocess
from faster_whisper import WhisperModel
m=WhisperModel("base.en",compute_type="int8")
out={}
for i in range(1,10):
    k=f"b{i}"; p=f"public/a/{k}.wav"
    d=float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",p]).decode())
    segs,_=m.transcribe(p,word_timestamps=True)
    ws=[{"w":w.word.strip(),"s":round(w.start,2),"e":round(w.end,2)} for s in segs for w in s.words]
    out[k]={"dur":round(d,2),"words":ws}
    print(k,round(d,2),' '.join(w["w"] for w in ws))
json.dump(out,open("words.json","w"))
