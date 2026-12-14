var M=Object.defineProperty;var O=(e,t,o)=>t in e?M(e,t,{enumerable:!0,configurable:!0,writable:!0,value:o}):e[t]=o;var g=(e,t,o)=>(O(e,typeof t!="symbol"?t+"":t,o),o);function R(e){return(e.toLowerCase().match(/[a-z0-9]+/g)??[]).slice(0,12).map(t=>t.slice(0,24))}function D(e,t,o,s,n=-1){let r=Math.imul(2166136261^s,16777619);for(let u=t;u<o;u++)u!==n&&(r=Math.imul(r^e.charCodeAt(u),16777619));return r^=r>>>16,r=Math.imul(r,2246822507),r^=r>>>13,r=Math.imul(r,3266489909),(r^r>>>16)>>>0}function A(e,t){const o=t-1,s=[D(e,0,e.length,0)&o];if(e.length>=3)for(let r=0;r<e.length;r++)s.push(D(e,0,e.length,0,r)&o);for(let r=2;r<=e.length;r++)s.push(D(e,0,r,1)&o);const n=`<${e}>`;for(let r=0;r+3<=n.length;r++)s.push(D(n,r,r+3,3)&o);return s}const S=13,m={unitStart:1,wordStart:15,featureRows:40,length:1768};function b({dim:e,hidden:t}){const o=e,s=o+1,n=s+t*e,r=n+t,u=r+e*t;return{gateWeight:0,gateBias:o,fc1Weight:s,fc1Bias:n,fc2Weight:r,fc2Bias:u,length:u+e}}function P(e){const t=b(e);return`
const DIM = ${e.dim}u;
const HIDDEN = ${e.hidden}u;
const WORDS = ${e.words}u;
const TOP = 24u;
const UNIT_START = ${m.unitStart}u;
const WORD_START = ${m.wordStart}u;
const FEATURE_ROWS = ${m.featureRows}u;
const GATE_BIAS = ${t.gateBias}u;
const FC1_WEIGHT = ${t.fc1Weight}u;
const FC1_BIAS = ${t.fc1Bias}u;
const FC2_WEIGHT = ${t.fc2Weight}u;
const FC2_BIAS = ${t.fc2Bias}u;

struct Best {
  word: u32,
  score: f32,
}

@group(0) @binding(0) var<storage, read> input: array<u32>;
@group(0) @binding(1) var<storage, read> features: array<f32>;
@group(0) @binding(2) var<storage, read> params: array<f32>;
@group(0) @binding(3) var<storage, read_write> unitsOut: array<f32>;

@compute @workgroup_size(1)
fn encode(@builtin(global_invocation_id) id: vec3u) {
  let unit = id.x;
  if (unit >= input[0]) {
    return;
  }
  var pooled = array<f32, DIM>();
  var total = 0.0;
  for (var word = input[UNIT_START + unit]; word < input[UNIT_START + unit + 1u]; word++) {
    let first = input[WORD_START + word];
    let last = input[WORD_START + word + 1u];
    // The explicit zero value matters: without it, the vector of the previous word leaks into this one
    var vector = array<f32, DIM>();
    var weightSum = 0.0;
    for (var feature = first; feature < last; feature++) {
      // Each row of the feature buffer holds its vector, then its weight
      let row = input[FEATURE_ROWS + feature] * (DIM + 1u);
      let weight = features[row + DIM];
      weightSum += weight;
      for (var i = 0u; i < DIM; i++) {
        vector[i] += weight * features[row + i];
      }
    }
    let scale = 1.0 / weightSum;
    var gate = params[GATE_BIAS];
    for (var i = 0u; i < DIM; i++) {
      vector[i] *= scale;
      gate += vector[i] * params[i];
    }
    gate = 1.0 / (1.0 + exp(-gate));
    total += gate;
    for (var i = 0u; i < DIM; i++) {
      pooled[i] += gate * vector[i];
    }
  }
  for (var i = 0u; i < DIM; i++) {
    pooled[i] /= total + 1e-6;
  }
  var hidden: array<f32, HIDDEN>;
  for (var h = 0u; h < HIDDEN; h++) {
    var sum = params[FC1_BIAS + h];
    for (var i = 0u; i < DIM; i++) {
      sum += pooled[i] * params[FC1_WEIGHT + h * DIM + i];
    }
    hidden[h] = max(sum, 0.0);
  }
  var output: array<f32, DIM>;
  var norm = 0.0;
  for (var i = 0u; i < DIM; i++) {
    var sum = pooled[i] + params[FC2_BIAS + i];
    for (var h = 0u; h < HIDDEN; h++) {
      sum += hidden[h] * params[FC2_WEIGHT + i * HIDDEN + h];
    }
    output[i] = sum;
    norm += sum * sum;
  }
  let length = max(sqrt(norm), 1e-12);
  for (var i = 0u; i < DIM; i++) {
    unitsOut[unit * DIM + i] = output[i] / length;
  }
}

@group(0) @binding(4) var<storage, read> unitsIn: array<f32>;
@group(0) @binding(5) var<storage, read> words: array<f32>;
@group(0) @binding(6) var<storage, read_write> scoresOut: array<f32>;

@compute @workgroup_size(64)
fn score(@builtin(global_invocation_id) id: vec3u) {
  let word = id.x;
  let unit = id.y;
  if (word >= WORDS || unit >= input[0]) {
    return;
  }
  var sum = 0.0;
  for (var i = 0u; i < DIM; i++) {
    sum += unitsIn[unit * DIM + i] * words[word * DIM + i];
  }
  scoresOut[unit * WORDS + word] = sum;
}

@group(0) @binding(7) var<storage, read> scoresIn: array<f32>;
@group(0) @binding(8) var<storage, read_write> best: array<Best>;

@compute @workgroup_size(1)
fn select(@builtin(global_invocation_id) id: vec3u) {
  let unit = id.x;
  if (unit >= input[0]) {
    return;
  }
  var topWord: array<u32, TOP>;
  var topScore: array<f32, TOP>;
  for (var i = 0u; i < TOP; i++) {
    topScore[i] = -2.0;
  }
  for (var word = 0u; word < WORDS; word++) {
    let value = scoresIn[unit * WORDS + word];
    if (value <= topScore[TOP - 1u]) {
      continue;
    }
    var slot = TOP - 1u;
    while (slot > 0u && topScore[slot - 1u] < value) {
      topScore[slot] = topScore[slot - 1u];
      topWord[slot] = topWord[slot - 1u];
      slot--;
    }
    topScore[slot] = value;
    topWord[slot] = word;
  }
  for (var i = 0u; i < TOP; i++) {
    best[unit * TOP + i] = Best(topWord[i], topScore[i]);
  }
}
`}var N=class{constructor(e){g(this,"weights");g(this,"topIndex",new Uint32Array(24));g(this,"topScore",new Float64Array(24));this.weights=e}wordVector(e){const{dim:t,rows:o,features:s,featureWeight:n}=this.weights,r=new Float32Array(t);let u=0;for(const i of A(e,o)){const l=n[i];u+=l;for(let a=0;a<t;a++)r[a]+=l*s[i*t+a]}for(let i=0;i<t;i++)r[i]/=u;return r}encode(e){const{dim:t,hidden:o,gateWeight:s,gateBias:n,fc1Weight:r,fc1Bias:u,fc2Weight:i,fc2Bias:l}=this.weights,a=new Float32Array(t);let c=0;for(const f of e){const w=this.wordVector(f);let p=n[0];for(let v=0;v<t;v++)p+=w[v]*s[v];p=1/(1+Math.exp(-p)),c+=p;for(let v=0;v<t;v++)a[v]+=p*w[v]}for(let f=0;f<t;f++)a[f]/=c+1e-6;const h=new Float32Array(o);for(let f=0;f<o;f++){let w=u[f];for(let p=0;p<t;p++)w+=a[p]*r[f*t+p];h[f]=Math.max(w,0)}const d=new Float32Array(t);let y=0;for(let f=0;f<t;f++){let w=a[f]+l[f];for(let p=0;p<o;p++)w+=h[p]*i[f*o+p];d[f]=w,y+=w*w}const I=Math.max(Math.sqrt(y),1e-12);for(let f=0;f<t;f++)d[f]/=I;return d}select(e){const{dim:t,words:o,vocabulary:s}=this.weights,{topIndex:n,topScore:r}=this;let u=0;for(let i=0;i<s.length;i++){const l=i*t;let a=0;for(let h=0;h<t;h++)a+=e[h]*o[l+h];if(u===24&&a<=r[u-1])continue;let c=u<24?u++:u-1;for(;c>0&&r[c-1]<a;)r[c]=r[c-1],n[c]=n[c-1],c--;r[c]=a,n[c]=i}return u}run(e){const t=[];return e.forEach((o,s)=>{const n=this.select(this.encode(o.words));for(let r=0;r<n;r++)t.push({unit:s,word:this.weights.vocabulary[this.topIndex[r]],score:this.topScore[r]})}),t}destroy(){}};function C(e){if(e.length===0)return[];const t={words:e,from:e.join(" ")};return e.length===1?[t]:[t,...[...new Set(e)].map(o=>({words:[o],from:o}))]}function G(e,t,o){if(Math.abs(e.length-t.length)>o)return!1;let s=[],n=Array.from({length:t.length+1},(r,u)=>u);for(let r=1;r<=e.length;r++){const u=[r];for(let i=1;i<=t.length;i++){const l=e[r-1]===t[i-1]?0:1;let a=Math.min(n[i]+1,u[i-1]+1,n[i-1]+l);r>1&&i>1&&e[r-1]===t[i-2]&&e[r-2]===t[i-1]&&(a=Math.min(a,s[i-2]+1)),u.push(a)}s=n,n=u}return n[t.length]<=o}function F(e,t){return e.includes(" ")?"related":t.startsWith(e)?"completion":G(e,t,e.length>=8?2:1)?"correction":"related"}const U=3;function E(e,t){for(const o of t)if(o.length>=U&&e!==o&&e.includes(o))return!0;return!1}function x(e,t,o,s){var l;const n=new Set(e.flatMap(a=>a.words)),r=new Map;for(const{unit:a,word:c,score:h}of t){if(h<s||n.has(c)||(((l=r.get(c))==null?void 0:l.score)??-1)>=h)continue;const d=e[a].from;r.set(c,{word:c,score:Math.min(1,h),from:d,kind:F(d,c)})}const u=[],i=new Set;for(const a of[...r.values()].sort((c,h)=>h.score-c.score)){if(u.length>=o)break;E(a.word,n)||E(a.word,i)||(u.push(a),i.add(a.word))}return u}const T=8,B={MAP_READ:1,COPY_SRC:4,COPY_DST:8,STORAGE:128},L=1;function H({features:e,featureWeight:t,rows:o,dim:s}){const n=new Float32Array(o*(s+1));for(let r=0;r<o;r++)n.set(e.subarray(r*s,(r+1)*s),r*(s+1)),n[r*(s+1)+s]=t[r];return n}var k=class{constructor(e,t){g(this,"device");g(this,"weights");g(this,"inputBuffer");g(this,"readBuffer");g(this,"bestBuffer");g(this,"buffers");g(this,"passes");g(this,"input",new Uint32Array(m.length));this.device=e,this.weights=t;const{dim:o,hidden:s,vocabulary:n}=t,r={dim:o,hidden:s,words:n.length},u=b(r),i=new Float32Array(u.length);i.set(t.gateWeight,u.gateWeight),i.set(t.gateBias,u.gateBias),i.set(t.fc1Weight,u.fc1Weight),i.set(t.fc1Bias,u.fc1Bias),i.set(t.fc2Weight,u.fc2Weight),i.set(t.fc2Bias,u.fc2Bias);const l=B.STORAGE,a=this.upload(H(t)),c=this.upload(t.words),h=this.upload(i);this.inputBuffer=e.createBuffer({size:this.input.byteLength,usage:l|B.COPY_DST});const d=e.createBuffer({size:S*o*4,usage:l}),y=e.createBuffer({size:S*n.length*4,usage:l});this.bestBuffer=e.createBuffer({size:312*T,usage:l|B.COPY_SRC}),this.readBuffer=e.createBuffer({size:this.bestBuffer.size,usage:B.MAP_READ|B.COPY_DST}),this.buffers=[a,c,h,this.inputBuffer,d,y,this.bestBuffer,this.readBuffer];const I=e.createShaderModule({code:P(r)}),f=this.inputBuffer;this.passes=[this.createPass(I,"encode",[[0,f],[1,a],[2,h],[3,d]]),this.createPass(I,"score",[[0,f],[4,d],[5,c],[6,y]]),this.createPass(I,"select",[[0,f],[7,y],[8,this.bestBuffer]])]}upload(e){const t=this.device.createBuffer({size:e.byteLength,usage:B.STORAGE,mappedAtCreation:!0});return new Float32Array(t.getMappedRange()).set(e),t.unmap(),t}createPass(e,t,o){const s=this.device.createComputePipeline({layout:"auto",compute:{module:e,entryPoint:t}});return{pipeline:s,group:this.device.createBindGroup({layout:s.getBindGroupLayout(0),entries:o.map(([n,r])=>({binding:n,resource:{buffer:r}}))})}}writeInput(e){const{input:t}=this;t[0]=e.length;let o=0,s=0;e.forEach((n,r)=>{t[m.unitStart+r]=o;for(const u of n.words){t[m.wordStart+o]=s;for(const i of A(u,this.weights.rows))t[m.featureRows+s++]=i;o++}}),t[m.unitStart+e.length]=o,t[m.wordStart+o]=s,this.device.queue.writeBuffer(this.inputBuffer,0,t)}async run(e){this.writeInput(e);const t=this.weights.vocabulary.length,o=this.device.createCommandEncoder(),s=o.beginComputePass(),n=[[e.length,1],[Math.ceil(t/64),e.length],[e.length,1]];this.passes.forEach(({pipeline:c,group:h},d)=>{s.setPipeline(c),s.setBindGroup(0,h),s.dispatchWorkgroups(n[d][0],n[d][1])}),s.end();const r=e.length*24*T;o.copyBufferToBuffer(this.bestBuffer,0,this.readBuffer,0,r),this.device.queue.submit([o.finish()]),await this.readBuffer.mapAsync(L,0,r);const u=this.readBuffer.getMappedRange(0,r),i=new Uint32Array(u.slice(0)),l=new Float32Array(i.buffer);this.readBuffer.unmap();const a=[];for(let c=0;c<e.length;c++)for(let h=0;h<24;h++){const d=(c*24+h)*2;a.push({unit:c,word:this.weights.vocabulary[i[d]],score:l[d+1]})}return a}destroy(){for(const e of this.buffers)e.destroy()}};const $=["features","featureWeight","words","gateWeight","gateBias","fc1Weight","fc1Bias","fc2Weight","fc2Bias"];function z(e,t,o){const s=new Float32Array(t);for(let n=0,r=0;n<t;n+=4,r+=3){const u=e[r]|e[r+1]<<8|e[r+2]<<16;for(let i=0;i<4&&n+i<t;i++)s[n+i]=((u>>6*i&63)-32)*o}return s}function q(e,t){for(let o=0;o<e.length;o+=t){let s=0;for(let r=o;r<o+t;r++)s+=e[r]**2;const n=Math.max(Math.sqrt(s),1e-12);for(let r=o;r<o+t;r++)e[r]/=n}}function K(e,t){const o=t.shape.reduce((n,r)=>n*r,1);let s;return t.type==="q6"?s=z(e.subarray(t.offset),o,t.scale??1):s=new Float32Array(e.slice(t.offset,t.offset+o*4).buffer),t.unit&&q(s,t.shape.at(-1)),s}function W(e){const t=new DataView(e).getUint32(0,!0),o=JSON.parse(new TextDecoder().decode(new Uint8Array(e,4,t)));if(o.version!==2)throw new Error(`Unsupported weight file version ${String(o.version)}`);const s=new Uint8Array(e,Math.ceil((4+t)/4)*4),n=new Map(o.tensors.map(c=>[c.name,K(s,c)])),r=$.filter(c=>!n.has(c));if(r.length>0)throw new Error(`Weight file has no tensor ${r.join(", ")}`);const{offset:u,length:i}=o.vocabulary,l=new TextDecoder().decode(s.subarray(u,u+i)).split(`
`),a=c=>n.get(c);return{rows:o.rows,dim:o.dim,hidden:o.hidden,vocabulary:l,features:a("features"),featureWeight:a("featureWeight"),words:a("words"),gateWeight:a("gateWeight"),gateBias:a("gateBias"),fc1Weight:a("fc1Weight"),fc1Bias:a("fc1Bias"),fc2Weight:a("fc2Weight"),fc2Bias:a("fc2Bias")}}function Y(){return typeof navigator<"u"&&"gpu"in navigator}async function X(){if(!Y())throw new Error("WebGPU is not available in this environment");const e=await navigator.gpu.requestAdapter();if(!e)throw new Error("WebGPU found no usable GPU adapter");return e.requestDevice()}async function j(e){if(e instanceof ArrayBuffer)return W(e);const t=await fetch(e??new URL(""+new URL("model-DDN0VA93.bin",import.meta.url).href,import.meta.url));if(!t.ok)throw new Error(`Download of the weight file failed with HTTP ${t.status}`);return W(await t.arrayBuffer())}async function V({device:e,backend:t=e?"webgpu":"cpu"}){if(t!=="cpu")return e??X()}async function J(e={}){const[t,o]=await Promise.all([V(e),j(e.weights)]),s=t?new k(t,o):new N(o);let n=Promise.resolve();async function r(u,{limit:i=12,minScore:l=.3,signal:a}={}){const c=C(R(u)),h=n.then(async()=>(a==null||a.throwIfAborted(),c.length>0?s.run(c):[]));n=h.catch(()=>{});const d=await h;return a==null||a.throwIfAborted(),x(c,d,i,l)}return{predict:r,vocabulary:o.vocabulary,backend:t?"webgpu":"cpu",dispose:()=>s.destroy()}}let _;async function Z(e,t){return _??(_=J()),_.catch(()=>{_=void 0}),(await _).predict(e,t)}export{J as createPredictor,Y as isSupported,Z as predict};
