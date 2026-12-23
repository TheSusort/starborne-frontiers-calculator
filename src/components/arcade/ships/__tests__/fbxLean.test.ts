import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectionsAt, fetchLeanFbx, leanFbx } from '../fbxLean';

/** A node to write: its properties (a bigint is an id, a number an int) and its children. */
interface Spec {
    name: string;
    properties?: (string | number | bigint | Uint8Array)[];
    children?: Spec[];
}

/** Writes a binary FBX file the way exporters do, for either width of node header. */
function write(version: number, nodes: Spec[]): Uint8Array<ArrayBuffer> {
    const wide = version >= 7500;
    const step = wide ? 8 : 4;
    const out: number[] = [];
    const u32 = (n: number, at = out.length) => {
        for (let i = 0; i < 4; i++) out[at + i] = (n >>> (8 * i)) & 255;
    };
    const size = (n: number, at = out.length) => {
        u32(n, at);
        if (wide) u32(0, at + 4);
    };
    const text = (s: string) => out.push(...[...s].map((c) => c.charCodeAt(0)));
    const node = ({ name, properties = [], children }: Spec) => {
        const at = out.length;
        size(0);
        size(properties.length);
        size(0);
        out.push(name.length);
        text(name);
        const first = out.length;
        for (const p of properties) {
            if (typeof p === 'bigint') {
                out.push(0x4c);
                u32(Number(p));
                u32(0);
            } else if (typeof p === 'number') {
                out.push(0x49);
                u32(p);
            } else if (typeof p === 'string') {
                out.push(0x53);
                u32(p.length);
                text(p);
            } else {
                out.push(0x52);
                u32(p.length);
                out.push(...p);
            }
        }
        size(out.length - first, at + 2 * step);
        if (children) {
            children.forEach(node);
            out.push(...new Array<number>(3 * step + 1).fill(0));
        }
        size(out.length, at);
    };
    text('Kaydara FBX Binary  \0');
    out.push(0x1a, 0);
    u32(version);
    nodes.forEach(node);
    return Uint8Array.from(out);
}

/** The tree of a file as `write` made it, sizes checked on the way. */
function read(bytes: Uint8Array, version: number): Spec[] {
    const wide = version >= 7500;
    const step = wide ? 8 : 4;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const list = (from: number, to: number): Spec[] => {
        const nodes: Spec[] = [];
        for (let at = from; at < to;) {
            const end = view.getUint32(at, true);
            if (end === 0) break;
            const count = view.getUint32(at + step, true);
            const name = at + 3 * step + 1;
            const first = name + bytes[name - 1];
            const properties: Spec['properties'] = [];
            let p = first;
            for (let i = 0; i < count; i++) {
                const type = String.fromCharCode(bytes[p]);
                const n = view.getUint32(p + 1, true);
                if (type === 'L') properties.push(BigInt(n));
                else if (type === 'I') properties.push(n);
                else {
                    const data = bytes.slice(p + 5, p + 5 + n);
                    properties.push(type === 'S' ? String.fromCharCode(...data) : data);
                }
                p += type === 'L' ? 9 : type === 'I' ? 5 : 5 + n;
            }
            expect(p).toBe(first + view.getUint32(at + 2 * step, true));
            expect(end).toBeLessThanOrEqual(bytes.length);
            const node: Spec = { name: String.fromCharCode(...bytes.slice(name, first)) };
            if (properties.length > 0) node.properties = properties;
            if (end > p) node.children = list(p, end);
            nodes.push(node);
            at = end;
        }
        return nodes;
    };
    return list(27, bytes.length);
}

const count = (name: string, n: number): Spec => ({
    name: 'ObjectType',
    properties: [name],
    children: [{ name: 'Count', properties: [n] }],
});
const link = (child: bigint, parent: bigint): Spec => ({
    name: 'C',
    properties: ['OO', child, parent],
});
const vertices: Spec = { name: 'Vertices', properties: [new Uint8Array([1, 2, 3])] };
const settings: Spec = {
    name: 'GlobalSettings',
    children: [{ name: 'Version', properties: [1000] }],
};
const geometry: Spec = {
    name: 'Geometry',
    properties: [11n, 'Hull', 'Mesh'],
    children: [vertices, { name: 'Layer', properties: [0], children: [vertices] }],
};
const model: Spec = { name: 'Model', properties: [12n, 'Hull', 'Mesh'] };

