# 視覺比對用：只在本機伺服器放「範例數字」（對照設計圖），不會碰線上資料
import json, subprocess, sys, os, time
from playwright.sync_api import sync_playwright
PORT=18792; out=sys.argv[1]; view=sys.argv[2] if len(sys.argv)>2 else 'home'
env=dict(os.environ,PORT=str(PORT),SYNC_SECRET='x'); env.pop('REDIS_URL',None)
srv=subprocess.Popen(['node','server.js'],env=env,stdout=subprocess.DEVNULL)
time.sleep(1.2)
def e(i,d,t,c,n,a): return dict(id='s%03d'%i,d=d,t=t,c=c,n=n,a=a,by='',u=1000+i)
E=[e(1,'2026-11-26','12:30','餐飲美食','午餐·便當',120),e(2,'2026-11-20','12:00','餐飲美食','餐廳',8640),
 e(3,'2026-11-25','19:20','生活購物','超市採買',680),e(4,'2026-11-10','10:00','生活購物','家用',3640),
 e(5,'2026-11-05','08:00','交通出行','加油',5420),e(6,'2026-11-08','20:00','娛樂休閒','電影',3210),e(7,'2026-11-12','20:00','其他支出','醫藥',6940),
 e(8,'2026-10-15','12:00','其他支出','上月',32550)]
S=dict(room=None,name='',entries={x['id']:x for x in E},since=0,dirty={},set={},welcomed=True)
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
