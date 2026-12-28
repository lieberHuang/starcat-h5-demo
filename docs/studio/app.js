import {artDefaults,artFields,artPresets,imageSizes,imageQualities,writeArt,writeSceneImage} from './art.mjs';
import {studioFetch,addStudioLogout,generationPage,setStudioImage} from './studio-connection.js';
import {openPlaytest} from './open-playtest.js';
import {reviewRepair} from './repair-review.js';
import {showPlanetAudit} from './planet-audit.js';
const $ = id => document.getElementById(id);
const state = { cloud:false, token:'',template:'',draft:null,list:{drafts:[],planets:[]},result:null,tab:'scene',scene:'',play:null,busy:false,validation:0,imageStatus:{configured:false,models:[],active:null},jobs:[],imageInputs:new Map() };
let planets = [];
let selectedPlanet = null;
let showLegacy = false;
const el = (tag, cls, text) => { const n=document.createElement(tag); if(cls)n.className=cls; if(text!==undefined)n.textContent=text; return n; };
const button = (text, action, cls='') => { const b=el('button',cls,text); b.addEventListener('click',action); return b; };
let toastTimer,previewTimer,imagePollTimer;
let referenceTarget=null;
let leavingForOutline=false;
function toast(message,error=false) { $('toast').textContent=message; $('toast').className='toast'+(error?' error':''); $('toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,error?9000:5000); }
async function api(url,body,method='POST') {
  const response=await studioFetch(url,body===undefined?{}:{method,headers:{'Content-Type':'application/json','X-Studio-Token':state.token},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error || '请求失败');
  return result;
}
const dirty=()=>state.draft && $('editor').value!==state.draft.markdown;
function openPublishedPlaytest(id,revision) {
  openPlaytest('./api/playtest/'+encodeURIComponent(id)+'/'+encodeURIComponent(revision),toast);
}
function status() {
  $('save-status').textContent=dirty()?'● 编辑尚未保存':state.draft?(state.draft.publishedRevision===state.draft.revision?'已保存 · 与游戏发布版本一致':'已保存草稿 · 尚有内容未发布'):'请选择章节';
  $('save-status').classList.toggle('dirty',Boolean(dirty()));
  for(const id of ['save','export','validate','art-settings'])$(id).disabled=!state.draft || state.busy;
  $('publish').disabled=!state.draft || state.busy || dirty() || !state.result?.ok;
  $('play-published').hidden=!state.draft?.publishedRevision;
  $('play-published').disabled=state.busy;
  $('play-chapter').disabled=state.busy || dirty() || !state.result?.ok;
  $('new-planet').disabled=state.busy || !state.token;
  $('attach-chapter').disabled=state.busy || !(availableChapters().length || selectedPlanet?.hasOutline && selectedPlanet.chapters.length);
  $('play-planet-header').hidden=!selectedPlanet;
  $('play-planet-header').disabled=$('play-planet').disabled=state.busy || !(selectedPlanet?.hasOutline || selectedPlanet?.chapters.length);
  $('planet-roles').disabled=state.busy || !selectedPlanet;
  $('planet-audit').disabled=state.busy || !selectedPlanet;
  const repair=$('repair-chapter');
  if(repair) repair.disabled=state.busy || !state.result || !state.imageStatus.assistant?.configured;
  for(const id of ['new','import'])$(id).disabled=state.busy;
  $('editor').readOnly=!state.draft || state.busy;
  document.querySelectorAll('[data-reference-action], #preview select').forEach(control=>control.disabled=state.busy||control.dataset.referenceFull==='true');
  document.querySelectorAll('[data-image-action]').forEach(control=>control.disabled=state.busy||(control.dataset.imageAction==='generate'&&Boolean(state.imageStatus.active)));
  $('ai-settings').textContent=state.imageStatus.assistant?.configured?'AI · DeepSeek':('AI 连接 · '+(state.imageStatus.configured?'已配置':'未配置'));
  $('ai-settings').disabled=state.busy;
}
function modal(title,nodes,actions=[]) {
  $('modal-title').textContent=title; $('modal-content').replaceChildren(...nodes); $('modal-actions').replaceChildren(...actions);
  if(!$('modal').open)$('modal').showModal();
}
function confirmAction(title,text,action,label='继续') {
  modal(title,[el('p','',text)],[button('取消',()=>$('modal').close()),button(label,async()=>{ $('modal').close(); await guarded(action); },'primary')]);
}
async function guarded(action) {
  if(state.busy)return;
  state.busy=true; status();
  try { await action(); } catch(e) { toast(e.message,true); } finally { state.busy=false; status(); }
}
function download(text,name) {
  const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
  const a=el('a'); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function list() {
  [state.list,planets]=await Promise.all([api('./api/chapters'),api('./api/planets')]);
  if(selectedPlanet) selectedPlanet=planets.find(planet=>planet.id===selectedPlanet.id) || null;
  renderList();
}
const planetParam = () => selectedPlanet ? 'planet='+encodeURIComponent(selectedPlanet.id) : '';
function generationLink(query='') {
  return generationPage+'?'+[planetParam(),query].filter(Boolean).join('&');
}
function availableChapters() {
  const owned=new Set(planets.flatMap(planet=>planet.chapters.map(chapter=>chapter.id)));
  return state.list.drafts.filter(draft=>!owned.has(draft.id));
}
function visibleChapters() {
  if(showLegacy) return availableChapters();
  return (selectedPlanet?.chapters || []).map(item=>state.list.drafts.find(draft=>draft.id===item.id)).filter(Boolean);
}
async function enterPlanet(id,chapterId) {
  selectedPlanet=planets.find(planet=>planet.id===id) || null;
  showLegacy=id==='legacy' && !selectedPlanet;
  state.draft=null;
  state.result=null;
  state.validation++;
  state.scene='';
  state.play=null;
  $('editor').value='';
  const chapters=visibleChapters();
  const chapter=chapters.find(item=>item.id===chapterId) || chapters[0];
  if(chapter) await loadDraft(chapter.id);
  else {
    $('title').textContent=selectedPlanet?.title || (showLegacy?'未归档章节':'选择或创建星球');
    $('subtitle').textContent=selectedPlanet?'导入 Markdown 大纲、生成章节，或把已有章节归档到这里。':'先从左侧创建星球，或选择已有内容。';
    $('chapter-id').textContent=selectedPlanet?.id || '';
    $('validation-status').textContent='';
  }
  const url=new URL(location.href);
  if(selectedPlanet) url.searchParams.set('planet',selectedPlanet.id);
  else if(showLegacy) url.searchParams.set('planet','legacy');
  else url.searchParams.delete('planet');
  if(chapter) url.searchParams.set('chapter',chapter.id);
  else url.searchParams.delete('chapter');
  history.replaceState(null,'',url);
  renderList();
  status();
}
function renderList() {
  const rows=[...planets,{id:'legacy',title:'未归档章节',chapters:availableChapters()}];
  $('planet-list').replaceChildren(...rows.map(planet=>{
    const open=()=>enterPlanet(planet.id);
    const item=button('',()=>{
      if(dirty())confirmAction('切换星球？','当前章节有未保存的编辑。',open,'放弃编辑并切换');
      else guarded(open);
    },'chapter-item');
    item.setAttribute('aria-current',String(planet===selectedPlanet || planet.id==='legacy' && showLegacy));
    item.append(el('strong','',planet.title),el('small','',planet.chapters.length+' 章'));
    return item;
  }));
  $('planet-tools').hidden=!selectedPlanet;
  $('chapter-tools').hidden=!selectedPlanet&&!showLegacy;
  $('legacy-outline').hidden=!showLegacy;
  $('legacy-outline').href=generationPage+'?import=outline';
  $('planet-outline').href=generationLink('import=outline');
  $('chapter-list-label').textContent=selectedPlanet ? selectedPlanet.title+' · 章节' : '章节';
  for(const id of ['chapter-actions','chapter-metrics','chapter-editor']) $(id).hidden=!state.draft;
  $('generate-chapter').href=generationLink(state.draft?'chapter='+encodeURIComponent(state.draft.id):'');
  const visible=visibleChapters();
  $('chapter-count').textContent=String(planets.length).padStart(2,'0');
  $('chapters').replaceChildren(...visible.map(d=>{
    const b=button('',()=>{
      const load=()=>loadDraft(d.id);
      if(dirty())confirmAction('离开当前章节？','当前编辑尚未保存。取消后可先保存草稿或导出 Markdown。',load,'放弃编辑并切换');
      else guarded(load);
    },'chapter-item'+(state.draft?.id===d.id?' active':''));
    const small=el('small'); small.append(el('code','',d.id),el('span','',d.revision===d.publishedRevision?'已发布':d.publishedAt?'待更新':'草稿'));
    b.append(el('strong','',d.title),small); return b;
  }));
  $('existing').replaceChildren(...state.list.planets.filter(p=>!state.list.drafts.some(d=>d.id===p.id)).map(p=>{
    const n=el('div','existing-item'); n.append(el('span','',p.title),el('small','','独立维护')); return n;
  }));
}
async function loadDraft(id) {
  state.draft=await api('./api/drafts/'+id);
  $('editor').value=state.draft.markdown;
  state.scene='';state.play=null;state.jobs=[];
  const url=new URL(location.href);
  url.searchParams.set('chapter',id);
  history.replaceState(null,'',url);
  await refreshImages();renderList();await validate();status();
}
async function validate() {
  clearTimeout(previewTimer);
  const generation=++state.validation, markdown=$('editor').value;
  if(!state.draft)return;
  const result=await api('./api/preview',{markdown,expectedId:state.draft.id,planetId:selectedPlanet?.id});
  if(generation!==state.validation || markdown!==$('editor').value)return;
  state.result=result;
  const d=result.document;
  $('title').textContent=d?.title || '未命名章节'; $('subtitle').textContent=d?.description || '请按照模板填写章节简介。';
  $('chapter-id').textContent='CHAPTER / '+state.draft.id.toUpperCase();
  $('scene-count').textContent=d?.scenes.length || 0; $('choice-count').textContent=d?.scenes.reduce((n,s)=>n+s.choices.length,0) || 0;
  $('ending-count').textContent=d?.endings.length || 0; $('initial-score').textContent=d?.initial ?? 0;
  $('issue-count').textContent=result.errors.length ? result.errors.length : '';
  $('validation-status').textContent=result.ok?'✓ 校验通过'+(result.warnings.length?' · '+result.warnings.length+' 条提醒':' · 所有可达积分均有对应结局'):'! '+result.errors.length+' 处内容需要修正';
  $('validation-status').classList.toggle('bad',!result.ok);
  updatePosition(); status(); renderPreview();
}
function updatePosition() { $('position').textContent='Ln '+($('editor').value.slice(0,$('editor').selectionStart).split('\n').length); $('characters').textContent=$('editor').value.length.toLocaleString()+' 字符'; }
function jumpLine(line) {
  const textarea=$('editor'), offset=textarea.value.split('\n').slice(0,line-1).join('\n').length+(line>1?1:0);
  textarea.focus(); textarea.setSelectionRange(offset,offset); textarea.scrollTop=Math.max(0,(line-4)*23.4); updatePosition();
}
function art(node) {
  const figure=el('figure','pixel-window'); figure.style.marginLeft='0';figure.style.marginRight='0';
  if(node.scene_image){
    const image=el('img','scene-art');setStudioImage(image,referenceUrl({path:node.scene_image}));image.alt=node.title+'场景图';
    image.addEventListener('error',()=>{image.hidden=true;figure.append(el('p','error-text','场景图缺失，请重新上传或重新选择。'));});
    figure.append(image,el('figcaption','','已选场景图 · 发布后用于 Godot'));return figure;
  }
  const canvas=el('canvas'); canvas.width=160;canvas.height=66;canvas.setAttribute('aria-label','像素背景占位：'+node.background);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#0b1425';ctx.fillRect(0,0,160,66);
  ctx.fillStyle='#7691ac';for(let i=0;i<27;i++)ctx.fillRect((i*37+13)%160,(i*19+7)%52,1,1);
  if(node.background==='orbit') {
    ctx.fillStyle='#244453';ctx.fillRect(97,13,33,34);ctx.fillRect(91,20,45,20);ctx.fillRect(104,8,19,43);
    ctx.fillStyle='#36606b';ctx.fillRect(103,15,12,6);ctx.fillRect(95,24,18,6);ctx.fillRect(113,34,16,6);
    ctx.fillStyle='#a5c6bb';ctx.fillRect(88,32,4,3);ctx.fillRect(132,25,5,3);
  }else{
    ctx.fillStyle='#263547';ctx.fillRect(8,6,144,4);ctx.fillRect(8,10,5,48);ctx.fillRect(147,10,5,48);
    ctx.fillStyle='#172938';ctx.fillRect(13,42,134,16);ctx.fillStyle='#405464';ctx.fillRect(13,42,134,3);
    if(node.background==='nest'){ctx.fillStyle='#665444';ctx.fillRect(28,35,54,18);ctx.fillStyle='#a18a66';ctx.fillRect(32,32,46,5);}
    if(node.background==='hangar'){ctx.fillStyle='#8296a7';ctx.fillRect(85,23,40,19);ctx.fillRect(94,14,22,28);ctx.fillStyle='#8bbdb8';ctx.fillRect(97,21,16,9);}
    if(node.background==='cabin'){ctx.fillStyle='#4c656e';ctx.fillRect(94,34,39,4);ctx.fillRect(99,38,5,14);ctx.fillStyle='#91c4b9';ctx.fillRect(102,24,21,8);}
  }
  ctx.fillStyle='#1d2a39';ctx.fillRect(0,57,160,9);ctx.fillStyle='#47515d';ctx.fillRect(0,57,160,2);
  ctx.fillStyle='#d8a76e';ctx.fillRect(35,43,22,14);ctx.fillRect(33,34,24,16);ctx.fillRect(33,29,6,8);ctx.fillRect(51,29,6,8);ctx.fillRect(57,49,10,4);ctx.fillRect(63,43,4,7);
  ctx.fillStyle='#f1cca0';ctx.fillRect(35,46,18,4);ctx.fillStyle='#1a2230';ctx.fillRect(38,39,3,4);ctx.fillRect(49,39,3,4);ctx.fillRect(44,45,2,2);
  figure.append(canvas,el('figcaption','','STARCAT / '+node.background.toUpperCase()));return figure;
}
function nameFor(speaker) { return ({companion:'米米 · 你的猫咪',narrator:'旁白',player:'你',system:'飞船终端'})[speaker] || state.result.document.npcs.find(n=>n.id===speaker)?.name || speaker; }
const text=s=>s.replaceAll('{cat_name}','米米');
function sceneContent(node,interactive=false) {
  const fragment=document.createDocumentFragment();
  if(!interactive)fragment.append(referencePanel(node),generationPanel(node));
  fragment.append(art(node));
  const title=el('div','scene-title'); title.append(el('h3','',node.title),el('small','',node.id)); fragment.append(title);
  if(!interactive){const visual=el('div','visual-brief');visual.append(el('strong','','画面说明'),document.createTextNode(node.visual));fragment.append(visual);}
  for(const line of node.messages){ const row=el('div','dialogue');row.append(el('strong','',nameFor(line.speaker)),el('p','',text(line.text)));fragment.append(row); }
  if(node.choices.length){fragment.append(el('div','choice-label',interactive?'做出选择，观察本章积分变化':'选项 / 分值 / 跳转'));
    for(const choice of node.choices){
      const n=interactive?button('',()=>playChoice(choice),'choice'):el('div','choice');
      n.append(el('span','',text(choice.text)),el('small','',(choice.score>=0?'+':'')+choice.score+(interactive?'':' → '+choice.target)));fragment.append(n);
    }
  }else{fragment.append(el('div','callout','结局 · '+range(node.min,node.max)));}
  if(!interactive)fragment.append(el('p','caption','场景图随章节发布；未选择场景图时使用现有像素背景。参考图只用于美术参考和 AI 生成。'));
  return fragment;
}
function referenceUrl(ref){return './api/drafts/'+state.draft.id+'/'+ref.path;}
function viewReference(ref){
  const img=el('img','reference-large');img.alt=ref.alt||'场景参考图';
  const download=el('a','reference-download','下载原图 ↓');download.download=ref.path.split('/').pop();
  setStudioImage(img,referenceUrl(ref),download);
  modal(ref.alt||'场景参考图',[img,download],[button('关闭',()=>$('modal').close(),'primary')]);
}
function referencePanel(node){
  const panel=el('section','references');panel.setAttribute('aria-label',node.title+'的参考图片');
  const refs=node.reference_images||[],head=el('div','reference-header');
  const upload=button('＋ 上传参考图',()=>{referenceTarget={chapter:state.draft.id,scene:node.id};$('reference-file').click();});
  upload.dataset.referenceAction='upload';upload.dataset.referenceFull=String(refs.length>=6);upload.disabled=state.busy||refs.length>=6;
  head.append(el('strong','','画面参考'),el('small','',refs.length+' / 6'),upload);panel.append(head);
  if(!refs.length)panel.append(el('p','reference-empty','为这一幕添加构图、色彩或角色参考。'));
  else{
    const grid=el('div','reference-grid');
    refs.forEach(ref=>{
      const card=el('div','reference-card');
      const open=button('',()=>viewReference(ref),'reference-thumb');open.setAttribute('aria-label','查看参考图：'+(ref.alt||'未命名'));
      const img=el('img');setStudioImage(img,referenceUrl(ref));img.alt=ref.alt||'场景参考图';img.loading='lazy';
      const missing=el('span','reference-missing','图片缺失，请重新上传');missing.hidden=true;
      img.addEventListener('error',()=>{img.hidden=true;missing.hidden=false;open.disabled=true;});
      open.append(img,missing);card.append(open,el('p','reference-name',ref.alt||'未命名参考图'));
      const remove=button('移除引用',()=>guarded(async()=>{
        const lines=$('editor').value.replace(/\r\n?/g,'\n').split('\n');
        if(!lines[ref.line-1]?.trim().endsWith(']('+ref.path+')'))throw new Error('文档已变化，请等待预览更新后再移除。');
        lines.splice(ref.line-1,1);$('editor').value=lines.join('\n');state.play=null;await validate();toast('已移除本幕引用，请保存草稿。图片文件保留，方便恢复。');
      }),'reference-remove');remove.dataset.referenceAction='remove';remove.disabled=state.busy;
      card.append(remove);grid.append(card);
      const adopt=button('用作场景图',()=>guarded(()=>adoptImage(node.id,ref.path)),'reference-remove');adopt.dataset.imageAction='adopt';card.append(adopt);
    });panel.append(grid);
  }
  panel.append(el('p','reference-note','PNG / JPG / WebP · 单张 ≤ 5 MB · 上传后记得保存草稿'));
  return panel;
}
$('reference-file').addEventListener('change',()=>{
  const files=[...$('reference-file').files],target=referenceTarget;$('reference-file').value='';if(!files.length||!target)return;
  guarded(async()=>{
    if(state.draft?.id!==target.chapter)throw new Error('当前章节已切换，请在目标场景重新上传。');
    await validate();
    const node=[...(state.result?.document?.scenes||[]),...(state.result?.document?.endings||[])].find(n=>n.id===target.scene);
    if(!state.result?.ok||!node?.visual_line)throw new Error('请先修正 Markdown 格式，再上传到这一幕。');
    if(node.reference_images.length+files.length>6)throw new Error('每幕最多 6 张参考图，请减少所选图片或移除旧引用。');
    const inserted=[],errors=[],paths=new Set(node.reference_images.map(r=>r.path));
    toast('正在上传参考图…');
    for(const file of files){
      try{
        if(file.size>5*1024*1024)throw new Error('超过 5 MB');
        const response=await studioFetch('./api/drafts/'+target.chapter+'/references',{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream','X-Studio-Token':state.token},body:file});
        const result=await response.json();if(!response.ok)throw new Error(result.error||'上传失败');
        if(paths.has(result.path))continue;
        paths.add(result.path);
        const alt=file.name.replace(/[\[\]\r\n]/g,' ').trim()||'场景参考图';
        inserted.push('!['+alt+']('+result.path+')');
      }catch(error){errors.push(file.name+'：'+error.message);}
    }
    if(inserted.length){
      const lines=$('editor').value.replace(/\r\n?/g,'\n').split('\n');lines.splice(node.visual_line,0,...inserted);
      $('editor').value=lines.join('\n');state.scene=node.id;state.play=null;await validate();
    }
    toast((inserted.length?'已添加 '+inserted.length+' 张参考图，请保存草稿。':errors.length?'':'所选图片已在本幕中。')+(errors.length?' '+errors.join('；'):''),Boolean(errors.length));
  });
});
function range(min,max){return min===null&&max===null?'任意积分':min===null?'≤ '+max+' 分':max===null?'≥ '+min+' 分':min+' ~ '+max+' 分';}
function renderPreview() {
  const box=$('preview'),r=state.result; box.replaceChildren(); if(!r)return;
  if(state.tab==='check'){renderChecks(box,r);return;}
  if(!r.ok){box.append(el('div','callout error','有 '+r.errors.length+' 处内容需要修正，修正后可预览与试跑。'),button('查看问题与对应行',()=>setTab('check'),'full'));return;}
  const d=r.document;
  if(state.tab==='scene'){
    const nodes=[...d.scenes,...d.endings];
    if(!nodes.some(n=>n.id===state.scene))state.scene=d.scenes[0].id;
    const select=el('select');select.setAttribute('aria-label','选择预览的场景或结局');
    nodes.forEach((n,i)=>{const option=el('option','',(n.kind==='ending'?'结局':'幕 '+String(i+1).padStart(2,'0'))+' / '+n.title);option.value=n.id;select.append(option);});
    select.value=state.scene;select.addEventListener('change',()=>{state.scene=select.value;renderPreview();});
    box.append(select,sceneContent(nodes.find(n=>n.id===state.scene)));return;
  }
  if(!state.play){
    const callout=el('div','callout');callout.append(el('strong','','一次选择，一点变化。'),el('p','',`本章从 ${d.initial} 分开始。像玩家一样走过故事，看看你的选择会通往哪个结局。`));
    box.append(art(d.scenes[0]),callout,button('开始试跑 →',()=>{state.play={node:d.scenes[0].id,score:d.initial,log:[],ending:null};renderPreview();},'primary'),el('p','caption','试跑不写入游戏存档。这里显示分值用于调试，正式游戏不会提前显示选项分值。'));return;
  }
  const p=state.play,score=el('div','play-score');score.append(el('span','','本章累计积分'),el('strong','',String(p.score)),button('重置试跑',()=>{state.play=null;renderPreview();}));box.append(score);
  if(p.ending)box.append(el('div','callout','已抵达结局：'+p.ending.title),sceneContent(p.ending,true));
  else box.append(sceneContent(d.scenes.find(n=>n.id===p.node),true));
  if(p.log.length){const log=el('div','route-log');log.append(el('strong','','本次路线'));for(const step of p.log)log.append(el('p','',step));box.append(log);}
}
function playChoice(choice) {
  const p=state.play;if(!p||p.ending)return;
  p.score+=choice.score;p.log.push(choice.text+' / '+(choice.score>=0?'+':'')+choice.score+' → '+p.score+' 分');
  if(choice.target==='@结算')p.ending=state.result.document.endings.find(e=>(e.min===null||p.score>=e.min)&&(e.max===null||p.score<=e.max));
  else p.node=choice.target;
  renderPreview(); $('preview').scrollTop=0;
}
function renderChecks(box,r) {
  const summary=el('div','callout'+(r.ok?'':' error'));
  summary.append(el('strong','',r.ok?'剧情结构与积分检查通过':'发布前，请先修正这些问题。'));
  if(r.ok)summary.append(el('p','',`${r.analysis.routes} 条选择路线 · ${r.analysis.scores.length} 种可达积分 · 每条路线均有唯一结局。`));
  if(r.errors.length || r.warnings.length) {
    const fix=button('DeepSeek 修复',()=>guarded(repairCurrentChapter));
    fix.id='repair-chapter';
    fix.disabled=state.busy || !state.imageStatus.assistant?.configured;
    summary.append(fix);
    if(!state.imageStatus.assistant?.configured)summary.append(el('p','','后台需配置 DeepSeek 才能生成修复建议。'));
  }
  box.append(summary);
  for(const issue of r.errors)box.append(button('第 '+issue.line+' 行 · '+issue.message,()=>jumpLine(issue.line),'issue'));
  for(const issue of r.warnings)box.append(button('提醒 / 第 '+issue.line+' 行 · '+issue.message,()=>jumpLine(issue.line),'issue warning'));
  for(const e of r.analysis?.endings || []){
    const row=el('div','ending-card'),head=el('div');head.append(el('strong','',e.title),el('code','',range(e.min,e.max)));
    row.append(head,el('p','',e.scores.length?'可达积分：'+e.scores.join(' / '):'当前没有可达路线'));box.append(row);
  }
  box.append(el('p','caption','检查范围：编号、角色、场景跳转、循环、不可达场景、结局重叠，以及所有可达最终分数的结局覆盖。前置章节依赖会在发布时检查。'));
}
async function repairCurrentChapter() {
  const markdown=$('editor').value;
  const expectedId=state.draft.id;
  toast('DeepSeek 正在检查原稿并生成修复建议…');
  const result=await api('./api/chapter-repair',{markdown,expectedId,planetId:selectedPlanet?.id});
  reviewRepair(result,()=>guarded(async()=>{
    if(state.draft?.id!==expectedId || $('editor').value!==markdown) throw new Error('原稿已更新，请重新校验并生成建议。');
    $('editor').value=result.markdown;
    state.play=null;
    await validate();
    toast('已应用修复建议，确认后可保存草稿。');
  }));
}
function renderRoleCards(planet,route,result) {
  const nodes=[];
  const description=!result.hasSources ? '先导入星球大纲或保存章节，再解析角色。' :
    result.stale ? '大纲或章节已更新，重新解析可刷新角色卡。' :
    result.generatedAt ? (result.cards.length ? '已保存 '+result.cards.length+' 张角色卡。' : '这份资料里没有识别到可建立角色卡的人物。') :
    '使用 DeepSeek 从该星球已保存的任务、大纲和章节提取角色。';
  nodes.push(el('p','',description));
  if(!result.configured) nodes.push(el('p','error-text','后台需配置 DeepSeek 才能解析角色。'));
  const cards=el('div','role-cards');
  for (const card of result.cards) {
    const item=el('article','role-card');
    item.append(el('h3','',card.name));
    if(card.role)item.append(el('p','role-identity',card.role));
    const details=el('dl','');
    for(const [label,value] of [['外貌与性格',card.profile],['动机',card.motivation],['关系',card.relationships]]) {
      if(value)details.append(el('dt','',label),el('dd','',value));
    }
    if(details.childElementCount)item.append(details);
    item.append(el('p','role-source','出现于 '+card.sources.map(source=>source.title).join('、')));
    cards.append(item);
  }
  if(result.cards.length) nodes.push(cards);
  const extract=button(result.generatedAt?'重新解析角色':'解析角色卡',()=>guarded(async()=>{
    extract.disabled=true;
    progress.textContent='DeepSeek 正在阅读这个星球的资料…';
    try {
      const updated=await api(route,{});
      if($('modal').open)renderRoleCards(planet,route,updated);
    } catch (error) {
      progress.textContent=error.message;
      extract.disabled=false;
    }
  }),'primary');
  extract.disabled=!result.configured || !result.hasSources;
  const progress=el('p','role-progress','');
  progress.setAttribute('role','status');
  nodes.push(progress);
  modal(planet.title+' · 角色卡',nodes,[button('关闭',()=>$('modal').close()),extract]);
}
async function openRoleCards() {
  const planet=selectedPlanet;
  const route='./api/planets/'+planet.id+'/roles';
  renderRoleCards(planet,route,await api(route));
}
async function openPlanetAudit() {
  if(dirty()) throw new Error('请先保存当前章节，再校验整个星球。');
  const planet=selectedPlanet;
  const route='./api/planets/'+encodeURIComponent(planet.id)+'/audit';
  const report=await api(route);
  showPlanetAudit({report,request:(suffix,body)=>api(route+suffix,body),onSaved:async result=>{
    await guarded(async()=>{
      const active=state.draft?.id;
      await list();
      if(active) await loadDraft(active);
      const updated=[result.updated ? result.updated+' 份章节草稿' : '',result.outline?'星球大纲与脑图':''].filter(Boolean);
      toast(updated.join('和')+'已更新，旧版本已备份。');
    });
  }});
}
function setTab(tab) {state.tab=tab;document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));renderPreview();}
async function save() {state.draft=await api('./api/drafts/'+state.draft.id,{markdown:$('editor').value,revision:state.draft.revision},'PUT');await list();await validate();toast('草稿已保存。');}
function newChapter() {
  if(dirty()){confirmAction('离开未保存的章节？','建议先保存或导出当前编辑。继续将放弃当前未保存内容。',()=>{showNew();},'继续新建');return;}showNew();
}
function showNew() {
  const idLabel=el('label','','章节编号（创建后固定）'),id=el('input');id.placeholder='例如 moon_garden';id.pattern='[a-z][a-z0-9_]{0,47}';idLabel.append(id);
  const titleLabel=el('label','','章节名称'),title=el('input');title.placeholder='例如 月光花园';titleLabel.append(title);
  const err=el('p','error-text');
  modal('新建章节',[el('p','','从完整范例开始，替换每一幕的画面、对白和选择。'),idLabel,titleLabel,err],[button('取消',()=>$('modal').close()),button('创建草稿',async()=>{
    if(!/^[a-z][a-z0-9_]{0,47}$/.test(id.value)||!title.value.trim()||/[\r\n]/.test(title.value)){err.textContent='请填写名称；编号以小写字母开头，只用小写字母、数字、下划线。';return;}
    const markdown=state.template.replace(/^# 章节：.+/m,'# 章节：'+title.value.trim()).replace(/^- 编号：.+/m,'- 编号：'+id.value);
    try {const d=await api('./api/drafts',{markdown,planetId:selectedPlanet?.id});$('modal').close();await list();await loadDraft(d.id);showArtSettings();toast('章节草稿已创建。');}catch(e){err.textContent=e.message;}
  },'primary')]);id.focus();
}
function newPlanet() {
  const id=el('input'),title=el('input');
  id.placeholder='例如 moon_garden';
  title.placeholder='例如 月光花园';
  title.maxLength=70;
  const create=button('创建星球',async()=>{
    create.disabled=true;
    try {
      const planet=await api('./api/planets',{id:id.value.trim(),title:title.value});
      $('modal').close();
      await list();
      await enterPlanet(planet.id);
    } catch(error) {problem.textContent=error.message;}
    finally {create.disabled=false;}
  },'primary');
  const problem=el('p','error-text');
  problem.setAttribute('role','status');
  modal('创建星球',[field('星球名称',title),field('星球编号',id),problem],
    [button('取消',()=>$('modal').close()),create]);
  title.focus();
}
async function attachChapter() {
  if(!selectedPlanet)return;
  if(dirty()){toast('请先保存当前章节。',true);return;}
  const planet=await api('./api/planets/'+selectedPlanet.id);
  const chapters=[...availableChapters(),...visibleChapters()];
  const chapter=selectOptions(chapters.map(d=>[d.id,d.title+' · '+d.id]),chapters[0]?.id,'待归档章节');
  const node=selectOptions([],'','对应脑图节点');
  function showTargets(){
    const current=planet.chapters.find(d=>d.id===chapter.value)?.nodeKey || '';
    const used=new Set(planet.chapters.filter(d=>d.id!==chapter.value).map(d=>d.nodeKey));
    const options=[['','按独立章节归档'],...(planet.outline?.result.chapters || [])
      .filter(n=>!used.has(n.id)).map(n=>[n.id,n.code+' · '+n.title])];
    node.replaceChildren(...options.map(([id,label])=>new Option(label,id)));
    node.value=current;
  }
  chapter.onchange=showTargets;
  showTargets();
  modal('归档已有章节',[field('待归档章节',chapter),field('对应脑图节点',node)],[
    button('取消',()=>$('modal').close()),button('归档',()=>guarded(async()=>{
      await api('./api/planets/'+planet.id+'/chapters',{draftId:chapter.value,nodeKey:node.value});
      $('modal').close();
      await list();
      await loadDraft(chapter.value);
      toast('章节已归档。');
    }),'primary')
  ]);
}
function field(label,control){const wrapper=el('label','form-field',label);wrapper.append(control);return wrapper;}
function selectOptions(options,value,label){
  const select=el('select');select.setAttribute('aria-label',label);
  options.forEach(([id,name])=>{const option=el('option','',name);option.value=id;select.append(option);});
  select.value=value;return select;
}
async function showArtSettings(){
  if(!state.draft)return;
  try{await validate();}catch(error){toast(error.message,true);return;}
  const current={...artDefaults,...state.result?.document?.art},controls={},form=el('div','art-form');
  const preset=selectOptions([['','选择一个起点…'],...artPresets.map((p,i)=>[String(i),p.name])],'','美术起始预设');
  const swatches=el('div','palette-preview');
  const showPalette=()=>{swatches.replaceChildren();const colors=controls.palette.value.match(/#[0-9a-f]{6}\b/gi)||[];for(const color of colors.slice(0,8)){const swatch=el('span','palette-swatch');swatch.style.backgroundColor=color;swatch.title=color;swatches.append(swatch);}swatches.append(el('small','','色卡用于出图；界面主题色仍由章节头部设置。'));};
  form.append(field('起始预设',preset),swatches);
  for(const [key,label]of Object.entries(artFields)){
    let input;
    if(key==='size')input=selectOptions(imageSizes.map(size=>[size,({ '1536x1024':'横幅 · 1536 × 1024','1024x1536':'竖幅 · 1024 × 1536','1024x1024':'方形 · 1024 × 1024'})[size]]),current[key],label);
    else if(key==='quality')input=selectOptions(imageQualities.map(q=>[q,({low:'草图 · low',medium:'标准 · medium',high:'精细 · high'})[q]]),current[key],label);
    else {input=el('textarea');input.rows=2;input.maxLength=2000;input.value=current[key];input.setAttribute('aria-label',label);}
    controls[key]=input;form.append(field(label,input));
  }
  controls.palette.addEventListener('input',showPalette);showPalette();
  preset.onchange=()=>{if(preset.value==='')return;const values=artPresets[Number(preset.value)].values;for(const key in controls)controls[key].value=values[key];showPalette();};
  const err=el('p','error-text');
  modal('章节美术 · '+(state.result?.document?.title||state.draft.id),[
    el('p','','先确定整颗星球的画风。每一幕生成或修改图片时都会自动带上这些要求；修改预设后，已有图片保留原样。'),form,err
  ],[button('取消',()=>$('modal').close()),button('保存章节美术',()=>guarded(async()=>{
    const values=Object.fromEntries(Object.entries(controls).map(([key,input])=>[key,input.value.trim()]));
    if(Object.values(values).some(v=>!v)){err.textContent='请填写所有美术字段。';return;}
    $('editor').value=writeArt($('editor').value,values);state.play=null;await save();$('modal').close();toast('章节美术已保存，后续出图将继承本章预设。');
  }),'primary')]);
}
function showAISettings(){
  const key=el('input');key.type='password';key.autocomplete='off';key.placeholder='sk-…';key.setAttribute('aria-label','OpenAI API Key');
  const err=el('p','error-text');
  const link=el('a','reference-download','打开 OpenAI API 密钥设置 ↗');link.href='https://platform.openai.com/api-keys';link.target='_blank';link.rel='noopener noreferrer';
  const configured=state.imageStatus.configured?'已配置（'+(state.imageStatus.source==='environment'?'服务端环境变量':'本次后台会话')+'），是否可用将在出图请求时验证。':'尚未配置。填写 API Key 后才能调用图片生成。';
  modal('AI 图片连接',[
    el('p','',state.imageStatus.assistant?.configured?'DeepSeek 已配置，可在分幕预览中润色提示词。':'DeepSeek 可通过服务器环境变量配置，用于润色提示词。'),
    el('p','','OpenAI 图片生成。'+configured),
    field('OpenAI API Key',key),
    el('p','caption','密钥仅保存在后台进程内存，不写入 Markdown、游戏、浏览器存储或生成记录；重启后台后需重新填写。也支持启动服务前设置 OPENAI_API_KEY。'),
    el('p','caption','点击生成时，会将本幕画面描述、章节美术、补充提示词和本幕参考图片发送到 OpenAI。上传、预览、保存草稿均不会触发 API 出图。'),link,err
  ],[button('清除会话密钥',()=>guarded(async()=>{state.imageStatus=await api('./api/images/settings',{clear:true},'PUT');key.value='';$('modal').close();status();toast(state.imageStatus.configured?'会话密钥已清除，当前使用环境变量。':'会话密钥已清除。');})),button('配置本次会话',()=>guarded(async()=>{
    const value=key.value;key.value='';
    try{state.imageStatus=await api('./api/images/settings',{apiKey:value},'PUT');$('modal').close();status();renderPreview();toast('密钥已配置。实际权限和额度在生成时验证。');}catch(error){err.textContent=error.message;}
  }),'primary')]);
  $('modal').addEventListener('close',()=>key.value='',{once:true});
}
async function refreshImages(){
  clearTimeout(imagePollTimer);
  const chapter=state.draft?.id;
  const [connection,jobs]=await Promise.all([api('./api/images/status'),chapter?api('./api/drafts/'+chapter+'/generations'):Promise.resolve({jobs:[]})]);
  state.imageStatus=connection;
  if(chapter===state.draft?.id)state.jobs=jobs.jobs;
  status();
  if(state.tab==='scene'&&state.result?.ok){const node=[...state.result.document.scenes,...state.result.document.endings].find(n=>n.id===state.scene);if(node)renderImageJobs(node);}
  if(connection.active)imagePollTimer=setTimeout(()=>refreshImages().catch(error=>{toast(error.message,true);imagePollTimer=setTimeout(()=>refreshImages().catch(()=>{}),5000);}),2500);
}
function imageInputs(node){
  const id=state.draft.id+'/'+node.id;
  if(!state.imageInputs.has(id))state.imageInputs.set(id,{mode:'generate',model:'chatgpt-image-latest',prompt:'',sourcePath:''});
  return state.imageInputs.get(id);
}
function imageSources(node){
  const sources=new Map();
  if(node.scene_image)sources.set(node.scene_image,'当前场景图');
  for(const ref of node.reference_images)sources.set(ref.path,'参考图 · '+(ref.alt||'未命名'));
  for(const job of state.jobs.filter(j=>j.nodeId===node.id&&j.status==='completed'))if(!sources.has(job.image.path))sources.set(job.image.path,'生成版本 · '+new Date(job.createdAt).toLocaleString('zh-CN'));
  return [...sources];
}
function generationPanel(node){
  const panel=el('section','image-studio');panel.setAttribute('aria-label',node.title+'的 AI 画室');
  const head=el('div','reference-header');head.append(el('strong','','AI 画室'),button('章节美术 ↗',showArtSettings));panel.append(head);
  const settings=state.result.document.art;
  panel.append(el('p','image-style-summary',settings.style+' · '+settings.size+' · '+({low:'草图',medium:'标准',high:'精细'})[settings.quality]));
  const values=imageInputs(node),form=el('div','generation-form');
  const mode=selectOptions([['generate','按本幕描述与参考图生成'],['edit','用提示词修改已有图片']],values.mode,'出图方式');
  const source=selectOptions([['','请选择修改底图'],...imageSources(node)],values.sourcePath,'修改底图');source.id='image-source';
  const sourceField=field('修改底图（作为第一张输入图片）',source);sourceField.hidden=values.mode!=='edit';
  const prompt=el('textarea');prompt.rows=3;prompt.maxLength=4000;prompt.value=values.prompt;prompt.placeholder='例如：保留站台构图，把灯光改为暖橙色，雨更稀疏，像素块再大一些。';prompt.setAttribute('aria-label','生成或修改提示词');
  const model=selectOptions((state.imageStatus.models.length?state.imageStatus.models:['chatgpt-image-latest']).map(m=>[m,m==='chatgpt-image-latest'?'ChatGPT Image · 当前版本':m]),values.model,'图片模型');
  mode.onchange=()=>{values.mode=mode.value;sourceField.hidden=mode.value!=='edit';};
  source.onchange=()=>values.sourcePath=source.value;prompt.oninput=()=>values.prompt=prompt.value;model.onchange=()=>values.model=model.value;
  form.append(field('出图方式',mode),sourceField,field('补充 / 修改提示词',prompt),field('图片模型',model));
  const actions=el('div','image-actions');
  const preview=button('预览完整提示词',()=>guarded(()=>submitImage(node,true)));preview.dataset.imageAction='preview';
  const generate=button('生成 1 张 · API',()=>{if(!state.imageStatus.configured){showAISettings();return;}guarded(()=>submitImage(node,false));},'primary');generate.dataset.imageAction='generate';generate.disabled=state.busy||Boolean(state.imageStatus.active);
  if(state.imageStatus.assistant?.configured){
    const include=el('input');
    include.type='checkbox';
    include.checked=Boolean(values.includeReference);
    include.onchange=()=>values.includeReference=include.checked;
    const imageOption=el('label','deepseek-reference');
    imageOption.append(include,document.createTextNode('同时让 DeepSeek 分析底图或第一张参考图'));
    form.append(imageOption);
    const refine=button('DeepSeek 润色提示词',()=>guarded(()=>refinePrompt(node)));
    refine.dataset.imageAction='refine';
    actions.append(refine);
  }
  actions.append(preview,generate);form.append(actions);
  panel.append(form,el('p','reference-note','生成前自动保存原稿。会发送本幕参考图与风格要求，消耗 API 额度；每次只出 1 张，旧版本保留。'));
  if(!state.imageStatus.configured)panel.append(button('配置 OpenAI 图片生成',showAISettings,'connection-hint'));
  const jobs=el('div');jobs.id='image-job-list';panel.append(jobs);
  // The panel is not attached yet; pass its list explicitly.
  renderImageJobs(node,jobs);return panel;
}
async function submitImage(node,preview){
  const values=imageInputs(node);
  if(values.mode==='edit'&&(!values.sourcePath||!values.prompt.trim()))throw new Error('修改图片需要选择底图，并填写修改提示词。');
  await validate();if(!state.result?.ok)throw new Error('请先修正章节格式。');
  if(dirty())await save();
  const body={nodeId:node.id,revision:state.draft.revision,mode:values.mode,model:values.model,prompt:values.prompt,sourcePath:values.sourcePath};
  if(preview){
    const result=await api('./api/drafts/'+state.draft.id+'/image-prompt',body);
    const pre=el('pre','prompt-preview',result.prompt);
    modal('将发送的提示词',[el('p','',`${result.referencePaths.length} 张输入图片 · ${result.size} · ${result.quality}。这里只预览，不调用生成。`),pre],[button('关闭',()=>$('modal').close(),'primary')]);return;
  }
  // Reusing the same request ID after a lost response prevents accidental duplicate billing.
  const signature=JSON.stringify(body);
  if(values.requestSignature!==signature){values.requestSignature=signature;values.requestId=crypto.randomUUID();}
  await api('./api/drafts/'+state.draft.id+'/generations',{...body,requestId:values.requestId});
  values.requestSignature=null;values.requestId=null;
  await refreshImages();toast('图片任务已提交。可以继续编辑，结果会保存在本幕的生成版本中。');
}
async function refinePrompt(node) {
  const values=imageInputs(node);
  if(values.mode==='edit'&&!values.sourcePath)throw new Error('请先选择要修改的底图。');
  await validate();
  if(!state.result?.ok)throw new Error('请先修正章节格式。');
  if(dirty())await save();
  toast('DeepSeek 正在润色提示词…');
  const result=await api('./api/drafts/'+state.draft.id+'/refine-prompt',{
    revision:state.draft.revision, nodeId:node.id, mode:values.mode,
    model:values.model, prompt:values.prompt, sourcePath:values.sourcePath,
    includeReference:Boolean(values.includeReference)
  });
  const suggestion=el('textarea');
  suggestion.value=result.prompt;
  suggestion.maxLength=4000;
  suggestion.rows=8;
  modal('DeepSeek 提示词',[
    el('p','',result.analyzedImage?'已结合参考图。你可以编辑建议后再采用。':'已结合本幕画面与章节预设。你可以编辑建议后再采用。'),
    field('润色建议',suggestion)
  ],[button('取消',()=>$('modal').close()),button('采用提示词',()=>{
    values.prompt=suggestion.value;
    $('modal').close();
    renderPreview();
    toast('提示词已填入当前幕。');
  },'primary')]);
}
async function adoptImage(nodeId,path){
  await validate();if(!state.result?.ok)throw new Error('请先修正 Markdown 格式，再选择场景图。');
  $('editor').value=writeSceneImage($('editor').value,nodeId,path);state.scene=nodeId;state.play=null;
  await validate();toast(path?'已设为本幕场景图，请保存草稿；发布后同步到 Godot。':'已恢复像素预设背景，请保存草稿。');
}
function renderImageJobs(node,container=$('image-job-list')){
  if(!container)return;
  container.replaceChildren();
  if(state.imageStatus.active)container.append(el('p','generation-progress','◌ 图片生成中，通常需要几分钟。可以继续编辑或切换章节；刷新页面后仍可查看结果。'));
  if(node.scene_image){
    const current=el('div','current-art');current.append(el('span','','已选择本幕场景图'),button('恢复像素背景',()=>guarded(()=>adoptImage(node.id,null))));container.append(current);
  }
  const jobs=state.jobs.filter(j=>j.nodeId===node.id);
  if(!jobs.length)container.append(el('p','reference-note','还没有生成版本。上传参考图或直接填写本幕画面描述即可开始。'));
  else container.append(el('h4','versions-title','本幕生成版本 · '+jobs.length));
  for(const job of jobs){
    const item=el('article','generated-version');
    const heading=el('div','version-heading');heading.append(el('strong','',({running:'生成中',completed:'已生成',failed:'生成失败',interrupted:'任务中断'})[job.status]),el('time','',new Date(job.createdAt).toLocaleString('zh-CN')));item.append(heading);
    if(job.image){
      const ref={path:job.image.path,alt:job.nodeTitle+' · '+job.createdAt};
      const open=button('',()=>viewReference(ref),'generated-thumb');const img=el('img');setStudioImage(img,referenceUrl(ref));img.alt=job.nodeTitle+'生成版本';open.append(img);item.append(open);
      const actions=el('div','image-actions');
      const adopt=button(node.scene_image===job.image.path?'当前场景图':'用作场景图',()=>guarded(()=>adoptImage(node.id,job.image.path)));
      adopt.dataset.imageAction='adopt';
      const edit=button('以此图继续修改',()=>{const values=imageInputs(node);values.mode='edit';values.sourcePath=job.image.path;values.prompt='';renderPreview();$('preview').querySelector('.generation-form textarea').focus();});edit.dataset.imageAction='edit';
      actions.append(adopt,edit);item.append(actions);
    }
    if(job.error)item.append(el('p','error-text',job.error));
    if(job.instruction)item.append(el('p','version-instruction',job.instruction));
    if(job.revision!==state.draft.revision)item.append(el('small','reference-note','来自较早原稿，采用前请核对当前画面要求。'));
    item.append(button('查看本次提示词',()=>modal('生成记录',[el('p','',job.model+' · '+job.size+' · '+job.quality),el('pre','prompt-preview',job.prompt)],[button('关闭',()=>$('modal').close())]),'reference-remove'));
    container.append(item);
  }
  const source=$('image-source');
  if(source){const values=imageInputs(node);source.replaceChildren();for(const [value,label]of [['','请选择修改底图'],...imageSources(node)]){const option=el('option','',label);option.value=value;source.append(option);}source.value=values.sourcePath;}
}
function help() {
  const pre=el('pre','','## 场景 start｜第一幕名称\n- 背景：orbit\n\n### 画面\n描述构图、色彩、动作和氛围。\n\n### 对白\n- 猫咪：你好，{cat_name}在这里。\n\n### 选项\n- 留下来听故事｜+2｜next_scene\n- 直接出发｜-1｜@结算');
  modal('Markdown 填写规则',[
    el('p','','1. 在章节头部写编号、简介、初始积分、主题色和前置章节。第一幕就是入口；前置章节填已发布的编号，多个用逗号隔开，无依赖填「无」。'),pre,
    el('p','','2. 系统角色为「旁白、猫咪、玩家、系统」，自定义 NPC 在「## 角色」下用「- guide｜名字」定义，在对白中用 guide 发言。'),
    el('p','','3. 每个选项固定为「文案｜加减分｜目标场景」。进入下一幕时计分，@结算 按本章当前分数进入唯一结局；不允许循环刷分。'),
    el('p','','4. 结局填写「- 积分范围：*..2」或「3..*」，包含边界。可达分数必须被覆盖，区间不可重叠。结局同样支持画面与对白。'),
    el('p','','5. 在「分幕预览」选择场景或结局，再点「上传参考图」。每幕最多 6 张 PNG / JPG / WebP，单张不超过 5 MB，自动写入画面区域的 Markdown 图片引用。图片留在后台，保存草稿后引用才会持久化；发布会复制到 Godot 内容包。'),
    el('p','','背景可选 orbit（星空）、cabin（船舱）、hangar（登船区）、nest（休憩区）。「章节美术」设置统一画风；在场景的「AI 画室」生成或修改图片，再点「用作场景图」即可应用到试玩与 Godot。生成会调用 OpenAI API；仅上传图片不会发送到 OpenAI。导出 MD 只包含引用，迁移时需一起复制图片。'),
    el('p','','6. 先保存草稿，再检查与试跑，最后发布到 Godot。修改已发布章节后，重新运行游戏加载新内容。旧版本未完成进度会重置到本章起点，已获得的正式结局保留。'),
    el('p','','7. 草稿不会自动保存，请使用「保存草稿」或 Ctrl / ⌘ + S。原有微光星、回声星保持独立维护，不会被此后台覆盖。')
  ],[button('下载完整范例',()=>download(state.template,'STARCAT_章节填写范例.md')),button('开始创作',()=>$('modal').close(),'primary')]);
}
$('modal-close').onclick=()=>$('modal').close();
$('ai-settings').onclick=showAISettings;
$('art-settings').onclick=showArtSettings;
$('new').onclick=newChapter;$('help').onclick=help;
$('new-planet').onclick=()=>dirty()
  ? confirmAction('创建新星球？','当前章节有未保存的编辑。',newPlanet,'继续创建')
  : newPlanet();
$('attach-chapter').onclick=()=>guarded(attachChapter);
$('planet-roles').onclick=()=>guarded(openRoleCards);
$('planet-audit').onclick=()=>guarded(openPlanetAudit);
$('play-planet-header').onclick=$('play-planet').onclick=()=>{
  if(dirty()){toast('请先保存当前章节。',true);return;}
  openPlaytest('./api/planets/'+encodeURIComponent(selectedPlanet.id)+'/playtest',toast);
};
$('play-chapter').onclick=()=>openPlaytest('./api/draft-playtest/'+encodeURIComponent(state.draft.id),toast);
$('template').onclick=()=>download(state.template,'STARCAT_章节填写范例.md');
$('export').onclick=()=>download($('editor').value,(state.draft?.id||'chapter')+'.md');
$('save').onclick=()=>guarded(save);$('validate').onclick=()=>guarded(async()=>{await validate();setTab('check');});
$('import').onclick=()=>$('file').click();
$('file').addEventListener('change',async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  if(file.size>160*1024){toast('Markdown 文件不能超过 160 KB。',true);return;}
  const perform=async()=>{
    let markdown;
    try {
      markdown=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    } catch {
      throw new Error('无法读取文件，请选择 UTF-8 编码的 Markdown。');
    }
    if(!markdown.trim())throw new Error('这份 Markdown 没有可导入的内容。');
    const result=await api('./api/preview',{markdown}),id=result.document?.id;
    if(!id){
      sessionStorage.setItem('starcat.pendingOutline',JSON.stringify({markdown,filename:file.name}));
      leavingForOutline=true;
      location.assign(generationLink('import=outline&from=workspace'));
      return;
    }
    const owner=planets.find(planet=>planet.chapters.some(chapter=>chapter.id===id));
    if(owner && owner.id!==selectedPlanet?.id) throw new Error('这个编号已属于「'+owner.title+'」，请在该星球中导入，或更换章节编号。');
    if(state.list.drafts.some(d=>d.id===id)){
      if(selectedPlanet&&!owner) throw new Error('此章节尚未归档。可点击「归档已有章节」加入本星球，再导入修改稿。');
      await loadDraft(id);$('editor').value=markdown;state.play=null;await validate();status();toast('已导入同编号章节到编辑器；确认后点击保存草稿。');
    }else{const d=await api('./api/drafts',{markdown,planetId:selectedPlanet?.id});await list();await loadDraft(d.id);toast('Markdown 已导入为新草稿。');}
  };
  if(dirty())confirmAction('导入 Markdown？','当前编辑尚未保存。请先保存，或继续导入并放弃当前编辑。',perform,'继续导入');else guarded(perform);
});
$('publish').onclick=()=>{
  const r=state.result;if(!r?.ok||dirty())return;
  confirmAction('发布「'+r.document.title+'」到 Godot？',`${r.document.scenes.length} 幕 · ${r.document.endings.length} 个结局 · ${r.analysis.routes} 条选择路线。将更新${state.cloud?'云端':'本地'}工程中的独立章节并加入星图，旧文件自动备份。${state.cloud?'同步到本地 Godot 工程后生效':'重新运行游戏后生效'}；未完成的旧版本章节会从入口重新计分。`,async()=>{
    const result=await api('./api/drafts/'+state.draft.id+'/publish',{revision:state.draft.revision});
    state.draft=await api('./api/drafts/'+state.draft.id);await list();
    modal('章节已发布',[
      el('p','',result.message),el('p','','游戏目录：'+result.target),el('p','','本次备份：'+result.backup)
    ],[button('完成',()=>$('modal').close()),button('在线试玩',()=>openPublishedPlaytest(result.id,result.revision),'primary')]);
  },'确认发布');
};
$('play-published').onclick=()=>openPublishedPlaytest(state.draft.id,state.draft.publishedRevision);
$('editor').addEventListener('input',()=>{state.play=null;state.validation++;state.result=null;$('validation-status').textContent='正在校验当前编辑…';status();updatePosition();clearTimeout(previewTimer);previewTimer=setTimeout(()=>validate().catch(e=>toast(e.message,true)),450);});
for(const event of ['click','keyup'])$('editor').addEventListener(event,updatePosition);
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
window.addEventListener('beforeunload',event=>{if(dirty()&&!leavingForOutline){event.preventDefault();event.returnValue='';}});
document.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&event.key==='s'){event.preventDefault();if(state.draft)guarded(save);}});
try {
  const session=await api('./api/session');
  state.token=session.token;
  state.template=session.template;
  state.cloud=session.cloud;
  addStudioLogout(document.querySelector('.topbar'));
  if(state.cloud)$('hosting-status').replaceChildren(el('i'),' 阿里云工作台');
  await refreshImages();
  await list();
  const params=new URLSearchParams(location.search);
  const requested=params.get('chapter');
  const owner=planets.find(planet=>planet.chapters.some(chapter=>chapter.id===requested));
  const initial=owner?.id || params.get('planet') || (requested?'legacy':'');
  await enterPlanet(initial,requested);
  if(params.get('view')==='roles' && selectedPlanet) await guarded(openRoleCards);
  if(params.get('view')==='audit' && selectedPlanet) await guarded(openPlanetAudit);
  if(state.draft){
    if(params.get('view')==='art'){
      const studio=$('preview').querySelector('.image-studio');
      studio?.querySelector('button')?.focus({preventScroll:true});
      studio?.scrollIntoView({block:'start'});
    }
  }
  status();
}
catch(e){if(!document.querySelector('.studio-login')){$('title').textContent='无法连接章节后台';$('subtitle').textContent='请检查后台服务和网络连接，然后刷新页面。';toast(e.message,true);}}
