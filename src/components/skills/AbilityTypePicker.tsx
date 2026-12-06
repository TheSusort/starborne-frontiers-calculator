import React from 'react';
import { AbilityType } from '../../types/abilities';
import { Button } from '../ui/Button';
import { NOT_SIMULATED_NOTE } from './simCoverage';

interface Props {
    onPick: (type: AbilityType) => void;
}

const TYPE_LABELS: Record<AbilityType, string> = {
    damage: 'Damage',
    counter: 'Counterattack',
    'additional-damage': 'Additional Damage',
    'shield-strip': 'Shield Strip',
    modifier: 'Modifier',
    buff: 'Buff',
    debuff: 'Debuff',
    dot: 'DoT',
    'extend-dot': 'Extend DoTs',
    'extend-status': 'Extend Status',
    'detonate-dot': 'Detonate DoTs',
    'accumulate-detonate': 'Accumulate & Detonate',
    charge: 'Charge',
    // #591 (Prophet): parser-only, no editor UI yet — placeholder label only, not pickable in a
    // category (mirrors convert-dot/defense-substitution above).
    'stat-gain': 'Stat Gain',
    'extra-action': 'Extra Action',
    summon: 'Summon',
    'restore-allies': 'Restore allies',
    'revive-ally': 'Revive ally',
    heal: 'Heal',
    shield: 'Shield',
    cleanse: 'Cleanse',
    purge: 'Purge',
    'buff-steal': 'Buff Steal',
    control: 'Control',
    'remove-self-buff': 'Remove Self Buff',
    'remove-target-status': 'Remove Target Status',
    'incoming-reduction': 'Incoming Reduction',
    'incoming-block': 'Incoming Block',
    'incoming-shield-grant': 'Incoming Shield Grant',
    'outgoing-amplification': 'Outgoing Amplification',
    'heal-amplification': 'Heal Amplification',
    'incoming-heal-amplification': 'Incoming Heal Amplification',
    'pre-combat-stat': 'Pre-Combat Stat',
    'transform-incoming-to-dot': 'Transform Incoming to DoT',
    'convert-dot': 'Convert DoT',
    'defense-substitution': 'Defense Substitution',
    'ally-damage-reduction': 'Ally Damage Reduction',
    'bomb-countdown-reduce': 'Bomb Countdown Reduce',
    // ship-kit wave 4 Task 8: wired directly at the engine's defensive-read seam, no editor UI
    // yet — placeholder label only, not yet pickable in a category.
    'conditional-stat': 'Conditional Stat Bonus',
};

const CATEGORIES: { label: string; types: AbilityType[]; note?: string }[] = [
    { label: 'Damage', types: ['damage', 'additional-damage', 'shield-strip'] },
    {
        label: 'Modify',
        types: [
            'modifier',
            'buff',
            'debuff',
            'dot',
            'extend-dot',
            'extend-status',
            'detonate-dot',
            'accumulate-detonate',
        ],
    },
    { label: 'Charge & Turns', types: ['charge', 'extra-action'] },
    {
        label: 'Utility',
        types: ['heal', 'shield', 'cleanse', 'purge', 'buff-steal', 'control'],
        note: NOT_SIMULATED_NOTE,
    },
    {
        label: 'Pre-Combat',
        types: ['pre-combat-stat'],
        note: 'Permanent base-stat grant applied before round 1 — battle simulator only.',
    },
];

export const AbilityTypePicker: React.FC<Props> = ({ onPick }) => (
    <div className="space-y-3">
        {CATEGORIES.map((category) => (
            <div key={category.label} className="card space-y-2">
                <span className="text-xs font-semibold uppercase text-theme-text-secondary">
                    {category.label}
                </span>
                {category.note && (
                    <p className="text-xs text-theme-text-secondary">{category.note}</p>
                )}
                <div className="flex flex-wrap gap-2">
                    {category.types.map((type) => (
                        <Button
                            key={type}
                            variant="secondary"
                            size="sm"
                            onClick={() => onPick(type)}
                        >
                            {TYPE_LABELS[type]}
                        </Button>
                    ))}
                </div>
            </div>
        ))}
    </div>
);
