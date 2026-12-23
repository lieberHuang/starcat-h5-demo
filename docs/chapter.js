const $ = id => document.getElementById(id);
const status = $('session-status');
const log = $('log');
const art = document.querySelector('.chapter-art');
const image = $('scene-image');
const openerWindow = window.opener;
const speakers = { narrator:'旁白', companion:'米米', player:'你', system:'系统' };
const images = new Map();
let port;
let chapter;
let score;
let current;

function render(id) {
  const node = chapter.nodes[id];
  if (!node) {
    status.textContent = '这一幕无法载入';
    return;
  }
  current = id;
  const ending = node.ending ? chapter.endings[node.ending] : null;
  status.textContent = ending ? '已抵达结局' : '通讯已接通';
  $('scene-title').textContent = node.title;
  art.hidden = false;
  image.hidden = true;
  if (node.scene_image) {
    const url = images.get(node.scene_image);
    if (url) {
      image.src = url;
      image.alt = node.title+'场景图';
      image.hidden = false;
    } else if (!images.has(node.scene_image)) {
      images.set(node.scene_image,null);
      port.postMessage({type:'image',path:node.scene_image});
    }
  }
  log.replaceChildren();
  if (ending) {
    const heading = document.createElement('h1');
    heading.className = 'result';
    heading.textContent = ending.title;
    log.append(heading);
  }
  for (const {speaker,text} of node.messages) {
    const line = document.createElement('p');
    line.className = 'message' + (speaker === 'companion' ? ' mimi' : '');
    const name = document.createElement('span');
    name.textContent = (chapter.npcs[speaker]?.name || speakers[speaker] || speaker)+'：';
    line.append(name,text.replaceAll('{cat_name}','米米'));
    log.append(line);
  }
  for (const choice of node.choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'choice';
    button.textContent = choice.text.replaceAll('{cat_name}','米米');
    button.addEventListener('click', () => {
      score += choice.score;
      const next = choice.target === '__score_end'
        ? chapter.scoring.rules.find(rule => (rule.min === null || score >= rule.min) &&
          (rule.max === null || score <= rule.max))?.target
        : choice.target;
      render(next);
      log.focus({preventScroll:true});
    });
    log.append(button);
  }
  log.scrollTop = 0;
}

function restart() {
  score = chapter.scoring.initial;
  render(chapter.start);
}
$('restart').onclick = restart;
log.tabIndex = -1;

if (openerWindow) {
  const timer = setTimeout(() => { status.textContent = '未收到章节，请从工作台重新打开在线试玩。'; }, 20000);
  function connect(event) {
    if (event.source !== openerWindow || event.data?.type !== 'starcat-playtest-connect' || !event.ports[0]) return;
    window.removeEventListener('message',connect);
    window.opener = null;
    port = event.ports[0];
    port.onmessage = ({data}) => {
      if (data?.type === 'chapter' && !chapter) {
        clearTimeout(timer);
        chapter = data.chapter;
        $('chapter-name').textContent = chapter.title;
        document.title = chapter.title+' · STARCAT 试玩';
        $('restart').hidden = false;
        restart();
      } else if (data?.type === 'error') {
        clearTimeout(timer);
        status.textContent = data.message;
      } else if (data?.type === 'image' && images.has(data.path) && data.blob instanceof Blob) {
        const url = URL.createObjectURL(data.blob);
        images.set(data.path,url);
        const node = chapter?.nodes[current];
        if (node?.scene_image === data.path) {
          image.src = url;
          image.alt = node.title+'场景图';
          image.hidden = false;
        }
      }
    };
  }
  window.addEventListener('message',connect);
  openerWindow.postMessage({type:'starcat-playtest-ready'},'*');
} else {
  status.textContent = '请从章节工作台点击「在线试玩」。';
}
