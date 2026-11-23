// 섬 카메라가 봉우리로 갈 때 섬 건너편으로 넘어갔다 돌아오지 않는지 잰다(known-issues #34).
// 광장에서 봉우리 다섯 곳의 첫 칸과 한 곳의 꼭대기로, 한 봉우리의 칸에서 다른 봉우리로 갈 때를 차례로 돌린다.
// 시계를 멈춘 채(Playwright 의 page.clock) 0.032초씩 넘기며 카메라 자리를 적는다. 카메라가 섬 가운데에서 8 보다 멀고
// 아직 말 뒤 시점으로 다 섞이지 않은 동안, 섬 가운데에서 본 카메라의 방향이 목적지 봉우리 쪽에서 처음보다 몇 도 더 멀어졌는지 잰다.
// 30도를 넘으면 BAD 다. 고치기 전에는 Be the Bee 와 충전이 필요해가 109도(PC 106도), ENIGMA 가 58도였고,
// 원래 괜찮던 Eyes on You 는 5도였다. 말을 따라 봉우리를 감아 돌거나 옆으로 따라가는 것은 목적지 쪽에서 멀어지지 않아 걸리지 않는다.
//   node tools/island-camera.cjs [기본 주소] [폭들, 쉼표로]
// Playwright 는 Be the Bee 저장소의 것을 빌려 쓴다: NODE_PATH="<Be the Bee 저장소>/node_modules" node tools/island-camera.cjs ...
// 섬은 로컬 서버(http://localhost:8130/, .claude/launch.json 의 hub)에서 연다. WebGL 은 swiftshader 로 켜고, 화면 효과는 끈다(?nofx).
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8130/';
const widths = (process.argv[3] || '390,1440').split(',').map(Number);
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const LIMIT = 30;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;

// [이름, 출발 자리(없으면 광장), 목적지 봉우리, 꼭대기로 가는지, 출발 칸]. 봉우리 번호는 섬의 SLOTS 차례다
// (0 Eyes on You, 1 See you on the other side, 2 충전이 필요해!, 3 Be the Bee, 4 ENIGMA)
const CASES = [
  ['광장 -> 0 첫 칸', null, 0, false],
  ['광장 -> 1 첫 칸', null, 1, false],
  ['광장 -> 2 첫 칸', null, 2, false],
  ['광장 -> 3 첫 칸', null, 3, false],
  ['광장 -> 4 첫 칸', null, 4, false],
  ['광장 -> 3 꼭대기', null, 3, true],
  ['3의 3칸 -> 4 첫 칸', { r: 3, s: 3 }, 4, false],
  ['0의 5칸 -> 2 첫 칸', { r: 0, s: 5 }, 2, false]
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
    await page.goto(base + 'world/?time=day&debug&nofx&v=' + Date.now());
    for (let i = 0; i < 200; i++) {
      if (await page.evaluate(() => document.getElementById('loading').classList.contains('is-done'))) break;
      await sleep(200);
    }
    // 멈출 시각은 넉넉히 뒤로 잡는다. 페이지 시계는 멈추기 전까지 흐르므로, 50ms 뒤로 잡았다가 이미 지나 버려 오류가 났다
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1500);
    await page.clock.runFor(3500);
    console.log(`== ${w}px`);
    for (const [name, from, r, top] of CASES) {
      await page.evaluate(at => window.__island.jump(at), from || { r: -1, s: 0 });
      await page.clock.runFor(300);
      const D = await page.evaluate(([r, top]) => {
        const isl = window.__island;
        isl.travel({ r, s: top ? isl.regions[r].n + 1 : 1 });
        return Math.atan2(isl.regions[r].top.x, -isl.regions[r].top.z);
      }, [r, top]);
      // 말이 닿은 뒤 1.6초까지 적는다. 걸음이 느려져 꼭대기까지는 몇 초가 걸린다
      const pts = [];
      let after = 0;
      for (let t = 0; t < 12000 && after < 1600; t += 32) {
        await page.clock.runFor(32);
        const [x, y, z, k, walking] = await page.evaluate(() => {
          const isl = window.__island;
          return [...isl.camera.position.toArray(), isl.near.k, Boolean(isl.walk.dest)];
        });
        pts.push([x, y, z, k]);
        if (!walking) after += 32;
      }
      const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
      let first = null, away = 0;
      for (const [x, , z, k] of pts) {
        if (Math.hypot(x, z) < 8 || k >= 0.98) continue;
        const off = Math.abs(wrap(Math.atan2(x, -z) - D)) * 180 / Math.PI;
        if (first === null) first = off;
        away = Math.max(away, off - first);
      }
      const mode = await page.evaluate(() => window.__island.state.mode);
      const ok = away <= LIMIT && mode !== 'walking';
      console.log(`  ${ok ? 'ok ' : 'BAD'} ${name}: 목적지 쪽에서 멀어진 각도 ${away.toFixed(0)}도, 끝 상태 ${mode}`);
      if (!ok) bad++;
    }
    if (errs.length) {
      bad++;
      console.log('  BAD 콘솔 오류: ' + errs.join(' / '));
    }
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `BAD ${bad}` : 'PASS');
  process.exitCode = bad ? 1 : 0;
})();
