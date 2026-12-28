import {placeStoryNodes,connectStoryMap} from './story-map.js';
import {parseBranchNode,replaceStoryRoutes,settlement} from './story-branches.js';
import {studioFetch,addStudioLogout,hosted} from './studio-connection.js';
import {openPlaytest} from './open-playtest.js';
import {reviewRepair} from './repair-review.js';
const $ = id => document.getElementById(id);
let token = '';
let modelReady = false;
let canRepair = false;
const providerKey = 'starcat.chapterProvider.' + location.pathname;
let provider = localStorage.getItem(providerKey) === 'deepseek' ? 'deepseek' : 'gemma';
const providerLabel = () => provider === 'deepseek' ? 'DeepSeek' : '本地 Gemma 4';
let connectionAction = '';
let busy = false;
let currentJob = '';
let cancelling = false;
let loaded = null;
let rendered = '';
let baseline = '';
let previous = null;
let selectMode = 'new';
let selectDraft = '';
let imported = [];
let outlineIndex = -1;
let outlinePreface = '';
let batchId = '';
let batchActive = false;
let stoppingBatch = false;
let batchSources = new Map();
let batchRows = '';
let storyGraph = null;
let storyFocus = '';
let storyDrawing;
let storyFilename = '';
let branchEditor;
const draftPreviews = new Map();
const storyStates = {queued:'排队中',running:'生成中',saved:'已保存',failed:'生成失败',cancelled:'已跳过'};
const storyImportKey = 'starcat.storyMap.' + location.pathname;
const storyProgressKey = storyImportKey + '.progress';
const reservedIds = new Set();
const planetId = new URLSearchParams(location.search).get('planet') || '';
let planet;
let linkReport;
const workspaceLink = (query='') => './?'+[planetId && 'planet='+encodeURIComponent(planetId),query].filter(Boolean).join('&');

async function api(route, body, method = 'POST') {
  const options = body === undefined ? {} : {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
    body: JSON.stringify(body)
  };
  const response = await studioFetch('./api/' + route, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '后台请求失败，请检查连接。');
  return data;
}

function message(id, text, error = false) {
  $(id).textContent = text;
  $(id).classList.toggle('has-error', error);
}

function showLinkCheck(report) {
  linkReport=report;
  const visible=Boolean(report?.nodes.length || report?.issues.length);
  $('link-check').hidden=!visible;
  if(!visible) return;
  const issues=report.issues;
  const names=new Map(report.nodes.map(node=>[node.id,node.code+' · '+node.title]));
  $('link-summary').textContent=issues.length ? '章节关联校验 · '+issues.length+' 条提醒' : '章节关联校验通过';
  $('link-issues').replaceChildren(...issues.map(issue=>{
    const row=document.createElement('li');
    row.textContent=[names.get(issue.nodeId),issue.line?'第 '+issue.line+' 行':'',issue.message].filter(Boolean).join(' · ');
    return row;
  }));
}

async function refreshLinkCheck() {
  if(planet) showLinkCheck(await api('planets/'+planet.id+'/links'));
}

function update() {
  const exists = $('mode').value === 'existing';
  const hasText = Boolean($('result').value.trim());
  $('new-fields').hidden = exists;
  $('existing-fields').hidden = !exists;
  for (const id of ['mode','source','instruction','chapter-id','chapter-title','outline-text']) $(id).disabled = busy;
  for (const id of ['outline-select-all','clear-outline','pick-outline']) $(id).disabled = busy || batchActive || !token;
  for (const control of $('outline-list').querySelectorAll('input,button')) {
    control.disabled = busy || batchActive || control.dataset.saved === 'true';
  }
  const available = imported.filter(chapter => !chapter.draftId);
  const selected = available.filter(chapter => chapter.selected).length;
  $('batch-count').textContent = `已选 ${selected} ${storyGraph ? '个节点' : '章'}`;
  $('outline-select-all').textContent = selected && selected === available.length ? '取消全选' : '全选';
  if (!available.length) $('outline-select-all').disabled = true;
  $('start-batch').disabled = !token || !modelReady || busy || batchActive || Boolean(connectionAction) || !selected;
  const focused = imported.find(chapter => chapter.nodeKey === storyFocus);
  $('story-play-planet').hidden = !planet || !storyGraph;
  $('story-play-planet').disabled = busy || batchActive;
  $('story-generate').hidden = !focused || Boolean(focused.draftId);
  $('story-generate').disabled = !token || !modelReady || busy || batchActive || Boolean(connectionAction);
  $('story-outlining').hidden = !focused;
  $('story-outlining').disabled = busy || batchActive;
  for (const id of ['story-add-branch','story-edit-routes']) {
    $(id).hidden = !focused;
    $(id).disabled = busy || batchActive;
  }
  for (const choice of $('story-nodes').querySelectorAll('input')) {
    const chapter = imported[Number(choice.dataset.index)];
    choice.checked = chapter.selected && !chapter.draftId;
    choice.disabled = busy || batchActive || Boolean(chapter.draftId);
  }
  $('stop-batch').hidden = !batchActive || !batchId;
  $('stop-batch').disabled = stoppingBatch;
  $('instruction').required = !$('outline-text').value.trim();
  $('result').readOnly = busy || !hasText && !rendered && !exists;
  $('start').disabled = !token || !modelReady || busy || batchActive || Boolean(connectionAction) || exists && !loaded;
  $('reconnect').disabled = !token || Boolean(connectionAction);
  $('model-switch').disabled = !token || busy || batchActive || Boolean(connectionAction);
  $('model-switch').textContent = '模型：'+providerLabel();
  $('repair-link').hidden = provider !== 'gemma';
  $('repair-link').disabled = !token || busy || batchActive || Boolean(connectionAction);
  $('start').textContent = hasText ? '按要求改稿' : '开始生成';
  if (loaded) $('open-draft').href = workspaceLink('chapter=' + encodeURIComponent(loaded.id));
  $('open-draft').hidden = !loaded || $('result').value !== baseline;
  $('open-art').href = $('open-draft').href + '&view=art';
  $('open-art').hidden = $('open-draft').hidden;
  $('cancel').hidden = !currentJob;
  $('cancel').disabled = cancelling;
  $('undo').hidden = previous === null;
  $('undo').disabled = busy;
  $('check').disabled = busy || !hasText;
  $('repair-result').disabled = busy || !hasText || !canRepair;
  $('export-md').disabled = !hasText;
  $('save-result').disabled = busy || !hasText || exists && !loaded;
  $('save-result').textContent = exists ? '保存为当前章节草稿' : '保存为新草稿';
}

