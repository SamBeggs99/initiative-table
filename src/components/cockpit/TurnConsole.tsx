import { activeParty } from '../../lib/party';
import { selectActiveCampaign, selectActiveCombat, useStore } from '../../store';

/** Beyond this the pips stop being countable, so the label carries it alone. */
const MAX_PIPS = 20;

/** Round, turn progress and the turn buttons, at the centre of the command bar. */
export function TurnConsole() {
  const combat = useStore(selectActiveCombat);
  const partyCount = useStore(
    (s) => activeParty(selectActiveCampaign(s)?.party ?? []).length,
  );
  const hasCampaign = useStore((s) => s.activeCampaignId !== null);
  const undoTop = useStore((s) => s.undoStack[s.undoStack.length - 1]);
  const sharedScreen = useStore((s) => s.settings.sharedScreen);
  const nextTurn = useStore((s) => s.nextTurn);
  const prevTurn = useStore((s) => s.prevTurn);
  const undoLast = useStore((s) => s.undoLast);
  const openInitiativePrompt = useStore((s) => s.openInitiativePrompt);

  const { combatants, started, turnIndex, round } = combat;
  const active = started ? combatants[turnIndex] : undefined;
  const canStart = hasCampaign && (combatants.length > 0 || partyCount > 0);

  return (
    <div className="ck-console">
      <div className="ck-console-row">
        <div className="ck-round">
          <span>ROUND</span>
          <strong>{started ? round : '—'}</strong>
        </div>
        <div>
          <div className="ck-turn-label" title={active?.name}>
            {active
              ? `Turn ${turnIndex + 1} of ${combatants.length} · ${active.name}`
              : combatants.length > 0
                ? `${combatants.length} ready, not started`
                : 'No encounter yet'}
          </div>
          {started && combatants.length <= MAX_PIPS && (
            <div className="ck-pips" aria-hidden>
              {combatants.map((c, i) => (
                <span
                  key={c.id}
                  title={c.name}
                  className={`ck-pip ${i < turnIndex ? 'is-done' : ''} ${
                    i === turnIndex ? 'is-active' : ''
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="ck-console-row">
        <button
          type="button"
          className="btn"
          disabled={!started}
          onClick={prevTurn}
          title="Previous turn (←)"
        >
          ‹ Prev
        </button>
        {started ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={nextTurn}
            title="Next turn (Space)"
          >
            Next turn ›
            <kbd className="btn-turn-key" aria-hidden>
              Space
            </kbd>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canStart}
            onClick={openInitiativePrompt}
            title="Pulls in any missing party members, then asks for initiative"
          >
            Start combat
          </button>
        )}
        {!sharedScreen && (
          <button
            type="button"
            className="btn"
            disabled={!undoTop}
            onClick={undoLast}
            title={
              undoTop
                ? `Undo ${undoTop.kind} on ${undoTop.name} (Ctrl+Z)`
                : 'No HP change to undo'
            }
          >
            ↶ Undo
          </button>
        )}
      </div>
    </div>
  );
}
