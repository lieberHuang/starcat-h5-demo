'use client';

import { useState } from 'react';

type Scene = 'adopt' | 'planet' | 'ending';

const endings = {
  listen: { badge: '柔光结局 · 01', title: '你们听见了星星', text: '猫猫把耳朵贴在地面，安静地陪那颗小星星唱完了歌。它重新亮起，也在你们的飞船上留下一枚温暖的星尘。', keepsake: '获得纪念物：会唱歌的星尘' },
  play: { badge: '奔跑结局 · 02', title: '你们追上了流星', text: '猫猫一个纵身扑进银色的光里。小星星笑着飞向天空，替你们画出一条从未被记录过的航线。', keepsake: '获得纪念物：流星航线图' },
};

export default function Home() {
  const [scene, setScene] = useState<Scene>('adopt');
  const [chosenEnding, setChosenEnding] = useState<keyof typeof endings>('listen');
  const choose = (ending: keyof typeof endings) => { setChosenEnding(ending); setScene('ending'); };
  const story = scene === 'adopt'
    ? { eyebrow: 'STARCAT · 领养舱', title: '要带我一起出发吗？', speaker: '刚醒来的小猫', dialogue: '我不太会开飞船……但我很会发现星星。' }
    : scene === 'planet'
      ? { eyebrow: '第一站 · 微光星', title: '有一颗星星在哭', speaker: '猫猫 · 米米', dialogue: '它说自己忘记了怎么发光。我们要不要陪它一会儿？' }
      : { eyebrow: endings[chosenEnding].badge, title: endings[chosenEnding].title, speaker: '星际日志', dialogue: endings[chosenEnding].text };

  return <main className="game-shell">
    <div className="grain" /><div className="star-field star-field-one" /><div className="star-field star-field-two" />
    <section className="phone" aria-label="星际猫猫冒险游戏演示">
      <div className="art-layer" /><div className="art-wash" />
      <header className="topbar">
        <button className="round-button" aria-label="返回" onClick={() => setScene('adopt')}>‹</button>
        <div className="progress-wrap" aria-label="当前旅程进度"><span>星际日志</span><div className="progress-line"><i style={{ width: scene === 'adopt' ? '16%' : scene === 'planet' ? '49%' : '78%' }} /></div></div>
        <button className="round-button muted" aria-label="设置">···</button>
      </header>
      <div className="chapter-pill">{scene === 'adopt' ? '序章 · 相遇' : scene === 'planet' ? '第一章 · 微光星' : '本次旅程'}</div>
      <div className="mini-cards" aria-hidden="true"><div><b>✦</b><span>心情</span><strong>好奇</strong></div><div><b>◌</b><span>燃料</span><strong>充足</strong></div></div>
      <section className="dialogue-card" aria-live="polite">
        <div className="eyebrow">{story.eyebrow}</div><h1>{story.title}</h1>
        <div className="speaker-row"><span className="avatar">🐾</span><div><p className="speaker">{story.speaker}</p><p className="dialogue">{story.dialogue}</p></div></div>
        {scene === 'adopt' && <div className="choices one-choice"><button className="choice primary" onClick={() => setScene('planet')}><span>✦</span> 领养米米，出发</button><p className="hint">每一次选择，都会在星图上留下痕迹</p></div>}
        {scene === 'planet' && <div className="choices"><button className="choice" onClick={() => choose('listen')}><span className="choice-number">A</span><div><strong>安静地听它唱歌</strong><small>也许陪伴就是最亮的光</small></div></button><button className="choice" onClick={() => choose('play')}><span className="choice-number">B</span><div><strong>邀请它一起追流星</strong><small>跑起来，答案或许在前面</small></div></button></div>}
        {scene === 'ending' && <div className="choices one-choice"><div className="keepsake">✦ {endings[chosenEnding].keepsake}</div><button className="choice primary" onClick={() => setScene('adopt')}><span>↺</span> 再次启程</button></div>}
      </section>
    </section>
    <aside className="demo-note"><span>STARCAT / H5 DEMO</span><h2>星际养猫，<br />每次选择都是故事。</h2><p>可试玩的叙事型游戏界面草案<br />点击选项体验分支与结局。</p><div className="legend"><i /> 暖金交互　<i /> 雾紫星球　<i /> 绘本叙事</div></aside>
  </main>;
}
