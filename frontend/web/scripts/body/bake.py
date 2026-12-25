import numpy as np, scipy.sparse as sp, json
from load import load,target
V,F=load(); n=len(V)
v=V+.55*target('caucasian-female-young.target',n)+.35*target('asian-female-young.target',n)+.1*target('african-female-young.target',n)+target('universal-female-young-averagemuscle-averageweight.target',n)
bump=target('stomach-pregnant-incr.target',n)
arr=lambda k:np.array(F[k])
body=arr('body'); eyes=np.concatenate([arr('helper-l-eye'),arr('helper-r-eye')])
lash=np.concatenate([arr(k) for k in F if 'eyelashes' in k])
# --- lower the arms: turn everything past the shoulder about the shoulder joint
def lower(v,deg=24):
    v=v.copy()
    for s in(1,-1):
        c=np.array([1.42*s,4.3]); x=v[:,0]*s; y=v[:,1]
        # weight: how far along the arm (from inner shoulder outwards), kept off the ribs
        t=np.clip((x-1.15)/(1.0),0,1); t=t*t*(3-2*t)
        line=4.3-(x-1.5)*1.08   # height of the arm's axis at this x
        arm=np.clip((x-1.3)/.25,0,1)*(np.abs(y-line)<1.6+0*(x))*(y>.4)
        hand=(x>2.6)&(y>.2)
        w=np.where(hand,1,t*arm)
        # torso side under the armpit stays
        a=-np.radians(deg)*w*s; dx=v[:,0]-c[0]; dy=v[:,1]-c[1]
        v[:,0]=np.where(w>0,c[0]+dx*np.cos(a)-dy*np.sin(a),v[:,0]); v[:,1]=np.where(w>0,c[1]+dx*np.sin(a)+dy*np.cos(a),v[:,1])
    return v
used=np.unique(body)
E=np.concatenate([body[:,[i,(i+1)%4]] for i in range(4)]); E=np.concatenate([E,E[:,::-1]])
A=sp.csr_matrix((np.ones(len(E)),(E[:,0],E[:,1])),shape=(n,n)); A.data[:]=1
deg=np.maximum(np.asarray(A.sum(1)).ravel(),1); W=sp.diags(1/deg)@A
def smooth(x,mask,k):
    x=x.copy()
    for _ in range(k): x+= .5*mask[:,None]*((W@x)-x)
    return x
def ball(c,r0,r1): d=np.linalg.norm(v-np.array(c),axis=1); return np.clip((r1-d)/(r1-r0),0,1)
def normals(v,f):
    N=np.zeros_like(v); a,b,c,d=(v[f[:,i]] for i in range(4)); fn=np.cross(c-a,d-b)
    for i in range(4): np.add.at(N,f[:,i],fn)
    return N/np.maximum(np.linalg.norm(N,axis=1),1e-9)[:,None]
np.savez('mid.npz',v=v,bump=bump)
sm=lambda e0,e1,x:(lambda t:t*t*(3-2*t))(np.clip((x-e0)/(e1-e0),0,1))
x,y,z=v.T; ax=np.abs(x); isb=np.zeros(n,bool); isb[used]=1
# apex of each breast, then smooth it and the groin so the clothing lies plain over them
q=isb&(ax>.4)&(ax<1.3)&(y>2.9)&(y<4.1); ap=v[np.where(q)[0][np.argmax(z[q])]]; print('apex',ap)
nip=np.maximum(ball([ap[0],ap[1],ap[2]-.05],.25,.75),ball([-ap[0],ap[1],ap[2]-.05],.25,.75))
gro=ball([0,-1.05,.35],.55,1.0)*isb; cleft=(sm(-1.3,-.9,y)*(1-sm(.6,1.1,y))*(z<0)*(1-sm(.15,.5,ax)))*isb
nav=ball([0,1.05,1.25],.15,.35)
import scipy.sparse.linalg as sl
L2=(W-sp.identity(n)).tocsr(); L2=(L2@L2).tocsr()
for sx in(1,-1):
    c=np.array([abs(ap[0])*sx,ap[1],ap[2]]); I=np.where(isb&(np.linalg.norm((v-c)*[1,1,.6],axis=1)<.40))[0]; O=np.setdiff1d(used,I)
    h=sl.spsolve(L2[I][:,I].tocsc(),-(L2[I][:,O]@v[O])); v[I]=h
