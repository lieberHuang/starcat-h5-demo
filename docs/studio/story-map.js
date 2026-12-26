export function placeStoryNodes(ids, edges) {
  const ranks = new Map(ids.map(id => [id,0]));
  const parents = new Map(ids.map(id => [id,0]));
  const outgoing = new Map(ids.map(id => [id,[]]));
  for (const {from,to} of edges) {
    if (to === ids[0] || !ranks.has(from) || !ranks.has(to)) continue;
    parents.set(to,parents.get(to)+1);
    outgoing.get(from).push(to);
  }
  const queue = ids.filter(id => parents.get(id) === 0);
  for (const id of queue) {
    for (const to of outgoing.get(id)) {
      ranks.set(to,Math.max(ranks.get(to),ranks.get(id)+1));
      parents.set(to,parents.get(to)-1);
      if (parents.get(to) === 0) queue.push(to);
    }
  }
  const rows = new Map();
  for (const id of ids) {
    const rank = ranks.get(id);
    if (!rows.has(rank)) rows.set(rank,[]);
    rows.get(rank).push(id);
  }
  return [...rows.entries()].sort(([a],[b]) => a-b).map(([,row]) => row);
}

export function connectStoryMap(canvas, surface, edges) {
  const draw = () => {
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.min(window.devicePixelRatio || 1,2);
    canvas.width = rect.width * scale;
    canvas.height = rect.height * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale,scale);
    const cards = new Map([...surface.querySelectorAll('[data-story-node]')]
      .map(node => [node.dataset.storyNode,node.getBoundingClientRect()]));
    for (const {from,to} of edges) {
      const source = cards.get(from), target = cards.get(to);
      if (!source || !target) continue;
      const x1 = source.left + source.width/2 - rect.left;
      const x2 = target.left + target.width/2 - rect.left;
      const y1 = source.bottom - rect.top;
      const y2 = target.top - rect.top - 4;
      const forward = y2 > y1;
      ctx.strokeStyle = forward ? '#749f9d' : '#c8a273';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x1,y1);
      if (forward) {
        const mid = Math.min(y1+18,(y1+y2)/2);
        ctx.lineTo(x1,mid);
        ctx.lineTo(x2,mid);
      } else {
        const side = Math.min(source.left,target.left) - rect.left - 10;
        ctx.lineTo(x1,y1+10);
        ctx.lineTo(side,y1+10);
        ctx.lineTo(side,y2-10);
        ctx.lineTo(x2,y2-10);
      }
      ctx.lineTo(x2,y2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2,y2+4);
      ctx.lineTo(x2-3,y2-2);
      ctx.lineTo(x2+3,y2-2);
      ctx.fill();
    }
  };
  const observer = new ResizeObserver(draw);
  observer.observe(surface);
  return { draw, disconnect:() => observer.disconnect() };
}
