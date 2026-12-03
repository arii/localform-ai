import json
from faster_whisper import WhisperModel
m=WhisperModel("base.en",compute_type="int8")
segs,_=m.transcribe("/downloads/speech-20261130-024745-29eb9d0c.wav",word_timestamps=True)
ws=[{"w":w.word.strip(),"s":round(w.start,2),"e":round(w.end,2)} for s in segs for w in s.words]
json.dump(ws,open("src/fwords5.json","w"))
print(' '.join(f"{w['w']}@{w['s']}" for w in ws))
