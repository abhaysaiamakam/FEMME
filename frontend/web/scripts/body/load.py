import numpy as np
def load():
    V=[];F={};g=None;joint={}
    for l in open('base.obj'):
        p=l.split()
        if not p: continue
        if p[0]=='v': V.append([float(x) for x in p[1:4]])
        elif p[0]=='g': g=p[1]
        elif p[0]=='f': F.setdefault(g,[]).append([int(x.split('/')[0])-1 for x in p[1:]])
    return np.array(V),F
def target(f,n):
    d=np.zeros((n,3))
    for l in open(f):
        if l[0]!='#' and l.strip():
            p=l.split(); d[int(p[0])]=[float(x) for x in p[1:4]]
    return d
if __name__=='__main__':
    V,F=load(); n=len(V)
    v=V+.55*target('caucasian-female-young.target',n)+.35*target('asian-female-young.target',n)+.1*target('african-female-young.target',n)+target('universal-female-young-averagemuscle-averageweight.target',n)
    for k,f in F.items():
        i=np.unique(np.concatenate(f)); 
        if k.startswith('joint'):
            if any(s in k for s in('shoulder','elbow','hand','neck','head','knee','ankle','pelvis','upper-leg','clav')) and '-r-' not in k: print(k,v[i].mean(0).round(2))
        else: print(k,len(f),len(i),v[i].min(0).round(2),v[i].max(0).round(2))
    p=target('stomach-pregnant-incr.target',n); print('preg',np.abs(p).max(0), (np.abs(p).sum(1)>0).sum())
