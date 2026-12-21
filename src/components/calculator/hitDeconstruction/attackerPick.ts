export type AttackerSkill = 'active' | 'charged';

/** The attacking ship picked in the defender sidebar, kept apart from the form so it can outlive a
 *  mode switch. `fromSkill` is true while the skill % still holds the value parsed from the skill. */
export interface AttackerPick {
    shipName: string | null;
    skill: AttackerSkill;
    fromSkill: boolean;
}

export const EMPTY_ATTACKER_PICK: AttackerPick = {
    shipName: null,
    skill: 'active',
    fromSkill: false,
};
