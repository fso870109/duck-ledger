# 視覺比對用：只在本機伺服器放「範例數字」（對照設計圖），不會碰線上資料
import json, subprocess, sys, os, time
from playwright.sync_api import sync_playwright
out=sys.argv[1]; view=sys.argv[2] if len(sys.argv)>2 else 'home'; PORT=int(os.environ.get('SHOT_PORT','18792'))
env=dict(os.environ,PORT=str(PORT),SYNC_SECRET='x'); env.pop('REDIS_URL',None)
srv=subprocess.Popen(['node','server.js'],env=env,stdout=subprocess.DEVNULL)
time.sleep(1.2)
def e(i,d,t,c,n,a): return dict(id='s%03d'%i,d=d,t=t,c=c,n=n,a=a,by='',u=1000+i)
E=[e(1,'2026-11-26','12:30','餐飲美食','午餐·便當',120),e(2,'2026-11-20','12:00','餐飲美食','餐廳',8640),
 e(3,'2026-11-25','19:20','生活購物','超市採買',680),e(4,'2026-11-10','10:00','生活購物','家用',3640),
 e(5,'2026-11-05','08:00','交通出行','加油',5420),e(6,'2026-11-08','20:00','娛樂休閒','電影',3210),e(7,'2026-11-12','20:00','其他支出','醫藥',6940),
 e(8,'2026-10-15','12:00','其他支出','上月',32550)]
docs={}
if os.environ.get('SEED')=='quick':
    E=[]; n=0
    def add(cat,note,amt,days):
        global n
        for d in days:
            n+=1; E.append(e(n,'2026-11-%02d'%d,'12:%02d'%(n%60),cat,note,amt))
    add('餐飲美食','午餐',120,[26,25,24,23,20,19]); add('餐飲美食','咖啡',60,[26,25,23,20]); add('交通出行','捷運',40,[26,25,24,23,20])
    add('生活購物','超市',680,[22,15,8]); add('交通出行','加油',1200,[21,7]); add('餐飲美食','早餐',50,[26,25,24]); add('居家帳單','水費',450,[10,9]); add('寵物','小花飼料',380,[18,3]); add('娛樂休閒','電影',320,[14,2])
if os.environ.get('SEED')=='multi':
    E=[e(1,'2026-11-26','12:30','餐飲美食','午餐·便當',120),e(2,'2026-11-20','12:00','餐飲美食','餐廳',4640),
     e(3,'2026-11-25','19:20','生活購物','超市採買',680),e(4,'2026-11-10','10:00','房貸／房租','房貸',23000),
     e(5,'2026-11-05','08:00','交通出行','加油',1420),e(6,'2026-11-08','20:00','娛樂休閒','電影',510),e(7,'2026-11-12','20:00','稅費','房屋稅',6500),
     e(8,'2026-11-13','20:00','保險','保費',12000),e(9,'2026-11-14','20:00','居家帳單','水費',450),e(10,'2026-11-14','21:00','居家帳單','電費',1800),
     e(11,'2026-11-15','21:00','孩子教育','安親班',6000),e(12,'2026-11-16','21:00','醫療保健','看診',150),e(13,'2026-10-15','12:00','其他支出','上月',32550)]
    import json as _j
    docs={'r_land1':dict(id='r_land1',u=5,j=_j.dumps(dict(n='地價稅',a=0,c='稅費',f='y',m=11,d=30,lead=29,on=True,s='2026-11-01',sk=[],src='land-tax'),ensure_ascii=False)),
          'r_mort1':dict(id='r_mort1',u=6,j=_j.dumps(dict(n='管理費',a=2500,c='房貸／房租',f='m',d=25,lead=7,on=True,s='2026-01-01',sk=[],src='mgmt'),ensure_ascii=False))}
S=dict(room=None,name='',entries={x['id']:x for x in E},docs=docs,since=0,dirty={},set={},welcomed=True)
init="""
(()=>{const fixed=new Date('2026-11-27T12:40:00').getTime(); const RD=Date; 
class D extends RD{constructor(...a){ if(a.length===0) super(fixed); else super(...a);} static now(){return fixed;}}
window.Date=D; localStorage.setItem('duck.ledger.v1', %s);})();
""" % json.dumps(json.dumps(S))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':390,'height':847},device_scale_factor=2)
    pg.add_init_script(init)
    pg.goto('http://127.0.0.1:%d/'%PORT); pg.wait_for_timeout(900)
    if view!='home': pg.click('[data-act=tab][data-v=%s]'%view); pg.wait_for_timeout(300)
    pg.screenshot(path=out); b.close()
srv.terminate()
