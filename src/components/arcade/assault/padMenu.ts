import { keyBelongsToFocus } from './ui/overlay';

/**
 * Works the menus from a gamepad: a press is the key it stands for, sent from the element in
 * focus. Enter presses the button in focus itself, as a key made by a script does not, unless
 * the panel answers Enter there. `fallback` answers an Enter no button has claimed.
 */
export function pressMenuKey(key: string, fallback: (() => void) | null = null): void {
    const focused = document.activeElement ?? document.body;
    if (key === 'Enter') {
        if (focused instanceof HTMLButtonElement && keyBelongsToFocus(key)) {
            focused.click();
            return;
        }
        if (fallback) {
            fallback();
            return;
        }
    }
    for (const type of ['keydown', 'keyup']) {
        focused.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    }
}
