const el=(tag,text='',cls='')=>{
  const node=document.createElement(tag);
  node.textContent=text;
  node.className=cls;
  return node;
};

function control(text,action,cls='') {
  const button=el('button',text,cls);
  button.type='button';
  button.onclick=action;
  return button;
}

function reportSection(report,after=false) {
  const section=el('section','','audit-section');
  section.append(el('h3',after?'修复后校验':'当前校验'));
  const errors=report.issues.filter(issue=>issue.level==='error').length;
  section.append(el('p',report.chapters+' 份章节草稿 · '+report.nodes+' 个脑图节点 · '+errors+' 处错误 · '+
    (report.issues.length-errors)+' 条提醒','audit-count'));
  const names=new Map(report.documents.map(doc=>[doc.id,doc.title]));
  const list=el('ul','','audit-issues');
  for (const issue of report.issues) {
    list.append(el('li',(names.get(issue.source) || '星球脑图')+(issue.line?' · 第 '+issue.line+' 行':'')+' · '+issue.message,
      issue.level==='error'?'audit-error':''));
  }
  if(report.issues.length) section.append(list);
  else section.append(el('p',report.sources?'结构与积分校验通过。':'导入星球大纲或保存章节后，即可检查剧情。','callout'));
  return section;
}

function changedLines(before,after,title) {
  const item=el('div','','repair-change');
  item.append(el('strong',title));
  if(before) item.append(el('pre',before,'repair-before'));
  if(after) item.append(el('pre',after,'repair-after'));
  return item;
}

function showProposal(content,proposal) {
  if(proposal.summary) content.append(el('p',proposal.summary,'audit-summary'));
  if(proposal.findings.length) {
    const findings=el('section','','audit-section');
    const list=el('ul','','audit-issues');
    for(const text of proposal.findings) list.append(el('li',text));
    findings.append(el('h3','需确认的剧情问题'),list);
    content.append(findings);
  }
  content.append(reportSection(proposal.after,true));
  for(const doc of proposal.documents) {
    const section=el('details','','audit-diff');
    section.open=true;
    section.append(el('summary',doc.title+' · '+doc.changes.length+' 处改动'));
    for(const {from,to,before,after} of doc.changes) {
      const line=to<from ? '在第 '+from+' 行前插入' : '第 '+from+(from===to?' 行':'–'+to+' 行');
      section.append(changedLines(before.map(text=>'− '+text).join('\n'),after.map(text=>'+ '+text).join('\n'),line));
    }
    content.append(section);
  }
  if(proposal.graphChanges.length) {
    const section=el('details','','audit-diff');
    section.open=true;
    section.append(el('summary','脑图和星球结局 · '+proposal.graphChanges.length+' 处改动'));
    for(const change of proposal.graphChanges) section.append(changedLines(change.before,change.after,change.title));
    content.append(section);
  }
}

export function showPlanetAudit({report,request,onSaved}) {
  const dialog=el('dialog','','repair-review planet-audit');
  const heading=el('h2',report.title+' · 整星球校验');
  heading.id='planet-audit-heading';
  dialog.setAttribute('aria-labelledby',heading.id);
  const content=el('div','','repair-content');
  const actions=el('div','','repair-actions');
  const status=el('p','','audit-status');
  status.setAttribute('role','status');
  const focus=el('textarea','','audit-focus');
  focus.id='planet-audit-focus';
  focus.rows=3;
  focus.maxLength=800;
  focus.placeholder='例如：确认守灯人在最后一章提到的信出现在前文';
  let busy=false;
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  const close=control('关闭',()=>dialog.close());
  const requestChanges=control('DeepSeek 全文检查',()=>run(async()=>{
    status.textContent='DeepSeek 正在检查整个星球的剧情…';
    const proposal=await request('',{focus:focus.value});
    content.replaceChildren();
    showProposal(content,proposal);
    actions.replaceChildren(control('返回校验',initial),close);
    if(proposal.token) actions.append(control('应用并保存',()=>run(async()=>{
      status.textContent='正在备份并保存星球内容…';
      const result=await request('/apply',{token:proposal.token});
      dialog.close();
      await onSaved(result);
    }),'primary'));
    status.textContent=proposal.token ? '确认后会保存这里显示的全部改动，并备份当前版本。' : '本轮没有可应用的改动。';
  }),'primary');

  function initial() {
    content.replaceChildren(reportSection(report));
    if(report.sources) {
      const label=el('label','校验重点（可选）');
      label.htmlFor=focus.id;
      content.append(label,focus);
    }
    requestChanges.disabled=!report.sources || !report.configured;
    actions.replaceChildren(close,requestChanges);
    status.textContent=report.configured ? '' : '后台需配置 DeepSeek 才能检查跨章剧情。';
    status.classList.remove('audit-error');
  }

  async function run(action) {
    if(busy) return;
    busy=true;
    status.classList.remove('audit-error');
    const controls=[...actions.querySelectorAll('button')];
    for(const button of controls) button.disabled=true;
    try {
      await action();
    } catch(error) {
      status.textContent=error.message;
      status.classList.add('audit-error');
    } finally {
      busy=false;
      for(const button of controls) if(button.parentNode===actions) button.disabled=false;
    }
  }

  initial();
  dialog.append(heading,content,status,actions);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
}