/** A hull among curves and an embedded picture. */
const ship: Spec[] = [
    settings,
    {
        name: 'Definitions',
        children: [
            count('GlobalSettings', 1),
            count('Geometry', 1),
            count('Model', 1),
            count('Video', 1),
            count('AnimationCurve', 40),
        ],
    },
    {
        name: 'Objects',
        children: [
            { name: 'Video', properties: [13n, 'A.png', 'Clip'] },
            geometry,
            model,
            ...Array.from({ length: 40 }, (_, i) => ({
                name: 'AnimationCurve',
                properties: [BigInt(100 + i), '', ''],
                children: [{ name: 'KeyTime', properties: [new Uint8Array(20)] }],
            })),
        ],
    },
    {
        name: 'Connections',
        children: [
            link(100n, 12n),
            link(12n, 0n),
            link(13n, 12n),
            link(11n, 12n),
            ...Array.from({ length: 40 }, (_, i) => link(BigInt(100 + i), 12n)),
        ],
    },
    { name: 'Takes', children: [{ name: 'Current', properties: ['x'] }] },
];
const lean: Spec[] = [
    settings,
    { name: 'Connections', children: [link(12n, 0n), link(11n, 12n)] },
    { name: 'Objects', children: [geometry, model] },
];

describe.each([7400, 7500])('leanFbx, version %i', (version) => {
    const whole = write(version, ship);

    it('keeps the hull and its place, with every size right', () => {
        expect(read(whole, version)).toEqual(ship);
        const cut = leanFbx(whole);
        expect(cut && read(new Uint8Array(cut), version)).toEqual(lean);
    });

    it('gives the same from the start of the file and of its connections', () => {
        const at = connectionsAt(whole.slice(0, 1200)) as number;
        // The curves the head breaks off in are not needed.
        const cut = leanFbx(whole.slice(0, 1200), whole.slice(at, at + 400));
        expect(cut && read(new Uint8Array(cut), version)).toEqual(lean);
    });

    it('refuses parts that lack a mesh or its connection', () => {
        const at = connectionsAt(whole) as number;
        const cutAt = (name: string) => {
            const text = String.fromCharCode(...whole);
            return text.indexOf(name, text.indexOf('Objects'));
        };
        expect(leanFbx(whole.slice(0, cutAt('Vertices')), whole.slice(at))).toBeNull();
        expect(leanFbx(whole, whole.slice(at, at + 60))).toBeNull();
    });
});

it('leaves a text file alone', () => {
    const text = Uint8Array.from('; FBX 7.4.0 project file, and so on'.split(''), (c) =>
        c.charCodeAt(0)
    );
    expect(connectionsAt(text)).toBeNull();
    expect(leanFbx(text)).toBeNull();
});

describe('fetchLeanFbx', () => {
    afterEach(() => vi.unstubAllGlobals());
    const whole = write(7400, ship);
    const range = (init?: RequestInit) =>
        /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('Range') ?? '');

    it('asks only for the stretches it needs', async () => {
        const asked: (string | undefined)[] = [];
        vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
            const r = range(init);
            asked.push(r?.[0]);
            return new Response(whole.slice(Number(r?.[1]), Number(r?.[2]) + 1), { status: 206 });
        });
        const cut = await fetchLeanFbx('x');
        expect(read(new Uint8Array(cut), 7400)).toEqual(lean);
        expect(asked).toHaveLength(2);
        expect(asked).not.toContain(undefined);
    });

    it('reports progress for every piece of a stretch as it arrives', async () => {
        const onProgress = vi.fn();
        vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
            const r = range(init);
            const bytes = whole.slice(Number(r?.[1]), Number(r?.[2]) + 1);
            const half = bytes.length >> 1;
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(bytes.slice(0, half));
                    controller.enqueue(bytes.slice(half));
                    controller.close();
                },
            });
            return new Response(body, { status: 206 });
        });
        await fetchLeanFbx('x', { onProgress });
        expect(onProgress).toHaveBeenCalledTimes(4);
    });

    it.each([
        ['ignores ranges', () => new Response(whole)],
        [
            'rejects them',
            () => {
                throw new TypeError('Failed to fetch');
            },
        ],
    ])('reads the whole file when the server %s', async (_, ranged) => {
        vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) =>
            range(init) ? ranged() : new Response(whole)
        );
        const cut = await fetchLeanFbx('x');
        expect(read(new Uint8Array(cut), 7400)).toEqual(lean);
    });

    it('stops when its signal aborts', async () => {
        const abort = new AbortController();
        vi.stubGlobal('fetch', async () => {
            abort.abort();
            throw new DOMException('gone', 'AbortError');
        });
        await expect(fetchLeanFbx('x', { signal: abort.signal })).rejects.toThrow('gone');
    });
});
