use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    rc::Rc,
    sync::{Arc, Mutex},
};

use anyhow::{anyhow, Context, Result};
use bytes::Bytes;
use iroh::{
    defaults::prod,
    endpoint::{presets, Connection},
    protocol::Router,
    Endpoint, EndpointAddr, RelayMap, RelayMode, RelayUrl, SecretKey, TransportAddr,
};
use iroh_blobs::{
    api::remote::GetProgressItem,
    format::collection::Collection,
    get::request::get_hash_seq_and_sizes,
    protocol::{ChunkRanges, GetRequest},
    provider::events::{
        AbortReason, ConnectMode, EventMask, EventSender, ProviderMessage, RequestMode,
        RequestUpdate,
    },
    store::mem::MemStore,
    ticket::BlobTicket,
    BlobFormat, BlobsProtocol, Hash, HashAndFormat,
};
use js_sys::{Array, Function, Object, Reflect, Uint8Array};
use n0_future::StreamExt;
use tokio::sync::mpsc;
use wasm_bindgen::{prelude::wasm_bindgen, JsError, JsValue};
use wasm_bindgen_futures::spawn_local;

const MAX_HASH_SEQ_SIZE: u64 = 1024 * 1024 * 32;
const PROGRESS_STEP: u64 = 128 * 1024;

#[wasm_bindgen(start)]
fn start() {
    console_error_panic_hook::set_once();
    tracing_subscriber::fmt()
        .with_max_level(tracing::level_filters::LevelFilter::WARN)
        .with_writer(
            tracing_subscriber_wasm::MakeConsoleWriter::default()
                .map_trace_level_to(tracing::Level::DEBUG),
        )
        .without_time()
        .with_ansi(false)
        .init();
}

type Allowed = Arc<Mutex<HashSet<Hash>>>;

#[wasm_bindgen]
pub struct SendNode {
    router: Router,
    store: MemStore,
    allowed: Allowed,
    connections: Rc<RefCell<HashMap<Hash, Connection>>>,
}

#[wasm_bindgen]
impl SendNode {
    pub async fn spawn(
        secret_key: Option<Vec<u8>>,
        on_event: Option<Function>,
    ) -> Result<SendNode, JsError> {
        Self::spawn_inner(secret_key, on_event).await.map_err(js_err)
    }

    async fn spawn_inner(
        secret_key: Option<Vec<u8>>,
        on_event: Option<Function>,
    ) -> Result<SendNode> {
        let mut builder =
            Endpoint::builder(presets::N0).relay_mode(RelayMode::Custom(relay_map()));
        if let Some(key) = secret_key {
            let key: [u8; 32] = key
                .try_into()
                .map_err(|_| anyhow!("secret key must be 32 bytes"))?;
            builder = builder.secret_key(SecretKey::from_bytes(&key));
        }
        let endpoint = builder.bind().await?;
        let store = MemStore::new();
        let allowed: Allowed = Default::default();

        let (tx, rx) = mpsc::channel(64);
        let events = EventSender::new(
            tx,
            EventMask {
                connected: ConnectMode::Notify,
                get: RequestMode::InterceptLog,
                get_many: RequestMode::Disabled,
                ..EventMask::DEFAULT
            },
        );
        spawn_local(provider_events(rx, allowed.clone(), on_event));

        let blobs = BlobsProtocol::new(&store, Some(events));
        let router = Router::builder(endpoint)
            .accept(iroh_blobs::ALPN, blobs)
            .spawn();
        Ok(SendNode {
            router,
            store,
            allowed,
            connections: Default::default(),
        })
    }

    pub fn secret_key(&self) -> Vec<u8> {
        self.router.endpoint().secret_key().to_bytes().to_vec()
    }

    pub fn endpoint_id(&self) -> String {
        self.router.endpoint().id().to_string()
    }

    pub async fn online(&self) {
        self.router.endpoint().online().await;
    }

    pub async fn import_blob(&self, data: Uint8Array) -> Result<String, JsError> {
        let data = Bytes::from(data.to_vec());
        let tag = self.store.add_bytes(data).with_tag().await.map_err(js_err)?;
        Ok(tag.hash.to_hex().to_string())
    }

    pub async fn create_share(
        &self,
        names: Vec<String>,
        hashes: Vec<String>,
    ) -> Result<String, JsError> {
        self.create_share_inner(names, hashes).await.map_err(js_err)
    }

    async fn create_share_inner(&self, names: Vec<String>, hashes: Vec<String>) -> Result<String> {
        anyhow::ensure!(names.len() == hashes.len(), "names and hashes do not match");
        anyhow::ensure!(!names.is_empty(), "a share needs at least one file");
        let mut collection = Collection::default();
        for (name, hash) in names.into_iter().zip(hashes) {
            let hash: Hash = hash.parse().context("invalid hash")?;
            anyhow::ensure!(self.store.has(hash).await?, "file {name} is not in the store");
            collection.push(name, hash);
        }
        let temp_tag = collection.store(&self.store).await?;
        let root = temp_tag.hash();
        self.store
            .tags()
            .create(HashAndFormat::hash_seq(root))
            .await?;
        self.allowed.lock().unwrap().insert(root);

        let endpoint = self.router.endpoint();
        endpoint.online().await;
        let ticket = BlobTicket::new(endpoint.addr(), root, BlobFormat::HashSeq);
        Ok(ticket.to_string())
    }

