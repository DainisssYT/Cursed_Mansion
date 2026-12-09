import Phaser from "phaser";
export type GameCue = "relic-discovery" | "relic-secured" | "wisp-warning" | "sprint-step";
let sharedContext: AudioContext | null = null;
function getContext(scene: Phaser.Scene): AudioContext | null {
  const manager = scene.sound as unknown as { context?: AudioContext };
  if (manager.context) return manager.context;
  if (sharedContext) return sharedContext;
  if (typeof AudioContext === "undefined") return null;
  try { sharedContext = new AudioContext(); return sharedContext; } catch { return null; }
}
function tone(c: AudioContext, hz: number, at: number, duration: number, vol: number, type: OscillatorType = "sine", endHz = hz): void {
  const o = c.createOscillator(), g = c.createGain(); o.type = type;
  o.frequency.setValueAtTime(Math.max(1, hz), at); o.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), at + duration);
  g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(.0002, vol), at + Math.min(.025, duration * .2));
  g.gain.exponentialRampToValueAtTime(.0001, at + duration); o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + duration + .025);
}
function noise(c: AudioContext, at: number, duration: number, vol: number, cutoff: number): void {
  const count = Math.max(1, Math.floor(c.sampleRate * duration)), b = c.createBuffer(1, count, c.sampleRate), data = b.getChannelData(0);
  for (let i=0;i<count;i++) data[i]=(Math.random()*2-1)*(1-i/count);
  const s=c.createBufferSource(), f=c.createBiquadFilter(), g=c.createGain(); s.buffer=b; f.type="lowpass"; f.frequency.setValueAtTime(cutoff,at);
  g.gain.setValueAtTime(vol,at); g.gain.exponentialRampToValueAtTime(.0001,at+duration); s.connect(f); f.connect(g); g.connect(c.destination); s.start(at); s.stop(at+duration);
}
export function playGameCue(scene: Phaser.Scene, cue: GameCue): void {
  const c=getContext(scene); if(!c||c.state==="closed")return; if(c.state==="suspended")void c.resume().catch(()=>undefined);
  const t=c.currentTime;
  switch(cue){
    case "relic-discovery": tone(c,659.25,t,.28,.035); tone(c,830.61,t+.075,.34,.028); tone(c,987.77,t+.15,.48,.025); break;
    case "relic-secured": tone(c,392,t,.32,.035); tone(c,523.25,t+.1,.4,.03); tone(c,659.25,t+.2,.52,.022); break;
    case "wisp-warning": tone(c,112,t,.72,.032,"sawtooth",62); tone(c,224,t+.03,.48,.012,"triangle",124); noise(c,t+.12,.24,.012,460); break;
    case "sprint-step": tone(c,94,t,.075,.012,"triangle",58); noise(c,t,.045,.009,260); break;
  }
}
export function startAmbientDrone(scene: Phaser.Scene): (() => void) | null {
  const c=getContext(scene); if(!c||c.state==="closed")return null; if(c.state==="suspended")void c.resume().catch(()=>undefined);
  const t=c.currentTime, master=c.createGain(), filter=c.createBiquadFilter(), lfo=c.createOscillator(), depth=c.createGain();
  const notes=[c.createOscillator(),c.createOscillator()]; filter.type="lowpass"; filter.frequency.setValueAtTime(230,t);
  master.gain.setValueAtTime(.0001,t); master.gain.exponentialRampToValueAtTime(.018,t+1.4);
  lfo.type="sine"; lfo.frequency.setValueAtTime(.11,t); depth.gain.setValueAtTime(2.5,t); lfo.connect(depth); depth.connect(notes[1].detune);
  notes[0].type="sine"; notes[0].frequency.setValueAtTime(55,t); notes[1].type="triangle"; notes[1].frequency.setValueAtTime(82.41,t);
  notes.forEach(n=>n.connect(filter)); filter.connect(master); master.connect(c.destination); lfo.start(t); notes.forEach(n=>n.start(t));
  let stopped=false; return ()=>{if(stopped)return;stopped=true;const stopAt=c.currentTime+.55;master.gain.cancelScheduledValues(c.currentTime);master.gain.setTargetAtTime(.0001,c.currentTime,.12);notes.forEach(n=>n.stop(stopAt));lfo.stop(stopAt);};
}
