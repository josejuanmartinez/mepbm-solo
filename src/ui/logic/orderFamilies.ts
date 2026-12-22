/** Only the editor groups orders. Saves, slot limits and execution use the selected code. */
export interface OrderFamily {
  section: string;
  name: string;
  modes: Record<string, string>;
}
function group(section: string, name: string, modes: Record<string,string>): OrderFamily {
  return { section, name, modes };
}
export const families: OrderFamily[] = [
  group('Movement','Move',{move_army:'Move Army',move_navy:'Move Navy',force_march:'Force March',move_company:'Move Company',move_character:'Move Character'}),
  group('Movement','Manage Company',{create_company:'Create',join_company:'Join',disband_company:'Disband'}),
  group('Movement','Transfer Command',{transfer_command:'Transfer Command'}),
  group('Movement','Join Army',{join_army:'Join Army'}),
  group('Military','Attack',{attack_army:'Attack'}),
  group('Military','Defend',{defend:'Hold Position',stand_and_defend:'Block Direction'}),
  group('Military','Conquer PC',{attack_pc:'Capture',threaten_pc:'Threaten',siege_pc:'Besiege',destroy_pc:'Destroy'}),
  group('Military','Manage Troops',{recruit:'\u25b2 Recruit',create_army:'Hire Army',disband_troops:'\u25bc Dismiss Some',transfer_troops:'Transfer',disband_army:'Disband All'}),
  group('Military','Train Troops',{train_troops:'Train'}),
  group('Military','Upgrade Equipment',{equip_troops:'Upgrade'}),
  group('Military','Anchor Ships',{anchor_ships:'Anchor Ships'}),
  group('Military','Pick Up Ships',{pick_up_ships:'Pick Up Ships'}),
  group('Military','Build Ships',{build_ships:'Build'}),
  group('Military','Supply Army',{pick_up_food:'Load Food'}),
  group('Military','Recon Area',{recon_area:'Recon'}),
  group('Military','Challenge Character',{challenge:'Challenge'}),
  group('Military','Refuse Challenges',{refuse_challenges:'Refuse'}),
  group('Settlements','Influence PC',{influence_up:'\u25b2 Increase',influence_down:'\u25bc Decrease'}),
  group('Settlements','Develop PC',{create_camp:'Create Camp',improve_pc:'Improve PC'}),
  group('Settlements','Manage Fortifications',{fortify_pc:'\u25b2 Upgrade',dismantle_fortification:'\u25bc Dismantle'}),
  group('Settlements','Manage Bridge',{build_bridge:'Build',destroy_bridge:'Destroy'}),
  group('Economy','Trade',{market_buy:'Buy',market_sell:'Sell from PC',nation_sell:'Sell Nationwide %'}),
  group('Economy','Transport by Caravans',{caravan_transport:'Send from One PC',nation_transport:'Send Nationwide %'}),
  group('Economy','Change Taxes',{set_tax:'Change Taxes'}),
  group('Agents','Scout',{scout_area:'Patrol Area',scout_hex:'Inspect Hex',scout_character:'Search for Characters'}),
  group('Agents','Guard Location',{guard:'Guard'}),
  group('Agents','Guard Character',{guard_character:'Guard'}),
  group('Agents','Sabotage',{sabotage_fortification:'Damage Fortifications',sabotage_bridge:'Destroy Bridge'}),
  group('Agents','Steal',{steal_gold:'Steal Gold',steal_artifact:'Steal Artifact'}),
  group('Agents','Act Against Character',{recruit_character:'Bribe',kidnap:'Kidnap',assassinate:'Assassinate'}),
  group('Agents','Rescue Hostage',{rescue:'Rescue'}),
  group('Administration','Change Relations',{upgrade_relations:'\u25b2 Improve',downgrade_relations:'\u25bc Worsen'}),
  group('Administration','Propose Allegiance',{propose_allegiance:'Propose'}),
  group('Administration','Gather or Spread Intelligence',{spread_rumours:'Spread Rumours',uncover_secrets:'Uncover Secrets'}),
  group('Administration','Recruit Character',{name_character:'Recruit'}),
  group('Administration','Pass',{pass:'Pass'}),
  group('Administration','Retire Character',{retire_character:'Retire'}),
  group('Magic','Cast Spell',{cast_spell:'Cast'}),
  group('Magic','Study Magic',{prentice_magery:'Improve Mage Rank',research_spell:'Research Spell'}),
  group('Artifacts','Find Artifact',{pick_up_artifact:'Pick Up',find_artifact:'Search'}),
  group('Artifacts','Use Artifact',{use_scrying_artifact:'Scry',use_hiding_artifact:'Conceal PC'}),
  group('Artifacts','One Ring',{one_ring:'Dispose of the Ring'}),
  group('Artifacts','Manage Artifacts',{transfer_artifact:'Give',drop_artifact:'Hide'}),
  group('Hostages','Interact with Hostage',{
    interrogate_hostage:'Interrogate',demand_ransom:'Demand Ransom',offer_ransom:'Offer Ransom',
    take_custody:'Take Custody',transfer_hostages:'Transfer',imprison_hostage:'Imprison',
    release_hostage:'Release',execute_hostage:'Execute',
  }),
];
export const familyByCode = new Map(families.flatMap(f => Object.keys(f.modes).map(code => [code,f] as const)));
export const confirmActions: Record<string,string> = {
  disband_army:'Disband this army and lose its troops, ships and baggage?',
  execute_hostage:'Issue an execution order for a hostage?',
  destroy_pc:'Issue an order to destroy this population centre?',
  retire_character:'Issue an order to retire this character?',
  disband_company:'Disband the company and release its members?',
};