function clearIssues(text = '校验会检查角色、分支跳转和结局积分范围。') {
  $('issues').replaceChildren();
  $('issues').hidden = true;
  $('repair-result').hidden = true;
  message('validation', text);
}

function showIssues(result) {
  const items = [...result.errors.map(issue => ({ ...issue, error:true })), ...result.warnings];
  $('issues').replaceChildren(...items.map(issue => {
    const item = document.createElement('li');
    item.textContent = `第 ${issue.line} 行 · ${issue.message}`;
    if (issue.error) item.className = 'has-error';
    return item;
  }));
  $('issues').hidden = !items.length;
  $('repair-result').hidden = !items.length;
  message('validation', result.ok ? '章节校验通过。' : '原稿需要修改，请检查下面的提示。', !result.ok);
}

function setResult(markdown) {
  rendered = markdown;
  $('result').value = markdown;
  $('open-draft').hidden = true;
  update();
}

async function checkConnection() {
  if (connectionAction) return;
  connectionAction = 'check';
  update();
  try {
    const status = await api('chapter-generation/status?provider='+provider);
    modelReady = status.ready;
    if (provider === 'deepseek') {
      message('model-status',status.ready ? `DeepSeek 已配置 · ${status.model}` : '后台尚未配置 DeepSeek',!status.ready);
      return;
    }
    const label = status.active ? 'Mac 正在生成章节'
      : status.loaded ? 'Gemma 4 已加载' : 'Gemma 4 待命 · 点击生成时启动';
    const offline = status.onDemand ? 'Mac 生成服务未连接 · 确认 Mac 在线' : 'Gemma 4 未就绪 · 检查 Mac 上的 LM Studio';
    message('model-status', status.ready ? label : offline, !status.ready);
  } catch {
    modelReady = false;
    message('model-status','无法检查模型连接。',true);
  } finally {
    connectionAction = '';
    update();
  }
}

async function repairConnection() {
  if (connectionAction || busy || batchActive || !token) return;
  connectionAction = 'repair';
  update();
  message('model-status','正在唤起 Mac 上的 LM Studio 并自检…');
  let started = false;
  try {
    const job = await api('chapter-generation/repair', {});
    started = true;
    const result = await watchModelJob(job.id);
    if (result.status !== 'completed') throw new Error(result.error || '模型自检失败。');
    modelReady = true;
    message('model-status','Gemma 4 自检通过 · 可以开始生成');
  } catch (error) {
    if (started) modelReady = false;
    message('model-status',error.message,true);
  } finally {
    connectionAction = '';
    update();
  }
}

async function guarded(action) {
  if (busy) return;
  busy = true;
  update();
  try {
    await action();
  } catch (error) {
    message('job-status', error.message, true);
  } finally {
    busy = false;
    update();
  }
}

async function switchSource(confirmDiscard) {
  if (confirmDiscard && $('result').value !== baseline && !window.confirm('切换章节将离开这份未保存的原稿。继续切换？')) {
    $('mode').value = selectMode;
    $('source').value = selectDraft;
    return;
  }
  await guarded(async () => {
    const mode = $('mode').value;
    const source = $('source').value;
    try {
      loaded = mode === 'existing' && source ? await api('drafts/' + source) : null;
    } catch (error) {
      $('mode').value = selectMode;
      $('source').value = selectDraft;
      throw error;
    }
    selectMode = mode;
    selectDraft = source;
    previous = null;
    baseline = loaded?.markdown || '';
    setResult(baseline);
    clearIssues();
    message('source-status', loaded ? '当前草稿已载入右侧编辑区。' : '暂无可改写的章节草稿。');
    message('job-status', loaded ? '填写要求后，可在当前原稿上继续改稿。' : '请填写提纲或改稿要求。');
  });
}

function targetId() {
  return $('mode').value === 'existing' ? loaded?.id : $('chapter-id').value.trim();
}

function showOutlineLength() {
  const count = $('outline-text').value.trim().length;
  message('outline-length', `${count.toLocaleString('zh-CN')} 字符 · 将与创作要求一起发送给 ${providerLabel()}。`);
}

function availableId(chapter, index) {
  const used = new Set([...reservedIds,...[...$('source').options].map(option => option.value)]);
  const base = chapter.id || 'outline_' + (index + 1);
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(base.slice(0,42) + '_' + suffix)) suffix++;
  return base.slice(0,42) + '_' + suffix;
}

function rememberOutlineEdits() {
  if (outlineIndex < 0) return;
  const chapter = imported[outlineIndex];
  chapter.markdown = $('outline-text').value;
  if ($('mode').value === 'new') {
    chapter.id = $('chapter-id').value.trim();
    chapter.title = $('chapter-title').value.trim() || chapter.title;
    chapter.instruction = $('instruction').value;
  }
}

