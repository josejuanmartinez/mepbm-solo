import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
const server=await createServer({server:{host:'127.0.0.1'}});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
  const p=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  const starts=await p.evaluate(async()=>{
    const {listScenarios,playableNations}=await import('/src/engine/data.ts');
    return listScenarios().flatMap(y=>playableNations(y.id).map(n=>[y.id,n.id]));
  });
  assert.equal(starts.length,50);
  for(const [year,id] of starts) {
    await p.evaluate(async([year,id])=>{
      const {GameScreen}=await import('/src/ui/game.ts');
      const {newGame}=await import('/src/engine/data.ts');
      const s=newGame(year,id,42);
      const game=new GameScreen(document.querySelector('#app'),s,{onLoad(){},onQuit(){}});
      window.testHall=game;
      game.openCouncil();
    },[year,id]);
    const hall=p.locator('.hall-window');
    assert.ok(await hall.locator('.speech strong').innerText());
    assert.ok(await hall.locator('canvas.story-canvas').evaluate(el=>el.clientWidth>0 && el.clientHeight>0));
    assert.ok(await hall.locator('.council-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1),year+' '+id+' hall width');
    if(process.env.HALL_DIR && ['n01','n04','n08','n10','n11','n22'].includes(id)){
      await p.screenshot({animations:'disabled',path:process.env.HALL_DIR+'/'+year+'-'+id+'.png'});
    }
    const show=hall.getByRole('button',{name:'Show me how',exact:true});
    await show.click();
    const guide=p.locator('.order-guide');
    assert.ok(await guide.isVisible(),year+' '+id+' opens map guidance');
    assert.equal(await p.locator('.guided-slot.empty').count(),1);
    assert.equal(await p.evaluate(()=>window.testHall.state.pendingOrders.length),0);
    await guide.getByText('Open order menu').click();
    const choice=p.locator('.order-menu:popover-open .guided-choice');
    if(await choice.count()){
      const code=await choice.getAttribute('data-code');
      assert.equal(await p.locator('.order-menu:popover-open button[data-code="'+code+'"]').count(),1);
      await choice.click();
      assert.equal(await p.evaluate(()=>window.testHall.state.pendingOrders.length),1);
      assert.match(await guide.innerText(),/1 of /);
    } else await p.keyboard.press('Escape');
    await guide.getByText('Dismiss').click();
    assert.equal(await p.locator('.guided-slot').count(),0);
    await p.locator('.deeds-open').click();
    assert.equal(await p.locator('.deed-person').count(),await p.locator('.slot-chip').count());
    await p.locator('.modal-foot button').click();
    await p.evaluate(()=>{window.testHall.destroy();delete window.testHall;});
  }
  assert.deepEqual(errors,[]);
  console.log(starts.length+' campaign halls and rosters verified');
} finally {
  await browser?.close();
  await server.close();
}