    pub fn stop_share(&self, root: String) -> Result<(), JsError> {
        let root: Hash = root.parse().map_err(js_err)?;
        self.allowed.lock().unwrap().remove(&root);
        Ok(())
    }

    pub fn ticket_hash(ticket: String) -> Result<String, JsError> {
        let ticket: BlobTicket = ticket.trim().parse().map_err(js_err)?;
        Ok(ticket.hash().to_hex().to_string())
    }

    pub async fn peek(&self, ticket: String) -> Result<JsValue, JsError> {
        self.peek_inner(ticket).await.map_err(js_err)
    }

    async fn peek_inner(&self, ticket: String) -> Result<JsValue> {
        let ticket: BlobTicket = ticket.trim().parse().context("invalid ticket")?;
        anyhow::ensure!(
            ticket.format() == BlobFormat::HashSeq,
            "this ticket is not a sendme ticket"
        );
        let root = ticket.hash();
        let connection = self.connect(&ticket).await?;
        let (_hash_seq, sizes) =
            get_hash_seq_and_sizes(&connection, &root, MAX_HASH_SEQ_SIZE, None)
                .await
                .map_err(|e| anyhow!("the sender did not give the file list: {e}"))?;

        let request = GetRequest::builder()
            .root(ChunkRanges::all())
            .child(0, ChunkRanges::all())
            .build(root);
        self.store
            .remote()
            .execute_get(connection, request)
            .complete()
            .await
            .map_err(|e| anyhow!("download of the file list failed: {e}"))?;
        let collection = Collection::load(root, self.store.as_ref()).await?;

        anyhow::ensure!(
            sizes.len() == collection.len() + 1,
            "the sender gave an incomplete file list"
        );
        let files = Array::new();
        let mut total = 0u64;
        for (i, (name, hash)) in collection.iter().enumerate() {
            let size = sizes[i + 1];
            total += size;
            let file = Object::new();
            set(&file, "name", &JsValue::from_str(name));
            set(&file, "size", &JsValue::from_f64(size as f64));
            set(&file, "hash", &JsValue::from_str(&hash.to_hex()));
            files.push(&file);
        }
        let out = Object::new();
        set(&out, "files", &files);
        set(&out, "totalSize", &JsValue::from_f64(total as f64));
        Ok(out.into())
    }

    pub async fn download(&self, ticket: String, on_progress: Function) -> Result<(), JsError> {
        self.download_inner(ticket, on_progress).await.map_err(js_err)
    }

    async fn download_inner(&self, ticket: String, on_progress: Function) -> Result<()> {
        let ticket: BlobTicket = ticket.trim().parse().context("invalid ticket")?;
        let local = self.store.remote().local(ticket.hash_and_format()).await?;
        if local.is_complete() {
            return Ok(());
        }
        let connection = self.connect(&ticket).await?;
        let mut stream = self
            .store
            .remote()
            .execute_get(connection, local.missing())
            .stream();
        let mut last = 0u64;
        while let Some(item) = stream.next().await {
            match item {
                GetProgressItem::Progress(offset) => {
                    if offset >= last + PROGRESS_STEP {
                        last = offset;
                        call(&on_progress, &JsValue::from_f64(offset as f64));
                    }
                }
                GetProgressItem::Done(_) => return Ok(()),
                GetProgressItem::Error(cause) => {
                    self.connections.borrow_mut().remove(&ticket.hash());
                    anyhow::bail!("download failed: {cause}");
                }
            }
        }
        anyhow::bail!("download stopped before the end")
    }

    pub async fn read_file(&self, hash: String, on_chunk: Function) -> Result<(), JsError> {
        let hash: Hash = hash.parse().map_err(js_err)?;
        let bytes = self.store.get_bytes(hash).await.map_err(js_err)?;
        for chunk in bytes.chunks(4 * 1024 * 1024) {
            call(&on_chunk, &Uint8Array::from(chunk));
        }
        Ok(())
    }

    pub async fn shutdown(&self) {
        self.connections.borrow_mut().clear();
        self.router.shutdown().await.ok();
    }
}

