'use client';

import { useState } from 'react';

type Step = 'signal' | 'choice' | 'ending';
type Ending = 'stay' | 'run';

const endingData = {
  stay: { title: '信号恢复', lines: ['米米蜷在那颗暗淡的星星身旁。', '你们什么也没说，只是一起等。', '……滴。', '星星重新亮起，照亮了一条返航航线。'], item: '已记录：微光星尘 × 1' },
  run: { title: '未知航线', lines: ['米米跳进流星拖出的光带。', '它回头冲你眨了眨眼。', '警告：发现未登记星域。', '飞船正在进入一条从未被命名的航线。'], item: '已记录：失落航线 × 1' },
};

export default function Home() {
  const [step, setStep] = useState<Step>('signal');
  const [ending, setEnding] = useState<Ending>('stay');
  const select = (next: Ending) => { setEnding(next); setStep('ending'); };
  const log = step === 'signal'
    ? ['【接收中】来自微光星的短波信号。', '米米：……你听见了吗？', '米米：有颗星星在哭。它说自己忘记了怎么发光。']
    : step === 'choice'
      ? ['【定位完成】微光星位于舷窗外 2.4km。', '米米已经按下了减速按钮。', '它在等你的决定。']
      : endingData[ending].lines;

  return <main className="pixel-stage">
    <aside className="side-copy"><p>STARCAT // PLAYABLE DEMO</p><h1>把选择，<br />交给星光。</h1><span>PIXEL NARRATIVE / 01</span></aside>
    <section className="device" aria-label="STARCAT 像素风叙事游戏">
      <div className="scanlines" />
      <header className="terminal-header"><button onClick={() => setStep('signal')} aria-label="回到开头">‹</button><div><strong>STARCAT</strong><span>通讯记录 / 0038</span></div><button aria-label="更多选项">•••</button></header>
      <div className="status"><span className="signal-dot" /> LINK ESTABLISHED <i>00:14:22</i></div>
      <div className="pixel-art" aria-hidden="true"><div className="art-caption">微光星 · 外轨道</div></div>
      <section className="transcript" aria-live="polite">
        <p className="time-stamp">- STARDATE 006.14 -</p>
        {step === 'ending' && <h2>▣ {endingData[ending].title}</h2>}
        {log.map((line, index) => <p className={`message ${line.includes('米米') ? 'mimi' : ''}`} key={`${step}-${index}`}>{line}</p>)}
        {step === 'signal' && <button className="continue" onClick={() => setStep('choice')}>[ 回应米米的讯号 ] <span>›</span></button>}
        {step === 'choice' && <div className="options"><p className="system-line">请选择回复方式：</p><button onClick={() => select('stay')}><b>A</b><span>陪它坐一会儿</span><i>▸</i></button><button onClick={() => select('run')}><b>B</b><span>邀请它去追流星</span><i>▸</i></button></div>}
        {step === 'ending' && <div className="ending-actions"><p>+ {endingData[ending].item}</p><button className="continue" onClick={() => setStep('signal')}>[ 返回星图 ] <span>›</span></button></div>}
      </section>
      <footer><span>⊞ 背包</span><span>◈ 星图</span><span>▤ 日志</span></footer>
    </section>
    <div className="pixel-key"><span>■</span> 像素宇宙 <span>■</span> 通讯叙事 <span>■</span> 多线结局</div>
  </main>;
}
