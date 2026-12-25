/* eslint-disable */
// The 3D lotus, the woman and the onboarding wording, ported from the design canvas.
import { theme } from './theme.js';
const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
`;
const SKY = `
uniform float uDawn,uVoid,uTime;uniform vec3 uSun;
vec3 sky(vec3 d){
  float y=max(d.y,0.);
  vec3 n=mix(vec3(.044,.009,.021),vec3(.007,.0025,.009),smoothstep(0.,.32,y));
  n+=vec3(.17,.042,.036)*exp(-y*15.)*.42;
  vec3 m=mix(vec3(.72,.235,.125),vec3(.60,.245,.195),smoothstep(0.,.11,y));
  m=mix(m,vec3(.25,.165,.235),smoothstep(.07,.40,y));
  float s=dot(d,uSun);
  m+=vec3(1.,.55,.25)*pow(max(s,0.),110.)*.42+vec3(1.,.40,.20)*pow(max(s,0.),14.)*.16;
  m+=vec3(1.7,.74,.27)*smoothstep(.99922,.99933,s);
  return mix(n,m,uDawn);
}`;
const BG_FS = `#version 300 es
precision highp float;
in vec2 vN;out vec4 o;
uniform vec3 uRo,uR,uU,uF;uniform vec2 uLens;uniform float uOff,uGlow,uPads;
uniform sampler2D uRefl;uniform vec4 uPulse;
${NOISE}${SKY}
vec3 pad(vec2 q,vec3 c,vec2 p,float R,float a,float rho){
  vec2 v=q-p;float d=length(v)/R;
  float an=atan(v.y,v.x)-a;an=atan(sin(an),cos(an));
  float notch=smoothstep(.0,.05,abs(an)-.13*(1.-d*.35));
  float m=smoothstep(1.,.985,d)*notch;
  float ve=smoothstep(.86,1.,abs(cos(an*6.)))*(1.-d)*.7;
  vec3 g=mix(vec3(.014,.030,.022),vec3(.075,.135,.075),uDawn);
  g*=.8+.5*d+ve*.7;
  g+=mix(vec3(.10,.035,.03),vec3(.5,.30,.17),uDawn)*smoothstep(.93,1.,d)*.6;
  g+=vec3(1.,.42,.18)*uGlow*.10/(1.+rho*rho*1.6);
  return mix(c,g,m*uPads);
}
void main(){
  vec3 d=normalize(uR*vN.x*uLens.x+uU*(vN.y-uOff)*uLens.y+uF);
  vec3 c;
  if(d.y>=-.0005){
    c=sky(d);
    vec2 g=d.xy/max(-d.z,.2)*46.;vec2 id=floor(g);float r=h1(id);
    vec2 f=fract(g)-.5-(vec2(h1(id+3.),h1(id+7.))-.5)*.6;
    c+=vec3(1.,.82,.7)*step(.86,r)*smoothstep(.09,.0,length(f))*(.35+.3*sin(uTime*1.3+r*90.))*(1.-uDawn)*smoothstep(.02,.2,d.y);
  }else{
    float t=-uRo.y/d.y;vec3 p=uRo+d*t;float rho=length(p.xz);vec2 dir=p.xz/max(rho,.001);
    float far=1./(1.+t*.11);
    vec2 n=vec2(sin(p.x*3.1+uTime*.7+p.z*1.7)+.6*sin(p.x*7.3-uTime*1.1),sin(p.z*4.3+uTime*.8-p.x*1.3)+.6*sin(p.z*9.1+uTime*1.3))*.011;
    float e=cos(rho*11.-uTime*2.2)*exp(-rho*.55)*.018;
    for(int i=0;i<4;i++){float a=uPulse[i];if(a>=0.){float w=rho-a*1.7;e+=cos(w*13.)*exp(-w*w*9.)*exp(-a*.75)*.065;}}
    n+=dir*e;n*=far;
    vec3 rd=normalize(vec3(d.x+n.x,-d.y+abs(n.y)*.4,d.z+n.y));
    float F=mix(.42,.96,pow(1.-min(-d.y,1.),3.));
    vec3 deep=mix(vec3(.022,.006,.012),vec3(.36,.135,.115),uDawn);
    c=mix(deep,sky(rd),F);
    vec2 uv=vN*.5+.5+n*vec2(.9,1.5);
    vec2 bl=vec2(.0052,.0030)*(.5+rho*.35);
    vec4 rf=.28*texture(uRefl,uv);for(int i=0;i<8;i++){float a=float(i)*2.4,m=.35+.65*fract(float(i)*.618);rf+=.09*texture(uRefl,uv+bl*m*vec2(cos(a),sin(a)));}
    c=mix(c,rf.rgb/max(rf.a,.001)*mix(.62,.72,uDawn),rf.a*.82);
    c+=vec3(1.,.34,.13)*uGlow*.075/(1.+rho*rho*1.3)*(1.+e*9.);
    c=pad(p.xz,c,vec2(-1.55,.75),.78,.5,rho);
    c=pad(p.xz,c,vec2(1.75,-.55),.95,2.6,rho);
    c=pad(p.xz,c,vec2(.95,1.55),.50,4.4,rho);
    c=pad(p.xz,c,vec2(-2.1,-2.9),1.05,1.2,rho);
    c=pad(p.xz,c,vec2(1.2,-5.2),1.1,3.6,rho);
    c=mix(sky(vec3(d.x,.002,d.z)),c,exp(-t*mix(.030,.022,uDawn)));
  }
  float q=length(vN*vec2(.75,1.)-vec2(0.,.22));
  vec3 v=mix(vec3(.105,.022,.045),vec3(.018,.005,.014),smoothstep(0.,1.1,q));
  o=vec4(mix(c,v,uVoid),1.);
}`;
const PETAL_VS = `#version 300 es
precision highp float;
in vec2 aUV;in vec4 aI;in vec4 aN;
uniform mat4 uVP;uniform vec3 uPos,uMid;uniform float uScale,uYaw,uOpen,uScat,uMirror,uTime,uStamen,uDay,uWave;
out vec3 vW,vNn;out vec2 vUV;out vec3 vI;
vec3 rot(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
float oi;
vec3 shape(float u,float v){
  float r=aI.y,rn=aI.z,a,b,L,W,cup,r0=.06+.05*r;
  float br=sin(uTime*.9+rn*6.28)*.018;
  if(uStamen>.5){
    L=mix(.34,.50,rn);a=mix(.12,.75,r)*mix(.45,1.,oi)+br;b=-.35;
    W=.011+.020*smoothstep(.80,.90,u)*smoothstep(1.02,.95,u);cup=1.;r0=.05+.10*r;
  }else{
    a=mix(mix(.30,.70,r),mix(.42,1.62,r),oi)+br;
    b=mix(mix(-.70,-1.42,r),mix(-.50,-.66,r),oi);
    L=mix(1.02,mix(.92,1.52,r),oi)*(1.+(rn-.5)*.07);
    W=L*.52*pow(u,.55)*(1.-pow(u,2.5))*mix(1.,.94,oi);
    cup=mix(1.15,.72,oi);
  }
  float th=a+b*u;
  float x=L*(cos(a)-cos(th))/b,y=L*(sin(th)-sin(a))/b;
  float lat=sin(v*cup)/cup*W,dep=(1.-cos(v*cup))/cup*W;
  dep+=.016*sin(u*11.+rn*30.)*v*v*oi*(1.-uStamen);
  float rad=r0+x-cos(th)*dep;y+=sin(th)*dep-r*.05;
  float c=cos(aI.w),s=sin(aI.w);
  return vec3(rad*c-lat*s,y-.015,rad*s+lat*c);
}
vec3 place(float u,float v){
  vec3 p=shape(u,v);
  float s=clamp(uScat*1.7-aI.z*.7,0.,1.);s=s*s*(3.-2.*s);
  if(uStamen>.5){p*=1.-s;return p;}
  vec3 m=(p-vec3(0.,.7,0.))*mix(1.,.10,s);
  vec3 q=mix(vec3(0.,.7,0.),uMid+aN.xyz,s);
  q+=vec3(cos(aI.w),.35,sin(aI.w))*sin(s*3.1416)*.55;
  return q+rot(m,s*4.*(aI.z+.4));
}
void main(){
  oi=clamp(uOpen*1.55-(1.-aI.y)*.55,0.,1.);
  float e=.012;float u=clamp(aUV.x,.004,.996);
  vec3 p=place(u,aUV.y),pu=place(min(u+e,.999),aUV.y),pv=place(u,aUV.y+e*3.);
  if(u+e>.999)pu=p+(p-place(u-e,aUV.y));
  vec3 n=normalize(cross(pv-p,pu-p)+vec3(0.,1e-7,0.));
  p=rot(p,uYaw)*uScale+uPos;n=rot(n,uYaw);
  p.y*=uMirror;n.y*=uMirror;
  vW=p;vNn=n;vUV=vec2(aUV.x,aUV.y);
  float dd=abs(aN.w-uDay);dd=min(dd,28.-dd);
  vI=vec3(aI.y,exp(-dd*dd*.55)*uWave,clamp(uScat*1.7-aI.z*.7,0.,1.));
  gl_Position=uVP*vec4(p,1.);
  if(uMirror<0.)gl_Position.y+=0.;
}`;
const PETAL_FS = `#version 300 es
precision highp float;
in vec3 vW,vNn;in vec2 vUV;in vec3 vI;out vec4 o;
uniform vec3 uRo,uPos,uSun;uniform float uScale,uMirror,uGlow,uDawn,uPearl,uStamen,uHaze;
void main(){
  if(vW.y*uMirror<0.&&vI.z<.01)discard;
  vec3 w=vW;vec3 N=normalize(vNn);vec3 V=normalize(uRo-w);if(dot(N,V)<0.)N=-N;
  float u=vUV.x,v=vUV.y,r=vI.x;
  vec3 a=mix(vec3(1.,.74,.42),vec3(1.,.84,.58),uPearl),b=mix(vec3(.93,.34,.33),vec3(.90,.78,.72),uPearl),c=mix(vec3(.74,.065,.19),vec3(.70,.56,.62),uPearl);
  vec3 k=mix(a,b,smoothstep(.02,.42,u));k=mix(k,c,smoothstep(.45,1.05,u+abs(v)*.16));
  float ve=abs(sin(v*17.+sin(u*5.)*.3));k*=.88+.12*smoothstep(.0,.55,ve);
  vec3 cp=uPos+vec3(0.,.42,0.)*uScale;cp.y*=uMirror;
  vec3 l=cp-w;float d2=dot(l,l)/(uScale*uScale);l=normalize(l);
  float nl=dot(N,l);
  float tr=.34+.66*pow(abs(nl),.8)*(nl>0.?1.:.72);
  vec3 col=k*vec3(1.,.60,.34)*uGlow*tr*1.15/(.34+d2*1.9);
  float ao=mix(.42,1.,smoothstep(.0,.55,u))*mix(.75,1.,r);
  vec3 hem=mix(mix(vec3(.030,.010,.014),vec3(.115,.055,.080),N.y*uMirror*.5+.5),mix(vec3(.34,.17,.13),vec3(.50,.38,.42),N.y*uMirror*.5+.5),uDawn);
  col+=k*hem*ao*1.15;
  float fr=pow(1.-abs(dot(N,V)),3.);
  col+=mix(vec3(.30,.085,.10),vec3(.95,.60,.42),uDawn)*fr*.55*ao;
  vec3 S=vec3(uSun.x,uSun.y*uMirror,uSun.z);
  float back=pow(max(dot(-V,S),0.),6.);
  col+=k*vec3(1.6,.86,.45)*uDawn*(back*.75+.30*max(dot(N,S),0.)+.25*max(-dot(N,S),0.))*(.4+.6*u);
  col*=1.+vI.y*1.1;col+=vec3(1.,.50,.24)*vI.y*(.10+.16*u);
  col=mix(col,mix(vec3(1.,.52,.30),vec3(1.,.8,.6),u)*1.7,vI.z*vI.z*.9);
  if(uStamen>.5){
    vec3 g=mix(vec3(.85,.42,.10),vec3(1.,.80,.36),smoothstep(.7,.95,u));
    col=g*(.12+uGlow*.85*(.35+u)+uDawn*.75);
  }
  col=mix(col,vec3(1.,.60,.42),uHaze);
  o=vec4(col,1.);
}`;
const POLLEN_VS = `#version 300 es
precision highp float;
in vec4 aS;uniform mat4 uVP;uniform vec3 uC;uniform float uTime,uHold,uBurst,uPx,uAmt,uVoid;out float vA;out float vH;
void main(){
  float an=aS.x*6.283+uTime*(.05+.12*aS.y)+uHold*5.*(1.-aS.z);
  float R=mix(.5,3.4,aS.z);
  float y=fract(aS.y+uTime*.018*(1.+aS.w))*3.6-.1;
  vec3 am=vec3(cos(an)*R,y,sin(an)*R);
  am.xz*=1.-.86*uHold;am.y=mix(am.y,.62+(am.y-1.6)*.16,uHold);
  vec3 p=am;float al=.42+.6*uHold;
  if(uBurst>=0.){
    vec3 d=normalize(vec3(cos(aS.x*6.283),aS.y*1.7-.35,sin(aS.x*6.283)));
    float q=1.-exp(-uBurst*(1.1+2.6*aS.w));
    vec3 b=vec3(0.,.6,0.)+d*q*mix(.8,3.8,aS.z);b.y+=sin(uBurst*.9+aS.x*9.)*.08-uBurst*.05;
    float s=smoothstep(2.2,5.5,uBurst);p=mix(b,am,s);
    al=mix(1.6*exp(-uBurst*.55)+.25,.42,s);
  }
  p.y=max(p.y,.04);
  p+=vec3(uC.x,0.,uC.z);
  gl_Position=uVP*vec4(p,1.);
  gl_PointSize=uPx*(1.2+3.6*aS.w*aS.w*aS.w)*8./gl_Position.w;
  vA=al*uAmt*(.45+.55*sin(uTime*(1.+aS.w*2.)+aS.x*40.));vH=aS.y;
}`;
const POLLEN_FS = `#version 300 es
precision highp float;in float vA,vH;out vec4 o;
void main(){float d=length(gl_PointCoord-.5)*2.;float a=exp(-d*d*4.5)*max(vA,0.)*smoothstep(1.,.8,d);o=vec4(mix(vec3(1.,.55,.26),vec3(1.,.82,.55),vH)*a*1.5,0.);}`;
const FIG_VS = `#version 300 es
precision highp float;
in vec3 aA,aB;in vec4 aN,aI,aS;
uniform mat4 uVP;uniform vec3 uRo,uBase;uniform float uMix,uSize,uForm,uTime,uPx,uYaw,uDawn;out vec4 vC;
uniform float uSolid,uGlow;
vec3 lit(vec3 base,vec3 n,vec3 w,vec3 v){
  vec3 l=vec3(0.,.45,.25)-w;float d2=dot(l,l);l=normalize(l);
  float fr=pow(1.-max(dot(n,v),0.),2.6);
  vec3 key=normalize(vec3(-.55,.55,.75));
  vec3 night=base*(vec3(1.7,.80,.42)*(.18+.82*max(dot(n,l)*.7+.3,0.))*(.30+uGlow)*.92/(.62+d2*.50)+vec3(.95,.66,.60)*(.10+.75*max(dot(n,key)*.75+.25,0.)))+vec3(.95,.36,.22)*fr*.34;
  vec3 day=base*(vec3(.62,.46,.44)+vec3(.55,.36,.26)*max(dot(n,key),0.)+vec3(.30)*n.y)+vec3(1.4,.72,.36)*fr*.55;
  return mix(night,day,uDawn);
}
vec3 rot(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
void main(){
  float m=clamp(uMix*1.5-aS.x*.5,0.,1.);m=m*m*(3.-2.*m);
  vec3 p=mix(aA,aB,m),n=normalize(mix(aN.xyz,aI.xyz,m)+1e-5);
  p.xz+=vec2(sin(m*3.1416+aS.y*6.28),cos(m*3.1416+aS.z*6.28))*sin(m*3.1416)*.10;
  p.y+=sin(uTime*1.25)*.006*smoothstep(.9,1.25,p.y);
  float hem=1.-smoothstep(.0,.34,p.y);
  p+=n*hem*(.03+.10*aS.y)+vec3(0.,hem*.05*sin(uTime+aS.x*20.),0.);
  p+=vec3(sin(uTime*.8+aS.x*40.),cos(uTime*.7+aS.y*40.),sin(uTime*.6+aS.z*40.))*.0022;
  vec3 w=rot(p*uSize,uYaw)+uBase;n=rot(n,uYaw);
  float f=smoothstep(0.,1.,uForm*2.25-p.y*.55-aS.w*.35);
  float a=aS.x*6.283+uTime*.6+(1.-f)*5.;
  vec3 from=vec3(cos(a),0.,sin(a))*(.10+.75*aS.y)*(1.-f*.5)+vec3(0.,.35+aS.z*.9*uForm,0.);
  w=mix(from,w,f);
  vec3 v=normalize(uRo-w);float d=dot(n,v),fr=pow(1.-abs(d),1.7);
  float under=max(-n.y,0.);
  vec3 night=mix(vec3(1.,.40,.24),vec3(1.,.83,.64),fr);
  float al=(.10+.95*fr+.30*under+.25*(1.-smoothstep(.2,1.,p.y)))*(d<0.?.35:1.);
  al*=mix(1.4,1.,f)*(1.-hem*.75);
  float loose=(1.-smoothstep(.55,1.,f))+.5*sin(m*3.1416)*step(p.y,1.42);
  vC=vec4(night*al*mix(.40,.55*loose,uSolid),0.)*smoothstep(.02,.12,uForm);
  gl_Position=uVP*vec4(w,1.);
  gl_PointSize=uPx*uSize*(1.25+aS.w*aS.w)*10./gl_Position.w;
}`;
const SKIN_VS = `#version 300 es
precision highp float;
in vec3 aA,aB;in vec4 aN,aS;
uniform mat4 uVP;uniform vec3 uBase;uniform float uSize,uTime,uYaw,uLen,uKind,uYoung,uOld;
out vec3 vP,vW,vN,vT;out vec4 vS;out float vM;
vec3 rot(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
void main(){
  vec3 p=aA;vP=aA;vS=aS;vM=aN.w;
  // a child's head is larger for her body, with full cheeks and a small chin; age tips the head a little forward
  float hd=smoothstep(1.36,1.49,p.y);
  if(uKind>.5&&uKind<1.5){float ch=(p.y-1.530)/.034;p.x*=1.+(.085*uYoung-.02*uOld)*exp(-ch*ch);p.y=mix(p.y,1.552+(p.y-1.552)*(1.-.13*uYoung),step(p.y,1.552));}
  p=mix(vec3(p.x*(1.-.10*uYoung),p.y,p.z*(1.-.08*uYoung)),vec3(p.x,p.y-1.47,p.z)*(1.+.17*uYoung)+vec3(0.,1.47,0.),hd);
  p.z+=.022*uOld*hd;p.y-=.010*uOld*hd;
  if(uKind>1.5&&uKind<2.5){float q=aS.x;p.y-=q*uLen;p.x+=sin(uTime*.9+q*4.+aS.z*2.)*.016*q;p.z-=(.5+.5*sin(uTime*.6+q*2.))*.02*q;}
  p.y+=sin(uTime*1.25)*.005*smoothstep(.9,1.25,p.y);
  float hem=1.-smoothstep(0.,.4,p.y);p.x+=sin(uTime*.8+p.z*6.)*.012*hem;
  vW=rot(p*uSize,uYaw)+uBase;vN=rot(aN.xyz,uYaw);vT=rot(aB,uYaw);
  gl_Position=uVP*vec4(vW,1.);
}`;
const SKIN_FS = `#version 300 es
precision highp float;
in vec3 vP,vW,vN,vT;in vec4 vS;in float vM;
uniform vec3 uRo;uniform float uGhost,uKind,uGlow,uDawn,uSilver,uForm,uShow,uSwap,uSide,uTime,uYoung,uOld;out vec4 o;
float seg(vec2 p,vec2 a,vec2 b,float w){vec2 d=b-a;float h=clamp(dot(p-a,d)/dot(d,d),0.,1.);return exp(-pow(length(p-a-d*h)/w,2.))*(.35+.65*sin(3.1416*clamp(h,.06,.94)));}
float h3(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float line(float d,float w){float a=fwidth(d)*.75;return 1.-smoothstep(w-a,w+a,abs(d));}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){
  // she gathers out of light from the flower upward, and one life stage melts into the next
  float g=n3(vP*38.)*.65+h3(floor(vP*260.))*.35,f=smoothstep(0.,1.,uForm*2.9-.62-vP.y*.70)*uShow;
  float gap=f*1.04-g;if(gap<0.)discard;
  if(uSwap>0.&&uKind<.5){float e=uSide*(uSwap*1.02-g);if(e<0.)discard;}
  vec3 v=normalize(uRo-vW),n=normalize(vN);if(dot(n,v)<0.&&uKind>1.5)n=-n;
  vec3 hair=mix(vec3(.040,.0125,.0115),vec3(.46,.42,.46),uSilver),base=vec3(.57,.255,.150);float sss=1.,spec=.10,shine=22.,face=0.,fine2=0.;
  if(uKind<.5){
    float a=atan(vP.x,vP.z),sk=smoothstep(-.0012,.0012,vM);
    float fold=.5+.5*sin(a*9.+vP.y*2.2);
    vec3 gown=mix(vec3(.58,.050,.105),vec3(.95,.40,.31),smoothstep(1.15,.20,vP.y));
    gown*=mix(1.,.72+.42*fold,smoothstep(1.02,.80,vP.y));
    gown=mix(gown,vec3(.78,.37,.13),line(vP.y-1.030,.0155)*(1.-vS.x));
    gown=mix(gown,vec3(.78,.37,.13),smoothstep(-.0075,-.0045,vM)*step(1.05,vP.y)*(1.-vS.x));
    if(vS.x>.5){gown=vec3(.80,.66,.56);}
    base=mix(gown,base,sk);sss=sk;spec=mix(.05,.10,sk);
  }else if(uKind<1.5){
    vec2 q=vec2(abs(vP.x),vP.y);float front=smoothstep(.02,.045,vP.z);face=1.;
    vec2 k=vec2(q.x/.0725,(q.y-1.556)/(q.y>1.556?.087:.12));float scalp=max(smoothstep(.96,1.04,length(k)),1.-front);
    scalp*=mix(1.,smoothstep(1.505,1.545,q.y),front);
    float bl=exp(-dot((q-vec2(.043,1.541))/vec2(.021,.015),(q-vec2(.043,1.541))/vec2(.021,.015)));
    base=mix(base,vec3(.78,.20,.150),bl*(.48+.22*uYoung-.20*uOld)*front);
    base=mix(base,vec3(.70,.26,.18),.30*front*exp(-pow(length(vP.xy-vec2(0.,1.541))/.011,2.)));
    // eyes: soft shadow on the lid, a lash line, lashes
    float ex=q.x-.0325,u=ex/.0185,ly=1.5610+u*u*.0052-u*.0012;
    float lid=exp(-pow(u/1.05,2.)*1.6-pow((q.y-1.5690)/.0085,2.));base=mix(base,vec3(.42,.120,.095),lid*.55*front);
    float w=.00165*(1.-.55*u*u)+.0008*max(u,0.);float on=smoothstep(1.16,1.05,abs(u))*front;
    base=mix(base,vec3(.022,.008,.010),line(q.y-ly,w)*on);
    float la=fract((u+.2)*4.2)-.5,ll=.0062*(.45+.75*smoothstep(-.8,1.,u));
    base=mix(base,vec3(.03,.010,.012),.85*(1.-smoothstep(.10,.30,abs(la+(ly-q.y)*-34.*u)))*step(q.y,ly)*smoothstep(ll,ll*.35,ly-q.y)*smoothstep(1.1,.95,abs(u)));
    // brows
    float bu=(q.x-.0335)/.0215,by=1.5875+.0040*(1.-pow(bu-.35,2.)*1.5);
    base=mix(base,mix(vec3(.075,.026,.022),vec3(.36,.30,.31),uSilver),.80*line(q.y-by,.0021*(1.-.60*max(bu,0.))*smoothstep(1.06,.75,abs(bu)))*smoothstep(1.05,.85,abs(bu))*front);
    // the lines a life of smiling leaves
    if(uOld>.01){
      float cr=seg(q,vec2(.0165,1.5400),vec2(.0300,1.5090),.0017)*.95+seg(q,vec2(.0170,1.5510),vec2(.0480,1.5520),.0016)*.60;
      cr+=(seg(q,vec2(.0545,1.5640),vec2(.0650,1.5700),.0012)+seg(q,vec2(.0550,1.5600),vec2(.0665,1.5595),.0012)+seg(q,vec2(.0540,1.5560),vec2(.0640,1.5500),.0012))*.70;
      cr+=(line(q.y-1.6100-.0010*cos(q.x*90.),.0006)+line(q.y-1.6200-.0012*cos(q.x*80.),.0006))*smoothstep(.040,.012,q.x)*.38;
      cr+=seg(q,vec2(.0275,1.5030),vec2(.0300,1.4930),.0016)*.45;
      base=mix(base,base*vec3(.55,.42,.40),clamp(cr,0.,1.)*uOld*.80*front);
    }
    // lips, resting in a small smile
    float lx=q.x/.0205,mid=1.5095+lx*lx*.0030,up=mid+.0066*(1.-lx*lx)*(1.-.30*exp(-lx*lx*26.)),lo=mid-.0082*sqrt(max(1.-lx*lx,0.));
    float a=fwidth(q.y)*.8+.0004,lip=smoothstep(lo-a,lo+a,q.y)*smoothstep(up+a,up-a,q.y)*step(lx,1.)*front;
    vec3 lc=mix(vec3(.66,.085,.100),vec3(.50,.050,.075),smoothstep(mid-.001,mid+.001,q.y));
    lc=mix(lc,vec3(.66,.21,.165),uYoung*.75+uOld*.35);base=mix(base,lc,lip*.90);base=mix(base,vec3(.20,.020,.032),line(q.y-mid,.0008)*smoothstep(1.12,.95,lx)*front*.75);
    spec+=lip*.35*step(q.y,mid);
    base=mix(base,hair,scalp);spec=mix(spec,.05,scalp);sss=1.-scalp;
  }else if(uKind<2.5){
    fine2=n3(vec3(vS.y*5.+vS.z*70.,vS.w*3.,vS.z*5.));float st=.5+.5*sin(vS.y*7.+vS.z*31.),fine=n3(vec3(vS.y*9.+vS.z*50.,vS.w*7.,vS.z*9.));
    base=mix(hair,vec3(.115,.040,.028),uDawn*(1.-uSilver))*(.80+.35*st*fine+.25*fine)+mix(vec3(.060,.016,.010),vec3(.14,.13,.15),uSilver)*pow(st,3.)*fine;
    n=normalize(n+cross(n,normalize(vT))*vS.y*.26);
    sss=0.;spec=0.;
  }else{
    base=mix(vec3(.98,.60,.55),vec3(.90,.13,.27),smoothstep(.15,1.,vS.x));if(vS.y>.5)base=vec3(1.,.70,.25);sss=.8;spec=.04;
  }
  // light from above, light from the flower below, warmth at the edge
  float ndv=max(dot(n,v),0.),fr=pow(1.-ndv,3.);
  vec3 l=vec3(0.,.45,.25)-vW;float d2=dot(l,l);l=normalize(l);
  vec3 key=normalize(vec3(-.42,.62,.80));float kd=dot(n,key),wrap=mix(.18,.48,sss);
  float kl=max((kd+wrap)/(1.+wrap),0.);
  float low=(.15+.85*max(dot(n,l)*.7+.3,0.))*(.30+uGlow)/(.62+d2*.50);
  float up=smoothstep(1.30,1.48,vP.y);low*=mix(1.,.55,up)*mix(1.,.72,sss);
  vec3 night=vec3(1.7,.80,.42)*low*.92+vec3(1.18,.86,.74)*kl+vec3(.30,.17,.19);
  night+=vec3(.40,.07,.03)*sss*exp(-pow((kd+.05)/.28,2.))*.55;
  vec3 day=vec3(.62,.46,.44)+vec3(.62,.42,.31)*kl+vec3(.22)*(n.y*.5+.5);
  vec3 c=base*mix(night,day,uDawn);
  c+=mix(vec3(.95,.36,.22)*.42,vec3(1.4,.72,.36)*.55,uDawn)*fr*mix(1.,.45,face)*(uKind>1.5&&uKind<2.5?.45:1.);
  vec3 h=normalize(key+v);c+=vec3(1.,.82,.68)*spec*pow(max(dot(n,h),0.),shine);
  if(uKind>1.5&&uKind<2.5){vec3 t=normalize(vT+n*(.10+.16*sin(vS.z*40.)));float th=dot(t,h);c+=mix(vec3(.62,.27,.16),vec3(.75,.72,.78),uSilver)*pow(sqrt(max(1.-th*th,0.)),70.)*.17*(.15+.85*kl)*(.35+.9*fine2);}
  float melt=1.-smoothstep(.02,.34,vP.y+.10*g);c+=vec3(1.,.50,.27)*melt*.38*(1.-uDawn)*step(uKind,.5);
  if(uGhost>.01){
    if(dot(vN,v)<0.&&uKind<1.5)discard;
    float e=pow(1.-ndv,1.8),k=uKind<.5?1.:uKind<1.5?.75:uKind<2.5?.30:.8;
    o=vec4((vec3(1.,.55,.36)*(.03+.95*e)*k+c*(uKind<.5?.12:.30))*uGhost,0.);return;
  }
  c+=vec3(1.4,.75,.40)*smoothstep(.10,0.,gap)*step(f,.985)*1.2;
  o=vec4(c,1.);
}`;
const FIG_FS = `#version 300 es
precision highp float;in vec4 vC;out vec4 o;
void main(){float d=length(gl_PointCoord-.5)*2.,a=exp(-d*d*3.2)*smoothstep(1.,.75,d);if(vC.r*a<.004)discard;o=vC*a;}`;
const ORB_VS = `#version 300 es
precision highp float;in vec2 aUV;uniform mat4 uVP;uniform vec3 uC;uniform vec2 uSz;out vec2 vP;
void main(){vP=vec2(aUV.x*2.-1.,aUV.y);vec4 c=uVP*vec4(uC,1.);gl_Position=c+vec4(vP*uSz,0.,0.);}`;
const ORB_FS = `#version 300 es
precision highp float;in vec2 vP;uniform vec4 uCol;uniform float uHard;out vec4 o;
void main(){float d=length(vP);float a=pow(max(1.-d,0.),2.6)+uHard*smoothstep(.30,.24,d);o=vec4(uCol.rgb*a*uCol.a,0.);}`;
const THREAD_VS = `#version 300 es
precision highp float;in vec2 aUV;in vec3 aA,aB;in vec3 aE;
uniform mat4 uVP;uniform vec3 uMid,uBase;uniform float uYaw,uDraw,uAsp,uPick,uGroup,uTime,uBody,uBYaw,uSize;out float vA,vV;
vec3 rot(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
vec4 at(float t){
  vec3 a=rot(aA,uYaw)+uMid,b=uBody>.5?rot(aB*uSize,uBYaw)+uBase:rot(aB,uYaw)+uMid;
  vec3 m=mix(a,b,t);float k=sin(t*3.1416);
  m+=(uBody>.5?vec3(0.,.16,0.):(m-uMid)*.18)*k;return uVP*vec4(m,1.);}
void main(){
  float t=aUV.x*clamp(uDraw*2.-aE.z,0.,1.);
  vec4 p=at(t),q=at(t+.02);vec2 d=(q.xy/q.w-p.xy/p.w)*vec2(uAsp,1.);d=normalize(d+1e-6);
  float hit;
  if(uBody>.5)hit=abs(aE.x-uPick)<.5?1.7:(uPick<-.5&&abs(aE.y-uGroup)<.5?1.15:.13);
  else hit=(abs(aE.x-uPick)<.5||abs(aE.y-uPick)<.5)?1.35:.15;
  float w=.0022+.0020*step(1.,hit);
  p.xy+=vec2(-d.y/uAsp,d.x)*aUV.y*w*p.w;gl_Position=p;
  float run=fract(t-uTime*.30+aE.z);
  vA=hit*(.40+1.6*exp(-run*run*90.))*clamp(1.75-(p.w-8.2)*.34,.15,1.2)*step(.001,uDraw);vV=aUV.y;
}`;
const THREAD_FS = `#version 300 es
precision highp float;in float vA,vV;out vec4 o;void main(){o=vec4(vec3(1.,.62,.38)*vA*(1.-vV*vV),0.);}`;
const QUAD_VS = `#version 300 es
in vec2 aUV;out vec2 vN;void main(){vN=vec2(aUV.x*2.-1.,aUV.y);gl_Position=vec4(vN,0.,1.);}`;
const COPY_FS = `#version 300 es
precision highp float;in vec2 vN;out vec4 o;uniform sampler2D uT;
void main(){o=texture(uT,vN*.5+.5);}`;
const BLUR_FS = `#version 300 es
precision highp float;in vec2 vN;out vec4 o;uniform sampler2D uT;uniform vec2 uD;uniform float uCut;
void main(){vec2 u=vN*.5+.5;vec3 s=vec3(0.);float w=0.;
for(int i=-6;i<=6;i++){float g=exp(-float(i*i)/14.);vec3 c=min(texture(uT,u+uD*float(i)).rgb,vec3(6.));float l=max(c.r,max(c.g,c.b));c*=uCut>0.?smoothstep(uCut,uCut+.9,l):1.;s+=c*g;w+=g;}
o=vec4(s/w,1.);}`;
const END_FS = `#version 300 es
precision highp float;in vec2 vN;out vec4 o;uniform sampler2D uT,uB,uB2;uniform float uDawn,uTime,uFlash,uScrim,uSy;
${NOISE}
void main(){vec2 u=vN*.5+.5;
vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*mix(.34,.26,uDawn)+texture(uB2,u).rgb*mix(.38,.24,uDawn);
c+=vec3(1.,.62,.36)*uFlash*exp(-dot(vN-vec2(0.,.2),vN-vec2(0.,.2))*1.3);
c*=1.-.28*(1.-uDawn)*dot(vN*.7,vN*.7);
c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);c=pow(clamp(c,0.,1.),vec3(.4545));
vec3 sc=mix(vec3(.10,.028,.055),vec3(1.,.80,.70),uDawn);
c=mix(c,sc,smoothstep(uSy,uSy-mix(.30,.13,smoothstep(.55,.75,uSy)),u.y)*uScrim);
c+=(h1(u*917.+fract(uTime))-.5)*.022;o=vec4(c,1.);}`;

// name, group, where on her body, what it's linked to, the question FEMME helps her ask
const ITEMS = [
  ['Mood', 2, 'heart', [1, 21, 4], 'does it dip at the same time each month?'],
  ['Sleep', 2, 'head', [2, 0, 4], 'were the short nights just before the hard days?'],
  ['Headaches', 1, 'head', [1, 21, 15], 'did they come in the days before your period?'],
  ['Stress', 2, 'head', [1, 0, 21], 'what else was going on in the tense weeks?'],
  ['Energy', 2, 'heart', [1, 14, 8], 'which days leave you flat?'],
  ['Journal', 2, 'heart', [0, 3], 'your own words, kept beside everything else.'],
  ['Hot flushes', 1, 'throat', [1, 21], 'are they waking you at night?'],
  ['Acne', 1, 'head', [21, 14], 'does it follow your cycle?'],
  ['Thyroid', 4, 'throat', [4, 16, 11], 'what else changed when your results did?'],
  ['Blood pressure', 4, 'heart', [24, 10], 'how has it moved since your last visit?'],
  ['Medicines', 3, 'heart', [2, 19, 9], 'did you feel different after you started?'],
  ['Lab reports', 4, 'heart', [8, 17], 'every report in one place, compared over time.'],
  ['Feeding', 5, 'heart', [1, 24], 'which side, how long, and when was the last one?'],
  ['Allergies', 4, 'heart', [10, 14], 'ready for any doctor who asks.'],
  ['Food', 3, 'womb', [18, 4, 17], 'what did you eat before you felt unwell?'],
  ['Water', 3, 'womb', [2, 4], 'did you drink less on headache days?'],
  ['Weight', 3, 'womb', [8, 21], 'a slow trend, never a score.'],
  ['Blood sugar', 4, 'womb', [14, 24], 'how do your readings change through the day?'],
  ['Bloating', 1, 'womb', [21, 14], 'is it the food, or the time of the month?'],
  ['Cramps', 1, 'womb', [21, 22, 10], 'what were the easier months like?'],
  ['Ovulation', 0, 'womb', [25, 21], 'when is it likely, and how sure can we be?'],
  ['Periods', 0, 'womb', [19, 0, 2], 'when is the next one likely?'],
  ['Flow', 0, 'womb', [21, 4], 'is it heavier than your usual?'],
  ['Spotting', 0, 'womb', [21, 20], 'when does it show up between periods?'],
  ['Pregnancy', 5, 'womb', [9, 17, 26], 'week by week, with your history beside it.'],
  ['Temperature', 0, 'womb', [20, 21], 'did it rise after ovulation?'],
  ['Baby’s movements', 5, 'womb', [24], 'count them, and see each session.'],
  ['Steps', 3, 'legs', [4, 1], 'do active days end in better nights?'],
];
const GROUPS = ['Cycle', 'Symptoms', 'Mind and sleep', 'Every day', 'Health records', 'Pregnancy and baby'];
const SPOT = { head: [0, 1.60, .02], throat: [0, 1.43, .05], heart: [.03, 1.23, .09], womb: [0, .95, .09], legs: [0, .42, .10] };
// her shape at each life stage; hands and elbows: [x, y, z] for her left, mirrored for her right unless given
const HER = [
  { size: .88, high: 1, bust: .12, hip: .88, len: .52, L: [.215, .80, .06], R: [-.215, .80, .06] },
  { size: 1, bust: 1, hip: 1, len: .78, L: [.245, .825, .085], R: [-.235, .80, .05] },
  { size: 1, bust: 1, hip: 1, len: .78, L: [.045, .95, .165], R: [-.045, .97, .165] },
  { size: 1, bust: 1.1, hip: 1.04, len: .78, belly: 1, L: [.05, .845, .215], R: [-.06, 1.075, .225] },
  { size: 1, bust: 1.05, hip: 1.03, len: .74, baby: 1, L: [-.10, 1.07, .19], R: [.10, 1.045, .20] },
  { size: 1, bust: 1, hip: 1.03, len: .62, L: [.37, 1.0, .15], R: [-.37, 1.0, .15] },
];
const ell = (x, y, z, a, b, c) => { const u = x / a, v = y / b, w = z / c, k = Math.sqrt(u * u + v * v + w * w), g = Math.sqrt((u / a) ** 2 + (v / b) ** 2 + (w / c) ** 2); return g < 1e-6 ? -Math.min(a, b, c) : k * (k - 1) / g; };
const cap = (x, y, z, A, B, ra, rb) => { const bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], px = x - A[0], py = y - A[1], pz = z - A[2], h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz))); return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h); };
const mix = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
// her head: skull, soft cheeks, small chin, a fine nose, lips and closed lids
function head(x, y, z) {
  const X = Math.abs(x);
  let d = ell(x, y - 1.602, z + .010, .0815, .094, .099);
  d = mix(d, ell(x, y - 1.548, z - .022, .0635, .080, .068), .045);
  d = mix(d, Math.hypot(x, y - 1.4830, z - .0640) - .0165, .036);
  d = mix(d, ell(X - .0360, y - 1.5400, z - .0600, .026, .024, .020), .026);
  d = -mix(-d, ell(X - .0320, y - 1.5700, z - .1060, .017, .010, .012), .022);
  d = mix(d, ell(X - .0320, y - 1.5640, z - .0700, .0190, .0140, .0165), .007);
  d = mix(d, cap(x, y, z, [0, 1.578, .0850], [0, 1.5430, .1010], .0038, .0066), .017);
  d = mix(d, ell(X - .0070, y - 1.5390, z - .0915, .0052, .0044, .0070), .007);
  d = mix(d, ell(X - .0055, y - 1.5135, z - .0840, .0130, .0044, .0085), .007);
  d = mix(d, ell(x, y - 1.5045, z - .0835, .0135, .0050, .0088), .007);
  return d;
}
let skin = 0, wrap = 0; // skin: above 0 bare skin, below 0 gown
function her(q, x, y, z, bare) {
  let d = 9; wrap = 0;
  if (y > 1.2) {
    d = cap(x, y, z, [0, 1.33, -.020], [0, 1.52, -.006], .038, .0315);
    d = mix(d, cap(x, y, z, [-.10, 1.348, -.016], [.10, 1.348, -.016], .020, .020), .05);
    if (!bare) d = mix(d, head(x, y, z), .012);
  }
  let t = cap(x, y, z, [-.116, 1.318, -.012], [.116, 1.318, -.012], .040, .040);
  t = mix(t, ell(x, y - 1.20, z, .114, .17, .082), .07);
  t = mix(t, ell(Math.abs(x) - .052, y - 1.200, z - .056, .048, .050, .032 + .020 * q.bust), .045);
  t = mix(t, ell(x, y - 1.04, z, .083, .15, .068), .06);
  t = mix(t, ell(x, y - .90, z + .008, .142 * q.hip, .13, .104), .08);
  if (q.belly) t = mix(t, ell(x, y - .965, z - .088, .114, .135, .118), .07);
  if (y < 1.0) { const k = Math.max(0, .96 - y), a = Math.atan2(x, z), R = (.092 + (.136 * q.hip - .092) * Math.min(1, k * 7) + .20 * k ** 1.25) * (1 + .055 * Math.min(1, k * 2) * Math.cos(a * 9 + y * 2.2)); t = mix(t, Math.max((Math.hypot(x, z / .80) - R) * .82, y - .97, .015 - y), .085); }
  // a wide, low neckline
  const yoke = (q.high ? y - 1.352 - .4 * x * x : y - 1.292 - 1.5 * x * x) * .8; let s = d; if (yoke > 0) s = Math.min(s, t - .0001); skin = Math.max(t - d, Math.min(yoke, .02));
  d = mix(d, t, .045);
  for (const [hand, side] of [[q.L, 1], [q.R, -1]]) {
    const far = Math.abs(hand[0]) > .3, e = [side * (far ? .250 : .212), far ? 1.12 : 1.075, far ? .02 : hand[2] > .1 ? .015 : -.03];
    let a = cap(x, y, z, [side * .143, 1.316, -.012], e, .0285, .0215);
    a = mix(a, cap(x, y, z, e, hand, .0215, .0128), .02);
    const g = [hand[0] - e[0], hand[1] - e[1], hand[2] - e[2]], l = Math.hypot(...g), at = (k, u, v) => [hand[0] + g[0] / l * k, hand[1] + g[1] / l * k + (u || 0), hand[2] + g[2] / l * k + (v || 0)];
    a = mix(a, cap(x, y, z, at(.008), at(.034), .0145, .0135), .012);
    a = mix(a, cap(x, y, z, at(.034), at(.078, -.004), .0110, .0050), .010);
    a = mix(a, cap(x, y, z, at(.012, .008, .006), at(.044, .016, .012), .0070, .0045), .006);
    skin = Math.max(skin, d - a); d = mix(d, a, .022);
  }
  if (q.baby) { const c = cap(x, y, z, [-.05, 1.105, .165], [.075, 1.135, .165], .050, .042), h = Math.hypot(x - .125, y - 1.185, z - .160) - .046; if (c < d) { skin = -.02; wrap = 1; } if (h < d && h < c) { skin = .02; wrap = 0; } d = Math.min(d, c, h); }
  return d;
}
const STAGES = ['First periods', 'Every month', 'Trying for a baby', 'Pregnancy', 'New motherhood', 'Menopause'];
const BASE = { open: 0, scat: 0, draw: 0, glow: .5, dawn: 0, pitch: .13, dist: 9.6, off: .20, ty: .75, pads: 1, scale: 1, pearl: 0, orb: 0, orby: .97, fig: 0, byaw: .55, fs: 1.80, solid: 1, kid: 0, garden: 0, voi: 0, wave: 0, scrim: .75, sun: -.08, sy: .5 };
const BEATS = [
  {},
  { open: 1, glow: .62, pitch: .27, dist: 10.5, off: .265, ty: 1.52, wave: 1, scale: .90, scrim: .95, fig: 1 },
  { open: 1, scat: 1, draw: 1, glow: .35, pitch: .08, dist: 10.5, off: .245, ty: 1.35, pads: 0, voi: 1, scrim: .9, fig: 1, byaw: .34, fs: 1.5, solid: 0 },
  { open: 1, glow: .6, pitch: .17, dist: 11.6, off: .355, ty: 1.50, scrim: .95, fig: 1, byaw: .62 },
  { open: 0, glow: .95, pitch: .16, dist: 8.2, off: .30, ty: .75, scrim: .9, byaw: 1.6 },
  { open: .92, glow: .25, dawn: 1, pitch: .115, dist: 11.2, off: .185, ty: 1.48, garden: 1, scrim: .97, sun: .048, fig: 1, byaw: 3.75 },
];
// the account screens carry on in the same sunrise: the flower is the lock, and she turns round to greet you
const DAWN = { open: 1, glow: .25, dawn: 1, pitch: .115, dist: 11.2, off: .185, ty: 1.48, garden: 1, scrim: .97, sun: .048 };
const LOCK = { ...DAWN, open: .05, pitch: .17, dist: 11.2, off: .66, ty: .75, sy: .80, scale: .95 }, OPEN = { ...DAWN, pitch: .16, dist: 8.8, off: .24, ty: .80 }, MEET = { ...DAWN, fig: 1, byaw: .42 };
const S = { create: 6, sent: 7, confirmed: 8, signin: 9, code: 10, forgot: 11, resetSent: 12, newpw: 13, pwdone: 14, inside: 15, expired: 16 };
// getting to know her: night falls, each answer grows a flower on the lake, and her own morning comes at the end
const NIGHT = { open: .95, glow: .6, garden: 1, scrim: .98, fig: 1, byaw: .42, fs: 1.8, sun: -.08 };
const FACE = { ...NIGHT, pitch: .05, dist: 6.0, off: .575, ty: 2.86, sy: .825 }, HALF = { ...NIGHT, pitch: .09, dist: 8.8, off: .50, ty: 2.55, sy: .70 }, BLOOM = { ...NIGHT, fig: 0, open: 1, pitch: .27, dist: 10.6, off: .64, ty: .75, wave: 1, sy: .79 };
const O = { name: 17, say: 18, stage: 19, last: 20, length: 21, due: 22, born: 23, since: 24, ended: 25, living: 26, sure: 27, goals: 28, how: 29, allow: 30, home: 31 };
const SCENES = [{ ...FACE, dist: 7.3, ty: 2.62 }, FACE, HALF, BLOOM, { ...BLOOM, pitch: .22, dist: 10.2, off: .50, ty: .80, sy: .66 }, BLOOM, BLOOM, HALF, { ...HALF, dist: 10.6, off: .28, ty: 1.55, sy: .5, glow: .5 }, { ...HALF, byaw: .20 }, FACE, { ...HALF, byaw: -.38 }, { ...HALF, byaw: .85 }, { ...NIGHT, fig: 0, key: 1, pitch: .17, dist: 10.0, off: .54, ty: .75, sy: .72 }, { ...DAWN, fig: 1, byaw: .40, pitch: .10, dist: 9.8, off: .48, ty: 2.72, sy: .70 }];
BEATS.push({ ...LOCK, key: 1 }, OPEN, MEET, { ...MEET, byaw: .40, pitch: .05, dist: 6.0, off: .575, ty: 2.86, sy: .825 }, { ...LOCK, key: 1 }, { ...LOCK, open: .30 }, OPEN, { ...LOCK, key: 1 }, MEET, { ...MEET, byaw: .30 }, { ...OPEN, open: .08 }, ...SCENES);
const LIFE = [
  { open: .55, scale: .84, glow: .62 },
  { open: .95, scale: 1, glow: .6 },
  { open: 1, scale: 1.04, glow: .85 },
  { open: .86, scale: 1.08, glow: .55, orb: 1 },
  { open: .92, scale: 1, glow: .55, kid: 1, orb: .42, orby: 1.13 },
  { open: 1, scale: 1.12, glow: .72, pearl: 1 },
];
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };

// life stages: what she taps, which of her six shapes it is, how silver her hair is, and the one question that follows
const WHERE = [
  { k: 'tracking', name: 'Tracking my cycle', life: 1, ask: ['last', 'length'] }, { k: 'trying', name: 'Trying for a baby', life: 2, ask: ['last', 'length'] }, { k: 'pregnant', name: 'Pregnant', life: 3, ask: ['due'] },
  { k: 'birth', name: 'Just had a baby', life: 4, ask: ['born'] }, { k: 'mother', name: 'Motherhood', life: 4, ask: ['last'] }, { k: 'ended', name: 'My pregnancy ended', life: 1, ask: ['ended'] },
  { k: 'notyet', name: 'My periods haven’t started', life: 1, ask: [] },
  { k: 'peri', name: 'Perimenopause', life: 5, silver: .30, ask: ['since'] }, { k: 'meno', name: 'Menopause', life: 5, silver: 1, ask: ['since'] }, { k: 'none', name: 'None of these', life: 1, ask: [] },
];
// name, where the light settles on her body, what her home shows first, how she might say it
// her age, from the year alone until the day and month are in
const yearsOf = (s) => { if (s.yy.length !== 4 || +s.yy < 1900) return null; const T = today(), m = +s.mm || 1, d = +s.dd || 1, a = T.getFullYear() - s.yy - (T.getMonth() + 1 < m || (T.getMonth() + 1 === m && T.getDate() < d) ? 1 : 0); return a < 0 ? null : a; };
const unit = (x) => Math.max(0, Math.min(1, x));
// only the stages that make sense at her age. Whatever she has already chosen always stays
const stagesFor = (a, now) => WHERE.filter((w) => w.k === now || (a == null ? w.k !== 'notyet' : a < 16 ? ['tracking', 'notyet', 'none'].includes(w.k) : a < 18 ? !['peri', 'meno'].includes(w.k) : a < 30 ? !['peri', 'meno', 'notyet'].includes(w.k) : a < 56 ? w.k !== 'notyet' : ['meno', 'peri', 'tracking', 'mother', 'none'].includes(w.k)));
// where today probably falls. Ovulation is counted back from the next period, the way FEMME's own method does, and is only ever a guess here
const PHASES = [['Period', '#ff8596'], ['Follicular', '#f3c39a'], ['Ovulation', '#ffe680'], ['Luteal', '#c3b0ff']];
const phaseAt = (n, len) => n < 1 || n > len ? -1 : n <= 5 ? 0 : Math.abs(n - (len - 13)) <= 2 ? 2 : n < len - 13 ? 1 : 3;
const LIKELY = ['You might be on your period.', 'You might be in your follicular phase, before ovulation.', 'You might be ovulating around now.', 'You might be in your luteal phase, before your next period.'];
const LIVING = [
  ['PCOS', [.05, .93, .11], 'Your cycle, skin, hair and lab results', /\b(pcos|pcod|polycystic)\b/i], ['Endometriosis', [-.05, .90, .11], 'Pain, where it is and what it stops you doing', /\bendo(metriosis)?\b/i],
  ['Migraine', [.03, 1.62, .10], 'Headaches, how long and what came before', /\bmigraines?\b/i], ['Thyroid condition', [0, 1.44, .05], 'TSH, T3 and T4 over time, with your energy', /\b(hypo|hyper)?thyroid(ism)?\b/i],
  ['PMDD', [.02, 1.24, .12], 'Mood through your cycle, day by day', /\bpmdd\b/i], ['Adenomyosis', [0, .99, .11], 'Bleeding, cramps and tiredness', /\badeno(myosis)?\b/i],
];
const GOALS = ['Understand my cycle', 'Track my symptoms', 'Keep my records together', 'Get ready for appointments', 'Keep up with medicines', 'Plan a pregnancy', 'Look after my sleep', 'Stay active'];
const SHORT = ['My cycle', 'My symptoms', 'Records in one place', 'Doctor visits', 'My medicines', 'Planning a pregnancy', 'My sleep', 'Staying active'];
const SINCE = ['This month', '1 to 3 months ago', '3 to 12 months ago', 'Over a year ago', 'I’m not sure'];
const FRESH = { nm: '', dd: '', mm: '', yy: '', where: '', last: '', due: '', born: '', len: 28, lenSet: false, since: '', living: [], other: false, noneLiving: false, sure: {}, goals: [], detail: '', input: '', remind: '', at: 'Evening', allow: {}, heard: '', drop: [], dueBy: 'due', month: null, asked: {}, told: {} };
const DAY = 864e5, MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, from = (t) => { const [y, m, d] = t.split('-').map(Number); return new Date(y, m - 1, d); }, today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }, gap = (a, b) => Math.round((b - a) / DAY), plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n), say = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`, many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// what FEMME hears in her own words. She sees every item and can take it out before anything is kept
function hear(text) {
  const out = [], T = today(), no = (i) => /\b(no|not|don.?t have|do not have|without|never had|isn.?t|haven.?t got)\b[^.,;!?]*$/i.test(text.slice(Math.max(0, i - 34), i));
  const find = (re) => { const m = re.exec(text); return m && !no(m.index) ? m : null; }; let m, w = '';
  if (find(/\b(miscarr\w*|lost (my|the|our) (baby|pregnancy)|pregnancy ended|stillb\w*|abortion|terminat\w*)\b/i)) w = 'ended'; else if (find(/\b(trying (for a baby|to conceive|for a pregnancy|to get pregnant)|ttc)\b/i)) w = 'trying'; else if (find(/\b(pregnant|expecting)\b/i)) w = 'pregnant'; else if (find(/\b(gave birth|just had (a|my) (baby|son|daughter)|postpartum|newborn)\b/i)) w = 'birth'; else if (find(/\bperi ?-?menopaus\w*\b/i)) w = 'peri'; else if (find(/\bmenopaus\w*\b/i)) w = 'meno';
  else if (find(/\b(track\w* my (cycle|periods?))\b/i)) w = 'tracking';
  if (!w && /periods? (hasn.?t|haven.?t|has not|have not) (started|come)( yet)?|not started my periods?/i.test(text)) w = 'notyet';
  if (w) out.push({ id: 'where', label: WHERE.find((x) => x.k === w).name, set: { where: w } });
  if (w === 'pregnant' && (m = /(\d{1,2})\s*(weeks?|wks?)/i.exec(text)) && +m[1] <= 41) out.push({ id: 'due', label: `${m[1]} weeks`, set: { due: iso(plus(T, 280 - m[1] * 7)) } });
  LIVING.forEach(([name, , , re], i) => { if (find(re)) out.push({ id: 'c' + i, label: name, living: i }); });
  if ((m = /period[^.;!?]{0,40}?(today|yesterday|last week|(\d{1,2}|a|one|two|three|four)\s+(day|week)s?\s+ago|(\d{1,2})(st|nd|rd|th)?\s+(of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*)/i.exec(text))) {
    let d; const words = { a: 1, one: 1, two: 2, three: 3, four: 4 }, x = m[1].toLowerCase();
    if (x === 'today') d = T; else if (x === 'yesterday') d = plus(T, -1); else if (x === 'last week') d = plus(T, -7); else if (m[2]) d = plus(T, -(words[m[2].toLowerCase()] || +m[2]) * (/week/i.test(m[3]) ? 7 : 1));
    else { const k = MONTHS.findIndex((n) => n.toLowerCase().startsWith(m[7].toLowerCase())); d = new Date(T.getFullYear(), k, +m[4]); if (d > T) d = new Date(T.getFullYear() - 1, k, +m[4]); if (d.getMonth() !== k) d = null; }
    if (d) out.push({ id: 'last', label: `Period started ${say(d)}`, set: { last: iso(d) } });
  }
  if ((m = /cycles?[^.;!?]{0,24}?(\d{2})\s*days?/i.exec(text)) && +m[1] >= 18 && +m[1] <= 60) out.push({ id: 'len', label: `${m[1]}-day cycle`, set: { len: +m[1], lenSet: true } });
  [[/\b(sleep|insomnia)\b/i, 6], [/\b(medicines?|medications?|tablets?|pills?)\b/i, 4], [/\b(appointments?|gyna?ecologist|doctor)\b/i, 3], [/\b(reports?|records?)\b/i, 2]].forEach(([re, g]) => { if (find(re)) out.push({ id: 'g' + g, label: GOALS[g], goal: g }); });
  return out;
}
// how much picture: 0 is the full design; 1 and 2 are for graphics chips that can't draw it smoothly
const TIERS = [{ q: 1, smooth: true, sky: 1, every: 1 }, { q: .8, smooth: true, sky: 2, every: 2 }, { q: .55, smooth: false, sky: 2, every: 3 }];

class Lotus {
  constructor(canvas) {
    this.c = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('OES_texture_float_linear');
    this.p = { ...BASE }; this.beat = 0; this.stage = 0; this.hold = 0; this.holding = false; this.burstAt = -1; this.flash = 0;
    this.yaw = .4; this.vel = 0; this.pulses = [-1, -1, -1, -1]; this.nextBeat = 0; this.pick = -1; this.group = 0; this.turn = 0; this.day = 0; this.t = 0; this.slow = 0;
    // every device starts with the full picture; `tier` rises only if it can't keep up (W2)
    this.tier = Math.min(2, Number(window.localStorage?.getItem('femme.tier')) || 0); this.q = TIERS[this.tier].q; this.n = 0;
    this.prog = {
      bg: this.program(QUAD_VS, BG_FS), petal: this.program(PETAL_VS, PETAL_FS), pollen: this.program(POLLEN_VS, POLLEN_FS), orb: this.program(ORB_VS, ORB_FS),
      thread: this.program(THREAD_VS, THREAD_FS), fig: this.program(FIG_VS, FIG_FS), skin: this.program(SKIN_VS, SKIN_FS), blur: this.program(QUAD_VS, BLUR_FS), copy: this.program(QUAD_VS, COPY_FS), end: this.program(QUAD_VS, END_FS),
    };
    this.meshes();
    this.size();
  }
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    ['aUV', 'aI', 'aN', 'aS', 'aA', 'aB', 'aE'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = { l: gl.getUniformLocation(p, a.name), t: a.type }; }
    return { p, u };
  }
  use(prog, vals) {
    const gl = this.gl; gl.useProgram(prog.p); let unit = 0;
    for (const k in vals) {
      const u = prog.u[k]; if (!u) continue; const v = vals[k];
      if (u.t === gl.FLOAT) gl.uniform1f(u.l, v);
      else if (u.t === gl.FLOAT_VEC2) gl.uniform2fv(u.l, v);
      else if (u.t === gl.FLOAT_VEC3) gl.uniform3fv(u.l, v);
      else if (u.t === gl.FLOAT_VEC4) gl.uniform4fv(u.l, v);
      else if (u.t === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u.l, false, v);
      else { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(u.l, unit++); }
    }
  }
  vao(parts, index) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    for (const [loc, size, data, div] of parts) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(loc, div || 0);
    }
    if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW); }
    gl.bindVertexArray(null); return v;
  }
  buffer(data) { const gl = this.gl, b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; }
  // scatter points evenly over her surface at one life stage, a few milliseconds per frame while the bud waits
  *shaping(i) {
    const q = HER[i], pts = [], rnd = this.rnd, e = .002;
    let turn = 0; while (pts.length < this.N) {
      if (++turn % 400 === 0) yield;
      const y = .02 + rnd() * 1.68, low = y < .95, wx = low ? .40 : .44, x = (rnd() * 2 - 1) * wx, z = low ? (rnd() * 2 - 1) * .34 : -.13 + rnd() * .44;
      const keep = y > 1.43 ? .8 : y > .8 ? .42 : .34; if (rnd() > keep) continue;
      let d = her(q, x, y, z); if (Math.abs(d) > .02) continue; const mat = 0;
      const g = [her(q, x + e, y, z) - d, her(q, x, y + e, z) - d, her(q, x, y, z + e) - d], l = Math.hypot(...g) || 1, n = g.map((v) => v / l);
      const s = d / Math.max(.4, l / e); pts.push([x - n[0] * s, y - n[1] * s, z - n[2] * s, ...n, mat]);
    }
    const key = (a) => Math.floor(a[1] * 26) * 10 + Math.atan2(a[0], a[2]); pts.forEach((a) => a.push(key(a))); pts.sort((a, b) => a[7] - b[7]);
    this.shapes[i] = { p: this.buffer(pts.flatMap((a) => a.slice(0, 3))), n: this.buffer(pts.flatMap((a) => [a[3], a[4], a[5], a[6]])) };
  }
  // a smooth skin over one life stage: walk a grid of small cells, put one point in each cell her surface crosses
  *skinning(i) {
    const q = HER[i], h = .0105, X = 86, Y = 150, Z = 50, ox = -.45, oy = 0, oz = -.235, w = X + 1, v = w * (Y + 1), D = new Float32Array(v * (Z + 1)).fill(1), S = 4, near = new Set();
    let n = 0;
    for (let z = 0; z <= Z; z += S, yield) for (let y = 0; y <= Y; y += S) for (let x = 0; x <= X; x += S) { const c = her(q, ox + (x + 2) * h, oy + (y + 2) * h, oz + (z + 2) * h, true); if (Math.abs(c) < .062) near.add(x / S + (y / S) * 64 + (z / S) * 4096); else if (c < 0) for (let a = z; a <= Math.min(Z, z + S); a++) for (let b = y; b <= Math.min(Y, y + S); b++) for (let g = x; g <= Math.min(X, x + S); g++) D[g + b * w + a * v] = -1; if (++n % 300 === 0) yield; }
    yield;
    let slice = 0;
    for (const c of near) { if (++slice % 6 === 0) yield; const cx = (c & 63) * S, cy = ((c >> 6) & 63) * S, cz = (c >> 12) * S; for (let z = cz; z <= Math.min(Z, cz + S); z++) for (let y = cy; y <= Math.min(Y, cy + S); y++) for (let x = cx; x <= Math.min(X, cx + S); x++) { const k = x + y * w + z * v; if (Math.abs(D[k]) === 1) { D[k] = her(q, ox + x * h, oy + y * h, oz + z * h, true); if (++n % 300 === 0) yield; } } }
    const id = new Int32Array(D.length).fill(-1), P = [], N = [], M = [], I = [], e = .0025, C = [0, 1, w, w + 1, v, v + 1, v + w, v + w + 1], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (let z = 0; z < Z; z++, yield) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) {
      const k = x + y * w + z * v; let m = 0; for (let c = 0; c < 8; c++) if (D[k + C[c]] < 0) m |= 1 << c; if (m === 0 || m === 255) continue;
      let sx = 0, sy = 0, sz = 0, c = 0; for (const [a, b] of E) { if (((m >> a) & 1) === ((m >> b) & 1)) continue; const da = D[k + C[a]], t = da / (da - D[k + C[b]]); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; c++; }
      const px = ox + (x + sx / c) * h, py = oy + (y + sy / c) * h, pz = oz + (z + sz / c) * h, d = her(q, px, py, pz, true), mat = skin, wr = wrap;
      const gx = her(q, px + e, py, pz, true) - d, gy = her(q, px, py + e, pz, true) - d, gz = her(q, px, py, pz + e, true) - d, l = Math.hypot(gx, gy, gz) || 1;
      id[k] = P.length / 3; P.push(px, py, pz); N.push(gx / l, gy / l, gz / l, mat); M.push(wr, 0, 0, 0); if (++n % 80 === 0) yield;
    }
    for (let z = 1; z < Z; z++) for (let y = 1; y < Y; y++) for (let x = 1; x < X; x++) { const k = x + y * w + z * v, a = D[k] < 0; for (const [s, u, t] of [[1, w, v], [w, v, 1], [v, 1, w]]) if (a !== D[k + s] < 0) { const A = id[k], B = id[k - u], c = id[k - u - t], d = id[k - t]; if (A >= 0 && B >= 0 && c >= 0 && d >= 0) I.push(A, B, c, A, c, d); } }
    this.skins[i] = { v: this.vao([[4, 3, P], [2, 4, N], [3, 4, M]], I), n: I.length };
  }
  *heading() {
    const U = 150, V = 110, P = [], N = [], I = [], M = [], e = .0012, cy = 1.555; let n = 0;
    for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
      // finer steps at the front, where her face is
      const s = i / U * 2 - 1, a = Math.PI * (s * .55 + s * s * s * .45), b = Math.PI * j / V, dx = Math.sin(b) * Math.sin(a), dy = Math.cos(b), dz = Math.sin(b) * Math.cos(a);
      let t = .19; for (let k = 0; k < 26; k++) { const d = head(dx * t, cy + dy * t, dz * t); t -= d * .8; if (Math.abs(d) < 1e-5) break; }
      const x = dx * t, y = cy + dy * t, z = dz * t, d = head(x, y, z), gx = head(x + e, y, z) - d, gy = head(x, y + e, z) - d, gz = head(x, y, z + e) - d, l = Math.hypot(gx, gy, gz) || 1;
      P.push(x, y, z); N.push(gx / l, gy / l, gz / l, 0); M.push(0, 0, 0, 0); if (i < U && j < V) { const k = i * (V + 1) + j; I.push(k, k + 1, k + V + 1, k + 1, k + V + 2, k + V + 1); } if (++n % 100 === 0) yield;
    }
    this.face = { v: this.vao([[4, 3, P], [2, 4, N], [3, 4, M]], I), n: I.length };
  }
  // long loose hair: soft locks from a centre parting, over the head, behind the shoulders, a few in front
  locks() {
    const P = [], N = [], T = [], S = [], I = [], K = 640, G = 40, r = this.rnd, D = Math.PI / 180, sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
    for (let i = 0; i < K; i++) {
      const side = i % 2 ? 1 : -1, u = Math.pow((i + r()) / K, .85), lay = r(), fore = side < 0 && u < .20 && r() < .72, a0 = (69 - 141 * u) * D, a1 = -(100 + 25 * u) * D, be = (90 - 72 * u) * D, R = 1.045 + .085 * lay, C = [];
      for (let k = 0; k < 5; k++) { const t = k / 4, b = (2 + r() * 1) * D + (be - 2 * D) * Math.pow(t, .9), a = a0 + (a1 - a0) * (t * t * .75 + t * .25) * (1 - .25 * (1 - u)); C.push([Math.sin(b) * side * .0815 * R, 1.602 + Math.cos(b) * Math.cos(a) * .094 * R, -.010 + Math.cos(b) * Math.sin(a) * .099 * R, 0]); }
      const E = C[4], ex = Math.abs(E[0]), ph = u * 7 + side, fan = r(), r2 = r(), bx = .006 + .108 * fan;
      if (fore) { C.push([side * (.088 + .012 * lay), 1.500, .020 + .022 * lay, 0], [side * (.080 + .034 * lay), 1.390, .040 + .016 * lay, 0]); for (const q of [.12, .25, .38, .50]) C.push([side * (.076 + .046 * lay + .017 * Math.sin(q * 19 + side + u * 3) - .02 * q), 1.33, .108 + .022 * lay + (q < .2 ? -.018 : 0), q * (.75 + .3 * lay)]); }
      else { C.push([side * ex * .98, 1.500, Math.min(E[2], -.030) - .02 * lay, 0], [side * (ex * .45 + bx * .62), 1.370, -.082 - .025 * lay, 0]); for (const q of [.16, .36, .58, .80, 1]) C.push([side * bx * (1.02 + .22 * q) + .022 * Math.sin(q * 11 + fan * 2.5) * (.3 + q), 1.33, -.100 - .03 * lay - .035 * q - .07 * q * q + .008 * Math.sin(q * 9 + ph * 2), q * (.62 + .46 * r2)]); }
      const n = C.length - 1, at = (t) => { const x = Math.min(n - .0001, t * n), k = Math.floor(x), f = x - k, g = (j) => C[Math.max(0, Math.min(n, j))], a = g(k - 1), b = g(k), c = g(k + 1), d = g(k + 2); return b.map((_, m) => .5 * (2 * b[m] + (c[m] - a[m]) * f + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * f * f + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * f * f * f)); };
      const seed = r(), W = fore ? .0085 + .004 * r() : .0115 + .006 * r();
      for (let j = 0; j <= G; j++) {
        const t = j / G, p = at(t), q = at(Math.min(1, t + .01)), o = at(Math.max(0, t - .01)), g = [q[0] - o[0], q[1] - o[1] - (q[3] - o[3]) * .7, q[2] - o[2]], gl = Math.hypot(...g) || 1, tg = g.map((x) => x / gl);
        const f = sm(.30, .55, t); let nn = [p[0] * (1 - .55 * f), (p[1] - 1.59) * (1 - f) + .12 * f * .1, (p[2] + .010) * (1 - f) + f * (fore ? .10 : -.10)]; const nl = Math.hypot(...nn) || 1; nn = nn.map((x) => x / nl);
        let c = [tg[1] * nn[2] - tg[2] * nn[1], tg[2] * nn[0] - tg[0] * nn[2], tg[0] * nn[1] - tg[1] * nn[0]]; const cl = Math.hypot(...c) || 1; c = c.map((x) => x / cl);
        const wd = W * (.45 + .55 * sm(0, .25, t)) * (1 - Math.pow(t, 6) * .97);
        for (const s of [-1, 1]) { P.push(p[0] + c[0] * wd * s, p[1] + c[1] * wd * s, p[2] + c[2] * wd * s); N.push(...nn, 0); T.push(...tg); S.push(p[3], s, seed, t); }
        if (j < G) { const k = (i * (G + 1) + j) * 2; I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
    }
    this.hair = { v: this.vao([[4, 3, P], [2, 4, N], [5, 3, T], [3, 4, S]], I), n: I.length };
  }
  // a small lotus tucked behind her ear
  bloomlet() {
    const P = [], N = [], S = [], I = [], c = [-.0835, 1.603, .014], n = [-.90, .22, .38], nl = Math.hypot(...n), z = n.map((v) => v / nl), xl = Math.hypot(z[2], z[0]), x = [z[2] / xl, 0, -z[0] / xl], y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const put = (a, b, d, u, k) => { P.push(...[0, 1, 2].map((m) => c[m] + x[m] * a + y[m] * b + z[m] * d)); const l = Math.hypot(a, b, .02); N.push(...[0, 1, 2].map((m) => (x[m] * a * .7 + y[m] * b * .7 + z[m] * .02) / l), 0); S.push(u, k, 0, 0); };
    for (const [count, len, lift, off] of [[8, .036, .25, 0], [7, .029, .65, .4], [5, .019, 1.2, .1]]) for (let i = 0; i < count; i++) {
      const a = (i + off) / count * 6.2832, b0 = P.length / 3, ca = Math.cos(a), sa = Math.sin(a);
      for (let j = 0; j <= 6; j++) { const t = j / 6, w = len * .34 * Math.sin(Math.PI * Math.pow(t, .75)) , o = len * t * Math.cos(lift * .8), h = .004 + len * t * Math.sin(lift * .8) * (.7 + .3 * t); for (const s of [-1, 0, 1]) put(ca * o - sa * w * s, sa * o + ca * w * s, h + Math.abs(s) * w * .35, t, 0); if (j < 6) for (const s of [0, 1]) { const k = b0 + j * 3 + s; I.push(k, k + 1, k + 3, k + 1, k + 4, k + 3); } }
    }
    const b = P.length / 3; put(0, 0, .014, 0, 1); for (let i = 0; i <= 8; i++) { put(Math.cos(i * .7854) * .006, Math.sin(i * .7854) * .006, .010, 0, 1); if (i) I.push(b, b + i, b + i + 1); }
    this.budlet = { v: this.vao([[4, 3, P], [2, 4, N], [3, 4, S]], I), n: I.length };
  }
  // the points that drift from stage i to stage i + 1
  // the figure as built on the computer (scripts/bake-figure.mjs); if it can't be read, the phone builds it as before
  async load(url) {
    this.loading = true;
    try {
      const data = await (await fetch(url)).arrayBuffer(), size = new DataView(data).getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))), base = 4 + size + ((4 - (size % 4)) % 4);
      const floats = ([at, length]) => new Float32Array(data, base + at, length);
      const mesh = (m) => ({ v: this.vao(m.parts.map(([loc, width, at, length]) => [loc, width, floats([at, length])]), new Uint16Array(data, base + m.index[0], m.index[1])), n: m.n });
      if (head.N !== this.N) throw new Error('figure.bin is out of date');
      this.face = mesh(head.face); this.skins = head.skins.map(mesh); this.shapes = head.shapes.map((s) => ({ p: this.buffer(floats(s.p)), n: this.buffer(floats(s.n)) }));
      this.bodies = []; this.made = true;
    } catch (error) { console.error(error); }
    this.loading = false;
  }
  finish(key, job) { const j = (this.jobs ||= {})[key] ||= job(); while (!j.next().done); }
  shape(i) { if (!this.shapes[i]) this.finish('p' + i, () => this.shaping(i)); }
  skin(i) { if (!this.skins[i]) this.finish('s' + i, () => this.skinning(i)); return this.skins[i]; }
  prepare(ms) {
    const end = performance.now() + ms, todo = [['f', () => this.face, () => this.heading()]]; for (const i of [1, 2, 0, 3, 4, 5]) todo.push(['p' + i, () => this.shapes[i], () => this.shaping(i)], ['s' + i, () => this.skins[i], () => this.skinning(i)]);
    for (const [key, done, job] of todo) while (!done()) { ((this.jobs ||= {})[key] ||= job()).next(); if (performance.now() > end) return; }
    this.made = true;
  }
  body(i) {
    if (this.bodies[i]) return this.bodies[i]; for (const k of [i, i + 1]) this.shape(k);
    const gl = this.gl, v = gl.createVertexArray(), a = this.shapes[i], b = this.shapes[i + 1]; gl.bindVertexArray(v);
    for (const [loc, size, buf] of [[4, 3, a.p], [2, 4, a.n], [5, 3, b.p], [1, 4, b.n], [3, 4, this.seedBuf]]) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); }
    gl.bindVertexArray(null); return (this.bodies[i] = v);
  }
  drawHer(cam) {
    const gl = this.gl, p = this.p, st = this.life, i = Math.min(4, Math.floor(st)), f = st - i, k = f * f * (3 - 2 * f), a = HER[i], b = HER[i + 1], L = (n) => a[n] + (b[n] - a[n]) * k;
    this.size3 = p.fs * L('size') * (this.tall ?? 1); this.base = [0, .16, 0]; this.byaw = p.byaw + this.turn + Math.sin(this.t * .35) * .06;
    const u = { uVP: cam.VP, uRo: cam.ro, uBase: this.base, uMix: f, uSize: this.size3, uForm: p.fig, uTime: this.t, uPx: this.k, uYaw: this.byaw, uDawn: p.dawn, uSolid: p.solid, uGlow: p.glow, uSilver: this.silver ?? Math.max(0, st - 4), uLen: L('len'), uYoung: this.young || 0, uOld: this.old || 0 };
    if (p.fig < .015) return;
    const ghost = 1 - p.solid;
    if (ghost > .02) {
      if (!this.face) this.finish('f', () => this.heading());
      gl.blendFunc(gl.ONE, gl.ONE); const put = (m, kind, deep) => { gl.depthMask(deep); this.use(this.prog.skin, { ...u, uKind: kind, uShow: 1, uLen: u.uLen * .86, uSwap: 0, uSide: 0, uGhost: ghost * p.fig }); gl.bindVertexArray(m.v); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); };
      put(this.face, 1, true); put(this.budlet, 3, true); put(this.hair, 2, true); put(this.skin(Math.round(st)), 0, false);
    }
    if (p.solid > .02) {
      if (!this.face) this.finish('f', () => this.heading());
      gl.disable(gl.BLEND); gl.depthMask(true); const put = (m, kind, side) => { this.use(this.prog.skin, { ...u, uKind: kind, uGhost: 0, uShow: p.solid, uLen: u.uLen * .86, uSwap: f > .004 && f < .996 ? k : 0, uSide: side || 0 }); gl.bindVertexArray(m.v); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); };
      if (f < .996) put(this.skin(i), 0, -1); if (f > .004) put(this.skin(i + 1), 0, 1);
      put(this.face, 1); put(this.hair, 2); put(this.budlet, 3); gl.enable(gl.BLEND);
    }
    gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    this.use(this.prog.fig, u); gl.bindVertexArray(this.body(i)); gl.drawArrays(gl.POINTS, 0, this.N);
  }
  grid(U, V) {
    const p = [], x = [];
    for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) p.push(i / U, j / V * 2 - 1);
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { const a = i * (V + 1) + j, b = a + V + 1; x.push(a, b, a + 1, a + 1, b, b + 1); }
    return { p, x };
  }
  meshes() {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const G = 2.39996, petal = this.grid(24, 10), hair = this.grid(14, 2), I = [], N = [];
    this.nodes = [];
    const ang = Array.from({ length: 28 }, (_, i) => (i * G) % (Math.PI * 2));
    const order = [...ang.keys()].sort((a, b) => ang[a] - ang[b]);
    for (let i = 0; i < 28; i++) {
      const y = 1 - (i + .5) / 14, r = Math.sqrt(1 - y * y), a = i * G + .6;
      const n = [Math.cos(a) * r * 1.34, y * 1.62, Math.sin(a) * r * 1.34];
      this.nodes.push(n); I.push(i, Math.pow(i / 27, .8), rnd(), ang[i]); N.push(...n, order.indexOf(i));
    }
    this.petals = this.vao([[0, 2, petal.p], [1, 4, I, 1], [2, 4, N, 1]], petal.x); this.petalN = petal.x.length;
    const S = [], Z = []; for (let i = 0; i < 46; i++) { S.push(i, Math.sqrt(i / 45), rnd(), i * G); Z.push(0, 0, 0, 0); }
    this.hairs = this.vao([[0, 2, hair.p], [1, 4, S, 1], [2, 4, Z, 1]], hair.x); this.hairN = hair.x.length;
    const P = []; for (let i = 0; i < 620; i++) P.push(rnd(), rnd(), rnd(), rnd());
    this.pollen = this.vao([[3, 4, P]]);
    const line = this.grid(26, 2), web = [[], [], []], ties = [[], [], []], seen = new Set(); this.lineN = line.x.length;
    ITEMS.forEach((it, i) => {
      for (const j of it[3]) { const k = Math.min(i, j) + '-' + Math.max(i, j); if (seen.has(k)) continue; seen.add(k); web[0].push(...this.nodes[i]); web[1].push(...this.nodes[j]); web[2].push(i, j, rnd()); }
      ties[0].push(...this.nodes[i]); ties[1].push(...SPOT[it[2]]); ties[2].push(i, it[1], rnd());
    });
    const strands = (w) => ({ c: w[2].length / 3, v: this.vao([[0, 2, line.p], [4, 3, w[0], 1], [5, 3, w[1], 1], [6, 3, w[2], 1]], line.x) });
    this.web = strands(web); this.ties = strands(ties);
    this.N = 14000; const Q = []; for (let i = 0; i < this.N * 4; i++) Q.push(rnd());
    this.seedBuf = this.buffer(Q); this.bodies = []; this.shapes = []; this.skins = []; this.rnd = rnd; this.locks(); this.bloomlet();
    this.quad = this.vao([[0, 2, [0, -1, 1, -1, 0, 1, 1, 1]]]);
  }
  target(w, h, depth, ms) {
    const gl = this.gl, f = gl.createFramebuffer(), fmt = this.hdr ? gl.RGBA16F : gl.RGBA8; gl.bindFramebuffer(gl.FRAMEBUFFER, f); let tex = null; const junk = [];
    if (ms) { const r = gl.createRenderbuffer(); junk.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, ms, fmt, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r); }
    else {
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    }
    if (depth) { const d = gl.createRenderbuffer(); junk.push(d); gl.bindRenderbuffer(gl.RENDERBUFFER, d); if (ms) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, ms, gl.DEPTH_COMPONENT24, w, h); else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); }
    return { f, tex, w, h, junk };
  }
  size() {
    const gl = this.gl, k = Math.min(window.devicePixelRatio || 1, 2) * this.q, w = Math.round(390 * k), h = Math.round(844 * k);
    if (this.w === w) return;
    if (this.rt) for (const r of Object.values(this.rt)) { gl.deleteFramebuffer(r.f); if (r.tex) gl.deleteTexture(r.tex); r.junk.forEach((j) => gl.deleteRenderbuffer(j)); }
    this.w = w; this.h = h; this.k = k; this.c.width = w; this.c.height = h;
    const s = (n) => [Math.ceil(w / n), Math.ceil(h / n)];
    const tier = TIERS[this.tier]; this.n = 0; this.rt = { ms: tier.smooth ? this.target(w, h, true, 4) : this.target(w, h, true), scene: this.target(w, h), refl: this.target(...s(2), true), a: this.target(...s(4)), b: this.target(...s(4)), c: this.target(...s(12)), d: this.target(...s(12)), ...(tier.sky > 1 ? { sky: this.target(...s(tier.sky)) } : {}) };
  }
  // one step lighter, remembered for the next time the app opens
  lighten() {
    if (this.tier >= 2) return;
    this.tier++; this.q = TIERS[this.tier].q; this.w = 0; this.size();
    window.localStorage?.setItem('femme.tier', String(this.tier));
  }
  pulse(strength) { this.pulses.unshift(0); this.pulses.length = 4; if (strength) this.flash = Math.max(this.flash, strength); }
  open() { this.burstAt = this.t; this.flash = 1.1; this.pulse(); this.vel = 1.5; }
  aim() {
    const g = { ...BASE, ...BEATS[this.beat] };
    if (this.beat >= O.name && g.fig && this.mine === 3) { g.orb = 1; g.orby = .97; }
    if (this.beat >= O.name && g.fig && this.mine === 4) { g.orb = .42; g.orby = 1.13; }
    if (this.beat >= O.name && this.moon) g.pearl = 1;
    if (this.beat >= O.name && g.fig) g.ty -= 1.55 * g.fs * (1 - HER[this.mine ?? 1].size * (this.hgt ?? 1)) * (g.dist < 8 ? .92 : .6);
    if (g.key) g.open = .05 + .95 * Math.pow(this.fill || 0, 1.7);
    if (this.beat === 0) { const h = this.hold; g.open = h * .22; g.glow = .34 + h * 1.25; g.dist = 8.2 - h * 1.5; }
    // as she gathers, come close to her face for a moment, then draw back
    const since = this.burstAt < 0 ? 99 : this.t - this.burstAt; if (this.beat === 1 && since > 1.5 && since < 5.6 && !this.calm) { g.dist = 4.1; g.ty = 1.52 * g.fs + .16; g.pitch = .07; g.off = .22; }
    if (this.beat === 3) { const i = Math.min(4, Math.floor(this.stage)), f = this.stage - i, s = f * f * (3 - 2 * f), a = { ...BASE, ...BEATS[3], ...LIFE[i] }, b = { ...BASE, ...BEATS[3], ...LIFE[i + 1] }; for (const k in g) g[k] = a[k] + (b[k] - a[k]) * s; }
    // the theme decides the light: by day the sun is up behind her, by night only the flowers glow
    if (theme() === 'dark') { g.dawn = 0; g.sun = -.08; g.glow = Math.max(g.glow, .5); } else { g.dawn = 1; g.sun = .048; g.voi = 0; }
    return g;
  }
  step(dt, calm) {
    this.calm = calm; const p0 = this.p;
    this.t += dt; const g = this.aim();
    if (this.sunlit !== g.dawn) { this.sunlit = g.dawn; this.p.dawn = g.dawn; this.p.sun = g.sun; } // a new theme is there at once, so the words stay readable
    this.hold = Math.max(0, Math.min(1, this.hold + (this.holding ? dt / 1.7 : -dt / .7)));
    const rate = { open: this.beat === 1 ? 1.5 : 2.3, scat: 1.5, draw: 1.1, dawn: 1.15, sun: .8, garden: .9, pitch: 1.5, dist: 1.6, off: 1.8, ty: 1.8, voi: 2.2, wave: 1, kid: 2, glow: 3, fig: this.beat === 1 ? .95 : this.beat === 4 ? 1.9 : 1.3, byaw: 1.1 };
    for (const k in this.p) this.p[k] += (g[k] - this.p[k]) * (calm ? 1 : 1 - Math.exp(-dt * (rate[k] || 2.2)));
    if (this.beat >= O.name) {
      // she melts into light and comes back as the stage just chosen
      const want = this.mine ?? 1; if ((this.life ?? 1) !== want) { if (calm || p0.fig < .10) this.life = want; else p0.fig = Math.max(0, p0.fig - dt * 2.4 - (g.fig - p0.fig) * (1 - Math.exp(-dt * 1.3))); }
      this.silver = (this.silver ?? 0) + ((this.gray || 0) - (this.silver ?? 0)) * (calm ? 1 : 1 - Math.exp(-dt * 3));
      for (const [k, to] of [['young', this.yng || 0], ['old', this.aged || 0], ['tall', this.hgt ?? 1]]) { const a = this[k] ?? (k === 'tall' ? 1 : 0); this[k] = a + (to - a) * (calm ? 1 : 1 - Math.exp(-dt * 2.6)); }
      this.grow = (this.grow || 0) + ((this.grown || 0) - (this.grow || 0)) * (calm ? 1 : 1 - Math.exp(-dt * 1.1));
      this.aura = LIVING.map((_, i) => { const a = (this.aura && this.aura[i]) || 0; return a + ((this.lit && this.lit.includes(i) && (this.beat === O.living || this.beat === O.sure) ? 1 : 0) - a) * (calm ? 1 : 1 - Math.exp(-dt * 3)); });
    } else { this.silver = null; this.aura = null; this.young = this.old = 0; this.tall = 1; }
    if (this.beat < O.name) this.life = this.beat === 3 ? (this.life ?? 1) + (this.stage - (this.life ?? 1)) * (calm ? 1 : 1 - Math.exp(-dt * 5)) : (this.life ?? 1) + (1 - (this.life ?? 1)) * (calm ? 1 : 1 - Math.exp(-dt * 2));
    this.turn *= Math.exp(-dt * .25); this.vel *= Math.exp(-dt * 1.6); this.yaw += (this.vel + (calm ? 0 : .10)) * dt;
    this.flash *= Math.exp(-dt * 2.6);
    this.pulses = this.pulses.map((a) => a < 0 || a > 7 ? -1 : a + dt);
    if (!calm && this.t > this.nextBeat && this.beat < 5 && this.beat !== 2) { this.pulse(); const h = this.beat === 0 ? this.hold : 0; this.beatGlow = .22 + h * .5; this.nextBeat = this.t + 2.3 - h * 1.7; if (this.onBeat) this.onBeat(h); }
    this.beatGlow = (this.beatGlow || 0) * Math.exp(-dt * 3.2);
    this.day = this.fixDay != null && this.beat >= O.name ? this.fixDay : calm ? 13 : (this.day + dt * 3.4) % 28;
  }
  camera() {
    const p = this.p, asp = this.w / this.h, f = 3.05, cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    const ro = [0, p.ty + p.dist * sp, p.dist * cp], F = [0, -sp, -cp], U = [0, cp, -sp], R = [1, 0, 0], n = .1, z = 80;
    const V = [R[0], U[0], -F[0], 0, R[1], U[1], -F[1], 0, R[2], U[2], -F[2], 0, 0, -(U[1] * ro[1] + U[2] * ro[2]), F[1] * ro[1] + F[2] * ro[2], 1];
    const P = [f / asp, 0, 0, 0, 0, f, 0, 0, 0, -p.off, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0];
    return { VP: mul(P, V), ro, R, U, F, lens: [asp / f, 1 / f], f, asp };
  }
  flowers() {
    const p = this.p, list = [{ pos: [0, 0, 0], s: p.scale, open: p.open + .10 * p.fig * (1 - p.scat), glow: p.glow + (this.beatGlow || 0), yaw: this.yaw, scat: p.scat, pearl: p.pearl, wave: p.wave, haze: 0 }];
    if (p.kid > .02) list.push({ pos: [1.02, 0, .85], s: .40 * p.kid, open: .22, glow: .75, yaw: -this.yaw, scat: 0, pearl: 0, wave: 0, haze: 0 });
    let nth = 0; if (p.garden > .02) for (const [x, z, s, o, h] of [[-1.75, -3.2, .62, .75, .10], [2.0, -4.6, .72, .4, .16], [-2.9, -8.5, .8, .9, .30], [1.1, -10.5, .75, .15, .36], [3.9, -12.5, .95, .85, .42], [-.9, -15.5, .9, .6, .50]]) {
      const g = this.beat >= O.name ? Math.max(0, Math.min(1, (this.grow || 0) - nth++)) : Math.max(0, Math.min(1, p.garden * 1.9 + z * .05)); if (g > .02) list.push({ pos: [x, -(1 - g) * .4, z], s: s * g, open: o * g, glow: .12 + .55 * (1 - p.dawn), yaw: x + this.yaw * .3, scat: 0, pearl: x > 3 ? .6 : 0, wave: 0, haze: h * p.dawn });
    }
    return list;
  }
  drawFlowers(cam, mirror) {
    const gl = this.gl, p = this.p;
    for (const f of this.flowers()) {
      const u = { uVP: cam.VP, uRo: cam.ro, uPos: f.pos, uMid: [0, 1.35, 0], uScale: f.s, uYaw: f.yaw, uOpen: f.open, uScat: f.scat, uMirror: mirror, uTime: this.t, uStamen: 0, uDay: this.day, uWave: f.wave, uGlow: f.glow, uDawn: p.dawn, uPearl: f.pearl, uSun: this.sun, uHaze: f.haze };
      this.use(this.prog.petal, u); gl.bindVertexArray(this.petals); gl.drawElementsInstanced(gl.TRIANGLES, this.petalN, gl.UNSIGNED_SHORT, 0, 28);
      if (mirror > 0 && f.open > .2 && f.scat < .98) { this.use(this.prog.petal, { uStamen: 1 }); gl.bindVertexArray(this.hairs); gl.drawElementsInstanced(gl.TRIANGLES, this.hairN, gl.UNSIGNED_SHORT, 0, 46); }
    }
  }
  orb(cam, c, size, col, hard) { const gl = this.gl; this.use(this.prog.orb, { uVP: cam.VP, uC: c, uSz: [size * cam.f / cam.asp, size * cam.f], uCol: col, uHard: hard || 0 }); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  pass(to, prog, vals) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : this.w, to ? to.h : this.h); this.use(prog, vals); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  draw() {
    const gl = this.gl, p = this.p, r = this.rt, cam = this.cam = this.camera(), burst = this.burstAt < 0 ? -1 : this.t - this.burstAt;
    const sx = -.052, sl = Math.hypot(1, p.sun, sx); this.sun = [sx / sl, p.sun / sl, -1 / sl];
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.refl.f); gl.viewport(0, 0, r.refl.w, r.refl.h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (p.voi < .95) this.drawFlowers(cam, -1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.ms.f); gl.viewport(0, 0, this.w, this.h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    const glow = p.glow + (this.beatGlow || 0);
    const fresh = this.n++ % TIERS[this.tier].every === 0;
    if (fresh) this.pass(r.sky || r.ms, this.prog.bg, { uRo: cam.ro, uR: cam.R, uU: cam.U, uF: cam.F, uLens: cam.lens, uOff: p.off, uGlow: glow * (1 - p.dawn * .6), uPads: p.pads, uRefl: r.refl.tex, uPulse: this.pulses, uDawn: p.dawn, uVoid: p.voi, uTime: this.t, uSun: this.sun });
    if (r.sky) this.pass(r.ms, this.prog.copy, { uT: r.sky.tex });
    gl.enable(gl.DEPTH_TEST); this.drawFlowers(cam, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    this.drawHer(cam);
    if (p.draw > .01) for (const [w, body] of [[this.web, 0], [this.ties, 1]]) { this.use(this.prog.thread, { uVP: cam.VP, uMid: [0, 1.35, 0], uBase: this.base, uYaw: this.yaw, uBYaw: this.byaw, uSize: this.size3, uBody: body, uDraw: p.draw * p.scat, uAsp: cam.asp, uPick: this.pick, uGroup: this.group, uTime: this.t }); gl.bindVertexArray(w.v); gl.drawElementsInstanced(gl.TRIANGLES, this.lineN, gl.UNSIGNED_SHORT, 0, w.c); }
    this.use(this.prog.pollen, { uVP: cam.VP, uC: [0, 0, 0], uTime: this.t, uHold: this.beat === 0 ? this.hold : 0, uBurst: burst, uPx: this.k, uAmt: 1 - p.dawn * .35 }); gl.bindVertexArray(this.pollen); gl.drawArrays(gl.POINTS, 0, 620);
    gl.disable(gl.DEPTH_TEST);
    const cy = .5 * p.scale, live = 1 - p.scat;
    this.orb(cam, [0, cy, 0], 1.5 + this.hold * .8, [1, .36, .16, glow * .13 * live * (1 - p.dawn * .7)]);
    if (p.orb > .02) { const b = 1 + .07 * Math.sin(this.t * 2.4); const y = p.orby * this.size3 + .16, z = .10 * this.size3; this.orb(cam, [Math.sin(this.byaw) * z, y, Math.cos(this.byaw) * z], .34 * b * p.orb, [1, .66, .34, .95 * p.orb], .5); }
    if (this.aura && p.fig > .3) this.aura.forEach((a, i) => { if (a < .02) return; const q = LIVING[i][1], z = this.size3, c = Math.cos(this.byaw), s = Math.sin(this.byaw), b = 1 + .12 * Math.sin(this.t * 2.2 + i); this.orb(cam, [(c * q[0] + s * q[2]) * z, q[1] * z + .16, (-s * q[0] + c * q[2]) * z], .30 * b * a, [1, .60, .30, .95 * a * p.fig], .35); });
    if (p.scat > .3) this.nodes.forEach((n, i) => { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), on = i === this.pick, k = this.pick < 0 ? ITEMS[i][1] === this.group : ITEMS[this.pick][3].includes(i); this.orb(cam, [c * n[0] + s * n[2], n[1] + 1.35, -s * n[0] + c * n[2]], on ? .40 : k ? .26 : .13, [1, .62, .36, (p.scat - .3) * (on ? 1.7 : .8)]); });
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r.ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, r.scene.f); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    const bl = this.prog.blur;
    if (fresh) {
    this.pass(r.a, bl, { uT: r.scene.tex, uD: [1.1 / r.a.w, 0], uCut: .42 + p.dawn * .7 }); this.pass(r.b, bl, { uT: r.a.tex, uD: [0, 1.1 / r.a.h], uCut: 0 });
    this.pass(r.c, bl, { uT: r.b.tex, uD: [1.3 / r.c.w, 0], uCut: 0 }); this.pass(r.d, bl, { uT: r.c.tex, uD: [0, 1.3 / r.c.h], uCut: 0 });
    }
    this.pass(null, this.prog.end, { uT: r.scene.tex, uB: r.b.tex, uB2: r.d.tex, uDawn: p.dawn, uTime: this.t, uFlash: this.flash, uScrim: p.scrim, uSy: p.sy });
  }
  labels(els) {
    if (!this.cam) return; const m = this.cam.VP, c = Math.cos(this.yaw), s = Math.sin(this.yaw), show = Math.max(0, this.p.scat * 1.6 - .6), pick = this.pick, put = [];
    const all = this.nodes.map((n, i) => {
      const x = c * n[0] + s * n[2], y = n[1] + 1.35, z = -s * n[0] + c * n[2], w = m[3] * x + m[7] * y + m[11] * z + m[15];
      const lead = i === pick, on = lead || (pick < 0 ? ITEMS[i][1] === this.group : ITEMS[pick][3].includes(i));
      return { i, z, on, lead, el: els[i], x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * 390, y: (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * 844 };
    }).sort((a, b) => (b.lead - a.lead) || (b.on - a.on) || a.i - b.i);
    for (const b of all) {
      if (!b.el) continue; const h = b.on ? 38 : 24, W = b.el.offsetWidth || 70; let x = Math.max(8, Math.min(382 - W, b.x - W / 2)); if (!b.on && b.y < 350 && x < 226 && x + W > 164) x = b.x < 195 ? Math.max(8, 160 - W) : 230; let y = Math.max(100, b.y - h / 2 - (b.on ? 0 : 14)), ok = false;
      const free = (v) => v > 98 && v + h < 526 && (b.on || x > 226 || x + W < 164 || v > 350) && !put.some((o) => x < o.x + o.w + 5 && x + W + 5 > o.x && v < o.y + o.h + 2 && v + h + 2 > o.y);
      for (const d of b.on ? [0, 20, -20, 40, -40, 60, -60, 84, -84] : [0, 26, -12, 46, -34, 66, -56]) if (free(y + d)) { y += d; ok = true; break; }
      if (ok) put.push({ x, y, w: W, h });
      const st = b.el.style, seen = (b.fx = this.fade?.[b.i] ?? 0) + ((ok ? (b.on ? 1 : b.z > 0 ? 1 : .84) : 0) - b.fx) * .10; (this.fade ||= [])[b.i] = seen;
      const o = (this.at ||= [])[b.i], e = o && seen > .06 ? .16 : 1, X = e < 1 ? o[0] + (x - o[0]) * e : x, Y = e < 1 ? o[1] + (y - o[1]) * e : y; this.at[b.i] = [X, Y];
      st.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px)`; st.opacity = (seen * show).toFixed(3); st.visibility = seen * show < .04 ? 'hidden' : 'visible'; st.zIndex = b.on ? 2 : 1;
    }
  }
}

export { NOISE, SKY, BG_FS, PETAL_VS, PETAL_FS, POLLEN_VS, POLLEN_FS, FIG_VS, SKIN_VS, SKIN_FS, FIG_FS, ORB_VS, ORB_FS, THREAD_VS, THREAD_FS, QUAD_VS, BLUR_FS, END_FS, ITEMS, GROUPS, SPOT, HER, ell, cap, mix, head, skin, wrap, her, STAGES, BASE, BEATS, DAWN, LOCK, OPEN, MEET, S, NIGHT, FACE, HALF, BLOOM, O, SCENES, LIFE, mul, WHERE, yearsOf, unit, stagesFor, PHASES, phaseAt, LIKELY, LIVING, GOALS, SHORT, SINCE, FRESH, DAY, MONTHS, iso, from, today, gap, plus, say, many, hear, Lotus };
