// Draws the baby in the womb: warm light coming through skin (WebGL 2).
import { ease, keys, pose } from './baby.js';

const BV = `#version 300 es
precision highp float;layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in float a;uniform float uR,uX,uL,uAsp,uZ,uS;uniform vec2 uO;out vec3 vP,vN,vE;out float vA;
void main(){float s=sin(uR),c=cos(uR),t=sin(uX),k=cos(uX);mat3 Y=mat3(c,0.,-s,0.,1.,0.,s,0.,c),X=mat3(1.,0.,0.,0.,k,t,0.,-t,k);float l=sin(uL),j=cos(uL);mat3 M=X*Y*mat3(j,l,0.,-l,j,0.,0.,0.,1.);vec3 q=M*(p-vec3(.06,.03,0.))*uS;vP=p;vN=M*n;vA=a;vE=vec3(q.xy+uO,q.z-5.);gl_Position=vec4(vE.x*uZ/uAsp,vE.y*uZ,(-vE.z*1.02-.2),-vE.z);}`;
const BF = `#version 300 es
precision highp float;in vec3 vP,vN,vE;in float vA;uniform vec4 uH;uniform vec2 uHr;uniform vec3 uGa,uGb;uniform float uGr,uGl,uT,uForm,uYoung,uTube,uHair;out vec4 o;
float hs(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
float line(vec2 p,float y,float bend,float half_,float w){float d=abs(p.y-(y+bend*(1.-p.x*p.x/(half_*half_))));return (1.-smoothstep(w*.4,w,d))*(1.-smoothstep(half_*.75,half_,abs(p.x)));}
void main(){vec3 n=normalize(vN),V=normalize(-vE);
vec2 r=vP.xy-uH.xy;vec3 h=vec3(r.x*uHr.x+r.y*uHr.y,-r.x*uHr.y+r.y*uHr.x,vP.z)/uH.z; // inside the head's own frame
vec3 skin=mix(vec3(.88,.45,.28),vec3(.95,.38,.28),uYoung);
if(uTube>.5)skin=mix(vec3(.90,.50,.42),vec3(.72,.34,.38),uTube-1.);
else{float front=smoothstep(.45,.7,h.x);
vec2 ck=vec2(h.y+.40,abs(h.z)-.36);skin=mix(skin,vec3(.95,.30,.24),.34*exp(-dot(ck,ck)*16.)*front*uForm);
vec2 lp=vec2(h.z,h.y+.50);skin=mix(skin,vec3(.80,.20,.19),.62*exp(-(lp.x*lp.x*24.+lp.y*lp.y*110.))*smoothstep(.72,.85,h.x)*uForm);
float lash=line(vec2(abs(h.z)-.345,h.y),-.165,-.052,.155,.026),brow=line(vec2(abs(h.z)-.345,h.y),.075,.045,.17,.034),lips=line(vec2(h.z,h.y),-.512,-.012,.155,.016);
skin*=1.-front*uForm*(.72*lash+.16*brow+.55*lips*smoothstep(.72,.85,h.x));
float an=atan(h.z,h.y-.1),strand=ns(vec2(an*34.,length(h.xy-vec2(.2,.2))*7.))*.6+ns(vec2(an*80.,h.x*9.))*.4;
float cap=smoothstep(-.10,.24,h.y-h.x*1.02+.24+.16*(strand-.5))*smoothstep(-.66,-.30,h.y+.12*(strand-.5));skin=mix(skin,vec3(.10,.035,.025),cap*uHair*(.50+.42*strand));
vec2 ey=vec2(abs(h.z)-.62,h.y+.04);float ek=exp(-pow(length(vec2(h.x-.55,h.y+.04))/.15,4.))*smoothstep(.40,.60,abs(h.z));skin=mix(skin,vec3(.10,.04,.07),ek*.86*(1.-uForm));}
vec3 L=normalize(vec3(-.42,.72,.60)),B=normalize(vec3(.55,.25,-.80));float d=dot(n,L),wrap=clamp(d*.62+.38,0.,1.),nv=max(dot(n,V),0.),rim=pow(1.-nv,2.6);
vec3 c=skin*(vec3(1.18,.98,.86)*wrap*1.02+vec3(.46,.17,.17)+vec3(.95,.34,.22)*max(dot(n,B),0.)*.55);
c*=mix(vec3(.58,.24,.22),vec3(1.),vA);c+=vec3(1.0,.42,.24)*rim*(.34+.22*vA)*smoothstep(-.9,.5,n.y+.4*n.x);
vec3 H=normalize(L+V);c+=vec3(1.,.86,.74)*(pow(max(dot(n,H),0.),26.)*.13+pow(max(dot(n,H),0.),90.)*.10)*vA;
c+=skin*vec3(1.,.40,.28)*uYoung*.30*pow(nv,.5);
vec3 ab=uGb-uGa;float t=clamp(dot(vP-uGa,ab)/(dot(ab,ab)+1e-5),0.,1.);vec3 gd=vP-uGa-ab*t;gd.z*=.45;float g=length(gd)/uGr;float gl=exp(-g*g*.8)*uGl;c=mix(c,c*vec3(1.35,1.0,.55)+vec3(1.,.50,.10)*.75,clamp(gl,0.,1.));
c=c/(1.+c*.22);o=vec4(pow(max(c,0.),vec3(1./2.2)),1.);}`;
const GV = `#version 300 es
layout(location=0) in vec2 p;out vec2 v;void main(){v=p;gl_Position=vec4(p,.9999,1.);}`;
const GF = `#version 300 es
precision highp float;in vec2 v;uniform float uAsp,uT;uniform vec2 uC;uniform float uRad;out vec4 o;
float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}float N(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}float F(vec2 p){return N(p)*.55+N(p*2.1+3.)*.28+N(p*4.3+7.)*.17;}
void main(){vec2 p=vec2(v.x*uAsp,v.y)-uC;float r=length(p)/uRad;float a=F(p*1.6+vec2(uT*.02,-uT*.03));
vec3 c=mix(vec3(1.,.60,.40),vec3(.86,.29,.28),smoothstep(0.,.75,r+a*.22-.1));c=mix(c,vec3(.36,.07,.16),smoothstep(.55,1.35,r+a*.18-.08));c=mix(c,vec3(.17,.03,.10),smoothstep(1.2,2.3,r));

float edge=exp(-pow((r-1.02-a*.05)/.035,2.));c+=vec3(1.,.55,.38)*edge*.16*(.6+.4*sin(atan(p.y,p.x)*2.+.6));
c+=vec3(1.,.62,.36)*.20*exp(-r*r*1.6);
for(int i=0;i<9;i++){float k=float(i);vec2 q=vec2(sin(k*2.4+uT*.05)*.9,mod(k*.37+uT*.012,2.4)-1.2)*uRad;float d=length(p-q);c+=vec3(1.,.72,.5)*exp(-d*d*2600.)*.35;}
c+=(h(gl_FragCoord.xy)-.5)*.012;o=vec4(c,1.);}`;
const LEAN = .20; // she lies back a little, as if floating
export class Womb {
  constructor(el) {
    const g = this.g = el.getContext('webgl2', { antialias: true }); if (!g) throw new Error('no 3D here'); this.el = el; this.q = 1;
    const prog = (v, f) => { const p = g.createProgram(); [[v, g.VERTEX_SHADER], [f, g.FRAGMENT_SHADER]].forEach(([s, t]) => { const h = g.createShader(t); g.shaderSource(h, s); g.compileShader(h); if (!g.getShaderParameter(h, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(h)); g.attachShader(p, h); }); g.linkProgram(p); const u = {}; for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) { const n = g.getActiveUniform(p, i).name; u[n] = g.getUniformLocation(p, n); } return { p, u }; };
    this.body = prog(BV, BF); this.back = prog(GV, GF); this.mesh = this.set(); this.cord = this.set();
    this.fv = g.createVertexArray(); g.bindVertexArray(this.fv); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  }
  set() { const g = this.g, a = g.createVertexArray(), b = [0, 1, 2, 3].map(() => g.createBuffer()); g.bindVertexArray(a); [3, 3, 1].forEach((n, i) => { g.bindBuffer(g.ARRAY_BUFFER, b[i]); g.enableVertexAttribArray(i); g.vertexAttribPointer(i, n, g.FLOAT, false, 0, 0); }); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, b[3]); return { a, b, n: 0 }; }
  fill(m, s) { const g = this.g; g.bindVertexArray(m.a);[s.V, s.n, s.ao].forEach((d, i) => { g.bindBuffer(g.ARRAY_BUFFER, m.b[i]); g.bufferData(g.ARRAY_BUFFER, d, g.DYNAMIC_DRAW); }); g.bufferData(g.ELEMENT_ARRAY_BUFFER, s.I, g.DYNAMIC_DRAW); m.n = s.I.length; g.bindVertexArray(null); }
  /** Takes the shapes the worker made for one point in pregnancy. */
  grow(w, body, cord) { this.J = pose(w).J; this.w = w; this.fill(this.mesh, body); this.fill(this.cord, cord); }
  // where a point of the body lands on the picture, in fractions of its width and height
  place(p, o) { const s = Math.sin(o.rot), c = Math.cos(o.rot), t = Math.sin(o.tip), k = Math.cos(o.tip), x0 = p[0] - .06, y0 = p[1] - .03, x = x0 * Math.cos(LEAN) - y0 * Math.sin(LEAN), y = x0 * Math.sin(LEAN) + y0 * Math.cos(LEAN), a = x * c + p[2] * s, z = -x * s + p[2] * c, X = a * o.size + o.x, Y = (y * k - z * t) * o.size + o.y, Z = (y * t + z * k) * o.size - 5, asp = this.el.width / this.el.height; return [.5 + X * o.zoom / asp / -Z / 2, .5 - Y * o.zoom / -Z / 2, z]; }
  draw(o) {
    const g = this.g, el = this.el, dpr = Math.min(window.devicePixelRatio || 1, 2.5) * this.q, w = Math.max(2, Math.round(el.clientWidth * dpr)), h = Math.max(2, Math.round(el.clientHeight * dpr)); if (el.width !== w || el.height !== h) { el.width = w; el.height = h; } const asp = w / h;
    g.viewport(0, 0, w, h); g.clearColor(.17, .03, .10, 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.disable(g.CULL_FACE); g.enable(g.DEPTH_TEST);
    let { p, u } = this.back; g.useProgram(p); g.bindVertexArray(this.fv); g.uniform1f(u.uAsp, asp); g.uniform1f(u.uT, o.time); g.uniform2f(u.uC, o.x * o.zoom / 5, o.y * o.zoom / 5); g.uniform1f(u.uRad, 1.22 * o.zoom / 5); g.drawArrays(g.TRIANGLES, 0, 3);
    ({ p, u } = this.body); g.useProgram(p); const J = this.J, q = J.parts[o.part] || J.parts.whole; g.uniform1f(u.uR, o.rot); g.uniform1f(u.uX, o.tip); g.uniform1f(u.uL, LEAN); g.uniform1f(u.uHair, ease(24, 38, this.w) * .85); g.uniform1f(u.uAsp, asp); g.uniform1f(u.uZ, o.zoom); g.uniform1f(u.uS, o.size); g.uniform2f(u.uO, o.x, o.y); g.uniform4f(u.uH, J.head.c[0], J.head.c[1], J.head.r, 0); g.uniform2f(u.uHr, J.head.ct, J.head.st);
    g.uniform3fv(u.uGa, q[0]); g.uniform3fv(u.uGb, q[1]); g.uniform1f(u.uGr, q[2]); g.uniform1f(u.uForm, ease(9, 13, this.w)); g.uniform1f(u.uYoung, 1 - ease(8, 20, this.w));
    g.uniform1f(u.uGl, o.glow); g.uniform1f(u.uTube, 0); g.bindVertexArray(this.mesh.a); g.drawElements(g.TRIANGLES, this.mesh.n, g.UNSIGNED_INT, 0);
    g.uniform1f(u.uGl, 0); g.bindVertexArray(this.cord.a); g.uniform1f(u.uTube, 1.15); g.drawElements(g.TRIANGLES, this.cord.n / 2, g.UNSIGNED_INT, 0); g.uniform1f(u.uTube, 1.75); g.drawElements(g.TRIANGLES, this.cord.n / 2, g.UNSIGNED_INT, this.cord.n * 2); g.bindVertexArray(null);
  }
}
