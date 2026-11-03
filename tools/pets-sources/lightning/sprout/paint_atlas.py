from PIL import Image
import os
W=H=64
P=[(30, 29, 62, 255),
 (68, 68, 130, 255),
 (130, 139, 220, 255),
 (220, 226, 255, 255),
 (255, 255, 180, 255)]
im=Image.new("RGBA",(W,H),(0,0,0,0)); px=im.load()
def fill(x,y,w,h,c):
 assert w>0 and h>0 and x>=0 and y>=0 and x+w<=W and y+h<=H
 for yy in range(y,y+h):
  for xx in range(x,x+w): px[xx,yy]=c
def face(x,y,w,h,b,s,l,k):
 fill(x,y,w,h,b)
 if w>=3 and h>=3:
  fill(x,y,w,1,l); fill(x,y+h-1,w,1,s); fill(x,y,1,h,s); fill(x+w-1,y,1,h,l)
 if w>=3 and h>=3: px[x+(k%w),y+(k%h)]=P[4]
def box_net(u,v,w,h,d,k):
 face(u+d,v,w,d,P[2],P[1],P[4],k)
 face(u+d+w,v,w,d,P[1],P[0],P[3],k+1)
 face(u,v+d,d,h,P[1],P[0],P[3],k+2)
 face(u+d,v+d,w,h,P[2],P[1],P[4],k+3)
 face(u+d+w,v+d,d,h,P[3],P[1],P[4],k+4)
 face(u+2*d+w,v+d,w,h,P[1],P[0],P[3],k+5)
box_net(0,0,6,5,4,0) # corps
box_net(21,0,4,4,4,2) # tete
box_net(38,0,2,2,4,3) # queue
box_net(51,0,2,3,2,2) # patte_av_g
box_net(0,10,2,3,2,2) # patte_av_d
box_net(9,10,2,3,2,2) # patte_ar_g
box_net(18,10,2,3,2,2) # patte_ar_d
box_net(27,10,1,2,2,0) # oreille_g
box_net(34,10,1,2,2,0) # oreille_d
box_net(41,10,2,2,1,0) # gemme_front
out=os.path.join(os.path.dirname(os.path.abspath(__file__)),"pets.lightning.sprout_atlas.png")
im.save(out); print(out)
