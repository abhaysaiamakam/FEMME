// One 3D body for every "where?" in FEMME: drawing, turning and finding the area under a finger. The areas are in areas.js.
// The model is baked from MakeHuman's CC0 base mesh by scripts/body.
export const ANAT = 48;
const V3 = `#version 300 es
precision highp float;layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 a;uniform mat3 uM;uniform vec3 uT;uniform float uZ,uAsp,uBun;out vec3 vP,vN,vQ,vW;out vec4 vA;
void main(){vec3 pp=p;if(a.w>2.5)pp=mix(vec3(0.,.80,-.055),p,uBun);vec3 q=uM*(pp-uT);vP=p;vQ=n;vN=uM*n;vA=a;vW=q;float w=1.-q.z*.32;gl_Position=vec4(q.x*uZ/uAsp,q.y*uZ,-q.z*.5*w,w);}`;
const F3 = `#version 300 es
precision highp float;in vec3 vP,vN,vQ,vW;in vec4 vA;uniform mat3 uM;uniform vec4 uA[${ANAT}];uniform vec3 uB[${ANAT}];uniform vec3 uE;uniform float uNight,uLines,uFar,uBlob;uniform int uN;out vec4 o;
float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float ns(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){vec3 n=normalize(vN),V=normalize(vec3(-vW.xy*.32,1.));float x=abs(vP.x),k=vA.w;vec3 q=vP*1.0444-vec3(0.,.0411,0.);
vec3 c0=vec3(.73,.42,.285);float gloss=.10,pw=22.,hr=0.;
if(k<.5){
 float blush=exp(-dot(vec3(x,q.y,q.z)-vec3(.052,.722,.118),vec3(x,q.y,q.z)-vec3(.052,.722,.118))/.0009);c0=mix(c0,vec3(.80,.37,.27),blush*.45);
 c0*=1.+.05*(ns(q*70.)-.5);
 vec2 m=vec2(x,q.y-.6875);float lip=smoothstep(1.12,.88,length(vec2(m.x/.0250,(m.y+.0025*smoothstep(.0,.028,m.x))/(m.y>0.?.0088:.0125))))*smoothstep(.095,.105,q.z);c0=mix(c0,vec3(.66,.26,.225),lip*.85);gloss+=lip*.12;
 float bx=(x-.0385)/.0225,by=q.y-(.7728+.0062*sin(clamp((x-.016)/.045,0.,1.)*2.3));float brow=smoothstep(1.,.72,abs(bx))*smoothstep(1.,.3,abs(by)/((.0050)*(1.15-.55*clamp((x-.012)/.045,0.,1.))))*step(.08,q.z);brow*=.72+.4*ns(vec3(x*500.,(q.y+x*.5)*900.,1.));c0=mix(c0,vec3(.16,.07,.055),clamp(brow,0.,1.)*.86);
 vec3 R=vP*9.4+vec3(0.,-.67,.3);R.y=(R.y+.3)/1.06;float X=abs(R.x),nk=(R.z>.30?3.93:4.2)+1.25*pow(clamp((X-.30)/.52,0.,1.),1.7),fy=smoothstep(2.9,3.25,R.y),fs=min(1.40-.33*smoothstep(3.0,4.3,R.y)-X,nk-R.y);fs=mix(vA.y,min(fs,5.05-R.y),fy);if(R.y>5.1)fs=-1.;
 float ew=fwidth(fs)+.004,su=smoothstep(-ew,ew,fs);c0=mix(c0,vec3(.76,.63,.575),su);gloss=mix(gloss,.03,su);float seam=smoothstep(.05,.0,abs(fs-.035));c0*=1.-.10*seam*su;
 vec2 ed=vec2(x-uE.x*1.0444-.0005,q.y-(uE.y*1.0444-.0411));float el=length(ed/vec2(.0165,ed.y>0.?.0088:.0085));if(q.z>.06){float up=smoothstep(-.35,.25,ed.y/.0085);c0=mix(c0,vec3(.075,.035,.03),smoothstep(1.16,.98,el)*mix(.35,.95,up));c0*=1.-.16*smoothstep(1.9,1.1,el);}
 hr=smoothstep(-.03,.16,vA.z+.10*(ns(vec3(q.x*260.,q.y*50.,q.z*50.))-.5));
}else if(k<1.5){vec3 e=vec3(q.x>0.?uE.x:-uE.x,uE.yz)*1.0444-vec3(0.,.0411,0.);vec2 d=(q.xy-e.xy);float r=length(d-vec2(0.,.0));c0=vec3(.90,.86,.83);c0=mix(c0,mix(vec3(.24,.115,.06),vec3(.36,.19,.10),smoothstep(.002,.007,r)),smoothstep(.0085,.0076,r));c0=mix(c0,vec3(.04,.02,.02),max(smoothstep(.0042,.0034,r),smoothstep(.0012,.0,abs(r-.0082))*.6));c0*=smoothstep(.012,-.002,q.y-e.y)*.45+.55;gloss=.7;pw=140.;}
else if(k<2.5){c0=vec3(.10,.05,.045);gloss=0.;}else hr=1.;
if(hr>0.){vec3 r=q-vec3(0.,.80,-.075);float an=atan(r.x,r.y*.6+r.z*.8);float st=ns(vec3(an*34.,length(r)*9.,2.))*.6+ns(vec3(an*90.,length(r)*22.,5.))*.4;c0=mix(c0,mix(vec3(.085,.036,.032),vec3(.24,.11,.085),st*st),hr);gloss=mix(gloss,.16+.25*st,hr);pw=mix(pw,16.,hr);}
vec3 L=normalize(vec3(-.42,.60,.80)),B=normalize(vec3(.85,.15,-.35));float d=dot(n,L),nv=max(dot(n,V),0.),ao=k>2.5?1.:vA.x;
vec3 kk=vec3(.46,.32,.26),w=clamp(d*(1.-kk)+kk,0.,1.);
vec3 c=c0*(vec3(1.16,1.08,1.02)*w+mix(vec3(.30,.20,.20),vec3(.42,.30,.30),n.y*.5+.5)+vec3(.60,.30,.24)*max(dot(n,B),0.)*.55);
c*=mix(vec3(.46,.23,.22),vec3(1.),pow(ao,1.25));
vec3 H=normalize(L+V);c+=vec3(1.,.93,.86)*(pow(max(dot(n,H),0.),pw)*gloss*ao);
c+=mix(vec3(1.,.62,.45)*.13,vec3(1.,.50,.42)*.34,uNight)*pow(1.-nv,3.)*ao;
if(uBlob>.5){float g=0.;for(int i=0;i<uN;i++)g=max(g,uB[i].y*(1.-smoothstep(.35,1.05,length(vP-uA[i].xyz)/uA[i].w)));vec3 hot=mix(vec3(1.0,.58,.34),vec3(.78,.02,.09),smoothstep(.22,.92,g))*(.66+.42*w.x)*mix(.72,1.,ao);c=mix(c,hot,smoothstep(0.,.30,g)*(.50+.46*g));}
else if(uN>0&&k!=1.){float d1=9.,d2=9.,g1=9.;int b=-1;for(int i=0;i<uN;i++){float e=length((vP-uA[i].xyz))/uA[i].w;if(e<d1){d1=e;b=i;}}
 vec3 z=uB[b];for(int i=0;i<uN;i++){float e=length((vP-uA[i].xyz))/uA[i].w;if(uB[i].x!=z.x)d2=min(d2,e);if(uB[i].y!=z.y)g1=min(g1,e);}
 float s=d2-d1,fw=fwidth(s)+1e-5;
 if(z.x<0.)c=mix(c,vec3(dot(c,vec3(.33)))*mix(vec3(1.12,1.0,.94),vec3(.8,.62,.62),uNight),.35*uFar);
 else{float ln=1.-smoothstep(fw*.9,fw*2.1,s);c=mix(c,mix(vec3(1.,.95,.90),vec3(.42,.12,.14),step(.5,dot(c,vec3(.36,.5,.14)))),ln*uLines*.62);}
 float t=z.y;if(t>0.){float ed=smoothstep(.0,.42,g1-d1),core=ed*(1.-.35*smoothstep(.55,1.6,d1)),g=clamp(t*core,0.,1.);vec3 hot=mix(vec3(1.0,.58,.34),vec3(.78,.02,.09),smoothstep(.22,.92,g))*(.66+.42*w.x)*mix(.72,1.,ao);c=mix(c,hot,smoothstep(.0,.30,g)*(.50+.46*t));}
}
o=vec4(pow(clamp(c,0.,1.),vec3(1./1.28)),1.);}`;
/** The body: MakeHuman's free (CC0) model, shaped, dressed and shaded for FEMME. */
function readBody(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset), nv = dv.getUint32(0, true), nq = dv.getUint32(4, true), nb = dv.getUint32(8, true); let o = 12;
  const i16 = (n, s) => { const a = new Float32Array(n); for (let i = 0; i < n; i++, o += 2) a[i] = dv.getInt16(o, true) / s; return a; }, u16 = (n) => { const a = new Uint16Array(n); for (let i = 0; i < n; i++, o += 2) a[i] = dv.getUint16(o, true); return a; };
  const P = i16(nv * 3, 30000), Q = u16(nq * 4), bi = u16(nb), bd = i16(nb * 3, 1e5), A = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) A[i * 4] = u8[o + i] / 255; o += nv; for (let k = 1; k < 3; k++, o += nv) for (let i = 0; i < nv; i++) A[i * 4 + k] = dv.getInt8(o + i) / 127; for (let i = 0; i < nv; i++) A[i * 4 + 3] = u8[o + i];
  const I = new Uint16Array(nq * 6); for (let i = 0; i < nq; i++) { const [a, b, c, d] = Q.subarray(i * 4, i * 4 + 4); I.set([a, b, c, a, c, d], i * 6); }
  let e = [0, 0, 0], m = 0; for (let i = 0; i < nv; i++) if (A[i * 4 + 3] === 1 && P[i * 3] > 0) { for (let k = 0; k < 3; k++) e[k] += P[i * 3 + k]; m++; }
  return { P, Q, I, A, bi, bd, eye: e.map((v) => v / m) };
}
function shape(m, bump) {
  const V = m.P.slice(), n = new Float32Array(V.length), { Q } = m; m.bi.forEach((v, i) => { for (let k = 0; k < 3; k++) V[v * 3 + k] += m.bd[i * 3 + k] * bump; });
  for (let i = 0; i < Q.length; i += 4) { const [a, b, c, d] = [Q[i] * 3, Q[i + 1] * 3, Q[i + 2] * 3, Q[i + 3] * 3], x = V[c] - V[a], y = V[c + 1] - V[a + 1], z = V[c + 2] - V[a + 2], X = V[d] - V[b], Y = V[d + 1] - V[b + 1], Z = V[d + 2] - V[b + 2], nx = y * Z - z * Y, ny = z * X - x * Z, nz = x * Y - y * X; for (const k of [a, b, c, d]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; } }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } return { V, n };
}
const matrix = (r, t) => { const s = Math.sin(r), c = Math.cos(r), S = Math.sin(t), C = Math.cos(t); return [c, s * S, -s * C, 0, C, S, s, -c * S, c * C]; };
/** Draws on a borrowed 3D surface and copies the picture out, so many screens can be open at once. */
export class Body {
  constructor(el, bump) { this.el = el; this.m = Body.data; this.s = (Body.kept[bump] ??= shape(this.m, bump)); this.at = el.getContext('2d'); }
  open() {
    if (this.g && !this.g.isContextLost()) return; const c = this.c = document.createElement('canvas'), g = this.g = c.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: false }); if (!g) throw new Error('no 3D here');
    const p = g.createProgram(); [[V3, g.VERTEX_SHADER], [F3, g.FRAGMENT_SHADER]].forEach(([s, t]) => { const h = g.createShader(t); g.shaderSource(h, s); g.compileShader(h); if (!g.getShaderParameter(h, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(h)); g.attachShader(p, h); }); g.linkProgram(p); g.useProgram(p); const L = {}; this.u = (n) => (L[n] ??= g.getUniformLocation(p, n));
    [[this.s.V, 3], [this.s.n, 3], [this.m.A, 4]].forEach(([d, k], i) => { g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, d, g.STATIC_DRAW); g.enableVertexAttribArray(i); g.vertexAttribPointer(i, k, g.FLOAT, false, 0, 0); }); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ELEMENT_ARRAY_BUFFER, this.m.I, g.STATIC_DRAW);
  }
  /** Another belly on the same surface, so that sliding through the weeks stays smooth. */
  grow(bump) {
    this.s = Body.kept[bump] ?? shape(this.m, bump);
    if (!this.g || this.g.isContextLost()) return;
    const { g } = this; [this.s.V, this.s.n].forEach((d, i) => { const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, d, g.STATIC_DRAW); g.vertexAttribPointer(i, 3, g.FLOAT, false, 0, 0); g.deleteBuffer(this.old?.[i]); (this.old ??= [])[i] = b; });
  }
  close() { clearTimeout(this.idle); this.old = null; this.g?.getExtension('WEBGL_lose_context')?.loseContext(); this.g = this.c = null; }
  /** o: rot, tilt, zoom, at [x,y,z], zones [[key,x,y,z,reach]], glow {key: 0..1}, lines, night, bun */
  draw(o) {
    this.open(); const { g, el, c, u } = this, d = Math.min(window.devicePixelRatio || 1, 2.5), w = Math.max(2, Math.round(el.clientWidth * d)), h = Math.max(2, Math.round(el.clientHeight * d)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.uniformMatrix3fv(u('uM'), false, matrix(o.rot, o.tilt || 0)); g.uniform3fv(u('uT'), o.at); g.uniform1f(u('uZ'), o.zoom); g.uniform1f(u('uAsp'), w / h); g.uniform1f(u('uNight'), o.night ? 1 : 0); g.uniform1f(u('uLines'), o.lines ?? 0); g.uniform1f(u('uFar'), o.far ?? 1); g.uniform1f(u('uBlob'), o.blob ? 1 : 0); g.uniform1f(u('uBun'), o.bun ?? 1); g.uniform3fv(u('uE'), this.m.eye);
    const Z = o.zones || [], A = new Float32Array(ANAT * 4), B = new Float32Array(ANAT * 3), ids = {}; let q = 1; Z.slice(0, ANAT).forEach(([k, x, y, z, r], i) => { A.set([x, y, z, r], i * 4); B.set([k ? (ids[k] ??= q++) : -1, (k && o.glow?.[k]) || 0, 0], i * 3); }); g.uniform4fv(u('uA'), A); g.uniform3fv(u('uB'), B); g.uniform1i(u('uN'), Math.min(Z.length, ANAT));
    g.drawElements(g.TRIANGLES, this.m.I.length, g.UNSIGNED_SHORT, 0); this.at.clearRect(0, 0, w, h); this.at.drawImage(c, 0, 0); this.o = o; clearTimeout(this.idle); this.idle = setTimeout(() => this.close(), 2500);
  }
  /** The exact spot on the body under a point of the picture (0..1), or null. */
  spot(fx, fy) {
    const o = this.o, asp = this.el.width / this.el.height, X = (fx * 2 - 1) * asp / o.zoom, Y = (1 - fy * 2) / o.zoom, M = matrix(o.rot, o.tilt || 0), { V } = this.s, { I, A } = this.m, n = V.length / 3, S = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const x = V[i * 3] - o.at[0], y = V[i * 3 + 1] - o.at[1], z = V[i * 3 + 2] - o.at[2], qz = M[2] * x + M[5] * y + M[8] * z, w = 1 - qz * .32; S[i * 3] = (M[0] * x + M[3] * y + M[6] * z) / w; S[i * 3 + 1] = (M[1] * x + M[4] * y + M[7] * z) / w; S[i * 3 + 2] = qz; }
    let top = -9, hit = null; for (let i = 0; i < I.length; i += 3) { const a = I[i], b = I[i + 1], c = I[i + 2]; if (A[a * 4 + 3] > 1.5) continue; const ax = S[a * 3], ay = S[a * 3 + 1], bx = S[b * 3], by = S[b * 3 + 1], cx = S[c * 3], cy = S[c * 3 + 1], D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (!D) continue; const s = ((X - ax) * (cy - ay) - (cx - ax) * (Y - ay)) / D, t = ((bx - ax) * (Y - ay) - (X - ax) * (by - ay)) / D; if (s < 0 || t < 0 || s + t > 1) continue; const z = S[a * 3 + 2] * (1 - s - t) + S[b * 3 + 2] * s + S[c * 3 + 2] * t; if (z > top) { top = z; hit = [0, 1, 2].map((k) => V[a * 3 + k] * (1 - s - t) + V[b * 3 + k] * s + V[c * 3 + k] * t); } }
    return hit;
  }
  pick(fx, fy, zones) { const p = this.spot(fx, fy); if (!p) return null; let d = 9, k = null; for (const [z, x, y, w, r] of zones) { const e = Math.hypot(p[0] - x, p[1] - y, p[2] - w) / r; if (e < d) { d = e; k = z; } } return k; }
}
Body.kept = {};
/** The same turn as `a`, written so that going there from `b` is the short way round. */
export const closest = (a, b) => a - Math.round((a - b) / (2 * Math.PI)) * 2 * Math.PI;
let coming = null;
/** Fetches the model once; it is part of the app, so nothing about her is sent. A failed try can be made again. */
export const loadBody = () => (coming ??= fetch('/body.bin').then((r) => { if (!r.ok) throw new Error('body.bin did not load'); return r.arrayBuffer(); }).then((b) => { Body.data = readBody(new Uint8Array(b)); }).catch((error) => { coming = null; throw error; }));
