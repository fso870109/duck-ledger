# 新功能畫面截圖（本機伺服器 + 種好資料）：python3 test/ui/shot2.py [輸出資料夾]
import json, subprocess, time, sys, os
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shot2'; os.makedirs(OUT, exist_ok=True)
srv = subprocess.Popen(['node', os.path.join(os.path.dirname(__file__), '../../server.js')], env=dict(os.environ, PORT='18798', SYNC_SECRET='x'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
SEED = """(() => { const n = new Date(), p=(x)=>String(x).padStart(2,'0'); const d0 = n.getFullYear()+'-'+p(n.getMonth()+1); const E = {}; let i = 0;
 const add=(c,nm,a,by,day)=>{ i++; E['e'+i+'xxxx']={id:'e'+i+'xxxx',a,c,n:nm,d:d0+'-'+p(day||1+(i%Math.min(n.getDate(),27)||1)),t:'12:'+p(i%60),u:i,by}; };
 add('餐飲美食','午餐 #公司',120,'老公');add('餐飲美食','咖啡',60,'老婆');add('餐飲美食','晚餐',480,'老婆');add('交通出行','捷運',40,'老公');add('生活購物','超市',2680,'老婆');add('居家帳單','電費',1850,'老公');add('娛樂休閒','電影 #私人',560,'老公');add('醫療保健','牙醫',1200,'老婆');add('餐飲美食','火鍋 #聚餐',1480,'老公');
 const docs = {}; const J=(o)=>JSON.stringify(o);
 docs['b_main']={id:'b_main',u:5,j:J({t:12000,c:{'餐飲美食':3000,'生活購物':2000}})};
 docs['g_trip0001']={id:'g_trip0001',u:6,j:J({n:'全家旅行',t:60000,dl:'2027-06'})};
 docs['h_trip0001_aaaaaa']={id:'h_trip0001_aaaaaa',u:7,j:J({g:'g_trip0001',a:12000,by:'老公',d:d0+'-02'})};
 docs['h_trip0001_bbbbbb']={id:'h_trip0001_bbbbbb',u:8,j:J({g:'g_trip0001',a:8000,by:'老婆',d:d0+'-03'})};
 localStorage.setItem('duck.ledger.v1', JSON.stringify({room:null,name:'老公',welcomed:true,since:0,dirty:{},set:{remind:true,remindAt:'00:00'},entries:E,docs})); })();"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); pg = c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("if(!localStorage.getItem('duck.ledger.v1')){" + SEED + "}")
    pg.goto('http://127.0.0.1:18798/'); pg.wait_for_selector('.tools'); pg.wait_for_timeout(600)
    def shot(n, full=False): pg.wait_for_timeout(500); pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
    shot('home', True)
    for v in ['report', 'split', 'goals', 'records', 'me']:
        pg.evaluate(f"document.querySelector('.tabs [data-v=home]').click()"); pg.wait_for_timeout(300)
        pg.evaluate(f"document.querySelector('.tool[data-v=\"{v}\"]') ? document.querySelector('.tool[data-v=\"{v}\"]').click() : document.querySelector('.tabs [data-v={v}]').click()"); shot(v, True)
    pg.evaluate("document.querySelector('.tabs [data-v=home]').click()"); pg.wait_for_timeout(300)
    pg.click('.tool[data-act=budget]'); shot('budget-sheet'); pg.click('#sheet .x')
    pg.evaluate("window.__duck.ui.rep.mode='y'; document.querySelector('.tool[data-v=report]') || 0"); pg.evaluate("document.querySelector('.tabs [data-v=rank]').click()"); pg.wait_for_timeout(300); pg.evaluate("window.__duck.ui.view='report'; window.__duck.ui.rep.mode='y'; document.querySelector('.tabs [data-v=report]')||0"); 
    print('errors:', errs); b.close()
srv.kill()
