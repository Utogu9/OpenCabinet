const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright-core');

test('Action search navigates games and settings, closes safely and respects existing dialogs', async t => {
  const executable = process.env.OPENCABINET_CHROMIUM || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : chromium.executablePath());
  if (!fs.existsSync(executable)) { t.skip('Chromium unavailable'); return; }
  const root = path.resolve('.');
  const server = http.createServer((req, res) => {
    if (req.url === '/fixture') { res.setHeader('Content-Type','text/html'); res.end('<!doctype html><html><body></body></html>'); return; }
    const file = path.resolve(root, '.' + new URL(req.url,'http://localhost').pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404).end(); return; }
      res.setHeader('Content-Type', ({ '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml' })[path.extname(file)] || 'application/octet-stream'); res.end(data);
    });
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const browser = await chromium.launch({ executablePath: executable, headless:true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width:1280,height:800 } });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin+'/fixture');
  await page.setContent(fs.readFileSync('src/index.html','utf8').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace('<head>',`<head><base href="${origin}/src/">`));
  await page.evaluate(catalogs => {
    window.OpenCabinetLocaleCatalogs = catalogs;
    localStorage.setItem('opencabinet.preferences','{"language":"en-US"}');
  }, Object.fromEntries(['en-US','es-AR'].map(locale => [locale,JSON.parse(fs.readFileSync(`src/locales/${locale}.json`,'utf8'))])));
  for (const file of ['i18n.js','ui-icons.js','action-search.js','keyboard-navigation.js']) await page.addScriptTag({ url:`${origin}/src/${file}` });
  await page.evaluate(() => {
    window.allGames = [{ id:1,title:'Pokémon Silver',platform:'Nintendo DS' }, { id:2,title:'Sonic',platform:'Sega Genesis' }];
    window.allPlatforms = [{ id:3,name:'Nintendo DS' }]; window.selectedGameId=1;
    window.selectedLibraryGroup='favorites'; window.selectedPlatform='Wrong platform'; window.libraryGrouping='favorites';
    window.sofaMode={active:false}; window.launchPresentation={active:false}; window.actionSearch=null;
    window.showToast=message=>{throw Error(message);}; window.openSessionHistory=id=>window.historyOpened=id;
    window.startSavedFolderScan=platform=>window.scanned=platform.id;
    window.renderPlatformFilters=()=>{};
    window.applyLibraryFilters=()=>{
      const grid=document.getElementById('games-grid'); grid.replaceChildren();
      for(const game of allGames){const card=document.createElement('button');card.className='game-card';card.dataset.gameId=game.id;card.textContent=game.title;grid.append(card);}
    };
    window.selectGame=id=>{window.picked=id;window.selectedGameId=id;};
    window.commands=[];
    document.getElementById('btn-scan-roms').addEventListener('click',()=>commands.push('import'));
    document.getElementById('btn-edit-game').addEventListener('click',()=>commands.push('edit'));
    document.getElementById('btn-open-preferences').addEventListener('click',()=>{
      document.getElementById('preferences-dialog').showModal(); commands.push('preferences');
    });
    document.getElementById('preferences-tab-data').addEventListener('click',()=>commands.push('data'));
    document.getElementById('btn-library-categories').disabled=true;
  });
  const main = fs.readFileSync('src/main.js','utf8');
  const integration = main.slice(main.indexOf('function setupActionSearch()'), main.indexOf('// --- Inicialización ---'));
  assert.ok(integration.includes('getEntries'), 'exercise the production action bindings');
  await page.addScriptTag({ content: integration + '\nsetupActionSearch(); OpenCabinetKeyboard.setup({document,window});' });
  const dialog=page.locator('#action-search-dialog'), input=page.locator('#action-search-input');
  await page.locator('#search-input').focus();
  await page.keyboard.press('Control+k'); assert.equal(await dialog.evaluate(el=>el.open),true);
  assert.equal(await input.evaluate(el=>el===document.activeElement),true);
  await input.fill('pokemon ds');
  assert.equal(await page.locator('.action-search-result strong').first().textContent(),'Pokémon Silver');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(()=>[picked,selectedPlatform,libraryGrouping,document.getElementById('search-input').value]),[1,'Nintendo DS','platform','']);
  assert.equal(await dialog.evaluate(el=>el.open),false);
  assert.equal(await page.locator('.game-card[data-game-id="1"]').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Control+k'); await input.fill('cache');
  assert.equal(await page.locator('.action-search-result strong').textContent(),'User data');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(()=>commands),['preferences','data']);
  await page.keyboard.press('Control+k'); assert.equal(await dialog.evaluate(el=>el.open),false,'do not interrupt another dialog');
  await page.evaluate(()=>document.getElementById('preferences-dialog').close());
  await page.locator('#search-input').focus(); await page.keyboard.press('Control+k');
  await input.fill('no match exists'); await page.keyboard.press('Enter'); assert.equal(await dialog.evaluate(el=>el.open),true);
  await input.fill(''); await page.keyboard.press('ArrowDown');
  assert.equal(await input.getAttribute('aria-activedescendant'),'action-search-result-1');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.evaluate(el=>el.open),false); assert.equal(await page.locator('#search-input').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Control+k'); await input.fill('find new games nintendo'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>scanned),3);
  await page.keyboard.press('Control+k'); await input.fill('import'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>commands.at(-1)),'import');
  await page.keyboard.press('Control+k'); await page.mouse.click(3,3); assert.equal(await dialog.evaluate(el=>el.open),false,'backdrop dismisses search');
  await page.evaluate(()=>sofaMode.active=true); await page.keyboard.press('Control+k'); assert.equal(await dialog.evaluate(el=>el.open),false);
  await page.evaluate(()=>sofaMode.active=false);
  await page.evaluate(()=>{allGames.push({id:5,title:'<img src=x onerror=alert(1)>',platform:'PC'});OpenCabinetI18n.setLocale('es-AR');OpenCabinetI18n.translateDOM();});
  await page.keyboard.press('Control+k'); await input.fill('img src');
  assert.equal(await page.locator('.action-search-result img').count(),0,'user metadata is rendered as text');
  assert.equal(await page.locator('.action-search-kind').textContent(),'Juego');
  assert.deepEqual(errors,[]);
});
