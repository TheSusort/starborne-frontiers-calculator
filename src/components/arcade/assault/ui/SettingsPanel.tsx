import React, { useEffect, useState } from 'react';
import { Checkbox } from '../../../ui/Checkbox';
import { RangeSlider } from '../../../ui/RangeSlider';
import { SegmentedControl } from '../../../ui/SegmentedControl';
import { cssVars } from './overlay';
import { SETTING_RANGES, type AssaultSettings } from './settings';
import './assault.css';

/** The page in full screen, so menus that hang off the body stay visible; null where the browser
 *  has no full screen. */
function useFullscreen(): { on: boolean; toggle: () => void } | null {
    const [on, setOn] = useState(() => !!document.fullscreenElement);
    useEffect(() => {
        const update = () => setOn(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', update);
        return () => document.removeEventListener('fullscreenchange', update);
    }, []);
    if (!document.fullscreenEnabled) return null;
    const toggle = () => {
        const change = document.fullscreenElement
            ? document.exitFullscreen()
            : document.documentElement.requestFullscreen();
        // Refused, e.g. in a frame that does not allow it: the box simply stays as it was.
        change.catch(() => undefined);
    };
    return { on, toggle };
}

const AUTO_LAUNCH = [
    { value: 'auto', label: 'On touch' },
    { value: 'on', label: 'Always' },
    { value: 'off', label: 'Never' },
];
const QUALITY = [
    { value: 'auto', label: 'Auto' },
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
];

interface SliderRowProps {
    label: string;
    value: number;
    range: { min: number; max: number; step: number };
    onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({ label, value, range, onChange }) => {
    const { min, max, step } = range;
    return (
        <div className="assault-slider" style={cssVars({ '--at': (value - min) / (max - min) })}>
            <span aria-hidden="true">{label}</span>
            <RangeSlider
                label={label}
                value={value}
                min={min}
                max={max}
                step={step}
                onChange={onChange}
            />
            <b>{Math.round(value * 100)}%</b>
        </div>
    );
};

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="assault-setting-group">
        <h3>{title}</h3>
        {children}
    </section>
);

interface SettingsPanelProps {
    settings: AssaultSettings;
    /** Called with every change, also while a slider is dragged. */
    onChange: (next: AssaultSettings) => void;
    /** The last pointer used was a finger, which has settings of its own. */
    touch: boolean;
}

/** The game's settings, for the hangar and the pause screen. It takes the width it is given. */
export const SettingsPanel: React.FC<SettingsPanelProps> = ({ settings, onChange, touch }) => {
    const fullscreen = useFullscreen();
    const set = (change: Partial<AssaultSettings>) => onChange({ ...settings, ...change });
    return (
        <div className="assault-settings">
            <Group title="Sound">
                <SliderRow
                    label="Music"
                    value={settings.music}
                    range={SETTING_RANGES.music}
                    onChange={(music) => set({ music })}
                />
                <SliderRow
                    label="Effects"
                    value={settings.effects}
                    range={SETTING_RANGES.effects}
                    onChange={(effects) => set({ effects })}
                />
            </Group>
            <Group title="Steering">
                {touch ? (
                    <SliderRow
                        label="Finger"
                        value={settings.sensitivity}
                        range={SETTING_RANGES.sensitivity}
                        onChange={(sensitivity) => set({ sensitivity })}
                    />
                ) : (
                    <>
                        <SliderRow
                            label="Keys, stick"
                            value={settings.keySensitivity}
                            range={SETTING_RANGES.keySensitivity}
                            onChange={(keySensitivity) => set({ keySensitivity })}
                        />
                        <Checkbox
                            label="Invert up and down"
                            checked={settings.invertY}
                            onChange={(invertY) => set({ invertY })}
                        />
                    </>
                )}
                <SegmentedControl
                    label="Missiles launch by themselves"
                    value={settings.autoLaunch}
                    options={AUTO_LAUNCH}
                    onChange={(v) => set({ autoLaunch: v as AssaultSettings['autoLaunch'] })}
                />
            </Group>
            <Group title="Picture">
                <SegmentedControl
                    label="Graphics"
                    value={settings.quality}
                    options={QUALITY}
                    onChange={(v) => set({ quality: v as AssaultSettings['quality'] })}
                />
                <Checkbox
                    label="Reduce flashes"
                    checked={settings.reduceFlashes}
                    onChange={(reduceFlashes) => set({ reduceFlashes })}
                />
                {fullscreen && (
                    <Checkbox
                        label="Full screen"
                        checked={fullscreen.on}
                        onChange={fullscreen.toggle}
                    />
                )}
            </Group>
        </div>
    );
};
