// 섬 카메라가 봉우리를 위에서 내려다보는 자리에 멈춰 있는지, 그날의 글이 카메라가 멈춘 뒤에 뜨는지 잰다(known-issues #36, #38).
// 1. 옮겨 가기: 시계를 멈춘 채(Playwright 의 page.clock) 0.032초씩 넘기며 카메라 자리와 그날의 글 자리를 적는다.
//    같은 봉우리 안에서 걷는 동안 카메라가 움직이면 BAD 다(꼭대기에 닿아 게임 카드로 바뀐 뒤는 뺀다).
//    그날의 글이 뜬 뒤 끝날 때까지 글 상자가 화면에서 4px 넘게 움직이면 BAD 다. 움직이는 화면에 띄운 글은 읽히지 않았다.
//    광장에서 봉우리로 갈 때 카메라가 마지막 자리에서 거리의 0.6% 넘게(화면에서 5px 남짓) 멀어지면 BAD 다(넘치거나 되돌아오는 움직임).
// 2. 모든 칸: 46칸과 꼭대기 다섯 곳에 말을 세우고, 카메라에서 말의 다섯 곳(머리, 몸통, 발치, 양옆)으로 광선을 쏘아 가린 곳을 센다.
//    가린 말은 옅은 윤곽으로 보이지만, 셋 넘게 가린 칸이 폭마다 네 곳을 넘으면 BAD 다.
//    말이 빈 화면(머리글 아래, 카드 밖) 밖에 있거나 그날의 글 상자와 겹쳐도 BAD 다.
//   node tools/island-camera.cjs [기본 주소] [폭들, 쉼표로]
// Playwright 는 Be the Bee 저장소의 것을 빌려 쓴다: NODE_PATH="<Be the Bee 저장소>/node_modules" node tools/island-camera.cjs ...
// 섬은 로컬 서버(http://localhost:8130/, .claude/launch.json 의 hub)에서 연다. WebGL 은 swiftshader 로 켜고, 화면 효과와 그리기는 끈다(?nofx&nodraw).
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8130/';
const widths = (process.argv[3] || '390,1440').split(',').map(Number);
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
const fail = m => { bad++; console.log('  BAD ' + m); };

// [이름, 출발 자리, 목적지, 같은 봉우리 안인지]. 봉우리 번호는 섬의 SLOTS 차례다
// (0 Eyes on You, 1 See you on the other side, 2 충전이 필요해!, 3 Be the Bee, 4 ENIGMA). s 가 99 면 꼭대기다
const P = { r: -1, s: 0 };
const CASES = [
  ...[0, 1, 2, 3, 4].map(r => [`광장 -> ${r} 첫 칸`, P, { r, s: 1 }, false]),
  ['0의 2칸 -> 3칸', { r: 0, s: 2 }, { r: 0, s: 3 }, true],
  ['3의 1칸 -> 꼭대기', { r: 3, s: 1 }, { r: 3, s: 99 }, true],
  ['3의 3칸 -> 4 첫 칸', { r: 3, s: 3 }, { r: 4, s: 1 }, false],
  ['0의 5칸 -> 2 첫 칸', { r: 0, s: 5 }, { r: 2, s: 1 }, false],
  ['0의 3칸 -> 광장', { r: 0, s: 3 }, P, false]
];