function renderOutlines() {
  if (storyGraph) {
    refreshStoryMap();
    update();
    return;
  }
  $('outline-list').replaceChildren(...imported.map((chapter,index) => {
    const item = document.createElement('li');
    item.className = 'outline-row';
    const label = document.createElement('label');
    label.className = 'outline-choice';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = chapter.selected && !chapter.draftId;
    check.dataset.saved = String(Boolean(chapter.draftId));
    check.onchange = () => { chapter.selected = check.checked; update(); };
    const name = document.createElement('span');
    name.textContent = chapter.code ? `${chapter.code} · ${chapter.title}` : chapter.title;
    const meta = document.createElement('small');
    meta.className = 'outline-meta';
    meta.textContent = `${chapter.code ? chapter.id + ' · ' : ''}原文第 ${chapter.line} 行${chapter.draftId ? ' · 已存草稿' : ''}`;
    name.append(meta);
    label.append(check,name);
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.textContent = '查看大纲';
    preview.setAttribute('aria-label',`查看大纲 · ${chapter.title}`);
    preview.setAttribute('aria-current',String(index === outlineIndex));
    preview.onclick = async () => {
      if (index !== outlineIndex) {
        if (!confirmOutlineSwitch()) return;
        rememberOutlineEdits();
        await useOutline(index,true);
      } else {
        $('outline-preview').open = true;
      }
      $('outline-preview-title').tabIndex = 0;
      $('outline-preview-title').focus();
    };
    item.append(label,preview);
    return item;
  }));
  update();
}

function renderStoryMap() {
  storyDrawing?.disconnect();
  $('story-nodes').replaceChildren();
  $('outline-list').hidden = Boolean(storyGraph);
  $('story-map').hidden = !storyGraph;
  $('outline-list-heading').textContent = storyGraph ? '故事分支脑图' : '已识别的章节';
  if (!storyGraph) return;
  const nodes = new Map([...imported,...storyGraph.terminals].map(node => [node.nodeKey || node.id,node]));
  const entryId = imported[0]?.nodeKey;
  const rows = placeStoryNodes([...nodes.keys()],storyGraph.edges);
  for (const row of rows) {
    const lane = document.createElement('div');
    lane.className = 'story-rank';
    for (const id of row) {
      const entry = nodes.get(id);
      const card = document.createElement('div');
      card.className = 'story-card';
      card.dataset.storyNode = id;
      const top = document.createElement('div');
      top.className = 'story-card-top';
      const code = document.createElement('small');
      code.className = 'outline-meta';
      code.textContent = entry.code ? entry.code+(id===entryId?' · 试玩入口':'') : entry.kind === 'ending' ? '结局' : '结算';
      top.append(code);
      if (entry.nodeKey) {
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.dataset.index = imported.indexOf(entry);
        check.setAttribute('aria-label',`勾选 ${entry.code} · ${entry.title}`);
        check.onchange = () => { entry.selected = check.checked; update(); };
        top.append(check);
      } else {
        card.classList.add('story-terminal');
      }
      const title = document.createElement('button');
      title.type = 'button';
      title.className = 'story-card-title';
      title.textContent = entry.title;
      title.setAttribute('aria-label',[entry.code,entry.title].filter(Boolean).join(' · '));
      title.onclick = () => { storyFocus = id; refreshStoryMap(); update(); };
      const status = document.createElement('small');
      status.className = 'outline-meta story-card-status';
      card.append(top,title,status);
      lane.append(card);
    }
    $('story-nodes').append(lane);
  }
  storyDrawing = connectStoryMap($('story-connections'),$('story-surface'),storyGraph.edges);
  refreshStoryMap();
}

function refreshStoryMap() {
  const nodes = new Map([...imported,...storyGraph.terminals].map(node => [node.nodeKey || node.id,node]));
  for (const card of $('story-nodes').querySelectorAll('[data-story-node]')) {
    const entry = nodes.get(card.dataset.storyNode);
    if (!entry) continue;
    card.setAttribute('aria-current',String(card.dataset.storyNode === storyFocus));
    card.dataset.status = entry.batchStatus || '';
    card.querySelector('.story-card-status').textContent = entry.nodeKey
      ? (entry.needsReview ? '已保存 · 待校验' : storyStates[entry.batchStatus] || '待生成') : '';
  }
  const entry = nodes.get(storyFocus);
  if (!entry) return;
  message('story-title',[entry.code,entry.title].filter(Boolean).join(' · '));
  message('story-meta', entry.nodeKey ? `${entry.id} · ${entry.manual ? '手动新增' : '原文第 '+entry.line+' 行'}` : entry.kind === 'ending' ? '结局' : '按积分匹配结局');
  const relation=linkReport?.nodes.find(item=>item.id===storyFocus);
  if(relation?.chapterId) $('story-meta').append(' · 草稿 '+relation.chapterId);
  const next = storyGraph.edges.filter(edge => edge.from === storyFocus).map(edge => {
    const target = nodes.get(edge.to);
    const score = Number.isInteger(edge.score) ? ` · ${edge.score > 0 ? '+' : ''}${edge.score} 分` : '';
    return [target?.code,target?.title,edge.label && `（${edge.label}${score}）`].filter(Boolean).join(' ');
  });
  const previous=relation?.previous.map(item=>item.code+' '+item.title) || [];
  message('story-next',[previous.length?'上游 · '+[...new Set(previous)].join(' / '):'',next.length?'后续 · '+next.join(' / '):''].filter(Boolean).join(' ｜ '));
  for (const [id,suffix] of [['story-edit',''],['story-art','&view=art']]) {
    $(id).hidden = !entry.draftId;
    if (entry.draftId) $(id).href = workspaceLink('chapter='+encodeURIComponent(entry.draftId)+suffix);
    if (hosted) $(id).target = '_self';
  }
  $('story-play').hidden=!entry.draftId;
  $('story-play').onclick=()=>openPlaytest('./api/draft-playtest/'+encodeURIComponent(entry.draftId),(text,error)=>message('outline-status',text,error));
  const draft = draftPreviews.get(entry.draftId);
  const prefix = outlinePreface ? outlinePreface+'\n\n' : '';
  const outline = entry.markdown?.startsWith(prefix) ? entry.markdown.slice(prefix.length) : entry.markdown;
  const preview = $('story-preview');
  const previousNode = preview.dataset.node;
  const text = draft || entry.error || (entry.draftId ? '正在载入草稿…' : outline || '');
  if (preview.textContent !== text) message('story-preview',text);
  if (previousNode !== storyFocus) {
    preview.dataset.node = storyFocus;
    preview.scrollTop = 0;
  }
  $('story-preview').hidden = !entry.nodeKey;
  if (entry.draftId && !draft) {
    const id = entry.draftId;
    if (draftPreviews.has(id)) return;
    draftPreviews.set(id,'');
    api('drafts/'+id).then(data => {
      draftPreviews.set(id,data.markdown);
      if (storyGraph && nodes.get(storyFocus)?.draftId === id) refreshStoryMap();
    }).catch(error => {
      draftPreviews.delete(id);
      if (nodes.get(storyFocus)?.draftId === id) message('story-preview',error.message,true);
    });
  }
}

