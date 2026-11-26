"""พาเลตต์หมอด่วน + ตัวคำนวณคอนทราสต์ WCAG"""
def _lin(c):
    c/=255
    return c/12.92 if c<=0.03928 else ((c+0.055)/1.055)**2.4
def lum(h):
    h=h.lstrip('#'); r,g,b=[int(h[i:i+2],16) for i in (0,2,4)]
    return 0.2126*_lin(r)+0.7152*_lin(g)+0.0722*_lin(b)
def contrast(a,b):
    la,lb=lum(a),lum(b)
    if la<lb: la,lb=lb,la
    return (la+0.05)/(lb+0.05)

TEAL='#23C0B6'; MINT='#6BE2A8'
TEAL_D='#0E8F87'; TEAL_DD='#0B7C75'
INK='#0B3B38'; AMBER='#FFC24B'; BG='#F3FBF9'; WHITE='#FFFFFF'
if __name__=='__main__':
    for a,b in [('#FFFFFF',TEAL),('#FFFFFF',MINT),('#FFFFFF',TEAL_D),('#FFFFFF',TEAL_DD),
                (INK,TEAL),(INK,MINT),(INK,AMBER),(INK,BG),(INK,'#FFFFFF'),(TEAL_D,'#FFFFFF'),(TEAL_D,BG),(TEAL_DD,BG),
                ('#FFFFFF','#14A08F'),('#FFFFFF','#129A8F'),('#FFFFFF','#0F8F86'),('#FFFFFF','#18A89B'),('#FFFFFF','#3DBE95'),
                ('#FFFFFF','#11968B'),('#FFFFFF','#0A6B66'),(AMBER,INK),(AMBER,'#FFFFFF'),('#5A7F7B',BG),('#4A6B68',BG),('#3F615E','#FFFFFF')]:
        print(a,b,round(contrast(a,b),2))