(async () => {
  const browser = await chromium.launch({ args: GL });
  for (const w of widths) {
    const h = w < 900 ? 844 : 900, mobile = w < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await page.clock.install();
    await page.goto(base + 'world/?time=day&debug&nofx&nodraw&v=' + Date.now());
    for (let i = 0; i < 200; i++) {
      if (await page.evaluate(() => document.getElementById('loading').classList.contains('is-done'))) break;
      await sleep(200);
    }
    // 멈출 시각은 넉넉히 뒤로 잡는다. 페이지 시계는 멈추기 전까지 흐르므로, 50ms 뒤로 잡았다가 이미 지나 버려 오류가 났다
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1500);
    await page.clock.runFor(3500);
    console.log(`== ${w}px`);

    // 1. 옮겨 가기
    for (const [name, from, to0, inPeak] of CASES) {
      const to = await page.evaluate(([from, to]) => {
        const isl = window.__island;
        isl.jump(from);
        return to.s === 99 ? { r: to.r, s: isl.regions[to.r].n + 1 } : to;
      }, [from, to0]);
      await page.clock.runFor(300);
      await page.evaluate(to => window.__island.travel(to), to);
      const log = [];
      let after = 0;
      for (let t = 0; t < 14000 && after < 2400; t += 32) {
        await page.clock.runFor(32);
        const f = await page.evaluate(() => {
          const isl = window.__island;
          return { cam: isl.camera.position.toArray(), dist: isl.rig.dist, walking: Boolean(isl.walk.dest), mode: isl.state.mode, say: isl.say.alpha, sx: isl.say.x, sy: isl.say.y };
        });
        f.t = t + 32;
        log.push(f);
        if (!f.walking) after += 32;
      }
      const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const end = log.at(-1);
      // 같은 봉우리 안에서 걷는 동안 카메라가 움직인 거리
      let still = 0;
      if (inPeak) {
        const start = log[0].cam;
        for (const f of log) if (f.walking) still = Math.max(still, d3(f.cam, start));
      }
      // 그날의 글이 뜬 뒤 글 상자가 움직인 거리(px)
      let shown = null, drift = 0;
      for (const f of log) {
        if (f.mode !== 'step' || f.say < 0.05) continue;
        if (!shown) shown = f;
        drift = Math.max(drift, Math.hypot(f.sx - shown.sx, f.sy - shown.sy));
      }
      // 광장에서 봉우리로 갈 때 카메라가 마지막 자리에서 멀어진 거리
      let back = 0;
      if (from.r < 0) {
        let best = Infinity;
        for (const f of log) {
          const d = d3(f.cam, end.cam);
          if (d > best + 0.02) back = Math.max(back, d - best);
          best = Math.min(best, d);
        }
      }
      const land = log.find(f => !f.walking);
      const wait = shown && land ? shown.t - land.t : null;
      console.log(`  ${name}: 끝 ${end.mode}, ` + (inPeak ? `걷는 동안 카메라 ${still.toFixed(3)}, ` : '')
        + (shown ? `글 뜬 뒤 ${drift.toFixed(1)}px, 내려선 뒤 ${wait}ms 에 뜸` : '글 없음')
        + (from.r < 0 ? `, 되돌아옴 ${back.toFixed(2)}` : ''));
      if (end.mode === 'walking') fail(`${name}: 아직 걷는 중`);
      if (inPeak && still > 0.001) fail(`${name}: 같은 봉우리 안에서 카메라가 움직임`);
      if (drift > 4) fail(`${name}: 그날의 글이 뜬 뒤 ${drift.toFixed(1)}px 움직임`);
      if (back > 0.006 * end.dist) fail(`${name}: 카메라가 되돌아옴`);
      if (end.mode === 'step' && !shown) fail(`${name}: 그날의 글이 뜨지 않음`);
    }

    // 2. 모든 칸
    const rows = await page.evaluate(() => {
      const isl = window.__island, out = [];
      const dock = document.getElementById('dock');
      const top = document.querySelector('.top').getBoundingClientRect().bottom;
      const v = new isl.camera.position.constructor();
      const scr = p => { v.copy(p).project(isl.camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; };
      isl.regions.forEach((reg, r) => {
        for (let s = 1; s <= reg.n + 1; s++) {
          isl.jump({ r, s });
          window.__tick();
          const card = (s <= reg.n ? document.getElementById('day') : document.getElementById('card')).getBoundingClientRect();
          const head = scr(isl.pawn.position.clone().setY(isl.pawn.position.y + 0.9));
          const foot = scr(isl.pawn.position);
          const pawn = { l: Math.min(head[0], foot[0]) - 10, r: Math.max(head[0], foot[0]) + 10, t: head[1], b: foot[1] };
          const wide = innerWidth >= 900;
          const free = { l: wide ? card.right : 0, r: innerWidth, t: top, b: wide ? innerHeight : dock.getBoundingClientRect().top };
          const out1 = pawn.l < free.l || pawn.r > free.r || pawn.t < free.t || pawn.b > free.b;
          const sb = document.getElementById('say').getBoundingClientRect();
          const cover = s <= reg.n && sb.left < pawn.r && sb.right > pawn.l && sb.top < pawn.b && sb.bottom > pawn.t;
          out.push({ r, s, blocked: isl.blocked(), out: out1, cover });
        }
      });
      return out;
    });
    let notes = 0;
    for (const x of rows) {
      const tag = `${x.r}의 ${x.s}칸`;
      if (x.blocked) { notes++; console.log(`  참고 ${tag}: 말이 ${x.blocked}/5 가림${x.blocked >= 3 ? ', 윤곽으로 보임' : ''}`); }
      if (x.out) fail(`${tag}: 말이 빈 화면 밖`);
      if (x.cover) fail(`${tag}: 그날의 글이 말을 덮음`);
    }
    const hidden = rows.filter(x => x.blocked >= 3).length;
    console.log(`  칸 ${rows.length}곳: 셋 넘게 가림 ${hidden}, 가린 곳 있음 ${notes}, 화면 밖 ${rows.filter(x => x.out).length}, 글이 덮음 ${rows.filter(x => x.cover).length}`);
    if (hidden > 4) fail(`셋 넘게 가린 칸이 ${hidden}곳`);
    if (errs.length) fail('콘솔 오류: ' + errs.join(' / '));
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `BAD ${bad}` : 'PASS');
  process.exitCode = bad ? 1 : 0;
})();
