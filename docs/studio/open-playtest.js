import {studioFetch} from './studio-connection.js';

const playerUrl = new URL('https://lieberhuang.github.io/starcat-h5-demo/chapter.html');
playerUrl.searchParams.set('v','chapter-transition');
export function openPlaytest(endpoint, report) {
  const player = window.open(playerUrl.href,'_blank');
  if (!player) {
    report('浏览器拦截了新标签页，请允许弹出窗口后重试。',true);
    return;
  }
  const timer = setTimeout(() => {
    window.removeEventListener('message',ready);
    report('试玩页未连接，请重新打开在线试玩。',true);
  },20000);
  async function ready(event) {
    if (event.origin !== playerUrl.origin || event.source !== player || event.data?.type !== 'starcat-playtest-ready') return;
    window.removeEventListener('message',ready);
    clearTimeout(timer);
    const channel = new MessageChannel();
    player.postMessage({type:'starcat-playtest-connect'},playerUrl.origin,[channel.port2]);
    try {
      const response = await studioFetch(endpoint);
      const chapter = await response.json();
      if (!response.ok) throw new Error(chapter.error || '无法载入试玩内容。');
      const allChapters = chapter.kind === 'planet' ? Object.entries(chapter.chapters) : [['',chapter]];
      const images = new Map();
      for (const [id,story] of allChapters) {
        for (const node of Object.values(story.nodes)) {
          if (!node.scene_image) continue;
          const key = id ? id+'/'+node.scene_image : node.scene_image;
          images.set(key,id ? './api/drafts/'+id+'/'+node.scene_image : endpoint+'/'+node.scene_image);
          node.scene_image = key;
        }
      }
      channel.port1.onmessage = async ({data}) => {
        if (data?.type !== 'image' || !images.has(data.path)) return;
        try {
          const response = await studioFetch(images.get(data.path));
          if (!response.ok) throw new Error('Image unavailable');
          channel.port1.postMessage({type:'image',path:data.path,blob:await response.blob()});
        } catch {
          channel.port1.postMessage({type:'image',path:data.path});
        }
      };
      channel.port1.postMessage({type:'chapter',chapter});
    } catch(error) {
      channel.port1.postMessage({type:'error',message:error.message});
      channel.port1.close();
    }
  }
  window.addEventListener('message',ready);
}
