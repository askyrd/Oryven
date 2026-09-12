import struct, zlib
def read_png(path):
    d=open(path,'rb').read()
    assert d[:8]==b'\x89PNG\r\n\x1a\n', "pas un PNG"
    i=8; w=h=0; idat=b''; depth=None; ctype=None; plte=None; trns=None
    while i < len(d):
        ln=struct.unpack(">I",d[i:i+4])[0]; tag=d[i+4:i+8]; data=d[i+8:i+8+ln]; i+=12+ln
        if tag==b'IHDR':
            w,h,depth,ctype = struct.unpack(">IIBB",data[:10])
        elif tag==b'IDAT': idat+=data
        elif tag==b'PLTE': plte=data
        elif tag==b'tRNS': trns=data
        elif tag==b'IEND': break
    assert depth==8, f"profondeur {depth} non geree"
    canaux={0:1,2:3,3:1,4:2,6:4}[ctype]
    raw=zlib.decompress(idat)
    stride=w*canaux
    prev=bytes(stride); pos=0; rows=[]
    def paeth(a,b,c):
        p=a+b-c; pa=abs(p-a); pb=abs(p-b); pc=abs(p-c)
        return a if pa<=pb and pa<=pc else (b if pb<=pc else c)
    for y in range(h):
        f=raw[pos]; pos+=1
        line=bytearray(raw[pos:pos+stride]); pos+=stride
        for x in range(stride):
            a=line[x-canaux] if x>=canaux else 0
            b=prev[x]; c=prev[x-canaux] if x>=canaux else 0
            if f==1: line[x]=(line[x]+a)&255
            elif f==2: line[x]=(line[x]+b)&255
            elif f==3: line[x]=(line[x]+((a+b)>>1))&255
            elif f==4: line[x]=(line[x]+paeth(a,b,c))&255
        prev=bytes(line)
        row=[]
        for x in range(w):
            px=line[x*canaux:(x+1)*canaux]
            if ctype==2: row.append((px[0],px[1],px[2],255))
            elif ctype==6: row.append((px[0],px[1],px[2],px[3]))
            elif ctype==0: row.append((px[0],px[0],px[0],255))
            elif ctype==4: row.append((px[0],px[0],px[0],px[1]))
            elif ctype==3:
                idx=px[0]; row.append((plte[idx*3],plte[idx*3+1],plte[idx*3+2],255))
            else: raise SystemExit("type couleur non gere")
        rows.append(row)
    return w,h,rows
