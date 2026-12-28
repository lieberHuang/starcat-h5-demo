export const settlement = {id:'@结算',kind:'settlement',title:'章节结算'};

export function parseBranchNode(markdown) {
  const source = markdown.replace(/\r\n?/g,'\n').trim();
  const [heading,...lines] = source.split('\n');
  const match = heading.match(/^#### (N\d+[A-Z]?)\s*·\s*([^\n]+?)\s+`([a-z][a-z0-9_]{0,47})`$/);
  if (!match || ['constructor','prototype'].includes(match[3]) || match[2].length > 70) {
    throw new Error('请在首行填写四级节点标题，格式见范例。');
  }
  const start = lines.findIndex(line => line.trim() === '##### 选项');
  if (start < 0) throw new Error('请添加「##### 选项」并填写至少一个选项。');
  const rows = lines.slice(start+1).filter(line => line.trim());
  if (!rows.length) throw new Error('请填写至少一个选项。');
  const choices = rows.map(line => {
    const option = line.trim().match(/^-\s+([^|｜]+?)\s*[|｜]\s*([+-]?\d+)$/);
    if (!option || !option[1].trim() || Math.abs(Number(option[2])) > 10000) {
      throw new Error('选项格式为「- 选项文案｜+1」，分值须为 -10000 到 10000 的整数。');
    }
    return {label:option[1].trim(),score:Number(option[2]),to:''};
  });
  return {code:match[1],title:match[2],id:match[3],markdown:source,choices};
}

export function replaceStoryRoutes(graph, changes) {
  const edges = graph.edges.filter(edge => !changes.has(edge.from));
  for (const [from,choices] of changes) {
    for (const choice of choices) {
      if (!choice.to || !choice.label.trim() || !Number.isInteger(choice.score) || Math.abs(choice.score) > 10000) {
        throw new Error('请填写每个选项的文案和有效分值，并指定下一节点。');
      }
      edges.push({from,...choice,label:choice.label.trim()});
    }
  }
  const outgoing = new Map();
  for (const {from,to} of edges) {
    if (!outgoing.has(from)) outgoing.set(from,[]);
    outgoing.get(from).push(to);
  }
  const visited = new Set();
  const trail = new Set();
  function visit(id) {
    if (trail.has(id)) throw new Error('这些跳转会形成循环，请选择其他目标。');
    if (visited.has(id)) return;
    trail.add(id);
    for (const to of outgoing.get(id) || []) visit(to);
    trail.delete(id);
    visited.add(id);
  }
  for (const from of changes.keys()) {
    visited.clear();
    visit(from);
  }
  const terminals = graph.terminals.slice();
  if (edges.some(edge => edge.to === settlement.id) && !terminals.some(node => node.id === settlement.id)) terminals.push(settlement);
  const importIssues=graph.importIssues?.filter(issue=>!changes.has(issue.nodeId));
  return {...graph,edges,terminals,...(importIssues ? {importIssues} : {})};
}
