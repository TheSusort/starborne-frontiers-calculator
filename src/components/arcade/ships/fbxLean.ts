/**
 * Cuts a binary FBX file down to its meshes. A few of the official ships ship tens of megabytes of
 * animation curves or embedded pictures round a few hundred kilobytes of geometry; none of it
 * shows, and three's loader would parse it all. No three.js in here.
 */

/** Object types that add nothing to a still model whose textures come as files of their own. */
const DROPPED = new Set([
    'AnimationStack',
    'AnimationLayer',
    'AnimationCurveNode',
    'AnimationCurve',
    'Texture',
    'Video',
]);
const MAGIC = 'Kaydara FBX Binary  \0';
const FIRST_NODE = 27;
/** From this version on a node's three sizes are 64 bits wide. */
const WIDE = 7500;

interface Node {
    /** Where the node starts and ends in the bytes at hand. */
    at: number;
    end: number;
    name: string;
    /** Its first property, and its first child. */
    properties: number;
    children: number;
}

/** A stretch of an FBX file; `base` is where in the file it starts. */
class Stretch {
    readonly view: DataView;

    constructor(
        readonly bytes: Uint8Array,
        readonly base: number,
        readonly wide: boolean
    ) {
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    private size(at: number): number {
        const low = this.view.getUint32(at, true);
        return this.wide ? this.view.getUint32(at + 4, true) * 2 ** 32 + low : low;
    }

    text(at: number, length: number): string {
        return String.fromCharCode(...this.bytes.subarray(at, at + length));
    }

    /** The node at `at`; null for the empty record that ends a list, and past the bytes at hand. */
    node(at: number): Node | null {
        const step = this.wide ? 8 : 4;
        const name = at + 3 * step + 1;
        if (name > this.bytes.length) return null;
        const end = this.size(at) - this.base;
        const length = this.bytes[name - 1];
        if (end <= at || name + length > this.bytes.length) return null;
        const properties = name + length;
        return {
            at,
            end,
            name: this.text(name, length),
            properties,
            children: properties + this.size(at + 2 * step),
        };
    }

    *list(from: number, end = Infinity): Generator<Node> {
        for (let at = from; at < end;) {
            const node = this.node(at);
            if (!node) return;
            yield node;
            at = node.end;
        }
    }

    /** A 64-bit id property at `at`, as text, and where the next property starts. */
    id(at: number): string | null {
        if (this.bytes[at] !== 0x4c || at + 9 > this.bytes.length) return null;
        return this.view.getBigInt64(at + 1, true).toString();
    }

    /** A string property at `at`. */
    string(at: number): { value: string; next: number } | null {
        if (this.bytes[at] !== 0x53 || at + 5 > this.bytes.length) return null;
        const length = this.view.getUint32(at + 1, true);
        return { value: this.text(at + 5, length), next: at + 5 + length };
    }
}

/** Opens the start of an FBX file; null when it is not a binary one. */
function open(head: Uint8Array): Stretch | null {
    if (head.length < FIRST_NODE) return null;
    const probe = new Stretch(head, 0, false);
    if (probe.text(0, MAGIC.length) !== MAGIC) return null;
    return new Stretch(head, 0, probe.view.getUint32(23, true) >= WIDE);
}

const top = (file: Stretch, name: string): Node | null => {
    for (const node of file.list(FIRST_NODE)) if (node.name === name) return node;
    return null;
};

/** Where the file's `Connections` start, or null while `head` does not reach far enough to say. */
export function connectionsAt(head: Uint8Array): number | null {
    const file = open(head);
    return (file && top(file, 'Objects')?.end) ?? null;
}

/** How many objects of the types worth keeping the file says it holds. */
function promised(file: Stretch): number | null {
    const definitions = top(file, 'Definitions');
    if (!definitions || definitions.end > file.bytes.length) return null;
    let n = 0;
    for (const type of file.list(definitions.children, definitions.end)) {
        if (type.name !== 'ObjectType') continue;
        const name = file.string(type.properties)?.value ?? '';
        if (name === 'GlobalSettings' || DROPPED.has(name)) continue;
        for (const count of file.list(type.children, type.end)) {
            if (count.name === 'Count') n += file.view.getInt32(count.properties + 1, true);
        }
    }
    return n;
}

/** Grows by whole nodes, whose stored positions it moves along with them. */
class Writer {
    private readonly parts: Uint8Array[] = [];
    length = 0;

    constructor(private readonly wide: boolean) {}

    add(bytes: Uint8Array): void {
        this.parts.push(bytes);
        this.length += bytes.length;
    }

