// 저니형 섬: 광장, 길의 칸, 꼭대기를 차례로 돌며 콘솔 오류와 카드, 화면을 확인한다.
// 칸에서는 그날 일지가 설명판(#day)에 펼쳐지는지(첫날은 전시실 안내가 먼저), 폰에서 '이어 읽기'로 펼치고 접어도 카메라가 그대로인지,
// 광장의 '첫 봉우리부터 둘러보기'와, 광장에서 봉우리 건물을 누르면 꼭대기가 아니라 첫날로 가는지(봉우리 안에서 다시 누르면 꼭대기),
// 꼭대기에 닿자마자 카드를 누를 수 있는지, 광장으로 돌아오면 설명판이 사라지고 카메라가 섬 전체로 물러나는지도 본다. 게임까지 가기로 여러 칸을 지날 때는 칸마다 날짜가
// 말 머리 위에 뜨는지와, 지나간 칸의 기둥에 불이 켜지는지를 본다. 카메라의 움직임 자체는 island-camera.cjs 가 잰다.
//   node tools/island-walk.cjs <기본 주소> <스크린샷 폴더> [폭들, 쉼표로]
// Playwright 는 Be the Bee 저장소의 것을 빌려 쓴다: NODE_PATH="<Be the Bee 저장소>/node_modules" node tools/island-walk.cjs ...
// 섬은 로컬 서버(http://localhost:8130/, .claude/launch.json 의 hub)에서 연다. WebGL 은 swiftshader 로 켠다.
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8130/';
const out = process.argv[3] || '.';
const widths = (process.argv[4] || '390,1440').split(',').map(Number);
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let bad = 0;
const fail = m => { bad++; console.log('  BAD ' + m); };

