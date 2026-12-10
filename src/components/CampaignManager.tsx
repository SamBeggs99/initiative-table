import { useState } from 'react';
import { deleteHomebrewCreaturesForCampaign } from '../lib/bestiary';
import { deleteHomebrewSpellsForCampaign } from '../lib/spells';
import { getSystemAdapter } from '../systems';
import { useStore } from '../store';
import type { Campaign } from '../types';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/AskDialog';

/**
 * Every campaign in one place, with the three things a DM does to one that is
 * finished: put it away (archive — kept whole, out of the switcher), bring it
 * back, or delete it for good. Delete was already possible from inside a
 * campaign's settings, but only for the open campaign and two menus deep.
 */
export function CampaignManager({ onClose }: { onClose: () => void }) {
  const campaigns = useStore((s) => s.campaigns);
  const activeCampaignId = useStore((s) => s.activeCampaignId);
  const setActiveCampaign = useStore((s) => s.setActiveCampaign);
  const setCampaignArchived = useStore((s) => s.setCampaignArchived);
  const deleteCampaign = useStore((s) => s.deleteCampaign);
  const pushLog = useStore((s) => s.pushLog);
  const pushToast = useStore((s) => s.pushToast);
  const [pendingDelete, setPendingDelete] = useState<Campaign | null>(null);
  const [deleting, setDeleting] = useState(false);

  const byRecent = [...campaigns].sort((a, b) => b.lastOpened - a.lastOpened);
  const current = byRecent.filter((c) => !c.archived);
  const archived = byRecent.filter((c) => c.archived);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const { id, name } = pendingDelete;
      await deleteHomebrewCreaturesForCampaign(id);
      await deleteHomebrewSpellsForCampaign(id);
      deleteCampaign(id);
      pushLog(`Deleted campaign “${name}”`, 'system');
      pushToast(`Deleted “${name}”`);
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const row = (c: Campaign) => {
    const isOpen = c.id === activeCampaignId;
    return (
      <li
        key={c.id}
        className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-text">
            {c.name}
            {isOpen && (
              <span className="ml-2 text-[11px] font-normal text-accent">open now</span>
            )}
          </div>
          <div className="text-xs text-muted">
            {getSystemAdapter(c.system)?.label ?? c.system} · {c.party.length} PC
            {c.party.length === 1 ? '' : 's'} · session {c.sessionNumber ?? 1}
          </div>
        </div>
        {!isOpen && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              if (c.archived) setCampaignArchived(c.id, false);
              setActiveCampaign(c.id);
              onClose();
            }}
          >
            Open
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => {
            setCampaignArchived(c.id, !c.archived);
            pushToast(c.archived ? `Restored “${c.name}”` : `Archived “${c.name}”`);
          }}
        >
          {c.archived ? 'Restore' : 'Archive'}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          aria-label={`Delete ${c.name}`}
          onClick={() => setPendingDelete(c)}
        >
          Delete
        </button>
      </li>
    );
  };

  return (
    <>
      <Modal title="Campaigns" onClose={onClose} size="lg">
        {campaigns.length === 0 ? (
          <p className="text-sm text-muted">No campaigns yet.</p>
        ) : (
          <div className="space-y-4">
            <section>
              <h3 className="section-title mb-2">Active</h3>
              {current.length === 0 ? (
                <p className="text-sm text-muted">Every campaign is archived.</p>
              ) : (
                <ul className="space-y-1.5">{current.map(row)}</ul>
              )}
            </section>
            {archived.length > 0 && (
              <section>
                <h3 className="section-title mb-2">Archived</h3>
                <p className="mb-2 text-xs text-muted">
                  Kept whole — party, notes, shops and ledger — just out of the switcher.
                </p>
                <ul className="space-y-1.5">{archived.map(row)}</ul>
              </section>
            )}
          </div>
        )}
      </Modal>
      {pendingDelete && (
        <ConfirmDialog
          title={`Delete “${pendingDelete.name}”?`}
          message="Its party, NPCs, notes, shops, ledger and combat are removed for good, along with homebrew scoped to it. Encounter packs in the library are kept. Archive it instead if you might want it back."
          confirmLabel={deleting ? 'Deleting…' : 'Delete campaign'}
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            if (!deleting) setPendingDelete(null);
          }}
        />
      )}
    </>
  );
}
