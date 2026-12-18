//! Delegated Outlook access. Every Microsoft URL is under /me, never a caller's
//! mailbox/owner. Tokens and drafts are encrypted in a separate staging store.
use crate::{
    AppState,
    auth::{self, EntraConfig, Session},
    error,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use openidconnect::CsrfToken;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{env, time::Duration};

const TOKEN: &str = "outreach_graph_token_v1";
const DRAFT: &str = "outreach_graph_draft_v1";
const CURSOR: &str = "outreach_graph_cursor_v1";
const SELECT: &str = "id,conversationId,subject,bodyPreview,from,replyTo,toRecipients,receivedDateTime,sentDateTime,webLink,hasAttachments";
const STORE_PATH: &str = "__outreach_graph_store";

#[derive(Clone)]
pub struct GraphConfig {
    pub send_enabled: bool,
    store_origin: reqwest::Url,
    store_key: String,
    graph_origin: reqwest::Url,
    pilot: Option<String>,
    #[cfg(test)]
    synthetic_member: bool,
}
impl GraphConfig {
    pub fn from_env(entra: Option<&EntraConfig>) -> Result<Option<Self>, String> {
        if !flag("OUTLOOK_GRAPH_ENABLED")? {
            return Ok(None);
        }
        let entra = entra.ok_or("Microsoft sign-in is required for Outlook Graph")?;
        let key = env::var("OUTLOOK_GRAPH_STORE_KEY").unwrap_or_default();
        if key.len() != 64
            || !key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err(
                "OUTLOOK_GRAPH_STORE_KEY requires a dedicated random 64-character key".into(),
            );
        }
        let pilot = env::var("OUTLOOK_GRAPH_PILOT_IDENTITY").unwrap_or_default();
        if !pilot.is_empty()
            && pilot
                .strip_prefix(&format!("ms:{}:", entra.tenant_id))
                .is_none_or(|oid| !auth::guid(oid))
        {
            return Err("Invalid Outlook pilot identity".into());
        }
        Ok(Some(Self {
            send_enabled: flag("OUTLOOK_GRAPH_SEND_ENABLED")?,
            store_origin: entra.origin.clone(),
            store_key: key,
            graph_origin: reqwest::Url::parse("https://graph.microsoft.com/")
                .expect("constant origin"),
            pilot: (!pilot.is_empty()).then_some(pilot),
            #[cfg(test)]
            synthetic_member: false,
        }))
    }
    async fn store(&self, client: &reqwest::Client, payload: Value) -> Result<Value, Response> {
        let mut key = HeaderValue::from_str(&self.store_key).map_err(|_| unavailable())?;
        key.set_sensitive(true);
        let response = client
            .post(self.store_origin.join(STORE_PATH).expect("constant path"))
            .header("x-outreach-store-key", key)
            .json(&payload)
            .timeout(Duration::from_secs(8))
            .send()
            .await
            .map_err(|_| unavailable())?;
        if !response.status().is_success() {
            return Err(unavailable());
        }
        bounded(response, 8 * 1024 * 1024).await
    }
    async fn put(
        &self,
        client: &reqwest::Client,
        key: &str,
        value: String,
        expires: i64,
    ) -> Result<(), Response> {
        self.store(
            client,
            json!({"op":"put","key":key,"value":value,"expiresAt":expires*1000}),
        )
        .await?;
        Ok(())
    }
    async fn get(&self, client: &reqwest::Client, key: &str) -> Result<Option<String>, Response> {
        let data = self.store(client, json!({"op":"get","key":key})).await?;
        if data["value"].is_null() {
            return Ok(None);
        }
        data["value"]
            .as_str()
            .map(|v| Some(v.to_owned()))
            .ok_or_else(unavailable)
    }
    pub(crate) async fn remove_token(
        &self,
        client: &reqwest::Client,
        id: &str,
    ) -> Result<(), Response> {
        if !valid_id(id) {
            return Err(unavailable());
        }
        self.store(client, json!({"op":"delete","key":format!("token:{id}")}))
            .await?;
        Ok(())
    }
    fn target(&self, path: &str) -> reqwest::Url {
        self.graph_origin
            .join(&format!("v1.0/me/{path}"))
            .expect("fixed Graph path")
    }
    fn message_target(&self, id: &str, reply: bool) -> Result<reqwest::Url, Response> {
        if id.is_empty()
            || id.len() > 2048
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-+/=".contains(&b))
        {
            return Err(invalid());
        }
        let mut url = self.target("messages/");
        {
            let mut parts = url.path_segments_mut().map_err(|_| invalid())?;
            parts.pop_if_empty().push(id);
            if reply {
                parts.push("reply");
            }
        }
        Ok(url)
    }
    async fn read(
        &self,
        client: &reqwest::Client,
        token: &str,
        url: reqwest::Url,
    ) -> Result<Value, Response> {
        let response = client
            .get(url)
            .bearer_auth(token)
            .header(
                "Prefer",
                "IdType=\"ImmutableId\", outlook.body-content-type=\"text\"",
            )
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|_| error(StatusCode::BAD_GATEWAY, "outlook_unavailable"))?;
        if !response.status().is_success() {
            return Err(graph_error(response.status()));
        }
        bounded(response, 4 * 1024 * 1024).await
    }
}
fn flag(name: &str) -> Result<bool, String> {
    match env::var(name).as_deref().unwrap_or("false") {
        "true" => Ok(true),
        "false" | "" => Ok(false),
        _ => Err(format!("{name} must be true or false")),
    }
}
fn invalid() -> Response {
    error(StatusCode::BAD_REQUEST, "invalid_outlook_request")
}
fn unavailable() -> Response {
    error(StatusCode::SERVICE_UNAVAILABLE, "outlook_store_unavailable")
}
fn reconnect() -> Response {
    error(StatusCode::UNAUTHORIZED, "outlook_reconnect_required")
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 2048
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-+=".contains(&b))
}
fn actor(identity: &str) -> String {
    format!("{:x}", Sha256::digest(identity.as_bytes()))
}
fn has_scope(scopes: &[String], name: &str) -> bool {
    scopes.iter().any(|v| {
        v.rsplit('/')
            .next()
            .is_some_and(|v| v.eq_ignore_ascii_case(name))
    })
}
fn graph_error(status: StatusCode) -> Response {
    match status {
        StatusCode::UNAUTHORIZED => reconnect(),
        StatusCode::FORBIDDEN => error(status, "outlook_permission_required"),
        StatusCode::NOT_FOUND => error(status, "outlook_message_not_found"),
        StatusCode::TOO_MANY_REQUESTS => error(status, "outlook_busy"),
        _ => error(StatusCode::BAD_GATEWAY, "outlook_unavailable"),
    }
}
async fn bounded(mut response: reqwest::Response, max: usize) -> Result<Value, Response> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| unavailable())? {
        if bytes.len() + chunk.len() > max {
            return Err(unavailable());
        }
        bytes.extend_from_slice(&chunk)
    }
    serde_json::from_slice(&bytes).map_err(|_| unavailable())
}

