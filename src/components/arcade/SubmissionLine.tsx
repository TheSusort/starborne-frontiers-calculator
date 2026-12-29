import React from 'react';
import { Button } from '../ui/Button';
import type { SubmissionStatus } from './useArcadeSubmission';

/** What a game-over panel says about saving the finished run's score. Nothing for a status with a
 *  name prompt of its own, nor for a board the database lacks. */
export const SubmissionLine: React.FC<{
    status: SubmissionStatus;
    rank: number | null;
    onRetry: () => void;
    onJoinGuest: () => void;
}> = ({ status, rank, onRetry, onJoinGuest }) => {
    switch (status) {
        case 'guest-invite':
            return (
                <div className="space-y-2">
                    <Button size="sm" onClick={onJoinGuest}>
                        Join the leaderboard as a guest
                    </Button>
                    <p className="text-xs text-theme-text-secondary">
                        or sign in to use your account name.
                    </p>
                </div>
            );
        case 'checking':
        case 'submitting':
            return <p className="text-sm text-theme-text-secondary">Saving score...</p>;
        case 'submitted':
            return (
                <p className="text-sm text-theme-text-secondary">
                    {rank ? `Leaderboard rank #${rank}` : 'Score saved'}
                </p>
            );
        case 'skipped':
            return <p className="text-sm text-theme-text-secondary">Score not submitted.</p>;
        case 'error':
            return (
                <div className="space-y-2">
                    <p className="text-sm text-red-400">Could not save your score.</p>
                    <Button variant="secondary" size="sm" onClick={onRetry}>
                        Retry
                    </Button>
                </div>
            );
        default:
            return null;
    }
};