function saveStoryProgress() {
  if (planet) return;
  const saved = imported.filter(chapter => chapter.draftId).map(({nodeKey,draftId,needsReview}) => ({nodeKey,draftId,needsReview}));
  try { localStorage.setItem(storyProgressKey,JSON.stringify(saved)); } catch {}
}

async function saveStoryMap() {
  const prefix = outlinePreface ? outlinePreface+'\n\n' : '';
  const chapters = imported.map(({nodeKey,code,title,id,line,markdown,manual,instruction}) => ({
    code,title,id:nodeKey,line,manual,instruction,
    draftIdSuggestion:id,
    includesPreface:Boolean(prefix && markdown.startsWith(prefix)),
    markdown:prefix && markdown.startsWith(prefix) ? markdown.slice(prefix.length) : markdown
  }));
  const result = {method:'nodes',split:chapters.length > 1,chapters,preface:outlinePreface,
    supplement:planet?.outline?.result.supplement,graph:storyGraph};
  if (planet) {
    planet=await api('planets/'+planet.id+'/outline',{outline:{filename:storyFilename,result},revision:planet.outline?.revision},'PUT');
    showLinkCheck(planet.links);
    return true;
  }
  try {
    localStorage.setItem(storyImportKey,JSON.stringify({filename:storyFilename,result}));
    return true;
  } catch {
    return false;
  }
}