#[derive(Serialize, Deserialize)]
struct TokenRecord {
    identity: String,
    access_token: String,
    expires_at: i64,
    scopes: Vec<String>,
}
async fn member(state: &AppState, cfg: &GraphConfig, identity: &str) -> Result<(), Response> {
    if cfg.pilot.as_ref().is_some_and(|p| p != identity) {
        return Err(error(StatusCode::FORBIDDEN, "outlook_pilot_only"));
    }
    #[cfg(test)]
    if cfg.synthetic_member {
        return Ok(());
    }
    let reader = state.config.usee_reader.as_ref().ok_or_else(|| {
        error(
            StatusCode::SERVICE_UNAVAILABLE,
            "company_reader_not_configured",
        )
    })?;
    reader.verify_pic(identity).await
}
pub(crate) async fn complete_login(
    state: &AppState,
    session: &mut Session,
    token: &str,
    lifetime: Option<u64>,
    scopes: &[&str],
) -> Result<(), &'static str> {
    let cfg = state.config.graph.as_ref().ok_or("outlook_unavailable")?;
    member(state, cfg, &session.identity)
        .await
        .map_err(|_| "outlook_pic_required")?;
    let scopes: Vec<String> = scopes.iter().map(|s| (*s).to_owned()).collect();
    if !has_scope(&scopes, "Mail.Read") || cfg.send_enabled && !has_scope(&scopes, "Mail.Send") {
        return Err("outlook_consent_required");
    }
    let expires_at =
        (auth::now() + lifetime.unwrap_or(0).min(3600) as i64 - 30).min(session.expires_at);
    if token.is_empty() || token.len() > 16384 || expires_at <= auth::now() {
        return Err("outlook_consent_required");
    }
    let id = CsrfToken::new_random().secret().clone();
    let record = TokenRecord {
        identity: session.identity.clone(),
        access_token: token.into(),
        expires_at,
        scopes,
    };
    let entra = state.config.entra.as_ref().ok_or("outlook_unavailable")?;
    cfg.put(
        &state.client,
        &format!("token:{id}"),
        entra.seal_data(TOKEN, &record),
        expires_at,
    )
    .await
    .map_err(|_| "outlook_unavailable")?;
    session.graph_session = Some(id);
    session.expires_at = expires_at;
    Ok(())
}
struct Access<'a> {
    cfg: &'a GraphConfig,
    entra: &'a EntraConfig,
    session: Session,
    token: TokenRecord,
}

