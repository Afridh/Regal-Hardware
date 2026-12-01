# Builds frontend/colours.html and frontend/colour-shades.js from template.html and shades-raw.txt (the paintdb.com listing).
#   python backend/tools/colour-studio/site.py <path to the sepos-web folder>
import io, os, sys, re
here = os.path.dirname(os.path.abspath(__file__))
repo = sys.argv[1]
t = io.open(os.path.join(here, 'template.html'), encoding='utf-8').read()

def rep(a, b, cnt=1):
    global t
    c = t.count(a)
    if c != cnt: print('MISS', c, a[:90]); sys.exit(1)
    t = t.replace(a, b)

# ---- the shades, in a file of their own (cached by the browser, kept out of the page)
raw = io.open(os.path.join(here, 'shades-raw.txt'), encoding='utf-8').read().split(';')
seen, out = set(), []
for row in raw:
    p = row.split('|')
    if len(p) != 3 or not re.match(r'^[0-9A-F]{6}$', p[2]): continue
    n = re.sub(r'-n$', '', re.sub(r'^AP\s+', '', p[0]), flags=re.I).strip(); c = p[1].strip()
    if not n or not c or any(ch in (n + c) for ch in '|;"<>\\') or c in ('MAROON', 'BLACK'): continue
    k = n + '|' + c
    if k in seen: continue
    seen.add(k); out.append(n + '|' + c + '|' + p[2])
io.open(os.path.join(repo, 'frontend', 'colour-shades.js'), 'w', encoding='utf-8', newline='\n').write(
    '/* Asian Paints shades for the Colour Studio (frontend/colours.html): name|code|hex;...  The names and codes are Asian Paints\';\n'
    '   the screen colours come from paintdb.com\'s listing and are approximate. Fetched 1 Dec 2026. */\n'
    'window.AP_SHADES="' + ';'.join(out) + '";\n')

# ---- the page
head = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Colour Studio | Regal Hardware, Kaduruwela</title>
<meta name="description" content="See your colour before we mix it. Ask our colour designer, match a colour from any photo, and try Asian Paints shades on your own wall. Regal Hardware, Kaduruwela.">
<meta name="theme-color" content="#16181C">
<link rel="icon" href="/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Instrument+Sans:wght@400;500;600&display=swap">
'''
rep('''<title>Regal Colour Studio</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Instrument+Sans:wght@400;500;600&display=swap">
''', head)
rep('*{box-sizing:border-box}\nbody{background:var(--bg);color:var(--ink);font:400 16px/1.5 var(--body)}',
    '*{box-sizing:border-box}\nhtml{-webkit-text-size-adjust:100%}\nbody{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.5 var(--body)}\n[hidden]{display:none!important}\nimg{max-width:100%}\n'
    '.top{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding-bottom:26px}\n.logo{display:flex;flex-direction:column;line-height:1;text-decoration:none;color:var(--on-show);margin-right:auto}\n'
    '.logo b{font:800 20px/1 var(--display);letter-spacing:.02em}.logo span{font-size:10px;font-weight:600;letter-spacing:.3em;color:var(--show-mut);margin-top:4px}\n'
    '.top a.lnk{min-height:44px;display:inline-flex;align-items:center;padding:0 16px;border-radius:22px;color:var(--on-show);text-decoration:none;font-weight:600;font-size:14.5px;border:1px solid rgba(255,255,255,.2)}\n'
    '.top a.lnk.solid{background:#A31D24;border-color:#A31D24;color:#fff}\n.btn.wa{background:#1F8A55;border-color:#1F8A55;color:#fff;text-decoration:none;justify-content:center}\n'
    '.foot{border-top:1px solid var(--line);padding-block:20px 30px;font-size:13.5px;color:var(--mut);display:flex;gap:14px;flex-wrap:wrap;justify-content:space-between}\n.foot a{color:inherit}')
rep('</style>\n\n<header class="band">\n  <div class="inner">\n    <span class="shop">Regal Hardware, Kaduruwela</span>',
    '</style>\n</head>\n<body>\n<header class="band">\n  <div class="inner">\n    <nav class="top" aria-label="Regal Hardware">\n      <a class="logo" href="/" aria-label="Regal Hardware home"><b>REGAL</b><span>HARDWARE</span></a>\n'
    '      <a class="lnk" href="/#/shop">Shop online</a>\n      <a class="lnk solid" href="tel:+94772222259">Call 077 222 22 59</a>\n    </nav>\n    <span class="shop">Colour Studio, Kaduruwela</span>')
rep('''      <button class="btn pri" id="copy" type="button">Copy the list for the shop</button>''',
    '''      <a class="btn wa" id="wa" href="https://wa.me/94772222259" target="_blank" rel="noopener">Send my shades on WhatsApp</a>
      <button class="btn" id="copy" type="button">Copy the list</button>''')
rep('''<p class="note">Send the list by WhatsApp to 077 222 22 59 or show it at the counter. Colours on a screen are a guide only: check the shade card in the shop before we mix. Shade names and codes are Asian Paints'; the screen colours here come from an online paint database and are approximate.</p>''',
    '''<p class="note">Send the list to us on WhatsApp or show it at the counter, and we mix it while you wait. Colours on a screen are a guide only: check the shade card in the shop before we mix.</p>''')