function addRouteRow({label = '',score = 0,to = ''} = {}) {
  const row = document.createElement('div');
  row.className = 'branch-route';
  const text = document.createElement('input');
  text.value = label;
  text.required = true;
  text.maxLength = 120;
  const points = document.createElement('input');
  points.type = 'number';
  points.min = '-10000';
  points.max = '10000';
  points.required = true;
  points.value = score;
  const target = document.createElement('select');
  target.required = true;
  target.add(new Option('请选择下一节点',''));
  const targets = imported.filter(node => node.nodeKey !== (branchEditor.node?.id || branchEditor.source.nodeKey));
  for (const node of targets) target.add(new Option(`${node.code} · ${node.title}`,node.nodeKey));
  const terminals = storyGraph.terminals.some(node => node.id === settlement.id)
    ? storyGraph.terminals : [...storyGraph.terminals,settlement];
  for (const node of terminals) target.add(new Option(node.title,node.id));
  target.value = to;
  for (const [title,control] of [['选项文案',text],['积分',points],['下一节点',target]]) {
    const field = document.createElement('label');
    field.textContent = title;
    field.append(control);
    row.append(field);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '移除';
  remove.onclick = () => row.remove();
  row.append(remove);
  $('branch-routes').append(row);
}

function openBranchEditor(creating) {
  const source = imported.find(node => node.nodeKey === storyFocus);
  if (!source || busy || batchActive) return;
  branchEditor = {source,creating,node:null};
  $('branch-form').reset();
  $('branch-heading').textContent = `${creating ? '新增分支' : '编辑跳转'} · ${source.code} ${source.title}`;
  $('branch-source-fields').hidden = !creating;
  $('branch-config').hidden = creating;
  $('branch-inbound').required = creating;
  $('branch-inbound-score').required = creating;
  $('branch-markdown').required = creating;
  $('branch-routes').replaceChildren();
  $('branch-save').disabled = creating;
  $('branch-save').textContent = creating ? '保存分支' : '保存跳转';
  message('branch-error','');
  if (creating) {
    const number = Math.max(...imported.map(node => Number(node.code.match(/^N(\d+)/)[1]))) + 1;
    const next = String(number).padStart(2,'0');
    $('branch-markdown').value = '#### N'+next+' · 新节点标题 `branch_'+next+'`\n\n##### 画面\n填写这一幕的画面。\n\n##### 对白\n填写这一幕的对白。\n\n##### 选项\n- 继续前进｜0';
  } else {
    const routes = storyGraph.edges.filter(edge => edge.from === source.nodeKey);
    for (const route of routes) addRouteRow({ ...route,label:route.label || '继续前往 '+(imported.find(node => node.nodeKey === route.to)?.title || storyGraph.terminals.find(node => node.id === route.to)?.title) });
    if (!routes.length) addRouteRow();
  }
  $('branch-dialog').showModal();
}

$('story-add-branch').onclick = () => openBranchEditor(true);
$('story-edit-routes').onclick = () => openBranchEditor(false);
$('branch-close').onclick = $('branch-cancel').onclick = () => $('branch-dialog').close();
$('branch-add-option').onclick = () => addRouteRow();
$('branch-markdown').oninput = () => {
  $('branch-config').hidden = true;
  $('branch-save').disabled = true;
  $('branch-routes').replaceChildren();
};
$('branch-parse').onclick = () => {
  try {
    const node = parseBranchNode($('branch-markdown').value);
    if (imported.some(item => item.code === node.code || item.nodeKey === node.id)) throw new Error('节点编号或英文 ID 已存在。');
    branchEditor.node = node;
    $('branch-routes').replaceChildren();
    for (const choice of node.choices) addRouteRow(choice);
    $('branch-config').hidden = false;
    $('branch-save').disabled = false;
    message('branch-error','');
    $('branch-routes').querySelector('select')?.focus();
  } catch (error) {
    message('branch-error',error.message,true);
  }
};
$('branch-form').onsubmit = async event => {
  event.preventDefault();
  if ($('branch-save').disabled) return;
  const {source,creating,node} = branchEditor;
  const previousGraph=storyGraph;
  const previousFocus=storyFocus;
  const previousCount=imported.length;
  const choices = [...$('branch-routes').children].map(row => {
    const [label,score,to] = row.querySelectorAll('input,select');
    return {label:label.value,score:score.valueAsNumber,to:to.value};
  });
  $('branch-save').disabled=true;
  try {
    if (creating && !choices.length) throw new Error('新节点至少要有一个选项。');
    const changes = new Map([[source.nodeKey,choices]]);
    let baseGraph = storyGraph;
    if (creating) {
      const incoming = { label:$('branch-inbound').value,score:$('branch-inbound-score').valueAsNumber,to:node.id };
      if (!incoming.label.trim() || !Number.isInteger(incoming.score) || Math.abs(incoming.score) > 10000) {
        throw new Error('请填写进入分支的选项，分值须为 -10000 到 10000 的整数。');
      }
      baseGraph = {...storyGraph,edges:[...storyGraph.edges,{from:source.nodeKey,...incoming,label:incoming.label.trim()}]};
      changes.delete(source.nodeKey);
      changes.set(node.id,choices);
    }
    const nextGraph = replaceStoryRoutes(baseGraph,changes);
    rememberOutlineEdits();
    storyGraph = nextGraph;
    if (creating) {
      const {code,title,id,markdown} = node;
      const line = Math.max(...imported.map(item => item.line)) + 1;
      imported.push({code,title,id,markdown,line,nodeKey:id,manual:true,selected:false});
      storyFocus = id;
    }
    const saved = await saveStoryMap();
    $('branch-dialog').close();
    renderStoryMap();
    update();
    message('outline-status',saved ? (creating ? '新分支已保存到脑图。' : '选项跳转已保存到脑图。') : '已更新当前脑图。浏览器存储不可用，刷新会丢失本次改动。',!saved);
    $('story-nodes').querySelector(`[data-story-node="${storyFocus}"] .story-card-title`)?.focus();
  } catch (error) {
    storyGraph=previousGraph;
    storyFocus=previousFocus;
    imported.length=previousCount;
    message('branch-error',error.message,true);
  } finally {
    $('branch-save').disabled=false;
  }
};

$('story-outlining').onclick = async () => {
  const index = imported.findIndex(chapter => chapter.nodeKey === storyFocus);
  if (index < 0 || !confirmOutlineSwitch()) return;
  rememberOutlineEdits();
  await useOutline(index,true);
  $('outline-preview-title').focus();
};

async function useOutline(index, expand = false) {
  const chapter = imported[index];
  if (!chapter) return;
  $('mode').value = 'new';
  await switchSource(false);
  outlineIndex = index;
  $('outline-text').value = chapter.markdown;
  $('chapter-title').value = chapter.title;
  $('chapter-id').value = availableId(chapter,index);
  $('instruction').value = chapter.instruction || '';
  $('outline-preview').open = expand;
  $('outline-preview-title').textContent = `查看或编辑大纲 · ${chapter.title}`;
  message('job-status','已带入本章大纲。可补充要求，再点击开始生成。');
  showOutlineLength();
  renderOutlines();
}

function confirmOutlineSwitch() {
  return $('result').value === baseline || window.confirm('切换大纲会离开未保存的章节原稿。继续？');
}

$('pick-outline').onclick = () => $('outline-file').click();
$('story-play-planet').onclick = () => openPlaytest('./api/planets/'+encodeURIComponent(planet.id)+'/playtest',
  (text,error)=>message('outline-status',text,error));
function showImportedOutline(result, filename) {
  imported = result.chapters.map((chapter,index) => ({
    ...chapter,id:chapter.draftIdSuggestion || chapter.id || 'outline_'+(index+1),nodeKey:chapter.code ? chapter.id : '',
    selected:!result.graph
  }));
  storyGraph = result.graph || null;
  if (planet) {
    for (const node of imported) {
      const attached=planet.chapters.find(chapter=>chapter.nodeKey===node.nodeKey);
      if (attached) Object.assign(node,{draftId:attached.id,batchStatus:'saved'});
    }
  }
  storyFilename = filename;
  storyFocus = imported[0]?.nodeKey || '';
  outlinePreface = result.preface || '';
  $('outline-fields').hidden = false;
  renderStoryMap();
  const outcome = result.split ? `识别出 ${imported.length} 章` : '按单章导入';
  const summary = storyGraph ? `识别出 ${imported.length} 个故事节点`
    : result.method === 'deepseek' ? 'DeepSeek ' + outcome : outcome + ' · ' + result.fallbackReason;
  message('outline-status',`${filename} · ${summary}`);
}

async function importOutline(readOutline) {
  busy = true;
  update();
  message('outline-status','正在识别章节…');
  try {
    const {markdown,filename} = await readOutline();
    const result = await api('outline/parse',{ markdown,filename });
    if (planet && !result.graph) {
      result.chapters=result.chapters.map((chapter,index)=>({
        ...chapter,code:'N'+String(index+1).padStart(2,'0'),
        id:'outline_'+(index+1)+(chapter.id ? '_'+chapter.id.slice(0,32) : '')
      }));
      result.graph={edges:result.chapters.slice(0,-1).map((chapter,index)=>({
        from:chapter.id,to:result.chapters[index+1].id,label:''
      })),terminals:[]};
    }
    if (planet) {
      const prefix=result.preface ? result.preface+'\n\n' : '';
      const outline={filename,result:{...result,chapters:result.chapters.map(chapter=>({
        ...chapter,includesPreface:Boolean(prefix && chapter.markdown.startsWith(prefix)),
        markdown:prefix && chapter.markdown.startsWith(prefix) ? chapter.markdown.slice(prefix.length) : chapter.markdown
      }))}};
      planet=await api('planets/'+planet.id+'/outline',{outline,revision:planet.outline?.revision},'PUT');
      showLinkCheck(planet.links);
    }
    else showLinkCheck(result.graph ? {nodes:[],issues:result.graph.importIssues || []} : null);
    showImportedOutline(result,filename);
    if (!planet) {
      localStorage.removeItem(storyProgressKey);
      sessionStorage.removeItem(storyProgressKey);
      if (storyGraph) await saveStoryMap();
      else {
        localStorage.removeItem(storyImportKey);
        sessionStorage.removeItem(storyImportKey);
      }
    }
  } catch (error) {
    message('outline-status',error.message,true);
    return false;
  } finally {
    busy = false;
    update();
  }
  await useOutline(0);
  return true;
}

$('outline-file').onchange = async () => {
  const file = $('outline-file').files[0];
  $('outline-file').value = '';
  if (!file || busy || batchActive || !confirmOutlineSwitch()) return;
  if (planet?.outline && !window.confirm('替换本星球的大纲和脑图？已有章节草稿会保留。')) return;
  if (file.size > 160 * 1024) {
    message('outline-status','大纲文件不能超过 160 KB。',true);
    return;
  }
  if (!/\.(?:md|markdown)$/i.test(file.name)) {
    message('outline-status','请选择 .md 或 .markdown 文件。',true);
    return;
  }
  const importedFile = await importOutline(async () => {
    try {
      const markdown = new TextDecoder('utf-8',{ fatal:true }).decode(await file.arrayBuffer());
      return { markdown,filename:file.name };
    } catch {
      throw new Error('无法读取文件，请检查是否为 UTF-8 Markdown。');
    }
  });
  if (importedFile) sessionStorage.removeItem('starcat.pendingOutline');
};
$('outline-select-all').onclick = () => {
  const available = imported.filter(chapter => !chapter.draftId);
  const select = available.some(chapter => !chapter.selected);
  for (const chapter of available) chapter.selected = select;
  renderOutlines();
};
$('outline-text').oninput = () => {
  showOutlineLength();
  update();
};
$('clear-outline').onclick = async () => {
  if (planet?.outline) {
    if (!window.confirm('移除本星球大纲和脑图？已有章节草稿会保留。')) return;
    try {
      planet=await api('planets/'+planet.id+'/outline',{outline:null,revision:planet.outline.revision},'PUT');
      showLinkCheck(planet.links);
    } catch(error) {message('outline-status',error.message,true);return;}
  }
  imported = [];
  showLinkCheck(null);
  if (!planet) {
    localStorage.removeItem(storyImportKey);
    localStorage.removeItem(storyProgressKey);
    sessionStorage.removeItem(storyImportKey);
    sessionStorage.removeItem(storyProgressKey);
  }
  storyGraph = null;
  storyFocus = '';
  renderStoryMap();
  outlinePreface = '';
  outlineIndex = -1;
  $('outline-text').value = '';
  $('outline-list').replaceChildren();
  $('outline-fields').hidden = true;
  message('outline-status','');
  update();
};

async function validate() {
  const expectedId=targetId() || '';
  const result = await api('preview', {markdown:$('result').value,expectedId,planetId:planet?.id,nodeKey:imported[outlineIndex]?.nodeKey});
  if(!expectedId){
    result.ok=false;
    result.errors.push({line:1,message:'请先在左侧填写章节编号。'});
  }
  showIssues(result);
  return result.ok;
}

async function watchModelJob(id, onProgress = () => {}) {
  let failures = 0;
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    let job;
    try {
      job = await api('chapter-generation/' + id);
      failures = 0;
    } catch (error) {
      if (++failures >= 3) throw error;
      onProgress(null);
      continue;
    }
    if (job.status === 'running' || job.status === 'repairing') {
      onProgress(job);
      continue;
    }
    return job;
  }
}