impl SendNode {
    async fn connect(&self, ticket: &BlobTicket) -> Result<Connection> {
        let root = ticket.hash();
        let cached = self.connections.borrow().get(&root).cloned();
        if let Some(connection) = cached {
            if connection.close_reason().is_none() {
                return Ok(connection);
            }
        }
        anyhow::ensure!(
            ticket.addr().id != self.router.endpoint().id(),
            "this link points to this browser tab"
        );
        let connection = self
            .router
            .endpoint()
            .connect(without_root_dots(ticket.addr()), iroh_blobs::ALPN)
            .await
            .map_err(|e| anyhow!("no connection to the sender: {e}"))?;
        self.connections
            .borrow_mut()
            .insert(root, connection.clone());
        Ok(connection)
    }
}

async fn provider_events(
    mut rx: mpsc::Receiver<ProviderMessage>,
    allowed: Allowed,
    on_event: Option<Function>,
) {
    let mut peers: HashMap<u64, String> = HashMap::new();
    while let Some(msg) = rx.recv().await {
        match msg {
            ProviderMessage::ClientConnectedNotify(msg) => {
                let peer = msg
                    .endpoint_id
                    .map(|id| id.fmt_short().to_string())
                    .unwrap_or_else(|| "?".to_string());
                peers.insert(msg.connection_id, peer);
            }
            ProviderMessage::ConnectionClosed(msg) => {
                peers.remove(&msg.connection_id);
            }
            ProviderMessage::GetRequestReceived(msg) => {
                let root = msg.inner.request.hash;
                let permitted = allowed.lock().unwrap().contains(&root);
                let reply = if permitted {
                    Ok(())
                } else {
                    Err(AbortReason::Permission)
                };
                msg.tx.send(reply).await.ok();
                if !permitted {
                    continue;
                }
                let Some(on_event) = on_event.clone() else {
                    continue;
                };
                let peer = peers
                    .get(&msg.inner.connection_id)
                    .cloned()
                    .unwrap_or_else(|| "?".to_string());
                spawn_local(request_progress(
                    msg.rx,
                    on_event,
                    root,
                    peer,
                    msg.inner.connection_id,
                    msg.inner.request_id,
                ));
            }
            _ => {}
        }
    }
}

async fn request_progress(
    mut rx: irpc::channel::mpsc::Receiver<RequestUpdate>,
    on_event: Function,
    root: Hash,
    peer: String,
    connection_id: u64,
    request_id: u64,
) {
    let emit = |kind: &str, sent: u64| {
        let event = Object::new();
        set(&event, "kind", &JsValue::from_str(kind));
        set(&event, "root", &JsValue::from_str(&root.to_hex()));
        set(&event, "peer", &JsValue::from_str(&peer));
        set(&event, "connection", &JsValue::from_f64(connection_id as f64));
        set(&event, "request", &JsValue::from_f64(request_id as f64));
        set(&event, "sent", &JsValue::from_f64(sent as f64));
        call(&on_event, &event);
    };
    let mut sent = 0u64;
    let mut reported = 0u64;
    let mut prev_end: Option<u64> = None;
    while let Ok(Some(update)) = rx.recv().await {
        match update {
            RequestUpdate::Started(_) => prev_end = None,
            RequestUpdate::Progress(progress) => {
                let delta = match prev_end {
                    Some(prev) => progress.end_offset.saturating_sub(prev),
                    None => progress.end_offset.min(16 * 1024),
                };
                prev_end = Some(progress.end_offset);
                sent += delta;
                if sent >= reported + PROGRESS_STEP {
                    reported = sent;
                    emit("progress", sent);
                }
            }
            RequestUpdate::Completed(done) => {
                emit("done", done.stats.payload_bytes_sent);
                return;
            }
            RequestUpdate::Aborted(done) => {
                emit("aborted", done.stats.payload_bytes_sent);
                return;
            }
        }
    }
}

fn without_root_dot(url: &RelayUrl) -> RelayUrl {
    let Some(host) = url.host_str() else {
        return url.clone();
    };
    let Some(short) = host.strip_suffix('.') else {
        return url.clone();
    };
    url.as_str()
        .replacen(host, short, 1)
        .parse()
        .unwrap_or_else(|_| url.clone())
}

fn without_root_dots(addr: &EndpointAddr) -> EndpointAddr {
    EndpointAddr::from_parts(
        addr.id,
        addr.addrs.iter().map(|transport| match transport {
            TransportAddr::Relay(url) => TransportAddr::Relay(without_root_dot(url)),
            other => other.clone(),
        }),
    )
}

fn relay_map() -> RelayMap {
    prod::default_relay_map()
        .urls::<Vec<RelayUrl>>()
        .iter()
        .map(without_root_dot)
        .collect()
}

fn set(target: &Object, key: &str, value: &JsValue) {
    Reflect::set(target, &JsValue::from_str(key), value).ok();
}

fn call(function: &Function, arg: &JsValue) {
    if let Err(err) = function.call1(&JsValue::NULL, arg) {
        tracing::warn!(?err, "JS callback failed");
    }
}

fn js_err(err: impl Into<anyhow::Error>) -> JsError {
    let err: anyhow::Error = err.into();
    JsError::new(&format!("{err:#}"))
}