rep('  $("copy").disabled=!picks.length; $("listtxt").hidden=true; $("copied").textContent="";',
    '  $("copy").disabled=!picks.length; $("listtxt").hidden=true; $("copied").textContent="";\n  $("wa").href="https://wa.me/94772222259?text="+encodeURIComponent(picks.length?listText():"Hello Regal Hardware, I would like help choosing a paint colour.");')
rep('var done=function(){$("copied").textContent="Copied. Paste it into WhatsApp."};', 'var done=function(){$("copied").textContent="Copied."};')
rep('var RAW="/*SHADES*/";', 'var RAW=window.AP_SHADES||"";')
rep('<script>\n(function(){\n"use strict";', '<script src="/colour-shades.js"></script>\n<script>\n(function(){\n"use strict";')
rep('''  {title:"Fresh and bright",why:"Pale green reads clean in daylight, with one leaf-green wall for life.",main:"#D0E5B2",accent:"#6F8D6E",trim:"#F3F2EC"}];''',
    '''  {title:"Fresh and bright",why:"Pale green reads clean in daylight, with one leaf-green wall for life.",main:"#D0E5B2",accent:"#6F8D6E",trim:"#F3F2EC"},
  {title:"Soft sunshine",why:"A gentle yellow lifts a dull room without glare, grounded by a warm grey wall.",main:"#FCECB3",accent:"#A0A19F",trim:"#F6F3E8"},
  {title:"Clean and modern",why:"Light grey walls with one charcoal wall look smart and hide marks well.",main:"#D6D5CF",accent:"#5E6363",trim:"#F3F2EC"},
  {title:"Playful and kind",why:"Soft lilac is cheerful for a child and still restful, with a pink wall for fun.",main:"#E1DBE5",accent:"#EBAEC7",trim:"#F3F2EC"}];''')
rep('''  return (Array.isArray(list)?list:[]).slice(0,3).map(''', '''  return (Array.isArray(list)?list:[]).slice(0,6).map(''')

