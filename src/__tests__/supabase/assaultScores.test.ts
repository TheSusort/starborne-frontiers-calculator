import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * Tripwire for who may read and write the Frontier Assault leaderboard, and for its RPCs keeping
 * the runner's rules. No local database exists, so this pins the SQL text of the migrations, in
 * order, so a later migration that loosens a grant or a policy trips it too.
 */

const MIGRATIONS_DIR = resolve(__dirname, '../../../supabase/migrations');

// Strip `--` line comments so a commented-out clause cannot satisfy an assertion.
const code = (sql: string) => sql.replace(/--[^\n]*/g, '');

const allSql = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => code(readFileSync(join(MIGRATIONS_DIR, f), 'utf8')))
    .join('\n');

const CLIENT_ROLES = ['public', 'anon', 'authenticated'] as const;

/** The privileges each client role holds after every GRANT and REVOKE on `target`, in order. Before
 *  the first one, a role holds everything: the project's default privileges are not assumed. */
function privilegesOn(target: string): Record<string, string[]> {
    const held: Record<string, Set<string>> = Object.fromEntries(
        CLIENT_ROLES.map((r) => [r, new Set(['all'])])
    );
    const statement = new RegExp(
        `\\b(grant|revoke)\\s+([\\w\\s,]+?)\\s+on\\s+(?:table\\s+|function\\s+)?public\\.${target}\\s+(?:to|from)\\s+([\\w\\s,]+);`,
        'gi'
    );
    let seen = 0;
    for (const [, verb, privileges, roles] of allSql.matchAll(statement)) {
        seen++;
        const list = privileges.split(',').map((p) => p.trim().toLowerCase());
        for (const role of roles.split(',').map((r) => r.trim().toLowerCase())) {
            const set = held[role];
            if (!set) continue;
            for (const p of list) {
                if (verb.toLowerCase() === 'grant') set.add(p);
                else if (p.startsWith('all')) set.clear();
                else set.delete(p);
            }
        }
    }
    expect(seen, `no GRANT or REVOKE on ${target}`).toBeGreaterThan(0);
    return Object.fromEntries(Object.entries(held).map(([r, s]) => [r, [...s]]));
}

/** The latest CREATE FUNCTION statement of `name`, to the end of its dollar-quoted body. */
function latestFunction(name: string): string {
    const create = new RegExp(
        `create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${name}\\s*\\(`,
        'gi'
    );
    const last = [...allSql.matchAll(create)].at(-1);
    if (!last) throw new Error(`No CREATE FUNCTION for ${name}`);
    const rest = allSql.slice(last.index);
    const open = /\bAS\s+(\$(?:[A-Za-z_]\w*)?\$)/i.exec(rest)!;
    return rest.slice(0, rest.indexOf(open[1], open.index + open[0].length));
}

/** The policies on assault_scores that no later migration drops: name -> the rest of the clause. */
function livePolicies(): Map<string, string> {
    const live = new Map<string, string>();
    const change =
        /(create|drop)\s+policy\s+(?:if\s+exists\s+)?"([^"]+)"\s+on\s+public\.assault_scores\b([^;]*);/gi;
    for (const [, verb, name, rest] of allSql.matchAll(change)) {
        if (verb.toLowerCase() === 'create') live.set(name, rest);
        else live.delete(name);
    }
    return live;
}

const SUBMIT = 'submit_assault_score';
const BOARD = 'get_assault_leaderboard';

