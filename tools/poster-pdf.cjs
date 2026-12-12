// 포스터(poster/index.html)를 인쇄용 PDF 로 뽑는다. 글꼴과 섬 그림이 다 들어온 뒤에 print 미디어로 찍는다.
//   NODE_PATH="<Be the Bee 저장소>/node_modules" node tools/poster-pdf.cjs <포스터 주소> <PDF 경로>
//   예: node tools/poster-pdf.cjs http://localhost:8130/poster/ "poster/게임들이_사는_섬_김수민.pdf"
// 쪽 크기는 포스터의 @page(297mm 420mm, 여백 0)를 그대로 쓴다. 글꼴과 QR 은 벡터로, 섬 그림은 원본 해상도로 들어간다.
const { chromium } = require('playwright');
const [url = 'http://localhost:8130/poster/', out = 'poster.pdf'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('requestfailed', r => errs.push('failed ' + r.url()));
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.evaluate(async () => {
    await document.fonts.ready;
    const img = document.querySelector('.island');
    if (!img.complete) await new Promise(r => { img.onload = r; });
    await img.decode();
  });
  await p.emulateMedia({ media: 'print' });
  const font = await p.evaluate(() => document.fonts.check('500 25px "Pretendard Variable"'));
  await p.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
  console.log(JSON.stringify({ out, font, errs }));
  await b.close();
})();
