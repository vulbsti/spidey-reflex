"""Build the four reference-based figures. Run blender -b -P runners.py.
All coordinates below are in metres in game space (+Y up, facing -Z).
Each named object is a local articulation, assembled by the game.
"""
import bpy
import os
from math import sin, cos, pi, sqrt
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
palette = dict(ink='080918', midnight='111a34', graphite='314572', red='ff112a',
               snow='eff6ff', lens='ffffff', berry='dd1168', turquoise='00ede4',
               teal='018794', violet='7265d3', lilac='aaa4f7', steel='687198',
               purple='513272', moss='387734', lime='89cc51', leather='905735',
               face='c28564', gold='ffa42b', glow='adff58', silver='ced7f9')
materials = {}
for name, color in palette.items():
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    bsdf=m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value=tuple((v/255)**2.2 for v in bytes.fromhex(color))+(1,)
    bsdf.inputs["Roughness"].default_value=.25 if name in ('silver','steel','lens') else .58
    materials[name]=m

def part(name):
    global verts, faces, indices, partname
    verts,faces,indices,partname=[],[],[],name

def add(mat, points, polys):
    base=len(verts)
    verts.extend((x,-z,y) for x,y,z in points)
    faces.extend([base+i for i in f] for f in polys)
    indices.extend([mat]*len(polys))

def finish():
    me=bpy.data.meshes.new(partname)
    me.from_pydata(verts,[],faces)
    me.update()
    names=list(dict.fromkeys(indices))
    for name in names: me.materials.append(materials[name])
    for f,name in zip(me.polygons,indices):
        f.material_index=names.index(name)
        f.use_smooth=len(f.vertices)==4
    ob=bpy.data.objects.new(partname,me)
    bpy.context.collection.objects.link(ob)

def export(name):
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(name+'.glb'),export_format='GLB',export_yup=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

def surface(mat,grid,cap=False):
    n=len(grid[0])
    polys=[]
    for j in range(len(grid)-1):
        for i in range(n):
            a=j*n+i
            b=j*n+(i+1)%n
            polys.append([a,a+n,b+n,b])
    if cap:
        polys.extend([list(range(n)),list(reversed(range((len(grid)-1)*n,len(grid)*n)))])
    add(mat,[v for row in grid for v in row],polys)

def loft(mat,rows,x=0,z=0,n=24):
    surface(mat,[[(x+r*cos(i*2*pi/n),y,z+d*sin(i*2*pi/n)+(v[0] if v else 0))
                 for i in range(n)] for y,r,d,*v in rows],True)

def ball(mat,x,y,z,w,h,d,n=14):
    loft(mat,[(y+h*sin(t*.31),w*cos(t*.31),d*cos(t*.31)) for t in range(-5,6)],x,z,n)

def line(mat,pts,radii,n=6):
    pts=list(map(Vector,pts))
    if isinstance(radii,(int,float)): radii=[radii]*len(pts)
    rings=[]
    for i,p in enumerate(pts):
        tangent=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
        if i==0: normal=tangent.orthogonal().normalized()
        other=tangent.cross(normal).normalized()
        normal=other.cross(tangent).normalized()
        rings.append([p+radii[i]*(normal*cos(j*2*pi/n)-other*sin(j*2*pi/n)) for j in range(n)])
    surface(mat,rings,True)

def profile(rows, y):
    for (a,w,h,z),(b,r,d,o) in zip(rows,rows[1:]):
        if y<=b:
            t=max(0,(y-a)/(b-a))
            return w+t*(r-w),h+t*(d-h),z+t*(o-z)
    return rows[-1][1:]

def web(rows,mat,vertical,horiz,radius):
    def pos(theta,y):
        w,d,z=profile(rows,y)
        return ((w+.0009)*sin(theta),y,z-(d+.0009)*cos(theta))
    for k in range(vertical):
        line(mat,[pos(k*2*pi/vertical,row[0]) for row in rows],radius,4)
    for height in horiz:
        line(mat,[pos(i*pi/(vertical*3),height+.006*sin(i*pi/6)**2) for i in range(vertical*6+1)],radius,4)