function renderBatch(batch) {
  const labels = {queued:'等待生成',running:'生成中',saved:'已保存草稿',failed:'生成失败',cancelled:'已跳过'};
  const saved = batch.chapters.filter(row => row.draftId).length;
  const failed = batch.chapters.filter(row => row.status === 'failed').length;
  const active = batch.chapters.find(row => row.status === 'running');
  const heading = batch.stopping && active ? '正在完成当前章，后续章节将跳过'
    : active ? `正在生成「${active.title}」` : batch.status === 'cancelled' ? '批量生成已停止' : '批量生成结束';
  const unit = storyGraph ? '个节点' : '章';
  message('batch-status',`${heading} · 已保存 ${saved}/${batch.chapters.length} ${unit}${failed ? ` · ${failed} ${unit}失败` : ''}`);
  const rowsKey = JSON.stringify(batch.chapters);
  if (rowsKey === batchRows) return;
  batchRows = rowsKey;
  const rows = batch.chapters.map(row => {
    const source = batchSources.get(row.line);
    if (source) {
      source.batchStatus = row.status;
      source.needsReview = row.needsReview;
      source.error = row.error;
    }
    const entry = document.createElement('li');
    entry.className = 'outline-row';
    const info = document.createElement('div');
    info.className = 'outline-entry';
    info.textContent = row.title;
    const meta = document.createElement('small');
    meta.className = 'outline-meta';
    meta.classList.toggle('has-error',Boolean(row.error));
    meta.textContent = row.error || (row.needsReview ? '已保存草稿 · 请检查原稿' : labels[row.status]);
    info.append(meta);
    entry.append(info);
    if (row.draftId) {
      if (source) source.draftId = row.draftId;
      if (![...$('source').options].some(option => option.value === row.draftId)) {
        $('source').add(new Option(row.title + ' · ' + row.draftId,row.draftId));
      }
      const actions = document.createElement('div');
      actions.className = 'outline-actions';
      for (const [text,suffix] of [['编辑草稿',''],['配图','&view=art']]) {
        const link = document.createElement('a');
        link.className = 'back-link';
        link.href = workspaceLink('chapter=' + encodeURIComponent(row.draftId) + suffix);
        link.target = hosted ? '_self' : '_blank';
        link.rel = 'noopener';
        link.textContent = text;
        link.setAttribute('aria-label',`${text} · ${row.title}`);
        actions.append(link);
      }
      entry.append(actions);
    }
    return entry;
  });
  const focusedLink = $('batch-list').contains(document.activeElement) ? document.activeElement.href : '';
  $('batch-list').replaceChildren(...rows);
  if (storyGraph) {
    saveStoryProgress();
    refreshStoryMap();
    update();
  }
  if (focusedLink) [...$('batch-list').querySelectorAll('a')].find(link => link.href === focusedLink)?.focus({preventScroll:true});
}