pub(crate) async fn pilot_identity(
    state: &AppState,
    headers: &HeaderMap,
    write: bool,
) -> Result<String, Response> {
    if !state.config.read_only
        || state
            .config
            .graph
            .as_ref()
            .is_none_or(|cfg| cfg.send_enabled || cfg.pilot.is_none())
    {
        return Err(error(StatusCode::FORBIDDEN, "read_only_pilot_required"));
    }
    let verified = access(state, headers, write).await?;
    Ok(actor(&verified.session.identity))
}
async fn access<'a>(
    state: &'a AppState,
    headers: &HeaderMap,
    write: bool,
) -> Result<Access<'a>, Response> {
    let session = auth::verified_session(state, headers)?;
    let cfg = state
        .config
        .graph
        .as_ref()
        .ok_or_else(|| error(StatusCode::SERVICE_UNAVAILABLE, "outlook_not_configured"))?;
    let entra = state.config.entra.as_ref().expect("verified sign-in");
    if write && !auth::verify_csrf(entra, &session, headers) {
        return Err(error(StatusCode::FORBIDDEN, "invalid_origin"));
    }
    member(state, cfg, &session.identity).await?;
    let id = session
        .graph_session
        .as_ref()
        .filter(|v| valid_id(v))
        .ok_or_else(reconnect)?;
    let sealed = cfg
        .get(&state.client, &format!("token:{id}"))
        .await?
        .ok_or_else(reconnect)?;
    let token: TokenRecord = entra.open_data(TOKEN, &sealed).ok_or_else(reconnect)?;
    if token.identity != session.identity
        || token.expires_at <= auth::now()
        || !has_scope(&token.scopes, "Mail.Read")
    {
        return Err(reconnect());
    }
    Ok(Access {
        cfg,
        entra,
        session,
        token,
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ListQuery {
    folder: Option<String>,
    search: Option<String>,
    cursor: Option<String>,
}
#[derive(Serialize, Deserialize)]
struct Cursor {
    identity: String,
    folder: String,
    search: String,
    url: String,
    expires_at: i64,
}
pub(crate) async fn messages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListQuery>,
) -> Response {
    match list(&state, &headers, query).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => e,
    }
}
async fn list(state: &AppState, headers: &HeaderMap, query: ListQuery) -> Result<Value, Response> {
    let a = access(state, headers, false).await?;
    let folder = query.folder.unwrap_or_else(|| "inbox".into());
    let search = query.search.unwrap_or_default();
    if !["inbox", "sentitems"].contains(&folder.as_str())
        || search.len() > 160
        || search.chars().any(char::is_control)
    {
        return Err(invalid());
    }
    let url = if let Some(cursor) = query.cursor {
        if cursor.len() > 16000 {
            return Err(invalid());
        }
        let c: Cursor = a.entra.open_data(CURSOR, &cursor).ok_or_else(invalid)?;
        if c.identity != a.session.identity
            || c.folder != folder
            || c.search != search
            || c.expires_at <= auth::now()
        {
            return Err(invalid());
        }
        let url = reqwest::Url::parse(&c.url).map_err(|_| invalid())?;
        if url.origin() != a.cfg.graph_origin.origin()
            || !url.path().starts_with("/v1.0/me/")
            || !url.path().ends_with("/messages")
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(invalid());
        }
        url
    } else {
        let mut url = a.cfg.target(&format!("mailFolders/{folder}/messages"));
        url.query_pairs_mut()
            .append_pair("$select", SELECT)
            .append_pair("$top", "50");
        if search.trim().is_empty() {
            url.query_pairs_mut().append_pair(
                "$orderby",
                if folder == "sentitems" {
                    "sentDateTime desc"
                } else {
                    "receivedDateTime desc"
                },
            );
        } else {
            let escaped = search.replace(['"', '\\'], " ");
            url.query_pairs_mut()
                .append_pair("$search", &format!("\"{escaped}\""));
        }
        url
    };
    let data = a
        .cfg
        .read(&state.client, &a.token.access_token, url)
        .await?;
    let rows = data["value"]
        .as_array()
        .filter(|r| r.len() <= 50)
        .ok_or_else(unavailable)?;
    let next = data["@odata.nextLink"]
        .as_str()
        .filter(|s| s.len() <= 8192)
        .map(|url| {
            a.entra.seal_data(
                CURSOR,
                &Cursor {
                    identity: a.session.identity.clone(),
                    folder,
                    search,
                    url: url.into(),
                    expires_at: auth::now() + 600,
                },
            )
        });
    Ok(
        json!({"source":"outlook","messages":rows.iter().map(message_view).collect::<Vec<_>>(),"nextCursor":next}),
    )
}
fn message_view(m: &Value) -> Value {
    let text = m["body"]["contentType"]
        .as_str()
        .filter(|v| v.eq_ignore_ascii_case("text"))
        .and_then(|_| m["body"]["content"].as_str())
        .unwrap_or_else(|| m["bodyPreview"].as_str().unwrap_or(""));
    let safe_link = m["webLink"]
        .as_str()
        .and_then(crate::usee::safe_outlook_link);
    let recipients: Vec<String> = m["toRecipients"]
        .as_array()
        .into_iter()
        .flatten()
        .take(20)
        .filter_map(|r| r["emailAddress"]["address"].as_str())
        .map(|s| s.chars().take(320).collect())
        .collect();
    json!({"id":m["id"],"conversationId":m["conversationId"],"subject":m["subject"],"preview":m["bodyPreview"],"sender":m["from"]["emailAddress"]["address"],"recipients":recipients,"sentAt":m["sentDateTime"],"at":m["receivedDateTime"].as_str().or(m["sentDateTime"].as_str()),"body":text.chars().take(64000).collect::<String>(),"outlookLink":safe_link,"hasAttachments":m["hasAttachments"]==true})
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct MessageQuery {
    message_id: String,
}
pub(crate) async fn conversation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<MessageQuery>,
) -> Response {
    match thread(&state, &headers, &query.message_id).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => e,
    }
}
async fn source(state: &AppState, a: &Access<'_>, id: &str) -> Result<Value, Response> {
    let mut url = a.cfg.message_target(id, false)?;
    url.query_pairs_mut()
        .append_pair("$select", &format!("{SELECT},body"));
    a.cfg.read(&state.client, &a.token.access_token, url).await
}
async fn thread(state: &AppState, headers: &HeaderMap, id: &str) -> Result<Value, Response> {
    let a = access(state, headers, false).await?;
    let selected = source(state, &a, id).await?;
    let Some(conversation) = selected["conversationId"]
        .as_str()
        .filter(|s| s.len() <= 2048)
    else {
        return Ok(json!({"messages":[message_view(&selected)]}));
    };
    let mut url = a.cfg.target("messages");
    url.query_pairs_mut()
        .append_pair(
            "$filter",
            &format!("conversationId eq '{}'", conversation.replace('\'', "''")),
        )
        .append_pair("$select", &format!("{SELECT},body"))
        .append_pair("$top", "50");
    let data = a
        .cfg
        .read(&state.client, &a.token.access_token, url)
        .await?;
    let rows = data["value"]
        .as_array()
        .filter(|r| r.len() <= 50)
        .ok_or_else(unavailable)?;
    if rows
        .iter()
        .any(|m| m["conversationId"].as_str() != Some(conversation))
    {
        return Err(unavailable());
    }
    Ok(
        json!({"messages":rows.iter().map(message_view).collect::<Vec<_>>(),"hasMore":data["@odata.nextLink"].is_string()}),
    )
}

