// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SubmissionLine } from '../SubmissionLine';
import type { SubmissionStatus } from '../useArcadeSubmission';

const show = (status: SubmissionStatus, rank: number | null = null) => {
    const onRetry = vi.fn();
    const onJoinGuest = vi.fn();
    const { container } = render(
        <SubmissionLine status={status} rank={rank} onRetry={onRetry} onJoinGuest={onJoinGuest} />
    );
    return { container, onRetry, onJoinGuest };
};

describe('SubmissionLine', () => {
    it.each<SubmissionStatus>(['unavailable', 'needs-username', 'needs-guest-name'])(
        'shows nothing for %s',
        (status) => {
            expect(show(status).container.innerHTML).toBe('');
        }
    );

    it('shows the rank of a saved run', () => {
        expect(show('submitted', 7).container.textContent).toBe('Leaderboard rank #7');
        expect(show('submitted').container.textContent).toBe('Score saved');
    });

    it('offers the guest invite and a retry', () => {
        const invite = show('guest-invite');
        fireEvent.click(screen.getByText('Join the leaderboard as a guest'));
        expect(invite.onJoinGuest).toHaveBeenCalledTimes(1);
        const failed = show('error');
        fireEvent.click(screen.getByText('Retry'));
        expect(failed.onRetry).toHaveBeenCalledTimes(1);
    });
});
