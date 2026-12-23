/** Interior palettes by building style, dark to light. */
export interface Hall { wall: string; trim: string; floor: string; table: string; sky: string; fire: string; timber?: boolean; round?: boolean }
const STONE = '#120d1c #221a30 #392d44 #594957 #83705f #b79c74 #e8cf95';
const halls: Record<string, Hall> = {
  common: { wall: STONE, trim: '#5a3a20 #a87434 #f0c468', floor: '#140e1a #2a1f2c #47343a #6d5048 #9c7557', table: '#1f0f12 #43211a #6c3821 #985529 #c47c3a #edb866', sky: '#182250 #40407e #8c5a8e #e08872 #ffd890', fire: '#ffb14a', round: true },
  rohan: { wall: '#150b10 #2c171a #4a2821 #6f3f28 #995f34 #c78a48 #efc078', trim: '#5c3a14 #bb8420 #ffdc6a', floor: '#160e12 #2f1f1c #523826 #7a5835 #a98049', table: '#201010 #452419 #70401f #a06228 #cd903e #f4c86c', sky: '#22386e #4a6aa0 #92a4bc #ecc890 #fff2b4', fire: '#ffb04a', timber: true },
  elven: { wall: '#10202c #1f3a44 #37605e #5f8a76 #97b48e #ccd8a8 #f6f4cc', trim: '#4a6a3c #a8b85a #fff0a0', floor: '#12202a #25404a #41666a #6b9488 #a4bf9e', table: '#2a1c1c #5a3c2c #8c6440 #bc9058 #e4c07c #fff0b4', sky: '#141c4c #2c4a84 #4c8ca4 #94d0b0 #f0f8c0', fire: '#ffe49a', round: true },
  dwarven: { wall: '#0c0a14 #1a1826 #2e2a3c #484354 #6c6470 #9a8c84 #d2bc98', trim: '#6a3410 #d08a22 #ffe070', floor: '#0e0b14 #221d2a #3c3440 #5e5256 #8c7768', table: '#17141f #2b2838 #464254 #696474 #979098 #cdc0b4', sky: '#2a1010 #6a2414 #b8501c #f49c34 #ffe48a', fire: '#ff9c34' },
  mordor: { wall: '#08060d #140e19 #251824 #3b222c #5a2f33 #86443a #bc6a48', trim: '#3a1216 #9c2c1c #ff7a32', floor: '#09060c #190f18 #301a22 #502a2a #7a3e32', table: '#0c0910 #1c1620 #322834 #4e3f48 #74605e #a4887a', sky: '#12060e #42101a #8e2418 #e4581e #ffc04e', fire: '#ff5a26' },
  harad: { wall: '#2a1420 #4c2428 #7a3e30 #ab643c #d6924e #f4c272 #ffe8a8', trim: '#0f4c56 #1f8c8a #8ce8c8', floor: '#24121c #4a2828 #7c4834 #b07444 #dca660', table: '#241012 #54241c #883e24 #ba6430 #e29444 #fcc870', sky: '#2c1c5c #7a347c #d4585c #fba04e #ffe48c', fire: '#ffb24a', round: true },
};
const alias: Record<string, string> = { rohan: 'rohan', eothraim: 'rohan', woodmen: 'rohan', elven: 'elven', woodland: 'elven', dwarven: 'dwarven', mordor: 'mordor', isengard: 'mordor', harad: 'harad', eastern: 'harad' };
export const hallStyle = (architecture: string): Hall => halls[alias[architecture] ?? 'common']!;