const batchSessionKey = 'starcat.chapterBatch.' + location.pathname + (planetId ? '.'+planetId : '');
async function followBatch(job) {
  batchId = job.id;
  $('batch-panel').hidden = false;
  update();
  const final = await watchModelJob(job.id, progress => {
    if (progress) renderBatch(progress);
    else message('batch-status','连接暂时中断，正在重新查询批量任务。',true);
  });
  renderBatch(final);
  batchId = '';
  await refreshLinkCheck();
  if(storyGraph) refreshStoryMap();
}

async function generateBatch(selected) {
  if (!selected.length || busy || batchActive || !modelReady || connectionAction) return;
  rememberOutlineEdits();
  const prefix = outlinePreface + '\n\n';
  const chapters = selected.map(chapter => {
    const withPreface = Boolean(outlinePreface && chapter.markdown.startsWith(prefix));
    const routes = storyGraph?.edges.filter(edge => edge.from === chapter.nodeKey && Number.isInteger(edge.score)) || [];
    const authorChoices = routes.length ? '\n\n以下选项以脑图的最新手动配置为准，请保留文案与积分。括号内是脑图里的跨节点目标，单节点草稿内请用合法的场景跳转或 @结算。\n'
      + routes.map(({label,score,to}) => `- ${label}｜${score}（${to}）`).join('\n') : '';
    return {
      line:chapter.line, id:chapter.id, title:chapter.title, instruction:chapter.instruction,nodeKey:chapter.nodeKey,
      markdown:(withPreface ? chapter.markdown.slice(prefix.length) : chapter.markdown)+authorChoices,
      withPreface
    };
  });
  batchActive = true;
  $('batch-panel').hidden = false;
  message('batch-status','正在提交批量生成任务…');
  update();
  try {
    const job = await api('chapter-generation/batch',{chapters,preface:outlinePreface,provider,planetId:planet?.id});
    batchSources = new Map(selected.map(chapter => [chapter.line,chapter]));
    try {
      sessionStorage.setItem(batchSessionKey,JSON.stringify({
        id:job.id,nodes:Object.fromEntries(selected.filter(chapter => chapter.nodeKey).map(chapter => [chapter.line,chapter.nodeKey]))
      }));
    } catch {}
    renderBatch(job);
    await followBatch(job);
  } catch (error) {
    message('batch-status',error.message,true);
  } finally {
    batchActive = false;
    stoppingBatch = false;
    renderOutlines();
    void checkConnection();
  }
}

$('start-batch').onclick = () => generateBatch(imported.filter(chapter => chapter.selected && !chapter.draftId));
$('story-generate').onclick = () => generateBatch(imported.filter(chapter => chapter.nodeKey === storyFocus && !chapter.draftId));

$('stop-batch').onclick = async () => {
  stoppingBatch = true;
  update();
  try {
    const result = await api('chapter-generation/' + batchId + '/cancel',{});
    renderBatch(result);
  } catch (error) {
    stoppingBatch = false;
    message('batch-status',error.message,true);
    update();
  }
};

$('request-form').addEventListener('submit', event => {
  event.preventDefault();
  if (batchActive || connectionAction) return;
  guarded(async () => {
    const mode = $('mode').value;
    const original = $('result').value;
    message('job-status', '正在提交生成请求…');
    const job = await api('chapter-generation', {
      mode, provider, chapterId:targetId(), title:$('chapter-title').value,
      instruction:$('instruction').value, markdown:original, revision:loaded?.revision,
      outline:$('outline-text').value
    });
    currentJob = job.id;
    message('model-status', providerLabel()+' 正在生成');
    update();
    try {
      const result = await watchModelJob(job.id, progress => {
        if (!progress) {
          message('job-status','连接暂时中断，正在重新查询任务。',true);
          return;
        }
        const label = progress.status === 'repairing' ? '正在修正章节格式和分支…' : providerLabel()+' 正在写作…';
        message('job-status', cancelling ? '正在停止生成…' : label);
      });
      if (result.status !== 'cancelled' && result.markdown) {
        previous = original;
        setResult(result.markdown);
        showIssues(result.validation);
      }
      const detail = result.error || (result.incomplete ? '原稿可能被截断，可以编辑后再校验。' : '生成完成，可以编辑或继续改稿。');
      message('job-status', result.status === 'cancelled' ? '已停止生成。' : detail, result.status === 'failed');
    } finally {
      currentJob = '';
      cancelling = false;
      setTimeout(() => { if (!currentJob) void checkConnection(); }, 3500);
    }
  });
});

$('cancel').onclick = async () => {
  if (!currentJob || cancelling) return;
  cancelling = true;
  update();
  try {
    await api('chapter-generation/' + currentJob + '/cancel', {});
  } catch (error) {
    cancelling = false;
    update();
    message('job-status', error.message, true);
  }
};

