import React, { useState } from 'react';
import { PageLayout, CollapsibleForm, ConfirmModal, Tabs } from '../../components/ui';
import { useLoadouts } from '../../hooks/useLoadouts';
import { LoadoutForm } from '../../components/loadout/LoadoutForm';
import { LoadoutList } from '../../components/loadout/LoadoutList';
import { TeamLoadoutForm } from '../../components/loadout/TeamLoadoutForm';
import { TeamLoadoutCard } from '../../components/loadout/TeamLoadoutCard';
import { useInventory } from '../../contexts/InventoryProvider';
import { useNotification } from '../../hooks/useNotification';
import { useShips } from '../../contexts/ShipsContext';
import { Loader } from '../../components/ui/Loader';
import { Button } from '../../components/ui/Button';
import { UserIcon } from '../../components/ui/icons';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';

/** For a loadout write whose failure the writer has already shown to the player. */
const ignoreReported = (saving: Promise<unknown>) => void saving.catch(() => undefined);

export const LoadoutsPage: React.FC = () => {
    const [showForm, setShowForm] = useState(false);
    const [editingLoadoutId, setEditingLoadoutId] = useState<string | null>(null);
    const [editingTeamLoadoutId, setEditingTeamLoadoutId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<{ kind: 'loadout' | 'team'; id: string } | null>(null);
    const [activeTab, setActiveTab] = useState<'individual' | 'team'>('individual');
    const {
        loadouts,
        loading,
        addLoadout,
        updateLoadout,
        deleteLoadout,
        teamLoadouts,
        addTeamLoadout,
        updateTeamLoadout,
        deleteTeamLoadout,
    } = useLoadouts();
    // Read from the list, so the form keeps gear saved from the card while it is open.
    const editingLoadout = loadouts.find(({ id }) => id === editingLoadoutId) ?? null;
    const editingTeamLoadout = teamLoadouts.find(({ id }) => id === editingTeamLoadoutId) ?? null;
    const { getGearPiece, inventory } = useInventory();
    const { ships } = useShips();
    const { addNotification } = useNotification();

    const existingLoadoutNames = loadouts.map((loadout) => loadout.name);
    const existingTeamNames = teamLoadouts.map((loadout) => loadout.name);

    // The loadout writers report their own failures.
    const announceSaved = (saving: Promise<unknown>, message: string) => {
        void saving.then(
            () => addNotification('success', message),
            (error) => console.error('Error saving loadout:', error)
        );
    };

    if (loading) {
        return <Loader />;
    }

    return (
        <>
            <Seo {...SEO_CONFIG.loadouts} />
            <PageLayout
                title="Loadouts"
                description="Manage your ship gear loadouts, save your favorite setups for easy access."
                action={{
                    label: showForm
                        ? 'Hide Form'
                        : `New ${activeTab === 'individual' ? 'Loadout' : 'Team'}`,
                    onClick: () => {
                        setShowForm(!showForm);
                        setEditingLoadoutId(null);
                        setEditingTeamLoadoutId(null);
                    },
                    variant: showForm ? 'secondary' : 'primary',
                }}
            >
                <Tabs
                    tabs={[
                        { id: 'individual', label: 'Individual Loadouts' },
                        { id: 'team', label: 'Team Loadouts' },
                    ]}
                    activeTab={activeTab}
                    onChange={(tab) => {
                        setActiveTab(tab as 'individual' | 'team');
                        setShowForm(false);
                        setEditingLoadoutId(null);
                        setEditingTeamLoadoutId(null);
                    }}
                />

                {activeTab === 'individual' ? (
                    <>
                        <CollapsibleForm isVisible={showForm || editingLoadout !== null}>
                            <LoadoutForm
                                key={editingLoadout?.id || 'create'}
                                onSubmit={(loadout) => {
                                    if (editingLoadout) {
                                        announceSaved(
                                            updateLoadout(editingLoadout.id, loadout.equipment, {
                                                name: loadout.name,
                                                shipId: loadout.shipId,
                                            }),
                                            'Loadout updated successfully'
                                        );
                                        setEditingLoadoutId(null);
                                    } else {
                                        announceSaved(
                                            addLoadout(loadout),
                                            'Loadout created successfully'
                                        );
                                    }
                                    setShowForm(false);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                existingNames={existingLoadoutNames.filter(
                                    (n) => n !== editingLoadout?.name
                                )}
                                initialValues={
                                    editingLoadout
                                        ? {
                                              name: editingLoadout.name,
                                              ship:
                                                  ships.find(
                                                      (s) => s.id === editingLoadout.shipId
                                                  ) ?? null,
                                              equipment: editingLoadout.equipment,
                                          }
                                        : undefined
                                }
                                onCancel={
                                    editingLoadout
                                        ? () => {
                                              setEditingLoadoutId(null);
                                              setShowForm(false);
                                          }
                                        : undefined
                                }
                            />
                        </CollapsibleForm>

                        <LoadoutList
                            loadouts={loadouts}
                            onEdit={(loadout) => {
                                setEditingLoadoutId(loadout.id);
                                setShowForm(false);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            onUpdate={(...args) => ignoreReported(updateLoadout(...args))}
                            onDelete={(id) => setDeleting({ kind: 'loadout', id })}
                            getGearPiece={getGearPiece}
                            availableGear={inventory}
                            onCreateClick={() => setShowForm(true)}
                        />
                    </>
                ) : (
                    <>
                        <CollapsibleForm isVisible={showForm || editingTeamLoadout !== null}>
                            <TeamLoadoutForm
                                key={editingTeamLoadout?.id || 'create'}
                                onSubmit={(teamLoadout) => {
                                    if (editingTeamLoadout) {
                                        announceSaved(
                                            updateTeamLoadout(
                                                editingTeamLoadout.id,
                                                teamLoadout.shipLoadouts,
                                                { name: teamLoadout.name }
                                            ),
                                            'Team loadout updated successfully'
                                        );
                                        setEditingTeamLoadoutId(null);
                                    } else {
                                        announceSaved(
                                            addTeamLoadout(teamLoadout),
                                            'Team loadout created successfully'
                                        );
                                    }
                                    setShowForm(false);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                existingNames={existingTeamNames.filter(
                                    (n) => n !== editingTeamLoadout?.name
                                )}
                                initialValues={
                                    editingTeamLoadout
                                        ? {
                                              name: editingTeamLoadout.name,
                                              ships: editingTeamLoadout.shipLoadouts.map(
                                                  (sl) =>
                                                      ships.find((s) => s.id === sl.shipId) || null
                                              ),
                                              shipLoadouts: editingTeamLoadout.shipLoadouts,
                                          }
                                        : undefined
                                }
                                onCancel={
                                    editingTeamLoadout
                                        ? () => {
                                              setEditingTeamLoadoutId(null);
                                              setShowForm(false);
                                          }
                                        : undefined
                                }
                            />
                        </CollapsibleForm>

                        <div className="grid grid-cols-1 gap-6">
                            {teamLoadouts.map((teamLoadout) => (
                                <TeamLoadoutCard
                                    key={teamLoadout.id}
                                    teamLoadout={teamLoadout}
                                    ships={ships}
                                    availableGear={inventory}
                                    getGearPiece={getGearPiece}
                                    onUpdate={(...args) =>
                                        ignoreReported(updateTeamLoadout(...args))
                                    }
                                    onEdit={(tl) => {
                                        setEditingTeamLoadoutId(tl.id);
                                        setShowForm(false);
                                        window.scrollTo({ top: 0, behavior: 'smooth' });
                                    }}
                                    onDelete={(id) => setDeleting({ kind: 'team', id })}
                                />
                            ))}

                            {teamLoadouts.length === 0 && (
                                <div className="card text-center py-12 flex flex-col items-center gap-4">
                                    <UserIcon className="w-12 h-12 text-theme-text-secondary" />
                                    <div>
                                        <h3 className="text-lg font-semibold text-white mb-2">
                                            Build Your Dream Team
                                        </h3>
                                        <p className="text-theme-text-secondary max-w-md mx-auto">
                                            Group ships into a named team composition. Equip the
                                            whole squad in one click before a raid or arena match.
                                        </p>
                                    </div>
                                    <Button onClick={() => setShowForm(true)} variant="primary">
                                        New Team
                                    </Button>
                                </div>
                            )}
                        </div>
                    </>
                )}
                <ConfirmModal
                    isOpen={deleting !== null}
                    onClose={() => setDeleting(null)}
                    onConfirm={() => {
                        if (deleting?.kind === 'loadout')
                            ignoreReported(deleteLoadout(deleting.id));
                        if (deleting?.kind === 'team')
                            ignoreReported(deleteTeamLoadout(deleting.id));
                        setDeleting(null);
                    }}
                    title={deleting?.kind === 'team' ? 'Delete Team Loadout' : 'Delete Loadout'}
                    message="Are you sure you want to delete this loadout? Your ships keep the gear they wear."
                    confirmLabel="Delete"
                />
            </PageLayout>
        </>
    );
};

export default LoadoutsPage;
