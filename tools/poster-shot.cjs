// 포스터(poster/)에 넣을 섬 그림을 크게 찍는다. 머리글과 아래 카드는 감추고 섬과 이름표만 남긴다.
// 섬은 화소 배율을 2로 묶어 두므로, 찍는 동안에만 그 상한을 풀어 배율만큼 그린다. 저장소의 파일은 바꾸지 않는다.
//   NODE_PATH="<Be the Bee 저장소>/node_modules" node tools/poster-shot.cjs <기본 주소> <저장 이름> [때들, 쉼표로] [폭x높이] [배율] [이름표] [물러서기]
//   이름표: games 는 게임 이름표만(광장 이름판은 포스터 제목과 겹쳐서 감춘다), all 은 모두, none 은 감춘다
//   물러서기: 섬 전체 보기 거리에 곱하는 값. 1 이면 섬 화면과 같은 거리이고, 클수록 섬이 작게 다 들어온다
//   올리기: 바라보는 점을 남쪽으로 옮기는 거리. 섬 화면은 머리글과 아래 카드 자리를 비우느라 섬을 아래로 두는데,
//           포스터에는 그 요소가 없어서 섬 아래쪽이 그림 밑변에 닿는다. 값이 클수록 섬이 위로 올라간다
//   예: node tools/poster-shot.cjs http://localhost:8130/ poster/island day 1123x940 3 games 1.35 1.5   (poster/island-day.png 로 저장)
// 섬은 로컬 서버(http://localhost:8130/, .claude/launch.json 의 hub)에서 연다. WebGL 은 swiftshader 로 켠다.
const { chromium } = require('playwright');

const [base = 'http://localhost:8130/', out = 'island', times = 'day', size = '1123x940', dprArg = '3', names = 'games', zoomArg = '1', liftArg = '0'] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number);
const dpr = Number(dprArg);
const zoom = Number(zoomArg);
const lift = Number(liftArg);
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const HIDE = '.top,.dock,.band,.say,.play,.sheet,#loading{display:none!important}'
  + (names === 'none' ? '.names{display:none!important}' : names === 'games' ? '.names .sign{display:none!important}' : '');

(async () => {
  const browser = await chromium.launch({ args: GL });
  for (const time of times.split(',')) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    // 섬 문서만 받아서 화소 배율 상한(2)을 풀고 넘긴다
    await page.route(url => url.pathname === '/world/', async route => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      const body = (await res.text()).split('Math.min(devicePixelRatio, 2)').join('devicePixelRatio');
      await route.fulfill({ response: res, body });
    });
    await page.goto(`${base}world/?time=${time}&debug`);
    await page.waitForFunction(() => document.getElementById('loading').classList.contains('is-done'), null, { timeout: 120000 });
    await page.addStyleTag({ content: HIDE });
    await page.evaluate(([k, dz]) => {
      window.__island.want.dist *= k;
      window.__island.want.target.z += dz;
    }, [zoom, lift]);
    // 카메라가 섬 전체를 보는 자리에 멈출 때까지 기다린다. 소프트웨어로 그려서 느리다
    const still = await page.waitForFunction(() => {
      const s = window.__island.camStill;
      return typeof s === 'function' ? s() : true;
    }, null, { timeout: 120000 }).then(() => true, () => false);
    await page.waitForTimeout(1500);
    const regions = await page.evaluate(() => window.__island.regions.map(r => `${r.g.title || r.g.name || r.g.id} ${r.n}칸`));
    // 그리기를 멈추고 마지막 화면을 찍는다. 배율을 올리면 한 장 그리는 데 몇 초씩 걸려서, 계속 그리는 동안에는 찍기가 끝나지 않는다
    await page.evaluate(() => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => {
      window.requestAnimationFrame = () => 0;
      res();
    }))));
    await page.waitForTimeout(800);
    const file = `${out}-${time}.png`;
    await page.screenshot({ path: file, timeout: 300000 });
    console.log(`${time}: ${file}` + (still ? '' : ' (카메라가 멈추기 전에 찍음)'));
    console.log('  ' + regions.join(', '));
    if (errs.length) console.log('  오류: ' + errs.join(' | '));
    await ctx.close();
  }
  await browser.close();
})();
