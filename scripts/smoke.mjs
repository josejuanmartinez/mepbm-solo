import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1' } });
let browser, page;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  // Both campaigns, or only the one named: node scripts/smoke.mjs 2950
  for (const year of [1650,2950].filter(y => !process.argv[2] || String(y) === process.argv[2])) {
    const p = await browser.newPage({ viewport: {width:1440,height:900} });
    page = p;
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(12000);
    const click = text => p.getByText(text,{exact:true}).first().click();
    await p.goto(server.resolvedUrls.local[0]);
    await click('New Campaign');
    await p.locator('.tome').filter({ has: p.locator('.tome-title', { hasText: String(year) }) }).click();
    await p.setViewportSize({width:1024,height:768});
    await p.locator('.shield-card').last().click();
    assert.ok(await p.locator('.shield-card').last().evaluate(card => {
      const list = card.closest('.nation-pick').getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      return card.classList.contains('selected') && bounds.top >= list.top - 1 && bounds.bottom <= list.bottom + 1;
    }), 'Last nation stays in view after selection');
    await p.setViewportSize({width:1440,height:900});
    await p.locator('.shield-card').nth(3).click();
    const balance = p.locator('#balanced-dark-servants');
    assert.equal(await balance.isChecked(),true);
    if (year === 1650) await balance.uncheck();
    await p.locator('.begin-btn').click();
    await p.locator('.realm-dialog').waitFor();
    if (process.env.SMOKE_DIR) await p.screenshot({path:process.env.SMOKE_DIR+'/intro'+year+'.png'});
    await p.locator('.realm-tabs').getByText('Nation',{exact:true}).click();
    const abilities = p.locator('.realm-copy .realm-tile.ability');
    assert.ok(await abilities.count() > 0, 'Nation tab lists the special abilities');
    assert.ok(await p.locator('.realm-copy').evaluate(page => {
      const right = page.getBoundingClientRect().right + 1;
      return [...page.querySelectorAll('.realm-tile')].every(tile => tile.querySelector('.px-icon') && tile.getBoundingClientRect().right <= right);
    }), 'Every tile has its glyph and fits the page');
    await click('Scenario');
    await click('Victory points');
    await p.locator('.realm-copy .realm-tile').first().waitFor();
    await click('Start');
    assert.equal(await p.locator('.adviser').isVisible(),false);
    await p.locator('.seal-btn').click();
    assert.equal(await p.evaluate(()=>document.activeElement.textContent),'Continue planning');
    await click('Continue planning');
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await click('Menu');
    const panelSize = p.locator('.menu-window label', { hasText: 'Panel size' }).locator('select');
    await panelSize.selectOption('115');
    assert.equal(await p.locator('.game').getAttribute('data-size'),'115');
    await panelSize.selectOption('100');
    await p.locator('.modal-foot button').last().click();
    await p.locator('.atlas-mode').selectOption('Military');
    await p.locator('.atlas-mode').selectOption('Campaign');
    await p.keyboard.press('c');
    await p.waitForTimeout(950);
    const effects = p.locator('.map-effects');
    const pixels = () => effects.evaluate(canvas => canvas.toDataURL());
    const first = await pixels();
    await p.waitForTimeout(250);
    assert.ok(first !== await pixels(), 'Ambient map effects should animate');
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.waitForFunction(() => {
      const c = document.querySelector('.map-effects');
      return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean);
    });
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await p.keyboard.press('1');
    assert.equal(await p.getByText('Balanced Dark Servants',{exact:true}).isVisible(),year===2950);
    await p.keyboard.press('q');
    assert.match(await p.locator('.plaque.turn').innerText(), new RegExp('Turn 1\\s+'+year));
    assert.equal(await p.locator('.plaque.turn .season').getAttribute('data-season'), 'Spring');
    for (let k=0; k<12 && !await p.locator('.field-army').count(); k++) await p.keyboard.press('Tab');
    await p.locator('.field-army').first().waitFor();
    if (process.env.SMOKE_DIR) await p.screenshot({path:process.env.SMOKE_DIR+'/army'+year+'.png'});
    const owners = p.locator('.owners-btn');
    const mapPixels = () => p.locator('.map-canvas').evaluate(canvas => canvas.toDataURL());
    const ordinary = await mapPixels();
    await owners.click();
    assert.equal(await owners.getAttribute('aria-pressed'), 'true');
    await p.waitForTimeout(150);
    assert.ok(ordinary !== await mapPixels(), 'Owner view redraws the map');
    await owners.click();
    assert.equal(await owners.getAttribute('aria-pressed'), 'false');
    const shortcuts = p.locator('.command-dock .quick-orders');
    const mapBounds = await p.locator('.map-canvas').boundingBox();
    const panel = p.locator('.bottom-panel');
    assert.deepEqual(await panel.locator('.order-editor .panel-heading h3').allTextContents(), ['Character', 'Army', 'PC']);
    const bounds = await panel.boundingBox();
    assert.ok(bounds.y >= mapBounds.y + mapBounds.height - 1);
    const orders = p.locator('.orders-panel');
    const orderBounds = await orders.boundingBox();
    assert.equal(bounds.width, p.viewportSize().width);
    assert.ok(Math.abs(orderBounds.x - mapBounds.x - mapBounds.width) < 1);
    assert.equal(orderBounds.y, mapBounds.y);
    assert.ok(await orders.locator('.oe-slot').first().isVisible());
    for (const selector of ['.cycle-status', '.oe-head', '.inspect-location', '.field-army']) {
      assert.ok(await panel.locator(selector).first().isVisible(), selector + ' belongs in bottom panel');
    }
    await panel.locator('.expand-panel').click();
    assert.ok((await panel.boundingBox()).height > bounds.height);
    await panel.locator('.expand-panel').click();
    await p.keyboard.press('e');
    assert.ok(await panel.isHidden());
    await p.keyboard.press('e');
    const families = await shortcuts.locator('.quick-order[data-family]').evaluateAll(tiles => tiles.map(tile => tile.dataset.family));
    assert.ok(families.length > 3 && new Set(families).size === families.length, 'One tile for each kind of order');
    await shortcuts.locator('.quick-order[data-family]').first().click();
    const filled = orders.locator('.oe-slot:not(.empty)');
    assert.equal(await filled.count(), 1, 'A tile fills a free slot');
    await filled.locator('button[aria-label="Clear this order"], button[title="Clear this order"]').click();
    assert.equal(await filled.count(), 0, 'Clearing frees the slot');
    await shortcuts.locator('.move-first').click();
    await shortcuts.getByText('Draw path').waitFor();
    await shortcuts.getByText('Destination').click();
    await p.locator('.picking').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('.inspect-location').click();
    const pcPanel = panel.locator('.hex-info .info-sec').filter({ has: p.locator('.pc-yields') });
    await pcPanel.locator('.deck-body').waitFor();
    for (const selector of ['.pc-yields:not(.pc-stores)', '.pc-stores']) {
      const row = pcPanel.locator(selector);
      for (let i = 0; i < 4 && !await row.isVisible(); i++) await pcPanel.locator('.page-next').click();
      await row.waitFor();
      assert.ok(await panel.evaluate(el => [...el.querySelectorAll('.deck-body,.hex-info,.cycle-bar')]
        .every(box => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1)),
        'Bottom panel fits without scrolling');
    }
    if (process.env.SMOKE_DIR) await p.screenshot({path:process.env.SMOKE_DIR+'/pc'+year+'.png'});
    await panel.locator('.hex-summary .return-character').click();
    await orders.locator('.oe-slot').first().waitFor();
    await p.reload();
    // Seed a legal journey and a pending encounter for reproducible UI coverage.
    await p.evaluate(async y => {
      const { GameScreen } = await import('/src/ui/game.ts');
      const { newGame } = await import('/src/engine/data.ts');
      const { neighborIds } = await import('/src/engine/hex.ts');
      const { isWater } = await import('/src/engine/types.ts');
      const s = newGame(String(y),'n01',42);
      const c = Object.values(s.characters).find(x => x.nationId === 'n01' && !x.armyId);
      const destination = neighborIds(c.hex).find(h => s.hexes[h] && !isWater(s.hexes[h].terrain));
      s.pendingOrders = [{characterId:c.id,code:'move_character',params:{destination}}];
      s.encounters = {n01:{hex:c.hex, characterId:c.id,index:0,stage:'riddle'}};
      if (y === 2950) s.scenario.victory = [{kind:'turn_limit',turn:1}];
      window.smokeGame = new GameScreen(document.querySelector('#app'),s,{onLoad(){},onQuit(){}});
      window.smokeGame.selectCharacter(c.id,true);
    }, year);
    await p.locator('.realm-dialog').waitFor();
    await click('Start');
    assert.match(await p.locator('.move-first').innerText(),/Move/);
    assert.equal(await p.getByText('Draw path',{exact:true}).count(),0);
    await p.evaluate(async () => {
      const {renderHexInfo} = await import('/src/ui/panels/hexInfo.ts');
      const {snapshotHex} = await import('/src/engine/intel.ts');
      const {RULES} = await import('/src/engine/rules.ts');
      const state=structuredClone(window.smokeGame.state);
      const viewer=state.playerNationId;
      const pc=Object.values(state.pcs).find(x=>x.nationId && x.nationId!==viewer && !x.hidden);
      const panel=document.createElement('div');
      const inspect=()=>renderHexInfo(panel,{state,viewer,hex:pc.hex,visible:{[pc.hex]:true}});
      inspect();
      if(panel.querySelector('.pc-yields') || panel.textContent.includes('Loyalty')) throw Error('Foreign intelligence leaked');
      state.intel[viewer]={[pc.hex]:snapshotHex(state,pc.hex,viewer,RULES,{details:true,includeHidden:true,source:'scout'})};
      inspect();
      if(!panel.querySelector('.pc-yields') || !panel.textContent.includes('Loyalty, turn')) throw Error('Survey missing');
    });
    if (year === 2950) {
      // A character and Beorn's army share the capital. The banner targets
      // the army even while the unmounted character has focus.
      const original = await p.evaluate(() => window.smokeGame.state.pendingOrders);
      const actor = await p.evaluate(() => Object.values(window.smokeGame.state.characters).find(c => c.name === 'Bork'));
      assert.ok(actor);
      await p.evaluate(id => window.smokeGame.selectCharacter(id), actor.id);
      assert.equal(await panel.locator('.field-army').count(), 0);
      assert.ok(await panel.locator('.nearby-host').first().isVisible());
      await p.waitForFunction(async () => {
        const {characterSprite,unitLook} = await import('/src/ui/map/sprites.ts');
        const {state} = window.smokeGame;
        const figure = characterSprite(state.nations[state.playerNationId].color,unitLook(state.playerNationId,state.scenarioId));
        return document.querySelector('.unit-pulse').toDataURL() === figure.canvas.toDataURL();
      });
      await p.evaluate(id => window.smokeGame.selectCharacter(id), original[0].characterId);
      await p.evaluate(() => window.smokeGame.setPendingOrders([]));
      await p.waitForFunction(() => window.smokeGame.map.banners.some(b => b.own));
      const { x, y, flagX, flagY, step } = await p.evaluate(() => {
        const { map, state } = window.smokeGame;
        const rect = document.querySelector('.map-canvas').getBoundingClientRect();
        const flag = map.banners.find(b => b.own && b.hex === state.characters[window.smokeGame.selectedChar].hex);
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
          flagX: rect.x + flag.left + flag.width / 2, flagY: rect.y + flag.top + flag.height / 2,
          step: Math.sqrt(3) * map.getCamera().zoom };
      });
      // The first-turn "Need help?" spotlight comes on a timer and would swallow a press in the middle of a drag.
      await p.addStyleTag({ content: '.dock-spotlight { display: none !important; }' });
      const right = { button: 'right' };
      const pending = () => p.evaluate(() => window.smokeGame.state.pendingOrders);
      const drag = async (sx, sy) => {
        await p.mouse.move(sx, sy);
        await p.mouse.down(right);
        await p.mouse.move(x + step, y, { steps: 6 });
        await p.locator('.moving-unit.valid-drop').waitFor();
      };
      // Check the actual route ink before release, not just the banner text: the ribbon's gold edge, or red past the last step in reach.
      const waitForRoute = (offset, beyond) => p.waitForFunction(({offset, beyond}) => {
        const cv = document.querySelector('.map-canvas'), ink = beyond ? [200, 64, 44] : [255, 201, 60];
        const { data } = cv.getContext('2d').getImageData(
          Math.round(cv.width / 2 + offset) - 24, Math.round(cv.height / 2) - 24, 48, 48);
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] === ink[0] && data[i+1] === ink[1] && data[i+2] === ink[2]) return true;
        }
        return false;
      }, {offset, beyond});
      await p.mouse.move(x + step, y);
      await p.mouse.down(right);
      await waitForRoute(step / 2, false);
      await p.mouse.move(x + 2 * step, y);
      await waitForRoute(2 * step, false);
      await p.keyboard.press('Escape');
      await p.mouse.up(right);
      await drag(x, y);
      assert.deepEqual(await pending(), []);
      await p.keyboard.press('Escape');
      await p.mouse.up(right);
      assert.deepEqual(await pending(), []);
      await drag(x, y);
      await p.mouse.up(right);
      const characterMove = (await pending())[0];
      assert.equal(characterMove.code, 'move_character');
      assert.deepEqual(characterMove.params, { destination: '27,10' });
      // Dropping off the map preserves the existing order.
      await drag(x, y);
      await p.mouse.move(x, 12);
      await p.mouse.up(right);
      assert.deepEqual(await pending(), [characterMove]);
      await drag(x, y);
      await p.mouse.move(x - step, y);
      await p.mouse.up(right);
      assert.deepEqual(await pending(), [{ ...characterMove, params: { destination: '25,10' } }]);
      await drag(flagX, flagY);
      await p.mouse.up(right);
      const armyMove = (await pending()).find(o => o.code === 'move_army');
      assert.deepEqual(armyMove.params, characterMove.params);
      assert.equal((await pending()).length, 2);
      const before = await pending();
      await p.mouse.move(x + step, y);
      await p.mouse.down(right);
      await p.mouse.move(x + 4 * step, y);
      await waitForRoute(4 * step, true);
      await p.mouse.up(right);
      assert.deepEqual(await pending(), before);
      await p.evaluate(orders => {
        window.smokeGame.setPendingOrders(orders);
        window.smokeGame.selectCharacter(orders[0].characterId);
      }, original);
    }
    await p.keyboard.press('j');
    await p.locator('.encounter-reply[data-reply=footprint]').click();
    await click('Give this order');
    await p.locator('.seal-btn').click();
    await click('Seal orders');
    // Movement plays first (no panel), then the dispatches.
    await p.locator('.march-report').waitFor({timeout:30000}).catch(async (err) => {
      if (process.env.SMOKE_DIR) await p.screenshot({path:process.env.SMOKE_DIR+'/stuck'+year+'.png'});
      throw err;
    });
    await p.locator('.dispatch .result-line, .dispatch.compact .sighted-army').first().waitFor();
    await p.keyboard.press('p');
    await p.locator('.march-actions').getByText('Resume', {exact:true}).waitFor({state:'attached'});
    if (process.env.SMOKE_DIR) await p.screenshot({path:process.env.SMOKE_DIR+'/replay'+year+'.png'});
    await click('Next >');
    // The last result may already have closed the dispatch.
    if (await p.locator('.march-actions').count()) await click('Skip all');
    if (year === 2950) {
      await p.locator('.end-screen').waitFor();
      await p.getByText('Keep viewing the map').click();
    }
    assert.ok(await p.evaluate(() => window.smokeGame.state.history.at(-1).entries.some(e => e.text.includes('Riddle solved'))));
    await p.locator('.plaque.turn').filter({hasText:'Turn 2'}).waitFor();
    assert.equal(await p.locator('.report-screen').count(),0);
    // The turn card takes the keyboard until it has played.
    if (year === 1650) await p.getByText('Press R for the dispatches.').waitFor();
    await p.keyboard.press('r');
    await p.locator('.report-screen').waitFor();
    await p.locator('.turn-digest').waitFor();
    assert.deepEqual(errors,[]);
    await p.close();
    console.log(year+' campaign passed');
  }
} catch (err) {
  // What the screen showed when it went wrong.
  if (process.env.SMOKE_DIR) await page?.screenshot({path:process.env.SMOKE_DIR+'/failed.png'}).catch(() => {});
  throw err;
} finally {
  await browser?.close();
  await server.close();
}
