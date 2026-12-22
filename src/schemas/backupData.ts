import { z } from 'zod';
import type { WishlistEntry } from '../types/wishlist';

/**
 * A restore file is user-supplied and crosses a trust boundary, so the sections
 * that feed typed consumers are validated before anything is written.
 *
 * DELIBERATELY PERMISSIVE. `InventoryProvider` and `reuploadLocalDataToSupabase`
 * need an array of objects that have an `id`; everything else they read is
 * optional or defaulted. Validating the full `GearPiece` shape here would reject
 * legitimate older backups whose gear predates a field, and a rejected section is
 * silently not restored — so an over-strict schema is itself a way to lose a
 * user's inventory. Tighten this only alongside a migration for the shapes it
 * would start rejecting.
 */
const backupGearSchema = z.looseObject({
    id: z.string().min(1),
});

export const backupInventorySchema = z.array(backupGearSchema);

/**
 * Returns the parsed inventory section, or null when the section is not a shape
 * the app can consume. Callers must skip a null section rather than cache it.
 */
export const parseBackupInventory = (raw: unknown): unknown[] | null => {
    const result = backupInventorySchema.safeParse(raw);
    return result.success ? (raw as unknown[]) : null;
};

const statFilterSchema = z.array(z.looseObject({ name: z.string() })).optional();

/** The parts of a wishlist entry the app reads without checking. Stat, set and role names are not
 *  looked up here, so a file from another version still restores. */
const backupWishlistSchema = z.array(
    z.looseObject({
        id: z.string().min(1),
        name: z.string(),
        filters: z.looseObject({
            slot: z.array(z.string()).optional(),
            stars: z.array(z.number()).optional(),
            rarity: z.array(z.string()).optional(),
            setBonus: z.array(z.string()).optional(),
            mainStat: statFilterSchema,
            subStats: statFilterSchema,
            subStatsMin: z.number().optional(),
        }),
        target: z.looseObject({ kind: z.string() }).optional(),
        group: z.string().optional(),
    })
);

/** The wishlist section of a backup, or null when the app cannot consume it. Callers must skip a
 *  null section rather than store it. */
export const parseBackupWishlist = (section: string): WishlistEntry[] | null => {
    try {
        const raw: unknown = JSON.parse(section);
        return backupWishlistSchema.safeParse(raw).success ? (raw as WishlistEntry[]) : null;
    } catch {
        return null;
    }
};