#[derive(Serialize, Deserialize)]
struct Draft {
    id: String,
    owner: String,
    revision: String,
    message_id: Option<String>,
    to: String,
    subject: String,
    body: String,
    status: String,
    created_at: i64,
    updated_at: i64,
}
impl Draft {
    fn view(&self) -> Value {
        json!({"id":self.id,"revision":self.revision,"messageId":self.message_id,"to":self.to,"subject":self.subject,"body":self.body,"status":self.status,"createdAt":self.created_at,"updatedAt":self.updated_at})
    }
    fn key(&self) -> String {
        format!("draft:{}:{}", actor(&self.owner), self.id)
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DraftInput {
    message_id: Option<String>,
    to: Option<String>,
    subject: Option<String>,
    body: String,
}
pub(crate) async fn create_draft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<DraftInput>,
) -> Response {
    match save_draft(&state, &headers, input).await {
        Ok(v) => (StatusCode::CREATED, Json(v)).into_response(),
        Err(e) => e,
    }
}
fn email(value: &str) -> bool {
    value.len() <= 254
        && !value
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || ",;<>".contains(c))
        && value
            .split_once('@')
            .is_some_and(|(a, b)| !a.is_empty() && b.contains('.') && !b.contains('@'))
}

fn reply_recipient(message: &Value) -> Result<String, Response> {
    let reply_to = message["replyTo"].as_array();
    if reply_to.is_some_and(|rows| rows.len() > 1) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "outlook_multiple_reply_recipients",
        ));
    }
    reply_to
        .and_then(|rows| rows.first())
        .and_then(|row| row["emailAddress"]["address"].as_str())
        .or(message["from"]["emailAddress"]["address"].as_str())
        .map(str::to_owned)
        .ok_or_else(invalid)
}
async fn save_draft(
    state: &AppState,
    headers: &HeaderMap,
    input: DraftInput,
) -> Result<Value, Response> {
    let a = access(state, headers, true).await?;
    if input.body.trim().is_empty() || input.body.len() > 12000 {
        return Err(invalid());
    }
    let (to, subject) = if let Some(id) = &input.message_id {
        // Recipient is resolved afresh from the actual message in this user's mailbox.
        // It is never taken from an arbitrary browser-supplied owner/from address.
        if input.to.is_some() || input.subject.is_some() {
            return Err(invalid());
        }
        let original = source(state, &a, id).await?;
        let to = reply_recipient(&original)?;
        let subject = original["subject"]
            .as_str()
            .unwrap_or("(Tanpa subjek)")
            .to_owned();
        (to, subject)
    } else {
        (
            input.to.unwrap_or_default().trim().to_owned(),
            input.subject.unwrap_or_default().trim().to_owned(),
        )
    };
    if !email(&to)
        || subject.is_empty()
        || subject.len() > 500
        || subject.chars().any(char::is_control)
    {
        return Err(invalid());
    }
    let at = auth::now();
    let draft = Draft {
        id: format!("{}-{}", at * 1000, CsrfToken::new_random().secret()),
        owner: a.session.identity.clone(),
        revision: CsrfToken::new_random().secret().clone(),
        message_id: input.message_id,
        to,
        subject,
        body: input.body,
        status: "draft".into(),
        created_at: at,
        updated_at: at,
    };
    a.cfg
        .put(
            &state.client,
            &draft.key(),
            a.entra.seal_data(DRAFT, &draft),
            at + 30 * 86400,
        )
        .await?;
    Ok(draft.view())
}
pub(crate) async fn drafts(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let a = match access(&state, &headers, false).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let result = a
        .cfg
        .store(
            &state.client,
            json!({"op":"list","prefix":format!("draft:{}:",actor(&a.session.identity))}),
        )
        .await;
    let data = match result {
        Ok(v) => v,
        Err(e) => return e,
    };
    let Some(values) = data["values"].as_array().filter(|v| v.len() <= 100) else {
        return unavailable();
    };
    let mut drafts = Vec::new();
    for value in values {
        let Some(d): Option<Draft> = value.as_str().and_then(|v| a.entra.open_data(DRAFT, v))
        else {
            return unavailable();
        };
        if d.owner != a.session.identity {
            return unavailable();
        }
        drafts.push(d.view());
    }
    Json(json!({"drafts":drafts})).into_response()
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Approval {
    approved: bool,
    revision: String,
}
pub(crate) async fn send_draft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(approval): Json<Approval>,
) -> Response {
    match send(&state, &headers, &id, approval).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => e,
    }
}
async fn send(
    state: &AppState,
    headers: &HeaderMap,
    id: &str,
    approval: Approval,
) -> Result<Value, Response> {
    let a = access(state, headers, true).await?;
    if !a.cfg.send_enabled || !has_scope(&a.token.scopes, "Mail.Send") {
        return Err(error(StatusCode::FORBIDDEN, "outlook_send_disabled"));
    }
    if !approval.approved || !valid_id(id) {
        return Err(invalid());
    }
    let key = format!("draft:{}:{id}", actor(&a.session.identity));
    let data = a
        .cfg
        .get(&state.client, &key)
        .await?
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "draft_not_found"))?;
    let mut draft: Draft = a.entra.open_data(DRAFT, &data).ok_or_else(unavailable)?;
    if draft.owner != a.session.identity
        || draft.id != id
        || draft.revision != approval.revision
        || draft.status != "draft"
    {
        return Err(error(StatusCode::CONFLICT, "draft_already_handled"));
    }
    let (target, payload) = if let Some(message_id) = &draft.message_id {
        let original = source(state, &a, message_id).await?;
        let to = reply_recipient(&original)?;
        if to != draft.to {
            return Err(error(StatusCode::CONFLICT, "reply_recipient_changed"));
        }
        (
            a.cfg.message_target(message_id, true)?,
            json!({"message":{"body":{"contentType":"Text","content":draft.body}}}),
        )
    } else {
        (
            a.cfg.target("sendMail"),
            json!({"message":{"subject":draft.subject,"body":{"contentType":"Text","content":draft.body},"toRecipients":[{"emailAddress":{"address":draft.to}}]},"saveToSentItems":true}),
        )
    };
    // Atomic durable claim precedes the network call. Retrying or double clicking
    // cannot submit a second send, even after a container restart or timeout.
    let claim=a.cfg.store(&state.client,json!({"op":"claim","key":format!("send:{}:{id}",actor(&a.session.identity)),"value":"claimed","expiresAt":(auth::now()+30*86400)*1000})).await?;
    if claim["claimed"] != true {
        return Err(error(StatusCode::CONFLICT, "draft_already_handled"));
    }
    draft.status = "sending".into();
    a.cfg
        .put(
            &state.client,
            &key,
            a.entra.seal_data(DRAFT, &draft),
            auth::now() + 30 * 86400,
        )
        .await?;
    let response = state
        .client
        .post(target)
        .bearer_auth(&a.token.access_token)
        .header("Prefer", "IdType=\"ImmutableId\"")
        .json(&payload)
        .timeout(Duration::from_secs(20))
        .send()
        .await;
    draft.status = match response {
        Ok(r) if r.status() == StatusCode::ACCEPTED => "accepted",
        Ok(r) if r.status().is_client_error() => "failed",
        _ => "uncertain",
    }
    .into();
    draft.updated_at = auth::now();
    // 202 means Microsoft accepted processing, not confirmed delivery.
    // If this save fails the durable claim remains, preventing an unsafe replay.
    a.cfg
        .put(
            &state.client,
            &key,
            a.entra.seal_data(DRAFT, &draft),
            auth::now() + 30 * 86400,
        )
        .await?;
    Ok(draft.view())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Router,
        body::{Body, to_bytes},
        extract::Request,
        http::header,
    };
    use std::{
        collections::HashMap,
        sync::{
            Arc, Mutex,
            atomic::{AtomicUsize, Ordering},
        },
    };
    use tower::ServiceExt;
    const A: &str = "ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const B: &str = "ms:11111111-1111-4111-8111-111111111111:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    #[derive(Default)]
    struct Mock {
        records: Mutex<HashMap<String, String>>,
        sends: AtomicUsize,
        reads: AtomicUsize,
    }
    async fn upstream(State(mock): State<Arc<Mock>>, request: Request) -> Response {
        let (parts, body) = request.into_parts();
        let raw = to_bytes(body, 100_000).await.unwrap();
        if parts.uri.path() == "/__outreach_graph_store" {
            assert_eq!(parts.headers["x-outreach-store-key"], "k".repeat(64));
            let input: Value = serde_json::from_slice(&raw).unwrap();
            let key = input["key"].as_str().unwrap_or("");
            let mut rows = mock.records.lock().unwrap();
            return Json(match input["op"].as_str().unwrap(){
                "get"=>json!({"value":rows.get(key)}),
                "put"=>{rows.insert(key.into(),input["value"].as_str().unwrap().into());json!({"ok":true})},
                "claim"=>{let claimed=!rows.contains_key(key);if claimed{rows.insert(key.into(),"claimed".into());}json!({"claimed":claimed})},
                "list"=>json!({"values":rows.iter().filter(|(k,_)|k.starts_with(input["prefix"].as_str().unwrap())).map(|(_,v)|v).collect::<Vec<_>>()}),
                "delete"=>{rows.remove(key);json!({"ok":true})},
                _=>panic!("Unexpected store operation"),
            }).into_response();
        }
        assert!(
            parts.uri.path().starts_with("/v1.0/me/"),
            "Only /me may be addressed"
        );
        let who = if parts.headers[header::AUTHORIZATION] == "Bearer token-A" {
            "A"
        } else {
            "B"
        };
        let id = format!("message{who}");
        if parts.method == reqwest::Method::POST {
            assert_eq!(parts.uri.path(), format!("/v1.0/me/messages/{id}/reply"));
            let input: Value = serde_json::from_slice(&raw).unwrap();
            assert_eq!(input["message"]["body"]["content"], "Hello creator");
            mock.sends.fetch_add(1, Ordering::SeqCst);
            return StatusCode::ACCEPTED.into_response();
        }
        mock.reads.fetch_add(1, Ordering::SeqCst);
        let message = json!({"id":id,"conversationId":format!("thread{who}"),"subject":"Creator partnership","from":{"emailAddress":{"address":format!("creator-{who}@example.invalid")}},"receivedDateTime":"2026-01-01T00:00:00Z","bodyPreview":"Preview","body":{"contentType":"text","content":"Full text"},"webLink":"https://outlook.office.com/mail/","hasAttachments":false});
        if parts.uri.path().contains("mailFolders/") || parts.uri.path() == "/v1.0/me/messages" {
            return Json(json!({"value":[message]})).into_response();
        }
        if parts.uri.path() != format!("/v1.0/me/messages/{id}") {
            return StatusCode::NOT_FOUND.into_response();
        }
        Json(message).into_response()
    }
    struct Fixture {
        app: Router,
        entra: EntraConfig,
        mock: Arc<Mock>,
    }
    impl Fixture {
        async fn new() -> Self {
            let mock = Arc::new(Mock::default());
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = reqwest::Url::parse(&format!("http://{}/", listener.local_addr().unwrap()))
                .unwrap();
            let router = Router::new().fallback(upstream).with_state(mock.clone());
            tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
            let entra = EntraConfig::new(
                "11111111-1111-4111-8111-111111111111",
                "22222222-2222-4222-8222-222222222222",
                "synthetic",
                &"01".repeat(64),
                "https://outreach.example.invalid",
            )
            .unwrap();
            for (who, identity) in [("A", A), ("B", B)] {
                let token = TokenRecord {
                    identity: identity.into(),
                    access_token: format!("token-{who}"),
                    expires_at: auth::now() + 600,
                    scopes: vec!["Mail.Read".into(), "Mail.Send".into()],
                };
                mock.records.lock().unwrap().insert(
                    format!("token:{}", who.repeat(32)),
                    entra.seal_data(TOKEN, &token),
                );
            }
            let graph = GraphConfig {
                send_enabled: true,
                store_origin: url.clone(),
                store_key: "k".repeat(64),
                graph_origin: url,
                pilot: None,
                synthetic_member: true,
            };
            let app = crate::app(crate::config::Config {
                graph: Some(graph),
                entra: Some(entra.clone()),
                usee_reader: None,
                supabase_url: None,
                supabase_anon_key: String::new(),
                monitor_url: None,
                read_only: true,
                dist_dir: "missing-test-assets".into(),
            })
            .unwrap();
            Self { app, entra, mock }
        }
        async fn call(
            &self,
            who: &str,
            method: &str,
            path: &str,
            body: Value,
            csrf: bool,
        ) -> (StatusCode, Value) {
            let identity = if who == "A" { A } else { B };
            let cookie =
                auth::synthetic_graph_session_cookie(identity, Some(&who.repeat(32)), &self.entra);
            let mut request = Request::builder()
                .method(method)
                .uri(path)
                .header(header::COOKIE, cookie)
                .header("content-type", "application/json")
                .header("x-outreach-identity", B);
            if csrf {
                request = request
                    .header("origin", "https://outreach.example.invalid")
                    .header("x-csrf-token", "synthetic-csrf")
            }
            let response = self
                .app
                .clone()
                .oneshot(
                    request
                        .body(if method == "GET" {
                            Body::empty()
                        } else {
                            Body::from(body.to_string())
                        })
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = response.status();
            let bytes = to_bytes(response.into_body(), 100_000).await.unwrap();
            let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
            (status, value)
        }
    }
    #[tokio::test]
    async fn graph_only_addresses_the_signed_in_users_mailbox() {
        let f = Fixture::new().await;
        for who in ["A", "B"] {
            let (status, body) = f
                .call(who, "GET", "/api/outlook/messages", Value::Null, false)
                .await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["messages"][0]["id"], format!("message{who}"));
        }
        assert_eq!(
            f.call(
                "A",
                "GET",
                "/api/outlook/messages?mailbox=other%40example.invalid",
                Value::Null,
                false
            )
            .await
            .0,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            f.call(
                "A",
                "GET",
                "/api/outlook/conversation?message_id=messageB",
                Value::Null,
                false
            )
            .await
            .0,
            StatusCode::NOT_FOUND
        );
        let swapped = TokenRecord {
            identity: B.into(),
            access_token: "token-B".into(),
            expires_at: auth::now() + 600,
            scopes: vec!["Mail.Read".into()],
        };
        f.mock.records.lock().unwrap().insert(
            format!("token:{}", "A".repeat(32)),
            f.entra.seal_data(TOKEN, &swapped),
        );
        assert_eq!(
            f.call("A", "GET", "/api/outlook/messages", Value::Null, false)
                .await
                .0,
            StatusCode::UNAUTHORIZED
        );
    }
    #[tokio::test]
    async fn explicit_review_csrf_and_durable_claim_guard_actual_graph_submission() {
        let f = Fixture::new().await;
        let body = json!({"message_id":"messageA","body":"Hello creator"});
        assert_eq!(
            f.call("A", "POST", "/api/outlook/drafts", body.clone(), false)
                .await
                .0,
            StatusCode::FORBIDDEN
        );
        let (status, draft) = f.call("A", "POST", "/api/outlook/drafts", body, true).await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(draft["to"], "creator-A@example.invalid");
        let path = format!("/api/outlook/drafts/{}/send", draft["id"].as_str().unwrap());
        let approved = json!({"approved":true,"revision":draft["revision"]});
        assert_eq!(
            f.call("B", "POST", &path, approved.clone(), true).await.0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            f.call("A", "POST", &path, approved.clone(), false).await.0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            f.call(
                "A",
                "POST",
                &path,
                json!({"approved":false,"revision":draft["revision"]}),
                true
            )
            .await
            .0,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            f.call(
                "A",
                "POST",
                &path,
                json!({"approved":true,"revision":"stale"}),
                true
            )
            .await
            .0,
            StatusCode::CONFLICT
        );
        let (status, sent) = f.call("A", "POST", &path, approved.clone(), true).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(sent["status"], "accepted");
        assert_eq!(
            f.call("A", "POST", &path, approved, true).await.0,
            StatusCode::CONFLICT
        );
        assert_eq!(f.mock.sends.load(Ordering::SeqCst), 1);
        let (_, other) = f
            .call("B", "GET", "/api/outlook/drafts", Value::Null, false)
            .await;
        assert_eq!(other["drafts"], json!([]));
        assert_eq!(
            f.call(
                "A",
                "POST",
                "/api/outlook/drafts",
                json!({"message_id":"messageA","body":"Hello","owner":B}),
                true
            )
            .await
            .0,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
    #[tokio::test]
    async fn cursors_cannot_switch_identity_or_credential_destination() {
        let f = Fixture::new().await;
        for (identity, url) in [
            (A, "https://example.invalid/v1.0/me/messages"),
            (B, "https://graph.microsoft.com/v1.0/me/messages"),
        ] {
            let cursor = f.entra.seal_data(
                CURSOR,
                &Cursor {
                    identity: identity.into(),
                    folder: "inbox".into(),
                    search: String::new(),
                    url: url.into(),
                    expires_at: auth::now() + 60,
                },
            );
            let mut query =
                reqwest::Url::parse("https://outreach.example.invalid/api/outlook/messages")
                    .unwrap();
            query.query_pairs_mut().append_pair("cursor", &cursor);
            let path = format!("/api/outlook/messages?{}", query.query().unwrap());
            assert_eq!(
                f.call("A", "GET", &path, Value::Null, false).await.0,
                StatusCode::BAD_REQUEST
            );
        }
        assert_eq!(f.mock.reads.load(Ordering::SeqCst), 0);
    }
    #[test]
    fn secrets_are_sealed_by_record_type_and_html_is_never_rendered() {
        let config = EntraConfig::new(
            "11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",
            "synthetic",
            &"01".repeat(64),
            "https://outreach.example.invalid",
        )
        .unwrap();
        let sealed = config.seal_data(TOKEN, &json!({"access_token":"synthetic-private-value"}));
        assert!(!sealed.contains("synthetic-private-value"));
        let graph = GraphConfig {
            send_enabled: false,
            store_origin: config.origin.clone(),
            store_key: "k".repeat(64),
            graph_origin: reqwest::Url::parse("https://graph.microsoft.com/").unwrap(),
            pilot: None,
            synthetic_member: true,
        };
        assert!(
            graph
                .message_target("AA/BB=", false)
                .unwrap()
                .path()
                .contains("/messages/AA%2FBB")
        );
        assert!(graph.message_target("../other", false).is_err());
        assert!(config.open_data::<Value>(DRAFT, &sealed).is_none());
        let value = message_view(
            &json!({"body":{"contentType":"html","content":"<script>secret</script>"},"bodyPreview":"safe preview","webLink":"javascript:alert(1)","toRecipients":[{"emailAddress":{"address":"recipient@example.invalid"}}],"sentDateTime":"2026-12-16T00:00:00Z"}),
        );
        assert_eq!(value["body"], "safe preview");
        assert!(value["outlookLink"].is_null());
        assert_eq!(value["recipients"], json!(["recipient@example.invalid"]));
        assert_eq!(value["sentAt"], "2026-12-16T00:00:00Z");
        assert!(!has_scope(&["Mail.Read.Shared".into()], "Mail.Read"));
        assert!(has_scope(
            &["https://graph.microsoft.com/Mail.Read".into()],
            "Mail.Read"
        ));
        assert!(reply_recipient(&json!({"replyTo":[{"emailAddress":{"address":"one@example.invalid"}},{"emailAddress":{"address":"two@example.invalid"}}]})).is_err());
    }
}