describe('assault_scores table', () => {
    it('has row level security on', () => {
        expect(allSql).toMatch(
            /alter\s+table\s+public\.assault_scores\s+enable\s+row\s+level\s+security/i
        );
        expect(allSql).not.toMatch(
            /alter\s+table\s+public\.assault_scores\s+disable\s+row\s+level\s+security/i
        );
    });

    it('gives clients nothing but SELECT, and only when signed in', () => {
        expect(privilegesOn('assault_scores')).toEqual({
            public: [],
            anon: [],
            authenticated: ['select'],
        });
    });

    it('lets a player read their own row only', () => {
        const reads = [...livePolicies().values()].filter((p) => /for\s+(select|all)\b/i.test(p));
        expect(reads).toHaveLength(1);
        expect(reads[0]).toMatch(
            /for\s+select\s+to\s+authenticated\s+using\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i
        );
    });

    it.each(['insert', 'update', 'delete'])(
        'has no permissive %s policy, and a restrictive one that rejects guests',
        (cmd) => {
            const writes = [...livePolicies().values()].filter(
                (p) =>
                    !/for\s+select\b/i.test(p) && new RegExp(`for\\s+(${cmd}|all)\\b`, 'i').test(p)
            );
            expect(writes).toHaveLength(1);
            expect(writes[0]).toMatch(/^\s*as\s+restrictive\b/i);
            expect(writes[0]).toMatch(/not\s+public\.is_anonymous_session\(\)/i);
        }
    );

    it('deletes a score with its user', () => {
        expect(allSql).toMatch(
            /create\s+table\s+public\.assault_scores\s*\(\s*user_id\s+uuid\s+primary\s+key\s+references\s+public\.users\(id\)\s+on\s+delete\s+cascade/i
        );
    });
});

describe('Assault RPC grants', () => {
    it('only signed-in callers may submit', () => {
        expect(
            privilegesOn(`${SUBMIT}\\(integer,\\s*integer,\\s*integer,\\s*text,\\s*text\\)`)
        ).toEqual({ public: [], anon: [], authenticated: ['execute'] });
    });

    it('anyone may read the board', () => {
        expect(privilegesOn(`${BOARD}\\(integer\\)`)).toEqual({
            public: [],
            anon: ['execute'],
            authenticated: ['execute'],
        });
    });

    it.each([SUBMIT, BOARD])('%s is SECURITY DEFINER with a pinned search_path', (name) => {
        const head = latestFunction(name).split(/\bAS\s+\$/i)[0];
        expect(head).toMatch(/security\s+definer/i);
        expect(head).toMatch(/set\s+search_path\s*=\s*public/i);
    });
});

describe('Assault RPCs keep the runner rules', () => {
    // Both games run the same code around the score itself, so the bodies are compared after
    // mapping the names that differ. A rule changed in one game only fails here.
    const normalise = (sql: string) => sql.replace(/\s+/g, ' ').toLowerCase().trim();
    const body = (name: string) => normalise(latestFunction(name).split(/\bAS\s+\$\w*\$/i)[1]);
    const runnerNames = (sql: string) =>
        sql
            .replaceAll('assault_scores', 'arcade_scores')
            .replaceAll('best_sector', '{own1}')
            .replaceAll('best_kills', '{own2}')
            .replaceAll('p_sector', '{arg1}')
            .replaceAll('p_kills', '{arg2}');

    it('submits like the runner: guest names, exceptions, best run only, rank', () => {
        const runner = body('submit_arcade_score')
            .replaceAll('best_credits', '{own1}')
            .replaceAll('best_distance', '{own2}')
            .replaceAll('p_credits', '{arg1}')
            .replaceAll('p_distance', '{arg2}');
        expect(runnerNames(body(SUBMIT))).toBe(runner);
        expect(runner).toContain('where excluded.best_score > a.best_score');
        expect(runner).toContain('guest_name_required');
    });

    it('ranks like the runner: display names only, shared ranks, clamped limit, own row', () => {
        const runner = body('get_arcade_leaderboard')
            .replaceAll('best_distance', '{own1}')
            .replaceAll('best_credits', '{own2}');
        expect(runnerNames(body(BOARD))).toBe(runner);
        expect(runner).toContain('least(greatest(coalesce(p_limit, 20), 1), 100)');
    });

    it('guest cleanup keys on the guest name alone, which both games share', () => {
        const cleanup = latestFunction('cleanup_arcade_guests');
        expect(cleanup).toMatch(
            /not\s+exists\s*\(\s*select\s+1\s+from\s+public\.arcade_guest_names/i
        );
        expect(cleanup).not.toMatch(/(arcade|assault)_scores/i);
    });
});