def spider(rows):
    # Tapered, curved legs and a broken paint ring applied directly to the suit.
    for side in [-1,1]:
        def point(x,y):
            w,d,z=profile(rows,y)
            return (x,y,z+side*(d*sqrt(max(.01,1-(x/w)**2))+.004))
        ball('red',*point(0,.36),.037,.062,.013)
        ball('red',*point(0,.429),.027,.026,.01)
        for k in [-1,1]:
            for chain in [[(.01,.424),(.05,.452),(.076,.525)],
                          [(.02,.411),(.082,.444),(.146,.487)],
                          [(.021,.39),(.115,.398),(.136,.301)],
                          [(.012,.38),(.078,.341),(.092,.222)]]:
                path=[point(k*(a+(c-a)*i/6),b+(d-b)*i/6)
                      for (a,b),(c,d) in zip(chain,chain[1:]) for i in range(6)]
                line('red',path,[.011]*7+[.01,.009,.007,.005,.001])
            line('red',[point(k*.118*cos(t*.055),.38+.117*sin(t*.055)) for t in range(-23,24)],.004)
            line('red',[point(k*.047,.317),point(k*.048,.238)], [.004,.0004])

mask=[(-.144,.025,.037,-.055),(-.132,.055,.072,-.047),(-.102,.082,.102,-.028),
      (-.063,.105,.13,-.012),(-.015,.119,.144,-.002),(.038,.122,.149,.002),
      (.084,.114,.139,.006),(.119,.096,.113,.009),(.147,.059,.076,.009),(.162,.012,.018,.007)]

def eyes(trim,scale=1):
    # Curved lenses follow the face, including the outer corner in profile.
    for k in (-1,1):
        for label,extent,depth in [('ink',1.08,.003),(trim,1,.005),('lens',.83,.007)]:
            grid=[]
            for j in range(9):
                r=extent*(1-j/8)
                row=[]
                for i in range(32):
                    a=i*2*pi/32
                    dx=r*cos(a)
                    y=.004+scale*(.04*dx+.066*r*sin(a)*(1+.32*dx))
                    w,d,z=profile(mask,y)
                    theta=.616+.498*dx*scale
                    row.append((k*w*sin(theta),y,z-d*cos(theta)-depth-.009*(1-r*r)))
                grid.append(row)
            surface(label,grid)

def hood(goblin=False):
    # Splayed opening at the cheeks, pointed crown, separate lining and lip.
    def edge(a):
        b=max(0,-cos(a))
        return (.17*sin(a)*(1+.76*b),.034+.158*cos(a)-.099*b,-.174+.105*b+.012*sin(a)**2-.047*max(0,cos(a)))
    def inner(a,q):
        p=Vector(edge(a))
        return p.lerp(Vector((.126*sin(a),.144*cos(a),.042)),q)
    angles=[i*pi/32 for i in range(64)]
    outside=[list(map(edge,angles))]
    for w,h,y,z in [(.183,.211,-.013,-.059),(.163,.20,-.005,.067),(.128,.17,.002,.144),(.071,.102,.013,.181),(.005,.006,.025,.197)]:
        outside.append([(w*sin(a)*(1+.25*max(0,-cos(a))),y+h*cos(a),z) for a in angles])
    surface('purple' if goblin else 'snow',outside)
    surface('ink' if goblin else 'berry',[[inner(a,q) for a in angles] for q in (0,.35,.7,1)])
    if not goblin:
        for j in range(16):
            a=j*pi/8
            line('turquoise',[inner(a,q) for q in (0,.3,.6,.9)],.0019)
        for q in [.16,.38,.6]:
            line('turquoise',[inner(a,q+.034*sin(8*a)**2) for a in angles+[2*pi]],.002)
    line('purple' if goblin else 'snow',[edge(a) for a in angles+[2*pi]],.006)

