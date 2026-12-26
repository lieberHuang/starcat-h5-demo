export function reviewRepair(result,onApply) {
  const node = (tag,text,className='') => {
    const element=document.createElement(tag);
    element.textContent=text;
    element.className=className;
    return element;
  };
  const dialog=node('dialog','', 'repair-review');
  dialog.setAttribute('aria-labelledby','repair-heading');
  const heading=node('h2','检查 DeepSeek 修复建议');
  heading.id='repair-heading';
  const {ok,errors,warnings}=result.validation;
  const status=node('p',ok ? '重新校验通过'+(warnings.length ? '，仍有 '+warnings.length+' 条提醒。' : '。')
    : '重新校验后仍有 '+errors.length+' 处错误，可继续修改。','callout'+(ok?'':' error'));
  const content=node('div','','repair-content');
  content.append(node('p',result.summary),status);
  if (errors.length || warnings.length) {
    const issues=node('ul','');
    for (const issue of [...errors,...warnings]) issues.append(node('li','第 '+issue.line+' 行 · '+issue.message));
    content.append(issues);
  }
  for (const change of result.changes) {
    const item=node('div','','repair-change');
    const line=change.to<change.from ? '在第 '+change.from+' 行前插入' :
      change.to===change.from ? '第 '+change.from+' 行' : '第 '+change.from+' 至 '+change.to+' 行';
    item.append(node('strong',line));
    if(change.before.length)item.append(node('pre',change.before.map(text=>'− '+text).join('\n'),'repair-before'));
    if(change.after.length)item.append(node('pre',change.after.map(text=>'+ '+text).join('\n'),'repair-after'));
    content.append(item);
  }
  const actions=node('div','','repair-actions');
  const cancel=node('button','保留原稿');
  const apply=node('button','应用到编辑器','primary');
  cancel.onclick=()=>dialog.close();
  apply.onclick=()=>{dialog.close();onApply();};
  actions.append(cancel,apply);
  dialog.append(heading,content,actions);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
}
