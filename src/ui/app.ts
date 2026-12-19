/**
 * App shell / screen router: title (new game, continue, load) -> game screen
 * (which hosts the turn report viewer). `startApp(root, {scenarioId, nationId, seed})`
 * with explicit options skips the title screen (handy for debugging).
 */
import { balanceDarkServants } from '../engine/balance';
import { newGame } from '../engine/data';
import type { GameState, NationId, ScenarioId } from '../engine/types';
import { briefing } from './screens/briefing';
import { GameScreen } from './game';
import { toast } from './modal';
import { renderTitleScreen, type Difficulty, type NewGameChoice } from './screens/title';
import type { SaveFile } from './logic/save';

export interface AppOptions {
  scenarioId?: ScenarioId;
  nationId?: NationId;
  seed?: number;
}

export const DEFAULT_APP_OPTIONS: Required<AppOptions> = { scenarioId: '1650', nationId: 'n01', seed: 20261217 };

export interface App {
  /** Current game screen (null on the title screen). */
  game(): GameScreen | null;
  showTitle(): void;
}

/** Store the chosen bot difficulty on every bot nation (read by the F9 AI). */
export function applyDifficulty(state: GameState, difficulty: Difficulty): void {
  for (const n of Object.values(state.nations)) {
    if (n.id === state.playerNationId) continue;
    n.ai = { personality: n.ai?.personality ?? 'balanced', difficulty };
  }
}

export function startApp(root: HTMLElement, opts?: AppOptions): App {
  let game: GameScreen | null = null;

  const startGame = (state: GameState, difficulty: string | undefined, showLatestReport = false): void => {
    game?.destroy();
    game = new GameScreen(root, state, {
      ...(difficulty ? { difficulty } : {}),
      showLatestReport,
      onQuit: showTitle,
      onLoad: loadSave,
    });
  };

  const loadSave = (f: SaveFile): void => {
    try {
      startGame(f.state, f.meta.difficulty);
      toast(`Loaded ${f.meta.nationName}, turn ${f.state.turn}`, 'ok');
    } catch (e) {
      console.error(e);
      toast(`Cannot start saved game: ${e instanceof Error ? e.message : String(e)}`, 'error', 8000);
      showTitle();
    }
  };

  const newFromChoice = (c: NewGameChoice): void => {
    try {
      const state = newGame(c.scenarioId, c.nationId, c.seed);
      if (c.balancedDarkServants) balanceDarkServants(state);
      applyDifficulty(state, c.difficulty);
      state.armyEconomy = { simplified: c.simplifiedArmyEconomy ?? true, difficulty: c.difficulty };
      startGame(state, c.difficulty);
      if (!opts?.scenarioId && !opts?.nationId && opts?.seed === undefined) briefing(state);
    } catch (e) {
      console.error(e);
      toast(`Cannot start game: ${e instanceof Error ? e.message : String(e)}`, 'error', 8000);
    }
  };

  function showTitle(): void {
    game?.destroy();
    game = null;
    renderTitleScreen(root, { onNewGame: newFromChoice, onLoad: loadSave });
  }

  if (opts && (opts.scenarioId || opts.nationId)) {
    const o = { ...DEFAULT_APP_OPTIONS, ...opts };
    newFromChoice({ scenarioId: o.scenarioId, nationId: o.nationId, seed: o.seed, difficulty: 'normal' });
  } else {
    showTitle();
  }
  return { game: () => game, showTitle };
}