def costume(name):
    gwen=name=='gwen'
    ock=name=='octopus'
    miles=name=='miles'
    gob=name=='goblin'
    base='ink' if gwen or ock else 'midnight' if miles else 'moss'
    accent='red' if miles else 'snow' if gwen or ock else 'moss'
    part('Chest')
    chest=[(-.084,.142,.11,0),(.025,.16,.113,0),(.138,.114 if gwen else .148,.098,0),
           (.235,.132 if gwen else .16,.107,0),(.324,.16 if gwen else .181,.13,-.006),
           (.4,.175 if gwen else .204,.148,-.012),(.458,.184 if gwen else .214,.128,-.006),
           (.504,.166 if gwen else .196,.108,0),(.552,.083,.081,0),(.635,.069,.073,0)]
    loft(base,chest,n=36)
    if miles:
        web(chest,'graphite',16,[.06,.14,.22,.3,.38,.46,.52],.001)
        spider(chest)
    if gwen or ock:
        rings=[]
        for q in [i/24 for i in range(25)]:
            row=[]
            for j in range(48):
                a=j*pi/24
                low=(.34 if gwen else .19)+(.15 if gwen else .2)*abs(sin(a))
                y=low+(.622-low)*q
                w,d,z=profile(chest,y)
                row.append(((w+.009)*sin(a),y,z-(d+.009)*cos(a)))
            rings.append(row)
        surface('snow',rings)
        for k in [-1,1]:
            line('violet' if ock else 'snow',[(k*.163,.30,0),(k*.124,.147,0),(k*.156,.023,0)],[.005,.016,.002])
    if ock:
        for k in [-1,1]:
            ball('violet',k*.097,.068,-.102,.042,.044,.02)
            ball('ink',k*.097,.068,-.123,.029,.03,.01)
            line('snow',[(k*.07,.21,-.09),(k*.044,.123,-.102),(0,.025,-.119)],[.046,.062,.035])
        for s in [-1,1]:
            for k in [-1,1]:
                line('violet',[(0,.355,s*.15),(k*.078,.354,s*.146),(k*.187,.46,s*.079)],.014)
                line('violet',[(0,.255,s*.123),(k*.114,.26,s*.09),(k*.173,.32,s*.05)],.012)
        line('violet',[(0,.235,-.129),(0,.38,-.164),(0,.51,-.12),(0,.56,-.083)],.013)
    if gob:
        for k in [-1,1]:
            ball('lime',k*.112,.398,-.096,.1,.082,.057)
            for j in range(3):ball('moss',k*.061,.155+j*.065,-.087,.061,.05,.046)
        loft('leather',[(.013,.17,.134),(.096,.168,.13)])
        ball('leather',.178,.028,-.04,.095,.096,.1)
        for j in range(3):
            ball('purple',0,.526-j*.038,0,.284-j*.04,.092,.189-j*.012)
        line('leather',[(-.175,.364,-.071),(0,.277,-.124),(.15,.156,-.048)],.022)
    finish()
    part('Mask')
    loft('face' if gob else 'midnight' if miles else 'snow',mask,n=40)
    if miles: web(mask,'graphite',18,[-.097,-.055,-.01,.039,.083,.12],.00115)
    if miles or gwen: eyes('berry' if gwen else 'red')
    if gwen or gob: hood(gob)
    if gob or ock:
        for k in [-1,1]:
            ball('ink',k*.06,.014,-.14,.066,.06,.034)
            ball('steel' if gob else 'violet',k*.06,.016,-.161,.052,.049,.025)
            ball('ink' if gob else 'lilac',k*.06,.016,-.17,.048,.044,.023)
            ball('lens',k*.06+.017,.032,-.192,.011,.011,.005)
            if ock: line('ink',[(k*.087,.038,-.134),(k*.119,.112,-.059)],.012)
        line('ink',[(-.04,.012,-.15),(.04,.012,-.15)],.014)
        if gob:
            ball('face',0,-.032,-.151,.025,.032,.028)
            for k in [-1,1]:
                line('purple',[(k*.18,-.07,-.103),(k*.171,.045,-.135),(k*.074,.19,-.157),(0,.216,-.161)],[.026,.036,.04,.04])
                line('leather',[(k*.012,.064,-.127),(k*.08,.084,-.098)],.012)
            line('ink',[(-.078,-.05,-.111),(0,-.094,-.148),(.078,-.05,-.111)],[.005,.023,.005])
            line('snow',[(-.064,-.056,-.135),(0,-.09,-.166),(.064,-.056,-.135)],[.002,.012,.002])
    finish()
    part('Hip')
    ball(base,0,-.038,0,.17,.12,.12)
    finish()
    part('Thigh')
    loft(base,[(-.446,.054,.06),(-.35,.059,.067),(-.235,.075,.09,-.012),(-.12,.087,.104),(-.035,.09,.105),(.025,.072,.085)])
    ball(base,0,-.422,-.002,.059,.07,.069)
    if ock:
        for k in [-1,1]:
            line('violet',[(k*.073,-.022,-.037),(k*.077,-.164,-.047),(k*.049,-.393,-.031)],.009)
    if gob:
        ball('lime',0,-.196,-.061,.081,.16,.044)
    if ock or gob: ball('violet' if ock else 'purple',0,-.404,-.043,.061,.08,.052)
    finish()
    part('Shin')
    loft('snow' if ock else base,[(-.429,.039,.048),(-.34,.039,.047),(-.22,.052,.06,.009),(-.125,.063,.076,.018),(-.055,.057,.062,.003),(.008,.051,.06)])
    finish()
    part('Boot')
    loft('teal' if gwen else base,[(-.089,.055,.132,-.06),(-.051,.056,.142,-.064),(-.029,.055,.134,-.053),(.011,.05,.076),(.059,.046,.055)])
    loft('snow' if gwen else 'red' if miles else 'ink',[(-.106,.056,.142,-.06),(-.085,.057,.144,-.06)])
    if gwen:
        ball('snow',0,-.065,-.163,.047,.034,.047)
        for j in range(4):
            line('snow',[(-.036,.022-j*.011,-.057-j*.02),(.036,.022-j*.011,-.057-j*.02)],.003)
    finish()
    part('Arm')
    loft('snow' if gwen else base,[(-.32,.041,.045),(-.23,.047,.05),(-.14,.061,.066),(-.07,.068,.074),(.012,.064,.065)])
    ball(accent,0,-.02,0,.07 if gwen else .082,.089,.079)
    if gob:
        loft('purple',[(-.211,.064,.077),(-.109,.072,.085)])
        loft('silver',[(-.15,.074,.086),(-.137,.074,.086)])
    if ock:
        ball('violet',0,-.05,-.065,.04,.04,.017)
        ball('ink',0,-.05,-.078,.025,.025,.012)
    ball('snow' if gwen else base,0,-.302,0,.044,.048,.048)
    finish()
    part('Sleeve')
    arm=[(-.289,.034,.038,0),(-.209,.039,.042,0),(-.114,.053,.059,0),(-.061,.055,.058,0),(.005,.04,.044,0)]
    loft('snow' if gwen or ock else base,arm)
    if gwen:
        cuff=[(-.298,.038,.042,0),(-.231,.042,.047,0),(-.164,.05,.054,0)]
        loft('berry',cuff)
        web(cuff,'turquoise',10,[-.27,-.23,-.19],.0015)
    if gob or ock: loft('purple' if gob else 'violet',[(-.22,.045,.05),(-.18,.049,.052)])
    hand='red' if miles else 'snow' if gwen else base
    ball(hand,0,-.321,-.009,.031,.055,.05)
    for i in range(4):
        z=i*.022-.044
        line(hand,[(0,-.341,z),(.004,-.381,z),(.016,-.415+.004*abs(i-1),z)],[.012,.011,.008])
    line(hand,[(0,-.317,-.043),(.018,-.346,-.066),(.031,-.37,-.059)],[.017,.015,.011])
    finish()
    export(name)

for name in ['miles','gwen','goblin','octopus']:
    costume(name)