(async () => {
  const browser = await chromium.launch({ args: GL });
  for (const w of widths) {
    const h = w < 900 ? 844 : 900;
    const mobile = w < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    // 이 브라우저에 지난 방문의 밟은 칸 기록(Eyes on You 세 칸)이 남아 있어도, 새 탭의 첫 화면은 'Be the Bee부터 둘러보기'여야 한다.
    // 지난 기록으로 정하던 때는 처음 열어도 '이어서 Be the Bee 둘러보기'가 떴다(known-issues #44)
    await page.addInitScript(() => { try { localStorage.setItem('island.days', JSON.stringify({ 'eyes-on-you': [1, 2, 3] })); } catch (e) { /* 없으면 넘어간다 */ } });
    await page.goto(base + 'world/?time=day&debug&v=' + Date.now());
    await page.waitForFunction(() => document.getElementById('loading').classList.contains('is-done'), null, { timeout: 40000 });
    await page.waitForTimeout(2600);
    console.log(`== ${w}px`);
    const info = await page.evaluate(() => window.__island.regions.map(r => `${r.g.id} ${r.n}칸 꼭대기높이 ${r.top.y.toFixed(2)} 마당 ${r.spots.length}`));
    info.forEach(l => console.log('  ' + l));
    await page.screenshot({ path: `${out}/j-${w}-overview.png` });
    // 광장에서 처음 누를 곳: 둘러보기 버튼은 만든 순서의 첫 봉우리(Be the Bee)의 첫날로 간다.
    // 폰에서는 광장 이름판 대신 머리글 아래 글(#lead)이 이곳이 무엇인지 말한다
    const start = await page.evaluate(() => {
      const b = document.getElementById('bStart'), r = b.getBoundingClientRect(), lead = document.getElementById('lead');
      const sign = document.querySelector('#names .sign');
      return { shown: !b.hidden && r.width > 0, text: b.textContent, inside: r.left >= 19.5 && r.right <= innerWidth - 19.5,
        lead: getComputedStyle(lead).display !== 'none', sign: sign && getComputedStyle(sign).visibility === 'visible' };
    });
    console.log(`  둘러보기 버튼: ${start.shown ? '보임' : '안 보임'} "${start.text}", 여백 안 ${start.inside} / 머리글 아래 글 ${start.lead ? '보임' : '안 보임'}, 광장 이름판 ${start.sign ? '보임' : '안 보임'}`);
    if (!start.shown || !start.inside || start.text !== 'Be the Bee부터 둘러보기') fail('광장의 둘러보기 버튼');
    if (start.lead !== mobile || start.sign === mobile) fail('폰의 광장 제목(머리글 아래 글과 광장 이름판)');
    await page.click('#bStart');
    await page.waitForFunction(() => window.__island.state.mode === 'step' && !window.__island.walk.dest, null, { timeout: 30000 });
    const first = await page.evaluate(() => ({ id: window.__island.regions[window.__island.state.i].g.id, s: window.__island.state.s }));
    console.log(`  둘러보기 버튼이 간 곳: ${first.id} ${first.s}번째 날`);
    if (first.id !== 'be-the-bee' || first.s !== 1) fail('둘러보기 버튼이 Be the Bee 첫날로 가지 않음');
    // 여기서부터는 Eyes on You 로 잇는다(첫 칩)
    await page.evaluate(() => { window.__island.jump({ r: -1, s: 0 }); window.__island.clearLit(); });
    await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelectorAll('.chip')[0].click());
    await page.waitForFunction(() => !document.getElementById('day').hidden, null, { timeout: 20000 });
    // 카메라가 봉우리 위에 자리 잡을 때까지 기다린다. 소프트웨어로 그리는 화면은 느려서 정해진 시간 대신 멈춘 것을 본다
    const still = await page.waitForFunction(() => window.__island.camStill(), null, { timeout: 20000 }).then(() => true, () => false);
    const d1 = await page.evaluate(() => {
      const day = document.getElementById('day'), r = day.getBoundingClientRect(), t = document.getElementById('dText');
      const top = Math.ceil(document.querySelector('.top').getBoundingClientRect().bottom);
      return {
        where: document.getElementById('dWhere').textContent, room: t.querySelector('.room__meta')?.textContent || '',
        date: t.querySelector('.day__date')?.textContent || '', title: t.querySelector('.log__title')?.textContent || '',
        body: t.querySelectorAll('.log__body').length,
        inside: r.left >= 19.5 && r.right <= innerWidth - 19.5 && r.top >= top && r.bottom <= innerHeight,
        oldSay: Boolean(document.getElementById('say'))
      };
    });
    console.log(`  첫 칸: ${d1.where} / 전시실 안내 "${d1.room}" / ${d1.date} / ${d1.title} / 본문 문단 ${d1.body}`);
    console.log(`  카메라 ${still ? '멈춤' : '움직이는 중'}, 설명판 화면 안 ${d1.inside}, 날 기둥 옆 말풍선 ${d1.oldSay ? '남음' : '없음'}`);
    if (!still || !d1.room || !d1.date || !d1.title || !d1.body || !d1.inside || d1.oldSay) fail('첫 칸의 카메라나 설명판');
    await page.screenshot({ path: `${out}/j-${w}-step1.png` });
    // 세 칸 오르기
    for (let k = 0; k < 3; k++) {
      await page.click('#bUp');
      await page.waitForTimeout(700);
    }
    // 소프트웨어로 그리는 PC 화면은 한 장면에 1~2초가 걸려서, 마지막 걸음이 끝나 칸에 내려앉을 때까지 기다린다
    await page.waitForFunction(() => window.__island.state.mode === 'step' && !window.__island.walk.dest, null, { timeout: 20000 });
    const d4 = await page.evaluate(() => ({ where: document.getElementById('dWhere').textContent, lit: window.__island.regions[0].lit.size }));
    console.log(`  세 칸 뒤: ${d4.where}, 밟은 칸 ${d4.lit}`);
    await page.screenshot({ path: `${out}/j-${w}-step4.png` });
    // 폰: 이어 읽기로 펼치고, Esc 로 접는다. 그동안 카메라는 움직이지 않는다(펼친 설명판은 장면 위에 덮일 뿐 빈 화면은 그대로다).
    // PC 는 설명판이 처음부터 전문이라 '이어 읽기'가 없다
    const cam0 = await page.evaluate(() => window.__island.camera.position.toArray());
    const more = await page.evaluate(() => !document.getElementById('bMore').hidden);
    if (mobile) {
      if (!more) fail('폰 설명판에 이어 읽기가 없음');
      else {
        await page.click('#bMore');
        await page.waitForTimeout(500);
        const op = await page.evaluate(() => {
          const t = document.getElementById('dText');
          return { open: document.getElementById('day').classList.contains('is-open'), label: document.getElementById('bMore').textContent, scroll: getComputedStyle(t).overflowY, h: Math.round(document.getElementById('day').getBoundingClientRect().height) };
        });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        const back = await page.evaluate(() => ({ open: document.getElementById('day').classList.contains('is-open'), mode: window.__island.state.mode }));
        console.log(`  이어 읽기: ${op.open ? '펼침' : '안 펼침'}(${op.h}px, ${op.label}, 스크롤 ${op.scroll}), Esc 뒤 ${back.open ? '펼친 채' : '접힘'}, 상태 ${back.mode}`);
        if (!op.open || op.scroll !== 'auto' || back.open || back.mode !== 'step') fail('이어 읽기로 펼치거나 Esc 로 접기');
      }
    } else if (more) fail('PC 설명판에 이어 읽기가 보임');
    const cam1 = await page.evaluate(() => window.__island.camera.position.toArray());
    const camMoved = Math.hypot(...cam0.map((v, k) => v - cam1[k]));
    console.log(`  설명판을 읽는 동안 카메라 이동 ${camMoved.toFixed(3)}`);
    if (camMoved > 0.01) fail('설명판을 펼치거나 접을 때 카메라가 움직임');
    // 게임까지 가기. 꼭대기에 닿은 순간(카메라가 게임 카드 위로 봉우리를 옮기는 도중)에도 카드와 플레이 버튼을 누를 수 있어야 한다.
    // 지나가는 칸마다 날짜가 말 머리 위에 뜨는지(좌우 여백 20px 안이고 머리글을 덮지 않는지), 지나간 칸의 기둥에 불이 모두 켜지는지도 본다.
    // 뜬 날짜 수는 그리는 속도에 따라 다르다(효과를 그리는 PC 헤드리스 화면은 한 장면에 여러 칸을 지난다). 불은 그리는 속도와 상관없다
    await page.click('#bTop');
    await page.evaluate(() => {
      window.__pass = { seen: new Set(), out: [] };
      const band = Math.ceil(document.querySelector('.top').getBoundingClientRect().bottom + 12);
      const tick = () => {
        document.querySelectorAll('.pass').forEach(el => {
          if (getComputedStyle(el).visibility !== 'visible' || +el.style.opacity < 0.5) return;
          window.__pass.seen.add(el.textContent);
          const r = el.getBoundingClientRect();
          if (r.left < 19.5 || r.right > innerWidth - 19.5 || r.top < band - 0.5) window.__pass.out.push(`${el.textContent} ${Math.round(r.left)},${Math.round(r.top)}`);
        });
        if (window.__island.walk.dest) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.waitForFunction(() => !document.getElementById('card').hidden, null, { timeout: 20000 });
    const ps = await page.evaluate(() => ({ seen: [...window.__pass.seen], out: window.__pass.out, lit: window.__island.regions[0].lit.size, n: window.__island.regions[0].n }));
    console.log(`  지나간 칸: 날짜 ${ps.seen.length}개 뜸(${ps.seen.slice(0, 3).join(', ')} ...), 여백 밖이나 머리글 위 ${ps.out.length}, 불 켜진 칸 ${ps.lit}/${ps.n}`);
    if (!ps.seen.length || ps.out.length || ps.lit !== ps.n) fail('지나가는 칸의 날짜나 불 ' + ps.out.slice(0, 3).join(' / '));
    const v = await page.evaluate(() => {
      const b = document.getElementById('bPlay'), r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { mode: window.__island.state.mode, play: hit === b, label: b.textContent };
    });
    console.log(`  꼭대기에 닿은 순간: ${v.mode}, 플레이 버튼(${v.label}) ${v.play ? '누를 수 있음' : '가려짐'}`);
    if (v.mode !== 'region' || !v.play) fail('꼭대기에 닿은 순간 카드');
    // 꼭대기의 게임 카드는 그날 카드보다 커서, 카메라가 봉우리를 카드 위 빈 화면으로 옮겨 놓고 멈춰야 한다
    const ended = await page.waitForFunction(() => window.__island.camStill(), null, { timeout: 20000 }).then(() => true, () => false);
    const c = await page.evaluate(() => ({ title: document.getElementById('cTitle').textContent, note: document.getElementById('cNote').textContent }));
    console.log(`  꼭대기: ${c.title} / ${c.note} / 카메라 ${ended ? '멈춤' : '안 멈춤'}`);
    if (!ended) fail('꼭대기에서 카메라가 멈추지 않음');
    await page.screenshot({ path: `${out}/j-${w}-top.png` });
    // 다른 봉우리 꼭대기(가장 긴 길)
    await page.evaluate(() => { const I = window.__island; I.travel({ r: 0, s: I.regions[0].n }); });
    await page.waitForFunction(() => !document.getElementById('day').hidden, null, { timeout: 20000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/j-${w}-laststep.png` });
    // 광장으로
    await page.click('#bHome2');
    await page.waitForFunction(() => !document.getElementById('entry').hidden && !document.getElementById('bStart').hidden, null, { timeout: 20000 });
    await page.waitForTimeout(2600);
    const home = await page.evaluate(() => ({ day: document.getElementById('day').hidden, peak: window.__island.cam.peak, pitch: window.__island.want.pitch }));
    console.log(`  광장: 설명판 ${home.day ? '숨김' : '남음'}, 내려다보는 봉우리 ${home.peak}, 카메라 기울기 ${home.pitch === null ? '섬 전체' : home.pitch}`);
    if (!home.day || home.peak !== -1 || home.pitch !== null) fail('광장으로 돌아왔는데 설명판이나 봉우리 시점이 남음');
    // 광장에서 봉우리 건물(Be the Bee)을 누르면 꼭대기가 아니라 첫날로 간다. 그 봉우리 안에서 건물을 다시 누르면 꼭대기로 간다.
    // 건물 한가운데를 화면 좌표로 옮겨 누른다(이름표는 건물보다 높이 떠 있다)
    const towerAt = () => page.evaluate(() => {
      const isl = window.__island, reg = isl.regions[3], v = new isl.camera.position.constructor(reg.top.x, (reg.top.y + reg.crown) / 2, reg.top.z);
      v.project(isl.camera);
      return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
    });
    const waitStop = () => page.waitForFunction(() => !window.__island.walk.dest && window.__island.camStill(), null, { timeout: 30000 });
    let [tx, ty] = await towerAt();
    await page.mouse.click(tx, ty);
    await waitStop();
    const t1 = await page.evaluate(() => ({ mode: window.__island.state.mode, r: window.__island.state.i, s: window.__island.state.s }));
    [tx, ty] = await towerAt();
    await page.mouse.click(tx, ty);
    await waitStop();
    const t2 = await page.evaluate(() => ({ mode: window.__island.state.mode, r: window.__island.state.i }));
    console.log(`  광장에서 건물 누름: ${t1.mode} ${t1.r}의 ${t1.s}칸 / 봉우리 안에서 다시 누름: ${t2.mode} ${t2.r}`);
    if (t1.mode !== 'step' || t1.r !== 3 || t1.s !== 1) fail('광장에서 누른 봉우리 건물이 첫날로 가지 않음');
    if (t2.mode !== 'region' || t2.r !== 3) fail('봉우리 안에서 누른 건물이 꼭대기로 가지 않음');
    const nx = await page.evaluate(() => { document.getElementById('bNext').click(); const d = window.__island.walk.dest; return d ? { id: window.__island.regions[d.r].g.id, s: d.s } : null; });
    console.log(`  꼭대기의 다음 봉우리: ${nx ? nx.id + ' ' + nx.s + '번째 날' : '안 감'}`);
    if (!nx || nx.id !== 'enigma' || nx.s !== 1) fail('다음 봉우리가 만든 순서(Be the Bee 다음 ENIGMA)를 따르지 않음');
    await page.waitForFunction(() => !window.__island.walk.dest, null, { timeout: 30000 });
    // 둘러보기 버튼이 진행을 따라간다: Be the Bee 를 다 보면 ENIGMA 로, ENIGMA 를 이틀 보면 셋째 날로
    const tour = await page.evaluate(() => {
      const I = window.__island, idx = id => I.regions.findIndex(x => x.g.id === id), lab = () => document.getElementById('bStart').textContent;
      I.clearLit();
      I.jump({ r: -1, s: 0 });
      const a = lab();
      const bee = idx('be-the-bee');
      for (let s = 1; s <= I.regions[bee].n; s++) I.markDay(bee, s);
      I.jump({ r: -1, s: 0 });
      const b = lab();
      I.markDay(idx('enigma'), 1);
      I.markDay(idx('enigma'), 2);
      I.jump({ r: -1, s: 0 });
      const c = lab();
      document.getElementById('bStart').click();
      const d = I.walk.dest;
      return { a, b, c, to: d ? I.regions[d.r].g.id + ' ' + d.s : '안 감' };
    });
    console.log(`  둘러보기 버튼: 처음 "${tour.a}" / Be the Bee 다 본 뒤 "${tour.b}" / ENIGMA 이틀 본 뒤 "${tour.c}" -> ${tour.to}번째 날`);
    if (tour.a !== 'Be the Bee부터 둘러보기' || tour.b !== '이어서 ENIGMA 둘러보기' || tour.c !== '이어서 ENIGMA 둘러보기' || tour.to !== 'enigma 3') fail('둘러보기 버튼이 진행을 따라가지 않음');
    await page.waitForFunction(() => !window.__island.walk.dest, null, { timeout: 30000 });
    await page.screenshot({ path: `${out}/j-${w}-home.png` });
    // 모든 칸을 밟힌 것으로 만들고 끝 창
    await page.evaluate(() => { const I = window.__island; I.regions.forEach((r, i) => { for (let s = 1; s <= r.n; s++) I.markDay(i, s); }); });
    await page.waitForTimeout(2000);
    const end = await page.evaluate(() => ({ open: !document.getElementById('ending').hidden, title: document.getElementById('eTitle').textContent, text: document.getElementById('eText').textContent }));
    console.log(`  끝 창: ${end.open ? '열림' : '안 열림'} ${end.title} / ${end.text}`);
    if (!end.open) fail('끝 창');
    await page.screenshot({ path: `${out}/j-${w}-ending.png` });
    await page.click('#eStay');
    await page.waitForFunction(() => window.__island.state.mode === 'overview' && !window.__island.walk.dest, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const again = await page.evaluate(() => document.getElementById('bStart').textContent);
    console.log(`  다 본 뒤 둘러보기 버튼: "${again}"`);
    if (again !== 'Be the Bee부터 다시 둘러보기') fail('다 본 뒤 둘러보기 버튼');
    await page.screenshot({ path: `${out}/j-${w}-lit.png` });
    await page.evaluate(() => window.__island.clearLit());
    console.log(`  콘솔 오류 ${errs.length ? errs.join(' | ') : '없음'}`);
    if (errs.length) fail('콘솔 오류');
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `실패 ${bad}` : '모두 통과');
  process.exit(bad ? 1 : 0);
})();