print('moved',np.linalg.norm(v[I].mean(0)-c)); 
for sx in(1,-1):
    c=np.array([abs(ap[0])*sx,ap[1]]); dxy=v[:,:2]-c; rr=np.linalg.norm(dxy,axis=1); fr=isb&(z>.6)
    R=fr&(rr>.42)&(rr<.8); f_=lambda d:np.stack([np.ones(len(d)),d[:,0],d[:,1],d[:,0]**2,d[:,1]**2,d[:,0]*d[:,1]],1); co=np.linalg.lstsq(f_(dxy[R]),v[R,2],rcond=None)[0]
    q_=fr&(rr<.62); w_=1-sm(.30,.62,rr[q_]); v[q_,2]=v[q_,2]*(1-w_)+(f_(dxy[q_])@co)*w_
br=np.maximum(ball([ap[0],ap[1],1.2],.45,1.0),ball([-ap[0],ap[1],1.2],.45,1.0))*isb; v=smooth(v,br,45); v=smooth(v,nav*isb,40); v=smooth(v,gro,40); v=smooth(v,cleft,25); v=smooth(v,nav*isb,6)
torso=isb&(ax<1.9)&(y>-2.3)&(y<4.7)
# --- clothing: a field that is positive under the cloth
arm=(ax-1.42)+.10*np.clip(y-3.6,0,1.2)*3.0      # armhole, moving in towards the strap
neckf=3.98+np.where(z>.35,0,.25)+1.15*np.clip((ax-.35)/.5,0,1)**1.6
suit=np.minimum.reduce([np.where(y>2.9,-arm*1.0,1),neckf-y,y+2.35])
suit=np.where(isb&(y>-3.2)&(y<5),suit,-1); hand=(ax>2.05)&(y>-.2); suit=np.where(hand,-1,suit)
suit=np.clip(suit,-.6,.6); suit=smooth(suit[:,None],(isb&(y>3.2)&(y<5)&(ax<2)).astype(float),4)[:,0]
N=normals(v,body); v=v+N*(.022*sm(-.02,.10,suit)*isb)[:,None]
# --- hair: positive on the scalp
line=np.interp(z,[-.6,-.1,.25,.55,.72,.95,1.15,1.35],[5.72,5.80,6.05,6.42,6.62,7.02,7.17,7.22])
line=line-.05*np.clip(ax/.5,0,1)*(z>1)
hair=np.where(isb&(y>5.5),y-line,-1)
ear=isb&(ax>.70)&(y>6.05)&(y<6.78)&(z>.2)&(z<.72); hair=np.where(ear,-1,hair); hair=np.clip(hair*2,-1,1)
hair=np.where(isb&(y>5.4),smooth(hair[:,None],(isb&(y>5.4)&~ear).astype(float),2)[:,0],-1)
v=v+N*(.075*sm(0,.5,hair))[:,None]
v0=v.copy(); v=lower(v); fix=isb&(ax>1.0)&(ax<2.6)&(y>2)&(y<5); v=smooth(v,fix.astype(float),3)
# lashes: keep only a fine line at the lid
from scipy.spatial import cKDTree
li=np.unique(lash); eb=used[(v[used][:,1]>6.2)&(v[used][:,1]<6.8)&(v[used][:,2]>.8)]; d_,j_=cKDTree(v[eb]).query(v[li]); v[li]=v[eb][j_]+(v[li]-v[eb][j_])*.30+np.array([0,0,.012])
# --- a bun, made from a ball
def sphere(c,r,a=22,b=14):
    P=[];Q=[]
    for i in range(b+1):
        for j in range(a):
            t=np.pi*i/b;p=2*np.pi*j/a; P.append([c[0]+r[0]*np.sin(t)*np.cos(p),c[1]+r[1]*np.cos(t),c[2]+r[2]*np.sin(t)*np.sin(p)])
    for i in range(b):
        for j in range(a): Q.append([i*a+j,i*a+(j+1)%a,(i+1)*a+(j+1)%a,(i+1)*a+j])
    return np.array(P),np.array(Q)
