// Play paired openings with sides reversed, using the same seeds and maps.
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode:true, hmr:false }, appType:'custom' });
try {
  const {newGame}=await server.ssrLoadModule('/src/engine/data.ts');
  const {generateNationOrders}=await server.ssrLoadModule('/src/engine/ai/index.ts');
  const {resolveTurn}=await server.ssrLoadModule('/src/engine/turn.ts');
  const {checkInvariants}=await server.ssrLoadModule('/src/engine/ai/simulation.ts');
  const turns=Number(process.argv[2] || 8);
  const levels=['normal','easy'];
  for (const year of [1650,2950]) for (const seed of (process.argv.length>3 ? process.argv.slice(3).map(Number) : [42])) {
    for (const side of ['free','dark']) {
      let s=newGame('joverseer-'+year,'n01',seed);
      const stats=levels.map(()=>({march:0,attack:0,capture:0,capitals:0,points:0}));
      const level=id=>s.nations[id].alliance===side ? 0 : 1;
      for(const n of Object.values(s.nations)) n.ai={...n.ai,difficulty:n.alliance==='neutral'?'normal':levels[level(n.id)]};
      for(let i=0;i<turns && !s.gameOver;i++){
        const orders={};
        for(const n of Object.values(s.nations)){
          orders[n.id]=generateNationOrders(s,n.id);
          if(n.alliance==='neutral') continue;
          for(const o of orders[n.id]){
            if(o.code==='move_army'||o.code==='force_march')stats[level(n.id)].march++;
            if(o.code.startsWith('attack_'))stats[level(n.id)].attack++;
          }
        }
        const next=resolveTurn(s,orders).state;
        for(const pc of Object.values(next.pcs)){
          const prev=s.pcs[pc.id];
          if(!prev || !pc.nationId || prev.nationId===pc.nationId || s.nations[pc.nationId].alliance==='neutral')continue;
          stats[level(pc.nationId)].capture++;
          if(prev.capital)stats[level(pc.nationId)].capitals++;
        }
        s=next;
      }
      const errors=checkInvariants(s);
      if(errors.length)throw Error(errors.slice(0,3).join(' / '));
      for(const n of Object.values(s.nations)) if(n.alliance!=='neutral') stats[level(n.id)].points+=n.victoryPoints;
      console.log(year,seed,side,s.turn-1,JSON.stringify(stats));
    }
  }
} finally { await server.close(); }
