// Detect voice onset locally, keeping a short pre-roll so the first syllable survives.
class ClassroomInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.windowSize = Math.round(sampleRate * 0.02);
    this.frame = new Float32Array(this.windowSize);
    this.pos = 0;
    this.noise = 0.003;
    this.port.onmessage = e => {
      if (e.data === "reset") this.reset();
      if (e.data === "finish") this.finish();
    };
    this.reset();
  }
  reset() {
    this.pre = []; this.chunks = null; this.above = 0; this.quiet = 0;
  }
  inspect(frame) {
    let energy = 0;
    for (const v of frame) energy += v*v;
    const level = Math.sqrt(energy / frame.length);
    const threshold = Math.max(0.012, Math.min(0.065, this.noise*3.4));
    if (!this.chunks) {
      this.pre.push(frame); if (this.pre.length > 14) this.pre.shift();
      this.above = level > threshold ? this.above + 1 : 0;
      if (!this.above) this.noise = 0.99*this.noise + 0.01*Math.min(level,0.025);
      if (this.above >= 3) {
        this.chunks = this.pre; this.pre = [];
        this.port.postMessage({type:"onset"});
      }
      return;
    }
    this.chunks.push(frame);
    this.quiet = level < threshold*0.68 ? this.quiet + 1 : 0;
    if (this.quiet < 34 && this.chunks.length < 1450) return;
    this.finish();
  }
  finish() {
    if (!this.chunks) { this.port.postMessage({type:"empty"}); return; }
    const chunks = this.chunks.slice(0, this.chunks.length - Math.max(0,this.quiet-7));
    const pcm = new Float32Array(chunks.length * this.windowSize);
    chunks.forEach((c,i) => pcm.set(c, i*this.windowSize));
    this.port.postMessage({type:"utterance", pcm, rate:sampleRate}, [pcm.buffer]);
    this.reset();
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    // Some audio nodes produce empty input during silence. Still close a pending turn.
    const count = input?.length || 128;
    for (let i=0;i<count;i++) {
      this.frame[this.pos++] = input?.[i] || 0;
      if (this.pos === this.windowSize) {
        this.inspect(this.frame); this.pos = 0; this.frame = new Float32Array(this.windowSize);
      }
    }
    return true;
  }
}
registerProcessor("classroom-input", ClassroomInput);