    /** A copy of a node, children included. */
    copy({ bytes, base, wide }: Stretch, { at, end }: Node): void {
        const copy = bytes.slice(at, end);
        const moved = new Stretch(copy, 0, wide);
        const shift = (from: number) => {
            const was = moved.view.getUint32(from, true) - base - at;
            const { children } = new Stretch(copy, base + at, wide).node(from) as Node;
            this.setSize(moved.view, from, was + this.length);
            for (let child = children; child < was;) {
                const node = new Stretch(copy, base + at, wide).node(child);
                if (!node) break;
                shift(child);
                child = node.end;
            }
        };
        shift(0);
        this.add(copy);
    }

    private setSize(view: DataView, at: number, value: number): void {
        view.setUint32(at, value, true);
        if (this.wide) view.setUint32(at + 4, 0, true);
    }

    /** A node without properties round what `fill` adds. */
    wrap(name: string, fill: () => void): void {
        const step = this.wide ? 8 : 4;
        const head = new Uint8Array(3 * step + 1 + name.length);
        head[3 * step] = name.length;
        for (let i = 0; i < name.length; i++) head[3 * step + 1 + i] = name.charCodeAt(i);
        this.add(head);
        fill();
        this.add(new Uint8Array(3 * step + 1));
        this.setSize(new DataView(head.buffer), 0, this.length);
    }

    join(): ArrayBuffer {
        const out = new Uint8Array(this.length);
        let at = 0;
        for (const part of this.parts) {
            out.set(part, at);
            at += part.length;
        }
        return out.buffer;
    }
}

/**
 * The same model without what does not show. `head` is the file, or as much of its start as holds
 * every mesh; then `tail` is a stretch of it from `connectionsAt(head)` on. Null when they do not
 * hold the whole model, or the file is not one it can read.
 */
export function leanFbx(head: Uint8Array, tail?: Uint8Array): ArrayBuffer | null {
    const file = open(head);
    const objects = file && top(file, 'Objects');
    if (!file || !objects) return null;
    const links = tail ? new Stretch(tail, objects.end, file.wide) : file;
    const connections = tail ? links.node(0) : top(file, 'Connections');
    if (connections?.name !== 'Connections') return null;

    const kept: Node[] = [];
    const loose = new Set<string>();
    for (const object of file.list(objects.children, objects.end)) {
        if (DROPPED.has(object.name)) continue;
        const id = file.id(object.properties);
        if (id === null || object.end > head.length) return null;
        kept.push(object);
        loose.add(id);
    }
    if (kept.length === 0 || kept.length !== promised(file)) return null;

    const ids = new Set([...loose, '0']);
    const used: Node[] = [];
    for (const link of links.list(connections.children, connections.end)) {
        if (link.end > links.bytes.length) break;
        const type = links.string(link.properties);
        const child = type && links.id(type.next);
        const parent = type && links.id(type.next + 9);
        if (!child || !parent || !ids.has(child) || !ids.has(parent)) continue;
        used.push(link);
        loose.delete(child);
        // A whole list is only worth reading while an object still waits for its place.
        if (loose.size === 0 && tail) break;
    }
    if (loose.size > 0) return null;

    const out = new Writer(file.wide);
    out.add(head.slice(0, FIRST_NODE));
    const settings = top(file, 'GlobalSettings');
    if (settings) out.copy(file, settings);
    out.wrap('Connections', () => used.forEach((link) => out.copy(links, link)));
    out.wrap('Objects', () => kept.forEach((object) => out.copy(file, object)));
    return out.join();
}

/** How much of the file's start, and of its connections, is asked for first. */
const HEAD_BYTES = 1 << 20;
const TAIL_BYTES = 1 << 16;

/**
 * Downloads a large FBX file and cuts it down, asking the server only for the stretches that hold
 * the model. A server or browser without range requests gets the whole file instead.
 */
export async function fetchLeanFbx(
    url: string,
    { signal, onProgress }: { signal?: AbortSignal; onProgress?: () => void } = {}
): Promise<ArrayBuffer> {
    const part = async (from: number, to: number): Promise<Uint8Array | null> => {
        const response = await fetch(url, {
            signal,
            headers: { Range: `bytes=${from}-${to - 1}` },
        });
        if (response.status !== 206) {
            void response.body?.cancel();
            return null;
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        onProgress?.();
        return bytes;
    };
    try {
        const head = await part(0, HEAD_BYTES);
        const at = head && connectionsAt(head);
        const tail = at ? await part(at, at + TAIL_BYTES) : null;
        const lean = head && tail && leanFbx(head, tail);
        if (lean) return lean;
    } catch (error) {
        if (signal?.aborted) throw error;
    }
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`fetch for "${url}" responded with ${response.status}`);
    const whole = await readAll(response, onProgress);
    return leanFbx(whole) ?? (whole.buffer as ArrayBuffer);
}

async function readAll(response: Response, onProgress?: () => void): Promise<Uint8Array> {
    const reader = response.body?.getReader();
    if (!reader) return new Uint8Array(await response.arrayBuffer());
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        length += value.length;
        onProgress?.();
    }
    const whole = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) {
        whole.set(chunk, at);
        at += chunk.length;
    }
    return whole;
}
