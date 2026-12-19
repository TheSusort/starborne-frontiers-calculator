import React from 'react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { CloseIcon } from '../ui';
import type { BuffDebuff } from '../../utils/calculators/damageDeconstruction';

interface ModifierListProps {
    title: string;
    helpText?: string;
    value: BuffDebuff[];
    onChange: (next: BuffDebuff[]) => void;
}

/** A compact list of `{ value, description }` percentage rows with add and remove. */
export const ModifierList: React.FC<ModifierListProps> = ({ title, helpText, value, onChange }) => {
    const update = (index: number, patch: Partial<BuffDebuff>) =>
        onChange(value.map((row, i) => (i === index ? { ...row, ...patch } : row)));

    return (
        <div className="space-y-2">
            <div>
                <h4 className="text-sm font-medium text-theme-text">{title}</h4>
                {helpText && (
                    <p className="mt-0.5 text-[0.6875rem] text-theme-text-secondary">{helpText}</p>
                )}
            </div>
            {value.map((row, index) => (
                <div key={index} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-1.5">
                    <Input
                        type="number"
                        aria-label={`${title} value ${index + 1}`}
                        value={row.value}
                        className="font-numeric tabular-nums"
                        onChange={(e) => update(index, { value: Number(e.target.value) })}
                        placeholder="%"
                    />
                    <Input
                        type="text"
                        aria-label={`${title} description ${index + 1}`}
                        value={row.description}
                        onChange={(e) => update(index, { description: e.target.value })}
                        placeholder="Description"
                    />
                    <Button
                        variant="danger"
                        size="xs"
                        aria-label={`Remove ${title} ${index + 1}`}
                        onClick={() => onChange(value.filter((_, i) => i !== index))}
                    >
                        <CloseIcon />
                    </Button>
                </div>
            ))}
            <Button
                variant="secondary"
                size="xs"
                onClick={() => onChange([...value, { value: 0, description: '' }])}
            >
                + Add
            </Button>
        </div>
    );
};
