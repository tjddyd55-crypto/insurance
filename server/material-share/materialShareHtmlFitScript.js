/**
 * ONE FC platform viewport-fit script (ES5). Injected at serve time only; never stored in R2.
 * CSP script-src hash must match this exact string (UTF-8).
 */
export const MATERIAL_SHARE_HTML_FIT_SCRIPT = `(function(){
var PROBE_A=360,PROBE_B=2400,MIN_BASE=240,EPS=1;
var rafId=0;
var noticeHidden=false;
function debouncedRun(){
  if(rafId){cancelAnimationFrame(rafId);}
  rafId=requestAnimationFrame(function(){rafId=0;runFit();});
}
function parsePx(v){
  var n=parseFloat(v);
  return isNaN(n)?0:n;
}
function bodyMarginBoxWidth(){
  var b=document.body;
  if(!b){return 0;}
  var r=b.getBoundingClientRect();
  var cs=window.getComputedStyle(b);
  return r.width+parsePx(cs.marginLeft)+parsePx(cs.marginRight);
}
function isInFlowVisible(el){
  if(!el||el.nodeType!==1){return false;}
  if(el===document.body||el===document.documentElement){return false;}
  var cs=window.getComputedStyle(el);
  if(!cs||cs.display==='none'||cs.visibility==='hidden'){return false;}
  var pos=cs.position;
  if(pos==='fixed'||pos==='absolute'){return false;}
  var r=el.getBoundingClientRect();
  if(r.width<0.5&&r.height<0.5){return false;}
  return true;
}
function childrenUnionWidth(){
  var b=document.body;
  if(!b){return 0;}
  var kids=b.children;
  var i,minL=Infinity,maxR=-Infinity;
  for(i=0;i<kids.length;i++){
    var el=kids[i];
    if(!isInFlowVisible(el)){continue;}
    var r=el.getBoundingClientRect();
    if(r.left<minL){minL=r.left;}
    if(r.right>maxR){maxR=r.right;}
  }
  if(minL===Infinity){return 0;}
  return maxR-minL;
}
function probeLayout(){
  var html=document.documentElement;
  var prevW=html.style.width;
  var prevMin=html.style.minWidth;
  var prevMax=html.style.maxWidth;
  var out={bodyA:0,bodyB:0,unionA:0,unionB:0};
  function measure(probe){
    html.style.width=probe+'px';
    html.style.minWidth=probe+'px';
    html.style.maxWidth=probe+'px';
    return {body:bodyMarginBoxWidth(),union:childrenUnionWidth()};
  }
  var mA=measure(PROBE_A);
  var mB=measure(PROBE_B);
  out.bodyA=mA.body;out.bodyB=mB.body;out.unionA=mA.union;out.unionB=mB.union;
  html.style.width=prevW;
  html.style.minWidth=prevMin;
  html.style.maxWidth=prevMax;
  return out;
}
function widthsEqual(a,b){
  return Math.abs(a-b)<=EPS;
}
function detectBaseWidth(){
  var p=probeLayout();
  if(widthsEqual(p.bodyA,p.bodyB)&&p.bodyA>=MIN_BASE){return p.bodyA;}
  if(widthsEqual(p.unionA,p.unionB)&&p.unionA>=MIN_BASE){
    var b=document.body;
    var cs=b?window.getComputedStyle(b):null;
    var pad=0;
    if(cs){pad=parsePx(cs.paddingLeft)+parsePx(cs.paddingRight)+parsePx(cs.marginLeft)+parsePx(cs.marginRight);}
    return p.unionA+pad;
  }
  return null;
}
function hasWidthMediaQueries(){
  var sheets=document.styleSheets;
  var i,j;
  for(i=0;i<sheets.length;i++){
    try{
      var rules=sheets[i].cssRules||sheets[i].rules;
      if(!rules){continue;}
      for(j=0;j<rules.length;j++){
        var rule=rules[j];
        if(rule.type===CSSRule.MEDIA_RULE||rule.constructor&&rule.constructor.name==='CSSMediaRule'){
          var ct=rule.conditionText||rule.media&&rule.media.mediaText||'';
          if(/width/i.test(ct)){return true;}
        }
      }
    }catch(e){}
  }
  return false;
}
function round4(n){return Math.round(n*10000)/10000;}
function runFit(){
  var html=document.documentElement;
  var body=document.body;
  if(!body){return;}
  body.style.zoom='';
  var B=detectBaseWidth();
  var mode='none';
  var z=1;
  if(B!=null){
    var mq=hasWidthMediaQueries();
    mode=mq?'shrink-only':'fit';
    var V=html.clientWidth||window.innerWidth||B;
    z=V/B;
    if(mode==='shrink-only'&&z>1){z=1;}
    z=round4(z);
    if(z>0&&z!==1){body.style.zoom=String(z);}
    else if(z===1){body.style.zoom='';}
    var sw=html.scrollWidth;
    var cw=html.clientWidth;
    if(sw>cw+1&&z>0){
      var z2=round4(z*(cw/sw));
      if(z2>0&&z2<z){z=z2;body.style.zoom=String(z);}
    }
  }
  html.setAttribute('data-onefc-fit',mode);
  if(B!=null){html.setAttribute('data-onefc-base',String(Math.round(B)));}
  else{html.removeAttribute('data-onefc-base');}
  html.setAttribute('data-onefc-zoom',String(z));
}
function afterAssets(){
  debouncedRun();
  if(document.fonts&&document.fonts.ready){
    document.fonts.ready.then(debouncedRun).catch(function(){});
  }
  var imgs=document.images;
  var pending=0;
  var i;
  for(i=0;i<imgs.length;i++){
  if(!imgs[i].complete){pending++;}
  }
  if(!pending){return;}
  var left=pending;
  function done(){left--;if(left<=0){debouncedRun();}}
  for(i=0;i<imgs.length;i++){
    if(!imgs[i].complete){
      imgs[i].addEventListener('load',done);
      imgs[i].addEventListener('error',done);
    }
  }
}
function bindNotice(){
  document.addEventListener('click',function(ev){
    var t=ev.target;
    if(!t||!t.getAttribute){return;}
    if(t.getAttribute('data-onefc-notice-close')==='1'){
      var n=document.getElementById('onefc-ms-support-notice');
      if(n){n.style.display='none';}
      noticeHidden=true;
      ev.preventDefault();
    }
  });
}
function init(){
  bindNotice();
  runFit();
  afterAssets();
  window.addEventListener('resize',debouncedRun,false);
  window.addEventListener('orientationchange',debouncedRun,false);
  if(window.visualViewport){
    window.visualViewport.addEventListener('resize',debouncedRun);
  }
}
if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',init);
}else{init();}
window.addEventListener('load',debouncedRun,false);
})();`