import type { Artifact, Effect, GameState, NationId } from '../../engine/types';

/** Short player-facing wording of one spell/artifact effect. */
export function effectText(state: GameState, e: Effect): string {
  const spell = (id: string) => state.spells[id]?.name ?? id;
  switch (e.type) {
    case 'rankBonus': return `+${e.amount} ${e.rank} rank`;
    case 'combatBonus': return `+${e.amount} army combat strength`;
    case 'defenseBonus': return `absorbs ${e.amount} damage to the army`;
    case 'stealthBonus': return `+${e.amount} stealth`;
    case 'challengeBonus': return `+${e.amount} challenge`;
    case 'protection': return `hostile agents and curses ${e.amount}% less likely to succeed`;
    case 'grantSpell': return `can cast ${spell(e.spellId)}`;
    case 'spellAccess': return `opens the ${e.list ?? spell(e.spellId ?? '')} spells to research`;
    case 'scrying': return 'scries a distant place and what stands there';
    case 'openSeas': return 'fleets cross the open seas without storms';
    case 'hidePc': return 'hides one population centre from other nations';
    case 'victory': return 'its fate can end the war';
    case 'heal': return `heals ${e.amount} health`;
    case 'curse': return `curse: ${e.damage ? e.damage + ' damage' : 'damage by mage rank'}${e.range ? ' within ' + e.range + ' hexes' : ''}`;
    case 'scry': return `reveals ${e.target} within ${e.range} hexes`;
    case 'revealProduction': return `reveals production within ${e.range} hexes`;
    case 'revealHidden': return `reveals hidden places and people within ${e.range} hexes`;
    case 'teleport': return e.to && e.to !== 'any' ? `teleports to ${e.to === 'ownPc' ? 'an own population centre' : e.to === 'majorTown' ? 'a major town or city' : 'the capital'}` : `teleports up to ${e.range} hexes`;
    case 'loyaltyChange': return `${e.amount > 0 ? '+' : ''}${e.amount} loyalty of a population centre`;
    case 'moraleChange': return `${e.amount > 0 ? '+' : ''}${e.amount} morale of an army`;
    case 'combatPoints': {
      const amt = e.min === e.max ? `${e.min}` : `${e.min}-${e.max}`;
      return e.side === 'defense' ? `shields our army from ${amt} damage in battle` : `adds ${amt} strength to our army in battle`;
    }
    case 'battleMorale': return `${e.target === 'enemy' ? 'lowers enemy' : 'raises our'} morale by ${e.min === e.max ? e.min : e.min + '-' + e.max} in battle`;
    case 'battleTactic': return `forces the ${String(e.tactic).replace(/_/g, ' ')} tactic in battle`;
    case 'lore': return 'reveals ' + String(e.lore).replace(/([A-Z])/g, ' $1').toLowerCase();
    case 'locateArtifact': return e.radius === 0 ? 'finds the exact hex of an artifact' : `finds artifacts within ${e.radius} hex${e.radius === 1 ? '' : 'es'}`;
    case 'conjure': return `conjures ${e.what} (${e.perRank} per mage rank)`;
  }
}

/** Do we know an artifact's exact powers? Only when one of ours carries it, or we have researched it. */
export function artifactKnown(state: GameState, a: Artifact, me: NationId = state.playerNationId): boolean {
  return !!a.researchedBy?.includes(me) || (a.location.kind === 'character' && state.characters[a.location.characterId]?.nationId === me);
}

/** Heading an artifact is listed under: its main kind of power, in the order of ARTIFACT_GROUPS. */
export const ARTIFACT_GROUPS = ['Command', 'Agent', 'Emissary', 'Mage', 'Army combat', 'Army defense', 'Challenge', 'Stealth', 'Protection', 'Spells and lore', 'Scrying', 'Other powers'] as const;
export type ArtifactGroup = (typeof ARTIFACT_GROUPS)[number];
export function artifactGroup(a: Pick<Artifact, 'effects'>): ArtifactGroup {
  const groups = a.effects.filter((e) => !('amount' in e) || e.amount !== 0).map((e): ArtifactGroup => {
    switch (e.type) {
      case 'rankBonus': return ({ command: 'Command', agent: 'Agent', emissary: 'Emissary', mage: 'Mage' } as const)[e.rank];
      case 'combatBonus': return 'Army combat';
      case 'defenseBonus': return 'Army defense';
      case 'challengeBonus': return 'Challenge';
      case 'stealthBonus': return 'Stealth';
      case 'protection': return 'Protection';
      case 'grantSpell': case 'spellAccess': case 'lore': return 'Spells and lore';
      case 'scrying': case 'scry': return 'Scrying';
      default: return 'Other powers';
    }
  });
  return groups.sort((x, y) => ARTIFACT_GROUPS.indexOf(x) - ARTIFACT_GROUPS.indexOf(y))[0] ?? 'Other powers';
}

/** What common lore says of an artifact's effect: its kind, never the figure. */
export function effectHint(state: GameState, e: Effect): string {
  switch (e.type) {
    case 'rankBonus': return `improves ${e.rank} rank`;
    case 'combatBonus': return 'strengthens an army in combat';
    case 'defenseBonus': return 'shields an army from damage';
    case 'stealthBonus': return 'improves stealth';
    case 'challengeBonus': return 'helps in challenges';
    case 'protection': return 'protects from hostile agents and curses';
    case 'heal': return 'heals the wounded';
    default: return effectText(state, e).replace(/\s*(?:by|within|up to)?\s*[+\u2212-]?\d+(?:-\d+)?%?(?: hexes| hex)?/g, '');
  }
}
