export type ReadableStreamType = "bytes";

export class IntoUnderlyingByteSource {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    cancel(): void;
    pull(controller: ReadableByteStreamController): Promise<any>;
    start(controller: ReadableByteStreamController): void;
    readonly autoAllocateChunkSize: number;
    readonly type: ReadableStreamType;
}

export class IntoUnderlyingSink {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    abort(reason: any): Promise<any>;
    close(): Promise<any>;
    write(chunk: any): Promise<any>;
}

export class IntoUnderlyingSource {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    cancel(): void;
    pull(controller: ReadableStreamDefaultController): Promise<any>;
}

export class SendNode {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    create_share(names: string[], hashes: string[]): Promise<string>;
    download(ticket: string, on_progress: Function): Promise<void>;
    endpoint_id(): string;
    import_blob(data: Uint8Array): Promise<string>;
    online(): Promise<void>;
    peek(ticket: string): Promise<any>;
    read_file(hash: string, on_chunk: Function): Promise<void>;
    secret_key(): Uint8Array;
    shutdown(): Promise<void>;
    static spawn(secret_key?: Uint8Array | null, on_event?: Function | null): Promise<SendNode>;
    stop_share(root: string): void;
    static ticket_hash(ticket: string): string;
}

export function start(): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_intounderlyingbytesource_free: (a: number, b: number) => void;
    readonly __wbg_intounderlyingsink_free: (a: number, b: number) => void;
    readonly __wbg_intounderlyingsource_free: (a: number, b: number) => void;
    readonly __wbg_sendnode_free: (a: number, b: number) => void;
    readonly intounderlyingbytesource_autoAllocateChunkSize: (a: number) => number;
    readonly intounderlyingbytesource_cancel: (a: number) => void;
    readonly intounderlyingbytesource_pull: (a: number, b: number) => number;
    readonly intounderlyingbytesource_start: (a: number, b: number) => void;
    readonly intounderlyingbytesource_type: (a: number) => number;
    readonly intounderlyingsink_abort: (a: number, b: number) => number;
    readonly intounderlyingsink_close: (a: number) => number;
    readonly intounderlyingsink_write: (a: number, b: number) => number;
    readonly intounderlyingsource_cancel: (a: number) => void;
    readonly intounderlyingsource_pull: (a: number, b: number) => number;
    readonly sendnode_create_share: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly sendnode_download: (a: number, b: number, c: number, d: number) => number;
    readonly sendnode_endpoint_id: (a: number, b: number) => void;
    readonly sendnode_import_blob: (a: number, b: number) => number;
    readonly sendnode_online: (a: number) => number;
    readonly sendnode_peek: (a: number, b: number, c: number) => number;
    readonly sendnode_read_file: (a: number, b: number, c: number, d: number) => number;
    readonly sendnode_secret_key: (a: number, b: number) => void;
    readonly sendnode_shutdown: (a: number) => number;
    readonly sendnode_spawn: (a: number, b: number, c: number) => number;
    readonly sendnode_stop_share: (a: number, b: number, c: number, d: number) => void;
    readonly sendnode_ticket_hash: (a: number, b: number, c: number) => void;
    readonly start: () => void;
    readonly ring_core_0_17_14__bn_mul_mont: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly __wasm_bindgen_func_elem_12597: (a: number, b: number, c: number, d: number) => void;
    readonly __wasm_bindgen_func_elem_12599: (a: number, b: number, c: number, d: number) => void;
    readonly __wasm_bindgen_func_elem_4354: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_6250: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_7452: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_12493: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_6107: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_6869: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_6903: (a: number, b: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number) => void;
    readonly __wbindgen_export4: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export5: (a: number, b: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
