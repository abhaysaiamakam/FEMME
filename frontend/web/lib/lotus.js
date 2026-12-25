/* eslint-disable */
// The Today lotus: one petal for each day, week or night. Ported from the design canvas.
// colours: [base, tip]
const HUE = {
  day: { past: ['#ffe9d6', '#e8606a'], next: ['#fff1e6', '#f5b3a6'], bud: ['#e6e3b4', '#ef9d94'], period: ['#f0808a', '#8c0f2c'], maybe: ['#ffd9cc', '#c94a62'], now: ['#ffe2a8', '#ff7a2a'] },
  night: { past: ['#ffe2c4', '#d9596a'], next: ['#e9b9a4', '#9c5563'], bud: ['#a3a878', '#a8586a'], period: ['#e0566a', '#7d0d28'], maybe: ['#e8a894', '#b23a55'], now: ['#ffe9b8', '#ff9338'] },
};
const rgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const PV = `#version 300 es
precision highp float;layout(location=0) in vec2 p;uniform float uA,uO,uT,uL,uW,uLift,uAsp,uZ,uTime,uId;out vec3 vN,vP;out vec2 vUV;
vec3 P(float u,float v){float a=mix(1.18,mix(-.10,.74,uT),uO)-uLift*.06,b=mix(.42,mix(.46,.52,uT),uO);
a+=sin(uTime*.9+uId*1.7)*.012;float L=uL*mix(1.,.74,uT)*(1.+uLift*.08),t=a+b*v;
float r=mix(.10,.16,uO)+L*(sin(t)-sin(a))/b,y=.02+uT*.05+L*(cos(a)-cos(t))/b;
float w=uW*mix(.72,1.,uO)*pow(max(sin(3.14159*pow(v,.80)),0.),.72)*(1.-.30*v*v*v)+.012*(1.-v);
float c=u*u*w*.62+.03*sin(v*3.1)*(1.-u*u);r-=sin(t)*c;y+=cos(t)*c;vec3 q=vec3(u*w,y,r);float s=sin(uA),k=cos(uA);return vec3(q.x*k+q.z*s,q.y,-q.x*s+q.z*k);}
void main(){float u=p.x,v=p.y,e=.01;vec3 q=P(u,v);vN=normalize(cross(P(u+e,v)-P(u-e,v),P(u,min(v+e,1.))-P(u,max(v-e,0.))));vP=q;vUV=p;
float ce=.669,se=.743;vec3 c=vec3(q.x,q.y*ce-q.z*se-.02,q.y*se+q.z*ce-4.6);float f=uZ;gl_Position=vec4(c.x*f/uAsp,c.y*f,(-c.z*1.02-.2),-c.z);}`;
const PF = `#version 300 es
precision highp float;in vec3 vN,vP;in vec2 vUV;uniform vec3 uB,uC;uniform float uG,uN,uSel;out vec4 o;
void main(){vec3 V=normalize(vec3(0.,3.42,3.08)-vP),n=normalize(vN);if(dot(n,V)<0.)n=-n;vec3 L=normalize(vec3(-.45,.80,-.42));
float d=dot(n,L),t=smoothstep(.05,1.,vUV.y+.10*vUV.x*vUV.x);vec3 c=mix(uB,uC,t*t*.35+t*.65);
c*=1.-.09*smoothstep(.3,1.,sin(vUV.x*23.+vUV.y*2.)*.5+.5)*(1.-t*.5);
float wrap=clamp(d*.55+.5,0.,1.),thru=pow(clamp(-d,0.,1.),1.2);vec3 li=mix(vec3(1.10,.95,.88),vec3(.98,.70,.72),uN)*(.34+.80*wrap)+vec3(1.1,.52,.30)*thru*.62;
c*=li;c*=mix(vec3(.80,.40,.38),vec3(1.),smoothstep(.02,.50,length(vP.xz)*.7+vP.y*.35));
vec3 H=normalize(L+V);c+=vec3(1.,.86,.74)*pow(max(dot(n,H),0.),34.)*.16;c+=uC*pow(1.-max(dot(n,V),0.),3.)*.35;
c+=uC*uG*(.30+.45*t);c+=vec3(1.,.8,.6)*uSel*.05;c=c/(1.+c*.16);o=vec4(pow(c,vec3(1./2.2)),1.);}`;
const SV = `#version 300 es
precision highp float;layout(location=0) in vec4 p;uniform float uAsp,uZ,uPx,uR;out float vS;
void main(){float s=sin(uR),k=cos(uR);vec3 q=vec3(p.x*k+p.z*s,p.y,-p.x*s+p.z*k);float ce=.669,se=.743;vec3 c=vec3(q.x,q.y*ce-q.z*se-.02,q.y*se+q.z*ce-4.6);gl_Position=vec4(c.x*uZ/uAsp,c.y*uZ,(-c.z*1.02-.2),-c.z);gl_PointSize=uPx*p.w;vS=p.y;}`;
const SF = `#version 300 es
precision highp float;in float vS;uniform float uN;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float r=dot(q,q);if(r>1.)discard;float l=.62+.5*sqrt(1.-r)*(1.-q.y*.4-.2);vec3 c=mix(vec3(.72,.33,.08),vec3(1.,.77,.32),clamp(vS*3.2,0.,1.))*l;o=vec4(c*mix(1.,.86,uN),1.);}`;
export class Flower {
  constructor(el) {
    this.q = 1; // drawing size; lowered only if the device can't keep up
    const g = this.g = el.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true }); if (!g) throw 0; this.el = el;
    const prog = (v, f) => { const p = g.createProgram(); [[v, g.VERTEX_SHADER], [f, g.FRAGMENT_SHADER]].forEach(([s, t]) => { const h = g.createShader(t); g.shaderSource(h, s); g.compileShader(h); if (!g.getShaderParameter(h, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(h)); g.attachShader(p, h); }); g.linkProgram(p); const u = {}; for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) { const n = g.getActiveUniform(p, i).name; u[n] = g.getUniformLocation(p, n); } return { p, u }; };
    this.petal = prog(PV, PF); this.seed = prog(SV, SF);
    const U = 12, V = 20, v = [], ix = []; for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) v.push(i / U * 2 - 1, j / V); for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) { const a = j * (U + 1) + i; ix.push(a, a + 1, a + U + 1, a + 1, a + U + 2, a + U + 1); } this.count = ix.length;
    const vao = (data, size, idx) => { const o = g.createVertexArray(); g.bindVertexArray(o); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array(data), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, size, g.FLOAT, false, 0, 0); if (idx) { g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), g.STATIC_DRAW); } return o; };
    this.pv = vao(v, 2, ix); const s = []; for (let i = 0; i < 150; i++) { const r = Math.sqrt(i / 150), a = i * 2.39996; s.push(Math.cos(a) * r * .23, .13 + .17 * (1 - r * r) + (r > .8 ? .05 : 0), Math.sin(a) * r * .23, r > .8 ? 1.15 : .9); } this.sv = vao(s, 4);
  }
  draw(petals, rot, sel, night, time, bloom) {
    const g = this.g, el = this.el, dpr = Math.min(window.devicePixelRatio || 1, 2.5) * this.q, w = Math.max(2, Math.round(el.clientWidth * dpr)), h = Math.max(2, Math.round(el.clientHeight * dpr)); if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    const n = petals.length, asp = w / h, z = Math.min(3.8, 2.9 * asp), hue = night ? HUE.night : HUE.day;
    g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST);
    let { p, u } = this.petal; g.useProgram(p); g.bindVertexArray(this.pv); g.uniform1f(u.uAsp, asp); g.uniform1f(u.uZ, z); g.uniform1f(u.uTime, time); g.uniform1f(u.uN, night ? 1 : 0);
    petals.forEach((q, i) => { let d = Math.abs(i - rot) % n; d = Math.min(d, n - d); const lift = Math.max(0, 1 - d), tier = n > 16 ? [0, .95, .46][i % 3] : (i % 2) * .8, [b, c] = hue[q.k];
      g.uniform1f(u.uA, (i - rot) / n * Math.PI * 2); g.uniform1f(u.uId, i); g.uniform1f(u.uO, q.open * bloom); g.uniform1f(u.uT, tier * (1 - lift)); g.uniform1f(u.uL, q.len); g.uniform1f(u.uW, Math.min(.40, Math.max(.215, 8.6 / n)) * (1 - tier * .12)); g.uniform1f(u.uLift, lift); g.uniform3fv(u.uB, rgb(b)); g.uniform3fv(u.uC, rgb(c)); g.uniform1f(u.uG, q.k === 'now' ? .62 : 0); g.uniform1f(u.uSel, lift); g.drawElements(g.TRIANGLES, this.count, g.UNSIGNED_SHORT, 0); });
    ({ p, u } = this.seed); g.useProgram(p); g.bindVertexArray(this.sv); g.uniform1f(u.uAsp, asp); g.uniform1f(u.uZ, z); g.uniform1f(u.uPx, h * z * .0074); g.uniform1f(u.uR, -rot / n * Math.PI * 2); g.uniform1f(u.uN, night ? 1 : 0); g.drawArrays(g.POINTS, 0, 150);
  }
}
