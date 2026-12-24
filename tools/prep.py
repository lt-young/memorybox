import sys,os,json,subprocess
from PIL import Image,ImageOps
import numpy as np, cv2, imageio_ffmpeg
src,out,art=sys.argv[1:4]; FF=imageio_ffmpeg.get_ffmpeg_exe()
load=lambda n:ImageOps.exif_transpose(Image.open(f'{src}/{n}')).convert('RGB')
g=lambda n:np.asarray(load(n).resize((180,240)).convert('L'),float)
if len(sys.argv)<6: print('0281 vs 0282 JPG',abs(g('IMG_0281.JPG')-g('IMG_0282.JPG')).mean(),' 0282 JPG vs jpeg',abs(g('IMG_0282.JPG')-g('IMG_0282.jpeg')).mean())
S=dict(line.split() for line in '''IMG_0281.JPG carved
IMG_0282.JPG print
IMG_0291.JPG gold
IMG_0296.JPG print
IMG_0490.jpeg plain
IMG_0495.jpeg gold
IMG_0808.jpeg carved
IMG_0950.JPG plain
IMG_1290.jpeg oval
IMG_1556.jpeg gold
IMG_1594.jpeg plain
IMG_1652.jpeg print
IMG_1715_2.jpeg oval
IMG_1726.jpeg carved
IMG_1749.jpeg gold
IMG_1806.jpeg plain
IMG_1870.jpeg carved
IMG_1914.jpeg oval
IMG_1915.jpeg print
IMG_1968.jpeg gold
IMG_2242.JPG carved
P1000679.jpeg gold
P1000773.jpeg plain
P1010355.JPG print
P1010505.jpeg oval
P1020418.jpg plain
P1020643.jpeg carved'''.splitlines())
crop={'IMG_1914.jpeg':(.8,.49,.55),'P1010505.jpeg':(.8,.5,.5)}   # aspect, centre x, centre y
if len(sys.argv)<6:   # add any 5th argument to redo only the ornaments
    items=[]
    def save(im,k):
        a=im.copy();a.thumbnail((1800,1800));a.save(f'{out}/{k}.webp',quality=84)
        t=im.copy();t.thumbnail((512,512));t.save(f'{out}/{k}-s.webp',quality=82)
    for n,f in S.items():
        im=load(n);k=os.path.splitext(n)[0]
        if n in crop:
            a,cx,cy=crop[n];W,H=im.size;h=H;w=int(h*a);x=int(min(max(cx*W-w/2,0),W-w));im=im.crop((x,0,x+w,h))
        save(im,k);items.append(dict(id=k,frame=f,aspect=round(im.width/im.height,4)))
    for n,f,at in(('IMG_0287','carved',.3),('IMG_0288','plain',5),('IMG_0289','gold',4.2)):
        v=f'{src}/{n}.MOV'
        subprocess.run([FF,'-v','error','-y','-i',v,'-map_metadata','-1','-c:v','libx264','-crf','25','-preset','slow','-maxrate','2500k','-bufsize','5000k','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart',f'{out}/{n}.mp4'],check=True)
        subprocess.run([FF,'-v','error','-y','-ss',str(at),'-i',v,'-frames:v','1',f'{out}/{n}.png'],check=True)
        im=Image.open(f'{out}/{n}.png').convert('RGB');save(im,n);os.remove(f'{out}/{n}.png')
        items.append(dict(id=n,frame=f,aspect=round(im.width/im.height,4),video=True))
    # spread the styles out so neighbours differ
    order=[];pool=items[:]
    while pool:
        i=next((i for i,x in enumerate(pool) if all(x['frame']!=y['frame'] for y in order[-2:])),0);order.append(pool.pop(i))
    open(f'{out}/../memories.js','w').write('// One line per picture. frame: carved | plain | gold | oval | print\nexport const memories = [\n'+''.join('  '+json.dumps(x)+',\n' for x in order)+'];\n')
