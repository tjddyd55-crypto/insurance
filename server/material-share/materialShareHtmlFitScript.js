/**
 * Shared viewport probes + base-width detection (ES5). Used by platform fit script and thumb evaluate.
 */
export const MATERIAL_SHARE_HTML_FIT_DETECTION_CORE = `var PROBE_A=360,PROBE_B=2400,MIN_BASE=240,EPS=1;
function parsePx(v){
  var n=parseFloat(v);
  return isNaN(n)?0:n;
}
function isSupportNoticeNode(el){
  if(!el||el.nodeType!==1){return false;}
  if(el.id==='onefc-ms-support-notice'){return true;}
  var n=document.getElementById('onefc-ms-support-notice');
  if(n&&n.contains&&n.contains(el)){return true;}
  return false;
}
function isInFlowVisible(el){
  if(!el||el.nodeType!==1){return false;}
  if(el===document.body||el===document.documentElement){return false;}
  if(isSupportNoticeNode(el)){return false;}
  var cs=window.getComputedStyle(el);
  if(!cs||cs.display==='none'||cs.visibility==='hidden'){return false;}
  var pos=cs.position;
  if(pos==='fixed'||pos==='absolute'){return false;}
  var r=el.getBoundingClientRect();
  if(r.width<0.5&&r.height<0.5){return false;}
  return true;
}
function bodyBorderBoxWidth(){
  var b=document.body;
  if(!b){return 0;}
  return b.getBoundingClientRect().width;
}
function bodyMarginsAtProbe(){
  var b=document.body;
  if(!b){return 0;}
  var cs=window.getComputedStyle(b);
  var rectW=bodyBorderBoxWidth();
  var rawMl=parsePx(cs.marginLeft);
  var rawMr=parsePx(cs.marginRight);
  var probeW=document.documentElement.clientWidth||window.innerWidth||0;
  var autoCenter=Math.abs(rawMl-rawMr)<=EPS&&probeW>0&&rectW<probeW-EPS;
  if(autoCenter){return 0;}
  return Math.max(0,rawMl)+Math.max(0,rawMr);
}
function bodyUnionHorizontalExtra(){
  var b=document.body;
  if(!b){return 0;}
  var cs=window.getComputedStyle(b);
  var pad=parsePx(cs.paddingLeft)+parsePx(cs.paddingRight);
  return pad+bodyMarginsAtProbe();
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
function setHtmlProbe(html,probe){
  html.style.width=probe+'px';
  html.style.minWidth=probe+'px';
  html.style.maxWidth=probe+'px';
}
function bfsInFlowNodes(maxDepth,maxNodes){
  var b=document.body;
  var out=[];
  if(!b){return out;}
  var q=[];
  var i;
  for(i=0;i<b.children.length;i++){q.push({el:b.children[i],depth:0});}
  var head=0;
  while(head<q.length&&out.length<maxNodes){
    var item=q[head++];
    var el=item.el;
    if(isSupportNoticeNode(el)){continue;}
    if(!isInFlowVisible(el)){continue;}
    out.push({el:el,depth:item.depth});
    if(item.depth>=maxDepth){continue;}
    var ch=el.children;
    for(i=0;i<ch.length;i++){
      q.push({el:ch[i],depth:item.depth+1});
    }
  }
  return out;
}
function nestedStableContentWidth(){
  var nodes=bfsInFlowNodes(4,200);
  if(!nodes.length){return 0;}
  var html=document.documentElement;
  var prevW=html.style.width;
  var prevMin=html.style.minWidth;
  var prevMax=html.style.maxWidth;
  var widthsA=[],widthsB=[],heightsB=[],depths=[],i;
  setHtmlProbe(html,PROBE_A);
  for(i=0;i<nodes.length;i++){
    widthsA.push(nodes[i].el.getBoundingClientRect().width);
    depths.push(nodes[i].depth);
  }
  setHtmlProbe(html,PROBE_B);
  var bodyScrollH=document.body?document.body.scrollHeight:0;
  for(i=0;i<nodes.length;i++){
    var rB=nodes[i].el.getBoundingClientRect();
    widthsB.push(rB.width);
    heightsB.push(rB.height);
  }
  html.style.width=prevW;
  html.style.minWidth=prevMin;
  html.style.maxWidth=prevMax;
  var bestW=0;
  var bestDepth=999;
  var bestH=0;
  for(i=0;i<nodes.length;i++){
    var wA=widthsA[i];
    var wB=widthsB[i];
    if(Math.abs(wA-wB)>EPS||wA<MIN_BASE){continue;}
    if(bodyScrollH>0&&heightsB[i]<bodyScrollH*0.5){continue;}
    var depth=depths[i];
    var height=heightsB[i];
    if(depth<bestDepth||(depth===bestDepth&&height>bestH)||(depth===bestDepth&&height===bestH&&wA>bestW)){
      bestDepth=depth;
      bestH=height;
      bestW=wA;
    }
  }
  return bestW;
}
function widthsEqual(a,b){
  return Math.abs(a-b)<=EPS;
}
function detectBaseWidth(){
  var html=document.documentElement;
  var prevW=html.style.width;
  var prevMin=html.style.minWidth;
  var prevMax=html.style.maxWidth;
  var bodyA,bodyB,unionA,unionB,bodyExtra,unionExtra;
  setHtmlProbe(html,PROBE_A);
  bodyA=bodyBorderBoxWidth();
  unionA=childrenUnionWidth();
  setHtmlProbe(html,PROBE_B);
  bodyB=bodyBorderBoxWidth();
  unionB=childrenUnionWidth();
  bodyExtra=bodyMarginsAtProbe();
  unionExtra=bodyUnionHorizontalExtra();
  html.style.width=prevW;
  html.style.minWidth=prevMin;
  html.style.maxWidth=prevMax;
  if(widthsEqual(bodyA,bodyB)&&bodyB>=MIN_BASE){return bodyB+bodyExtra;}
  if(widthsEqual(unionA,unionB)&&unionB>=MIN_BASE){return unionB+unionExtra;}
  var nested=nestedStableContentWidth();
  if(nested>=MIN_BASE){return nested+unionExtra;}
  return null;
}`

/**
 * Playwright page.evaluate snippet — returns number | null (no user document scripts required).
 */
export const MATERIAL_SHARE_HTML_DETECT_BASE_WIDTH_EVAL = `(function(){
${MATERIAL_SHARE_HTML_FIT_DETECTION_CORE}
return detectBaseWidth();
})()`

/**
 * ONE FC platform viewport-fit script (ES5). Injected at serve time only; never stored in R2.
 * CSP script-src hash must match this exact string (UTF-8).
 */
export const MATERIAL_SHARE_HTML_FIT_SCRIPT = `(function(){
${MATERIAL_SHARE_HTML_FIT_DETECTION_CORE}
var rafId=0;
var noticeHidden=false;
function debouncedRun(){
  if(rafId){cancelAnimationFrame(rafId);}
  rafId=requestAnimationFrame(function(){rafId=0;runFit();});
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