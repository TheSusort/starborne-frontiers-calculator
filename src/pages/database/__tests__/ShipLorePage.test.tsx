// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ShipLorePage } from '../ShipLorePage';
import type { PlayItem } from '../../../hooks/useLoreAudioPlayer';

const player = vi.hoisted(() => ({ playAll: vi.fn() }));
let desktop = true;
vi.mock('../../../hooks/useLoreAudioPlayer', () => ({
    useLoreAudioPlayer: () => ({
        supported: true,
        isPlaying: false,
        isPaused: false,
        isPlayingAll: false,
        playingId: null,
        play: vi.fn(),
        stop: vi.fn(),
        playAll: player.playAll,
    }),
}));
vi.mock('../../../hooks/useMediaQuery', () => ({ useMediaQuery: () => desktop }));
const ships = [{ id: 'nova', name: 'Nova', bio: 'A long story.', rarity: 'rare' }];
vi.mock('../../../hooks/useShipsData', () => ({
    useShipsData: () => ({ ships, loading: false, error: null }),
}));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/seo/Seo', () => ({ default: () => null }));

const renderPage = (url = '/ships/lore') =>
    render(
        <MemoryRouter initialEntries={[url]}>
            <ShipLorePage />
        </MemoryRouter>
    );

describe('ShipLorePage', () => {
    beforeEach(() => {
        desktop = true;
        player.playAll.mockReset();
    });

    it('keeps the reader open when Play All reaches the entry already being read', () => {
        renderPage('/ships/lore?bio=nova');
        // The reader pane's title; the card in the list names the ship in a span.
        const readerTitle = () => screen.queryByRole('heading', { level: 2, name: 'Nova' });
        expect(readerTitle()).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Play all lore entries' }));
        const items = player.playAll.mock.calls[0][0] as PlayItem[];
        const { onStart } = items[0];
        expect(onStart).toBeTypeOf('function');
        act(() => onStart!());

        expect(readerTitle()).toBeInTheDocument();
    });

    it('lets an expanded card grow to the length of its text', () => {
        desktop = false;
        renderPage('/ships/lore?bio=nova');

        const row = screen.getByText('A long story.').closest('.grid');
        expect(row).toHaveClass('grid-rows-[1fr]', 'opacity-100');
        for (let el = row as HTMLElement | null; el; el = el.parentElement) {
            expect(el.style.maxHeight).toBe('');
        }
    });
});
