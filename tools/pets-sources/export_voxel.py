# Generic EverGreen JSON voxel -> GLB exporter; six-face Minecraft Box UV
import bpy,json,sys,os
def args():
 a=sys.argv; return a[a.index("--")+1:] if "--" in a else []
def uvrect(b,f):
 u,v=b["uv"]; w,h,d=b["taille"]
 return {"top":(u+d,v,w,d),"bottom":(u+d+w,v,w,d),"right":(u,v+d,d,h),"front":(u+d,v+d,w,h),"left":(u+d+w,v+d,d,h),"back":(u+2*d+w,v+d,w,h)}[f]
def facename(n):
 if n.y>.5:return "top"
 if n.y<-.5:return "bottom"
 if n.x>.5:return "right"
 if n.x<-.5:return "left"
 return "front" if n.z<-.5 else "back"
def build(b,s,aw,ah,mat):
 ox,oy,oz=b["origine"]; sx,sy,sz=b["taille"]; x0,y0,z0=ox*s,oy*s,oz*s; x1,y1,z1=(ox+sx)*s,(oy+sy)*s,(oz+sz)*s
 vs=[(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
 fs=[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
 me=bpy.data.meshes.new(b["nom"]); me.from_pydata(vs,[],fs); me.update(); ob=bpy.data.objects.new(b["nom"],me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat); layer=me.uv_layers.new()
 for poly in me.polygons:
  f=facename(poly.normal); rx,ry,rw,rh=uvrect(b,f)
  for li in poly.loop_indices:
   co=me.vertices[me.loops[li].vertex_index].co
   if f in ("top","bottom"): a=(co.x-x0)/(x1-x0); q=(co.z-z0)/(z1-z0)
   elif f in ("right","left"): a=(co.z-z0)/(z1-z0); q=(co.y-y0)/(y1-y0)
   else: a=(co.x-x0)/(x1-x0); q=(co.y-y0)/(y1-y0)
   if f in ("bottom","left","back"): a=1-a
   layer.data[li].uv=((rx+a*rw)/aw,1-(ry+(1-q)*rh)/ah)
def main():
 a=args()
 if len(a)<2: raise SystemExit("Usage: blender --background --python export_voxel.py -- input.json output.glb")
 jp,gp=a[:2]; data=json.load(open(jp,encoding="utf8")); ap=os.path.splitext(jp)[0]+"_atlas.png"
 if not os.path.exists(ap): raise FileNotFoundError(ap)
 bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete(use_global=False)
 im=bpy.data.images.load(ap); im.pack(); mat=bpy.data.materials.new("EverGreen Atlas"); mat.use_nodes=True
 ns=mat.node_tree.nodes; lk=mat.node_tree.links; bs=ns.get("Principled BSDF"); tx=ns.new("ShaderNodeTexImage"); tx.image=im; tx.interpolation="Closest"; lk.new(tx.outputs["Color"],bs.inputs["Base Color"])
 if "Alpha" in bs.inputs: lk.new(tx.outputs["Alpha"],bs.inputs["Alpha"])
 for b in data["boites"]: build(b,data.get("echelle_pixel",1/16),data["atlas"]["largeur"],data["atlas"]["hauteur"],mat)
 bpy.ops.object.select_all(action="SELECT"); bpy.ops.export_scene.gltf(filepath=os.path.abspath(gp),export_format="GLB",use_selection=True,export_apply=True)
if __name__=="__main__": main()
