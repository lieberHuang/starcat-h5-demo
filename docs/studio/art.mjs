// Shared by the Markdown compiler and the browser. No provider credentials live here.
export const artFields = {
  style:'画风', palette:'配色', pixels:'像素颗粒', lighting:'光照氛围',
  composition:'构图', avoid:'避免内容', size:'出图尺寸', quality:'出图质量'
};
export const artDefaults = {
  style:'大颗粒像素画，温柔的复古科幻冒险，简洁的几何形体',
  palette:'#101828, #30485b, #8ccbc1, #e5bd72，低饱和深蓝与暖金点光',
  pixels:'明显的大方块，统一像素网格，硬边，无抗锯齿，不用平滑渐变',
  lighting:'安静、柔和的环境光，少量暖色光源',
  composition:'环境叙事，主体轮廓清楚，留出呼吸空间，画面不含界面文字',
  avoid:'照片质感、3D 渲染、细碎像素、模糊、文字、水印、UI 按钮',
  size:'1536x1024', quality:'medium'
};
export const artPresets = [
  {name:'星际航行',values:{...artDefaults}},
  {name:'雨夜微光',values:{...artDefaults,palette:'#0c1628, #2c5262, #8ccbc1, #e5bd72，冷青雨夜与琥珀灯光',lighting:'雨夜，潮湿反光，暖黄灯光只照亮小片区域，孤独而温柔'}},
  {name:'温暖船舱',values:{...artDefaults,palette:'#202337, #5d485a, #ba8164, #f0d8aa，木色、陶土色与奶油金',lighting:'柔和的舱内暖光，舒适、亲密，窗外是深蓝星空'}},
  {name:'薄荷异星',values:{...artDefaults,palette:'#162735, #315b64, #8ccbc1, #d7d3a4，青绿与浅黄，低饱和',lighting:'薄雾与发光植物，安静、好奇，保留深色阴影'}}
];
export const imageModels = ['chatgpt-image-latest','gpt-image-2.5-sunburst','gpt-image-2.5-flare'];
export const imageSizes = ['1536x1024','1024x1536','1024x1024'];
export const imageQualities = ['low','medium','high'];

export function writeArt(markdown,values) {
  const block='## 美术预设\n'+Object.entries(artFields).map(([key,label])=>'- '+label+'：'+String(values[key]??artDefaults[key]).replace(/[\r\n]+/g,' ').trim()).join('\n')+'\n\n';
  const lines=markdown.replace(/\r\n?/g,'\n').split('\n');
  const start=lines.findIndex(line=>line.trim()==='## 美术预设');
  if(start>=0){let end=start+1;while(end<lines.length&&!/^## /.test(lines[end]))end++;lines.splice(start,end-start,...block.trimEnd().split('\n'),'');}
  else {const next=lines.findIndex(line=>/^## /.test(line));lines.splice(next<0?lines.length:next,0,...block.trimEnd().split('\n'),'');}
  return lines.join('\n');
}

export function writeSceneImage(markdown,nodeId,imagePath) {
  const lines=markdown.replace(/\r\n?/g,'\n').split('\n');
  const start=lines.findIndex(line=>line.match(/^## (?:场景|结局)\s+(\S+?)\s*[｜|]/)?.[1]===nodeId);
  if(start<0)throw new Error('目标场景已不存在，请重新选择。');
  let end=start+1;while(end<lines.length&&!/^## /.test(lines[end]))end++;
  const found=lines.findIndex((line,i)=>i>start&&i<end&&/^- 场景图[：:]/.test(line));
  if(found>=0)lines.splice(found,1,...(imagePath?['- 场景图：'+imagePath]:[]));
  else if(imagePath)lines.splice(start+1,0,'- 场景图：'+imagePath);
  return lines.join('\n');
}