# the designer: the shop's own server answers (it holds the key); with it off, the ready-made schemes stand alone
a = t.index('var sample=null,canImages=false,ctl=null;'); b = t.index('// ---------- tabs')
ai = r'''var aiOn=false,ctl=null;
function busy(on){$("aigo").disabled=on;$("aistop").hidden=!on;$("aithink").hidden=!on}
$("aistop").addEventListener("click",function(){if(ctl)ctl.abort()});
function roomJpeg(){ // the room as the page holds it, small enough to send
  if(isSample||!orig)return "";var W=wc.width,H=wc.height,k=Math.min(1,1024/Math.max(W,H)),c=document.createElement("canvas");c.width=Math.round(W*k);c.height=Math.round(H*k);
  var tmp=document.createElement("canvas");tmp.width=W;tmp.height=H;tmp.getContext("2d").putImageData(orig,0,0);c.getContext("2d").drawImage(tmp,0,0,c.width,c.height);
  try{return c.toDataURL("image/jpeg",0.82)}catch(e){return ""}
}
$("aigo").addEventListener("click",function(){
  var q=$("aiq").value.trim().slice(0,400),img=roomJpeg();
  if(!q&&!img){$("aisaid").textContent="Write a few words about the room first, or press one of the examples.";$("aiq").focus();return}
  ctl=new AbortController();busy(true);$("aisaid").textContent="";
  fetch("/api/colour/design",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({q:q,image:img||undefined}),signal:ctl.signal})
   .then(function(r){return r.json().catch(function(){return {}}).then(function(j){return {ok:r.ok,j:j}})})
   .then(function(x){
     if(!x.ok){$("aisaid").textContent=String((x.j&&x.j.error)||"The designer could not be reached just now. Try again in a moment.").slice(0,220);return}
     var got=toSchemes(x.j.schemes).slice(0,3);
     if(!got.length){$("aisaid").textContent="The answer came back muddled. Press Design my colours again.";return}
     schemes=got;aiWalls=img&&Array.isArray(x.j.walls)?x.j.walls.filter(function(p){return p&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1}).slice(0,3).map(function(p){return {x:+p.x,y:+p.y,role:p.role==="accent"?"accent":"main"}}):[];
     $("aihead").textContent="The designer's three schemes for you";drawSchemes();
     $("aisaid").textContent="Done. Each colour is the closest shade we can mix. Press See it on the room.";
     var h=$("aihead");if(h.scrollIntoView)h.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"});
   },function(e){$("aisaid").textContent=e&&e.name==="AbortError"?"":"No connection just now. Check the internet and try again."})
   .then(function(){busy(false)});
});
(function(){ // the live designer shows only when the shop has switched it on; the ready-made schemes always work
  var off=function(){$("aiform").hidden=true;$("aiwhat").textContent="Six schemes our customers like, each with the shades to ask for. Press one to see it on the room, or ask us for advice on WhatsApp.";$("t-ai").textContent="Colour schemes";$("aititle").textContent="Colour schemes ready to use"};
  off();
  fetch("/api/colour/ready").then(function(r){return r.json()}).then(function(j){if(j&&j.ai){aiOn=true;$("aiform").hidden=false;$("t-ai").textContent="Ask the colour designer";$("aititle").textContent="Tell us about the room. Get three colour schemes.";$("aiwhat").textContent="Our AI designer reads what you write, looks at your photo if you add one, and picks real shades we can mix: one for the walls, one for a feature wall, one for the ceiling and trim."}},function(){});
})();

'''
t = t[:a] + ai + t[b:]
rep('<h2>Tell us about the room. Get three colour schemes.</h2>', '<h2 id="aititle">Tell us about the room. Get three colour schemes.</h2>')
rep('<div class="ask">', '<div class="ask" id="aiform">')
rep('accept="image/jpeg,image/png,image/webp"></label>', 'accept="image/*"></label>')
rep('$("aiphoto").textContent="Your photo is added. The designer will look at it."', '$("aiphoto").textContent="Your photo is added. The designer will look at it."')
t = t.rstrip() + '''
<footer class="inner foot"><span>Regal Hardware, 748 Main Street, Kaduruwela. Asian Paints shades mixed in store.</span><span>Shade names and codes are Asian Paints'. Screen colours are approximate. <a href="/">Back to the shop</a></span></footer>
</body>
</html>
'''
if 'window.claude' in t or 'sample.json' in t: print('artifact code left behind'); sys.exit(1)
io.open(os.path.join(repo, 'frontend', 'colours.html'), 'w', encoding='utf-8', newline='\n').write(t)
print('shades', len(out), 'page bytes', len(t))