$('check').onclick = () => guarded(validate);
$('repair-result').onclick = () => guarded(async () => {
  const markdown=$('result').value;
  const expectedId=targetId() || '';
  message('job-status','DeepSeek 正在检查原稿并生成修复建议…');
  const result=await api('chapter-repair',{markdown,expectedId,planetId:planet?.id,nodeKey:imported[outlineIndex]?.nodeKey});
  message('job-status','修复建议已返回。');
  reviewRepair(result,()=>guarded(async()=>{
    if ($('result').value !== markdown || (targetId() || '') !== expectedId) throw new Error('原稿已更新，请重新校验并生成建议。');
    previous=markdown;
    setResult(result.markdown);
    await validate();
    message('job-status','已应用修复建议，可继续编辑或保存草稿。');
  }));
});
$('save-result').onclick = () => guarded(async () => {
  if (!await validate()) return;
  const existsBeforeSave = Boolean(loaded);
  const markdown = $('result').value;
  const result = loaded
    ? await api('drafts/' + loaded.id, { markdown, revision:loaded.revision }, 'PUT')
    : await api('drafts', { markdown,planetId:planet?.id,nodeKey:imported[outlineIndex]?.nodeKey });
  loaded = result;
  baseline = markdown;
  if (!existsBeforeSave && outlineIndex >= 0 && imported[outlineIndex].nodeKey) {
    const node = imported[outlineIndex];
    node.draftId = result.id;
    node.batchStatus = 'saved';
    draftPreviews.set(result.id,markdown);
    saveStoryProgress();
    refreshStoryMap();
  }
  if (!Array.from($('source').options).some(option => option.value === result.id)) {
    $('source').add(new Option($('chapter-title').value.trim() || result.id, result.id));
  }
  $('mode').value = selectMode = 'existing';
  $('source').value = selectDraft = result.id;
  message('source-status','当前草稿已载入右侧编辑区。');
  message('job-status','草稿已保存。可以打开 AI 画室为各幕制作图片。');
  await refreshLinkCheck();
  if(storyGraph) refreshStoryMap();
  update();
});

$('undo').onclick = () => {
  if (previous === null || busy) return;
  const restore = previous;
  previous = $('result').value;
  setResult(restore);
  clearIssues('已恢复上一稿，可以重新校验。');
};
$('export-md').onclick = () => {
  const url = URL.createObjectURL(new Blob([$('result').value], { type:'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = (targetId() || 'chapter') + '.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('result').oninput = () => {
  clearIssues('原稿已修改，请重新校验。');
  update();
};
$('mode').onchange = () => switchSource(true);
$('source').onchange = () => switchSource(true);
$('reconnect').onclick = checkConnection;
$('model-switch').onclick = () => {
  provider = provider === 'gemma' ? 'deepseek' : 'gemma';
  modelReady = false;
  try { localStorage.setItem(providerKey,provider); } catch {}
  showOutlineLength();
  void checkConnection();
};
$('repair-link').onclick = repairConnection;
window.addEventListener('beforeunload', event => {
  if ($('result').value !== baseline || currentJob) {
    event.preventDefault();
    event.returnValue = '';
  }
});

try {
  const [session, chapters] = await Promise.all([api('session'),api('chapters')]);
  token = session.token;
  api('chapter-generation/status?provider=deepseek').then(status=>{
    canRepair=status.ready;
    update();
  }).catch(()=>{});
  addStudioLogout(document.querySelector('.topbar'));
  if (planetId) {
    planet=await api('planets/'+encodeURIComponent(planetId));
    await refreshLinkCheck();
    $('studio-back').href=workspaceLink();
    $('planet-context').hidden=false;
    message('planet-context',planet.title);
    $('planet-roles-link').href=workspaceLink('view=roles');
    $('planet-roles-link').hidden=false;
    $('planet-audit-link').href=workspaceLink('view=audit');
    $('planet-audit-link').hidden=false;
  }
  for (const chapter of chapters.planets) reservedIds.add(chapter.id);
  for (const chapter of chapters.drafts) {
    reservedIds.add(chapter.id);
    if (!planet || planet.chapters.some(item=>item.id===chapter.id)) {
      $('source').add(new Option(chapter.title + ' · ' + chapter.id, chapter.id));
    }
  }
  const params = new URLSearchParams(location.search);
  const savedMap = planet ? planet.outline : JSON.parse(localStorage.getItem(storyImportKey) || sessionStorage.getItem(storyImportKey) || 'null');
  const selected = params.get('chapter');
  if ([...$('source').options].some(option=>option.value===selected)) {
    $('mode').value = 'existing';
    $('source').value = selected;
    await switchSource(false);
  }
  if (params.get('import') === 'outline') {
    let restored = false;
    if (params.get('from') === 'workspace') {
      const pending = sessionStorage.getItem('starcat.pendingOutline');
      if (pending && (!planet?.outline || window.confirm('替换本星球的大纲和脑图？已有章节草稿会保留。')) &&
          await importOutline(() => JSON.parse(pending))) {
        sessionStorage.removeItem('starcat.pendingOutline');
        restored = true;
      }
    }
    if (!restored && savedMap) {
      const {filename,result} = structuredClone(savedMap);
      if(!planet) showLinkCheck(result.graph ? {nodes:[],issues:result.graph.importIssues || []} : null);
      const prefix = result.preface ? result.preface+'\n\n' : '';
      for (const chapter of result.chapters) {
        if (chapter.includesPreface !== false) chapter.markdown = prefix+chapter.markdown;
      }
      showImportedOutline(result,filename);
      const prior = new Map((planet ? [] : JSON.parse(localStorage.getItem(storyProgressKey) || sessionStorage.getItem(storyProgressKey) || '[]')).map(entry => [entry.nodeKey,entry]));
      for (const node of imported) {
        const saved = prior.get(node.nodeKey);
        if (saved && chapters.drafts.some(draft => draft.id === saved.draftId)) {
          Object.assign(node,saved,{batchStatus:'saved'});
        }
      }
      await useOutline(0);
    }
    if (!imported.length) $('pick-outline').focus();
  }
  await checkConnection();
  const pendingBatch = sessionStorage.getItem(batchSessionKey);
  if (pendingBatch) {
    const saved = pendingBatch.startsWith('{') ? JSON.parse(pendingBatch) : {id:pendingBatch,nodes:{}};
    batchSources = new Map(imported.filter(chapter => saved.nodes[chapter.line] === chapter.nodeKey)
      .map(chapter => [chapter.line,chapter]));
    batchActive = true;
    try {
      await followBatch(saved);
    } catch (error) {
      sessionStorage.removeItem(batchSessionKey);
      message('batch-status',error.message,true);
    } finally {
      batchActive = false;
      stoppingBatch = false;
      renderOutlines();
    }
  }
} catch (error) {
  message('model-status', error.message, true);
}