bp,bq=sphere([0,7.12,-.62],[.40,.38,.34])
# --- gather
parts=[(body,0),(eyes,1)]; P=[];K=[];S=[];H=[];B=[];Q=[];o=0
for f,k in parts:
    i=np.unique(f); m=np.zeros(n,int); m[i]=np.arange(len(i))+o; o+=len(i)
    P.append(v[i]);K+= [k]*len(i);S.append(suit[i] if k==0 else -np.ones(len(i)));H.append(hair[i] if k==0 else -np.ones(len(i)));B.append(bump[i] if k==0 else 0*v[i]);Q.append(m[f])
P.append(bp);K+=[3]*len(bp);S.append(-np.ones(len(bp)));H.append(np.ones(len(bp)));B.append(0*bp);Q.append(bq+o)
P=np.concatenate(P);S=np.concatenate(S);H=np.concatenate(H);B=np.concatenate(B);Q=np.concatenate(Q);K=np.array(K)
print(len(P),len(Q),P.min(0),P.max(0))
RAW=P.copy(); P[:,1]+=.06*np.minimum(P[:,1]-5,0)  # a little taller
# --- soft shading: how much of the sky each point can see
T=np.concatenate([Q[:,[0,1,2]],Q[:,[0,2,3]]]); a,b,c=P[T[:,0]],P[T[:,1]],P[T[:,2]]
NN=normals(P,Q); rng=np.random.default_rng(1); G=520; lo=P.min(0)-.2; span=(P.max(0)-P.min(0)).max()+.4
uv=np.array([[i/7,j/7] for i in range(8) for j in range(8-i)]); vis=np.zeros(len(P));tot=np.zeros(len(P))
keep=(K[T[:,0]]!=2)
pts=(a[keep][:,None]*(1-uv.sum(1))[None,:,None]+b[keep][:,None]*uv[None,:,0,None]+c[keep][:,None]*uv[None,:,1,None]).reshape(-1,3)
M=160
for m in range(M):
    t=1-2*(m+.5)/M; ph=m*2.399963; d=np.array([np.sqrt(1-t*t)*np.cos(ph),t,np.sqrt(1-t*t)*np.sin(ph)])
    u=np.cross(d,[0,1,0] if abs(d[1])<.9 else [1,0,0]);u/=np.linalg.norm(u);w=np.cross(d,u)
    s=G/19.; ij=lambda X:(((X@u)*s+G/2).astype(int).clip(0,G-1)*G+((X@w)*s+G/2).astype(int).clip(0,G-1))
    dep=np.full(G*G,-1e9); np.maximum.at(dep,ij(pts),pts@d)
    cs=NN@d; ok=cs>.05; X=P+NN*.05; k=ij(X); seen=dep[k]<=X@d+.07
    vis+=ok*cs*seen; tot+=ok*cs
ao=vis/np.maximum(tot,1e-6)
e=np.concatenate([Q[:,[i,(i+1)%4]] for i in range(4)]); e=np.concatenate([e,e[:,::-1]]); A2=sp.csr_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(len(P),)*2); W2=sp.diags(1/np.maximum(np.asarray(A2.sum(1)).ravel(),1))@A2
for _ in range(2): ao=.5*ao+.5*(W2@ao)
ao[K==1]=1
# --- units: whole body about 1.7 tall, centred
c0=np.array([0,-.67,.3]); k=1/9.4; P2=(P-c0)*k; B2=B*k
import base64,struct
q16=lambda a,s:np.round(a*s).clip(-32767,32767).astype('<i2').tobytes()
bi=np.where(np.abs(B2).sum(1)>1e-5)[0]
buf=struct.pack('<III',len(P),len(Q),len(bi))+q16(P2,30000)+Q.astype('<u2').tobytes()+bi.astype('<u2').tobytes()+q16(B2[bi],100000)+np.round(ao*255).astype('u1').tobytes()+np.round(S*127).astype('i1').tobytes()+np.round(H*127).astype('i1').tobytes()+K.astype('u1').tobytes()
open('body.bin','wb').write(buf); import gzip; print(len(buf),len(gzip.compress(buf)))
print('ao',ao.min(),ao.mean())

h=RAW[(K==0)&(RAW[:,0]>2.2)&(RAW[:,1]<1.2)]
for nm,d in dict(tip=[0,-.6,.8],med=[-1,0,0],thumb=[-.8,0,.8],lat=[1,0,0],up=[0,.5,1]).items(): print(nm,h[np.argmax(h@np.array(d))].round(2))
print(h.mean(0).round(2))
