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
let planet;
let chapterId;
let planetScore=0;
let nextChapterTimer;

function choiceButton(text,action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'choice';
  button.textContent = text.replaceAll('{cat_name}','米米');
  button.onclick = action;
  log.append(button);
}

function enterChapter(id) {
  chapterId = id;
  chapter = planet.chapters[id];
  $('chapter-name').textContent = planet.title+' / '+chapter.title;
  score = chapter.scoring.initial;
  render(chapter.start);
}

function render(id) {
  clearTimeout(nextChapterTimer);
  nextChapterTimer=undefined;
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
    choiceButton(choice.text, () => {
      score += choice.score;
      const next = choice.target === '__score_end'
        ? chapter.scoring.rules.find(rule => (rule.min === null || score >= rule.min) &&
          (rule.max === null || score <= rule.max))?.target
        : choice.target;
      render(next);
      log.focus({preventScroll:true});
    });
  }
  if (ending && planet) {
    const routes = planet.routes[chapterId] || [];
    const [route] = routes;
    if (routes.length === 1 && route.next) {
      status.textContent='本章结束，即将进入「'+planet.chapters[route.next].title+'」';
      const advance = () => {
        if (nextChapterTimer === undefined) return;
        followRoute(route);
      };
      nextChapterTimer=setTimeout(advance,2500);
      choiceButton('立即进入下一章',advance);
    } else {
      for (const option of routes) choiceButton(option.label,()=>followRoute(option));
      if (!routes.length) status.textContent='星球试玩结束';
    }
  }
  log.scrollTop = 0;
}

function followRoute(route) {
  planetScore += route.score || 0;
  if (route.next) enterChapter(route.next);
  else if (route.endings?.length) {
    const ending=route.endings.find(item=>Number.isInteger(item.min) && Number.isInteger(item.max) &&
      planetScore>=item.min && planetScore<=item.max);
    if (ending) finishPlanet(ending.title);
    else {
      status.textContent='星球结局';
      log.replaceChildren();
      for (const item of route.endings) choiceButton(item.title,()=>finishPlanet(item.title));
    }
  } else finishPlanet(route.ending);
  log.focus({preventScroll:true});
}

function finishPlanet(ending) {
  status.textContent='星球试玩结束';
  $('scene-title').textContent=ending;
  log.replaceChildren();
  const title=document.createElement('h1');
  title.className='result';
  title.textContent=ending;
  log.append(title);
}

function restart() {
  if (planet) {planetScore=0;enterChapter(planet.start);return;}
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
        const payload=data.chapter;
        if (payload.kind==='planet') {
          planet=payload;
          $('restart').textContent='重玩本星球';
        } else {
          chapter=payload;
          $('chapter-name').textContent=chapter.title;
        }
        document.title=payload.title+' · STARCAT 试玩';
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
