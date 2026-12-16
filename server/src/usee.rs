//! Read saved operational email only. Identity comes exclusively from the
//! verified Entra session. No mailbox synchronization, writes, Graph or AI.
use crate::{AppState, auth, error};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use postgres_native_tls::MakeTlsConnector;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{env, sync::Arc, time::Duration};
use tokio::{sync::Semaphore, time::timeout};
use tokio_postgres::{
    Config as PgConfig, Row,
    config::{Host, SslMode},
};
mod api;
use api::ApiReader;

const READER_ROLE: &str = "creator_outreach_reader";
const SUPABASE_CA: &[u8] = include_bytes!("../certs/supabase-prod-ca-2021.crt");
const MAILBOX_SQL: &str = "SELECT b.mailbox,b.pic,b.mode FROM usee_workspace.ew_mailboxes b JOIN usee_workspace.members u ON u.id=b.owner WHERE u.identity=$1 AND u.status='active' AND b.status='verified' ORDER BY b.mailbox";
const MESSAGE_COLUMNS: &str = "m.mailbox,m.message_id,m.conversation,m.direction,m.at,left(m.sender,320),left(m.recipients,4000),left(coalesce(m.subject,''),2000),left(coalesce(m.preview,''),10000),coalesce(m.web_link,'')";
const SCOPED_MESSAGES: &str = " FROM usee_workspace.ew_messages m JOIN usee_workspace.ew_mailboxes b ON b.mailbox=m.mailbox JOIN usee_workspace.members u ON u.id=b.owner WHERE u.identity=$1 AND u.status='active' AND b.status='verified' AND b.mailbox=$2";

#[derive(Clone)]
pub struct ReaderConfig {
    db: Option<PgConfig>,
    api: Option<ApiReader>,
    slots: Arc<Semaphore>,
}
impl ReaderConfig {
    pub fn from_env() -> Result<Option<Self>, String> {
        let value = env::var("USEE_DATABASE_URL").unwrap_or_default();
        let origin = env::var("USEE_READER_API_URL").unwrap_or_default();
        let public_key = env::var("USEE_READER_PUBLIC_KEY").unwrap_or_default();
        let token = env::var("USEE_READER_API_TOKEN").unwrap_or_default();
        if !origin.is_empty() || !public_key.is_empty() || !token.is_empty() {
            if !value.trim().is_empty() {
                return Err("Configure only one USEE reader transport".into());
            }
            return Ok(Some(Self {
                db: None,
                api: Some(ApiReader::new(
                    &origin,
                    &public_key,
                    &token,
                    &env::var("USEE_PROJECT_REF").unwrap_or_default(),
                )?),
                slots: Arc::new(Semaphore::new(2)),
            }));
        }
        if value.trim().is_empty() {
            return Ok(None);
        }
        Self::new(&value, &env::var("USEE_PROJECT_REF").unwrap_or_default()).map(Some)
    }
    pub fn new(value: &str, project: &str) -> Result<Self, String> {
        if project.len() != 20
            || !project
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        {
            return Err("USEE_PROJECT_REF must be the approved project reference".into());
        }
        let mut db: PgConfig = value
            .parse()
            .map_err(|_| "Invalid USEE reader connection configuration")?;
        let [Host::Tcp(host)] = db.get_hosts() else {
            return Err("USEE reader requires one approved Supabase host".into());
        };
        let direct = host == &format!("db.{project}.supabase.co");
        let pooler = host.ends_with(".pooler.supabase.com");
        let expected_user = if pooler {
            format!("{READER_ROLE}.{project}")
        } else {
            READER_ROLE.into()
        };
        if (!direct && !pooler)
            || !db.get_hostaddrs().is_empty()
            || db.get_options().is_some()
            || db.get_user() != Some(expected_user.as_str())
            || db.get_dbname() != Some("postgres")
            || db.get_password().is_none_or(|v| v.is_empty())
        {
            return Err(
                "USEE requires its dedicated reader role and approved Supabase connection".into(),
            );
        }
        db.ssl_mode(SslMode::Require)
            .connect_timeout(Duration::from_secs(5))
            .application_name("creator-outreach-readonly");
        Ok(Self {
            db: Some(db),
            api: None,
            slots: Arc::new(Semaphore::new(2)),
        })
    }

    pub(crate) async fn verify_pic(&self, identity: &str) -> Result<(), Response> {
        let value = self
            .read(identity, Operation::Mailboxes)
            .await
            .map_err(ReadError::response)?;
        if value["mailboxes"].as_array().is_none_or(Vec::is_empty) {
            return Err(error(StatusCode::FORBIDDEN, "company_membership_required"));
        }
        Ok(())
    }

    async fn read(&self, identity: &str, operation: Operation) -> Result<Value, ReadError> {
        let _slot = timeout(Duration::from_secs(3), self.slots.acquire())
            .await
            .map_err(|_| ReadError::Unavailable)?
            .map_err(|_| ReadError::Unavailable)?;
        if let Some(api) = &self.api {
            return api.read(identity, operation).await;
        }
        let tls = MakeTlsConnector::new(
            verified_reader_tls(SUPABASE_CA).map_err(|_| ReadError::Unavailable)?,
        );
        let db = self.db.as_ref().ok_or(ReadError::Unavailable)?;
        let (mut client, connection) = timeout(Duration::from_secs(5), db.connect(tls))
            .await
            .map_err(|_| ReadError::Unavailable)?
            .map_err(|_| ReadError::Unavailable)?;
        let task = tokio::spawn(async move {
            let _ = connection.await;
        });
        let result=async {
            // Defense in depth: all requests use a READ ONLY transaction, and
            // RLS independently checks the transaction-local verified identity.
            let tx=client.build_transaction().read_only(true).start().await.map_err(|_|ReadError::Unavailable)?;
            tx.batch_execute("SET LOCAL statement_timeout='3s'; SET LOCAL lock_timeout='1s'; SET LOCAL idle_in_transaction_session_timeout='5s'").await.map_err(|_|ReadError::Unavailable)?;
            let role:String=tx.query_one("SELECT current_user",&[]).await.map_err(|_|ReadError::Unavailable)?.get(0);
            if role!=READER_ROLE{return Err(ReadError::Unavailable)}
            tx.query_one("SELECT set_config('app.outreach_identity',$1,true)",&[&identity]).await.map_err(|_|ReadError::Unavailable)?;
            if tx.query_opt("SELECT id FROM usee_workspace.members WHERE identity=$1 AND status='active'",&[&identity]).await.map_err(|_|ReadError::Unavailable)?.is_none(){return Err(ReadError::NoAccess)}
            let value=match operation {
                Operation::Mailboxes=>{
                    let rows=tx.query(MAILBOX_SQL,&[&identity]).await.map_err(|_|ReadError::Unavailable)?;
                    let mailboxes:Vec<Mailbox>=rows.iter().map(|r|Mailbox{mailbox:r.get(0),pic:r.get(1),mode:r.get(2)}).collect();
                    json!({"dataConnected":true,"readOnly":true,"mailboxes":mailboxes})
                },
                Operation::Messages(filter)=>{
                    require_mailbox(&tx,identity,&filter.mailbox).await?;
                    let limit=i64::from(filter.limit.unwrap_or(50));let offset=i64::from(filter.offset.unwrap_or(0));let search=filter.search.unwrap_or_default();
                    let sql=format!("SELECT {MESSAGE_COLUMNS}{SCOPED_MESSAGES} AND ($3='' OR strpos(lower(coalesce(m.subject,'')),lower($3))>0 OR strpos(lower(m.sender),lower($3))>0 OR strpos(lower(coalesce(m.preview,'')),lower($3))>0) ORDER BY m.at DESC,m.message_id DESC LIMIT $4 OFFSET $5");
                    let rows=tx.query(&sql,&[&identity,&filter.mailbox,&search,&(limit+1),&offset]).await.map_err(|_|ReadError::Unavailable)?;
                    json!({"dataConnected":true,"readOnly":true,"messages":rows.iter().take(limit as usize).map(saved_message).collect::<Vec<_>>(),"hasMore":rows.len()>limit as usize})
                },
                Operation::Conversation(filter)=>{
                    require_mailbox(&tx,identity,&filter.mailbox).await?;
                    let (predicate,key)=if let Some(value)=filter.conversation{("m.conversation=$3",value)}else{("m.message_id=$3",filter.message_id.ok_or(ReadError::Invalid)?)};
                    let sql=format!("SELECT {MESSAGE_COLUMNS}{SCOPED_MESSAGES} AND {predicate} ORDER BY m.at DESC,m.message_id DESC LIMIT 101");
                    let rows=tx.query(&sql,&[&identity,&filter.mailbox,&key]).await.map_err(|_|ReadError::Unavailable)?;
                    if rows.is_empty(){return Err(ReadError::NotFound)}
                    let mut messages:Vec<_>=rows.iter().take(100).map(saved_message).collect();messages.reverse();
                    json!({"dataConnected":true,"readOnly":true,"messages":messages,"hasMore":rows.len()>100})
                },
            };
            tx.rollback().await.map_err(|_|ReadError::Unavailable)?;
            Ok(value)
        }.await;
        drop(client);
        task.abort();
        result
    }
}
// Supabase's database CA is private PKI, so it is not in the operating system's
// public root store. Add it only to this reader; keep chain/hostname checks on.
fn verified_reader_tls(ca_pem: &[u8]) -> Result<native_tls::TlsConnector, native_tls::Error> {
    native_tls::TlsConnector::builder()
        .add_root_certificate(native_tls::Certificate::from_pem(ca_pem)?)
        .build()
}
async fn require_mailbox(
    tx: &tokio_postgres::Transaction<'_>,
    identity: &str,
    mailbox: &str,
) -> Result<(), ReadError> {
    let sql = "SELECT b.mailbox FROM usee_workspace.ew_mailboxes b JOIN usee_workspace.members u ON u.id=b.owner WHERE u.identity=$1 AND u.status='active' AND b.status='verified' AND b.mailbox=$2";
    if tx
        .query_opt(sql, &[&identity, &mailbox])
        .await
        .map_err(|_| ReadError::Unavailable)?
        .is_none()
    {
        return Err(ReadError::NotFound);
    }
    Ok(())
}
#[derive(Debug)]
enum ReadError {
    Unavailable,
    NoAccess,
    NotFound,
    Invalid,
}
impl ReadError {
    fn response(self) -> Response {
        match self {
            Self::Unavailable => error(
                StatusCode::SERVICE_UNAVAILABLE,
                "company_reader_unavailable",
            ),
            Self::NoAccess => error(StatusCode::FORBIDDEN, "company_membership_required"),
            Self::NotFound => error(StatusCode::NOT_FOUND, "company_resource_not_found"),
            Self::Invalid => error(StatusCode::BAD_REQUEST, "invalid_company_query"),
        }
    }
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Mailbox {
    mailbox: String,
    pic: String,
    mode: String,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SavedMessage {
    mailbox: String,
    message_id: String,
    conversation: Option<String>,
    direction: String,
    at: String,
    sender: String,
    recipients: String,
    subject: String,
    preview: String,
    outlook_link: Option<String>,
}
fn saved_message(row: &Row) -> SavedMessage {
    SavedMessage {
        mailbox: row.get(0),
        message_id: row.get(1),
        conversation: row.get(2),
        direction: row.get(3),
        at: row.get(4),
        sender: row.get(5),
        recipients: row.get(6),
        subject: row.get(7),
        preview: row.get(8),
        outlook_link: safe_outlook_link(row.get(9)),
    }
}
pub(crate) fn safe_outlook_link(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value).ok()?;
    if value.len() > 8192
        || url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || !matches!(
            url.host_str(),
            Some("outlook.office.com" | "outlook.office365.com" | "outlook.live.com")
        )
    {
        return None;
    }
    Some(url.to_string())
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct MessageQuery {
    mailbox: String,
    limit: Option<u16>,
    offset: Option<u32>,
    search: Option<String>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConversationQuery {
    mailbox: String,
    conversation: Option<String>,
    message_id: Option<String>,
}
enum Operation {
    Mailboxes,
    Messages(MessageQuery),
    Conversation(ConversationQuery),
}
fn valid_key(value: &str, max: usize) -> bool {
    !value.trim().is_empty() && value.len() <= max && !value.chars().any(char::is_control)
}
async fn run(state: AppState, headers: HeaderMap, operation: Operation) -> Response {
    let identity = match auth::verified_identity(&state, &headers) {
        Ok(v) => v,
        Err(e) => return e,
    };
    let Some(reader) = &state.config.usee_reader else {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "company_reader_not_configured",
        );
    };
    match reader.read(&identity, operation).await {
        Ok(value) => Json(value).into_response(),
        Err(e) => e.response(),
    }
}
pub(crate) async fn mailboxes(State(state): State<AppState>, headers: HeaderMap) -> Response {
    run(state, headers, Operation::Mailboxes).await
}
pub(crate) async fn messages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<MessageQuery>,
) -> Response {
    if !valid_key(&query.mailbox, 320)
        || query.limit.is_some_and(|v| v == 0 || v > 100)
        || query.offset.is_some_and(|v| v > 5000)
        || query
            .search
            .as_ref()
            .is_some_and(|v| v.len() > 160 || v.chars().any(char::is_control))
    {
        return ReadError::Invalid.response();
    }
    run(state, headers, Operation::Messages(query)).await
}
pub(crate) async fn conversation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ConversationQuery>,
) -> Response {
    if !valid_key(&query.mailbox, 320)
        || (query.conversation.is_some() == query.message_id.is_some())
        || query
            .conversation
            .as_ref()
            .or(query.message_id.as_ref())
            .is_none_or(|v| !valid_key(v, 8192))
    {
        return ReadError::Invalid.response();
    }
    run(state, headers, Operation::Conversation(query)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::{Request, header},
    };
    use tower::ServiceExt;

    const A: &str = "ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const B: &str = "ms:11111111-1111-4111-8111-111111111111:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    fn listing(mailbox: &str, search: &str) -> Operation {
        Operation::Messages(MessageQuery {
            mailbox: mailbox.into(),
            limit: Some(50),
            offset: None,
            search: Some(search.into()),
        })
    }

    #[test]
    fn connection_requires_approved_project_role_and_verified_tls() {
        let project = "a".repeat(20);
        let direct = format!(
            "postgres://creator_outreach_reader:synthetic@db.{project}.supabase.co/postgres"
        );
        let config = ReaderConfig::new(&direct, &project).unwrap();
        assert_eq!(config.db.as_ref().unwrap().get_ssl_mode(), SslMode::Require);
        for url in [
            "postgres://postgres:synthetic@db.example.invalid/postgres".to_owned(),
            direct.replace("creator_outreach_reader:", "postgres:"),
            direct.replace(".supabase.co/", ".supabase.co.attacker.invalid/"),
            format!("{direct}?hostaddr=127.0.0.1"),
            format!("{direct}?options=-c%20role%3Dpostgres"),
        ] {
            assert!(ReaderConfig::new(&url, &project).is_err());
        }
    }
    #[test]
    #[ignore = "Requires the isolated synthetic TLS certificates generated in CI"]
    fn reader_tls_verifies_certificate_authority_and_hostname() {
        use std::{fs, net::TcpListener, thread};

        let ca = fs::read(env::var("USEE_TEST_TLS_CA").expect("synthetic CA path")).unwrap();
        let cert = fs::read(env::var("USEE_TEST_TLS_CERT").expect("synthetic cert path")).unwrap();
        let key = fs::read(env::var("USEE_TEST_TLS_KEY").expect("synthetic key path")).unwrap();
        let identity = native_tls::Identity::from_pkcs8(&cert, &key).unwrap();
        let acceptor = native_tls::TlsAcceptor::new(identity).unwrap();

        let handshake = |connector: native_tls::TlsConnector, hostname: &str| {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let acceptor = acceptor.clone();
            let server = thread::spawn(move || {
                let (stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                stream
                    .set_write_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let _ = acceptor.accept(stream);
            });
            let socket = std::net::TcpStream::connect(address).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            socket
                .set_write_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let success = connector.connect(hostname, socket).is_ok();
            server.join().unwrap();
            success
        };

        assert!(handshake(verified_reader_tls(&ca).unwrap(), "localhost"));
        assert!(!handshake(
            verified_reader_tls(&ca).unwrap(),
            "wrong.example.invalid"
        ));
        assert!(!handshake(
            verified_reader_tls(SUPABASE_CA).unwrap(),
            "localhost"
        ));
        assert!(verified_reader_tls(b"invalid certificate").is_err());
    }
    #[test]
    fn outlook_links_and_query_fields_cannot_bypass_scope() {
        assert!(safe_outlook_link("https://outlook.office.com/mail/deeplink/synthetic").is_some());
        for url in [
            "javascript:alert(1)",
            "http://outlook.office.com/test",
            "https://outlook.office.com.attacker.invalid/test",
            "https://user:password@outlook.office.com/test",
        ] {
            assert!(safe_outlook_link(url).is_none());
        }
        assert!(
            serde_json::from_value::<MessageQuery>(
                json!({"mailbox":"a@example.invalid","identity":B})
            )
            .is_err()
        );
    }
    #[tokio::test]
    #[ignore = "Requires the isolated synthetic PostgreSQL CI service"]
    async fn postgres_reader_isolation() {
        let admin_url = env::var("USEE_TEST_ADMIN_URL").expect("synthetic fixture admin URL");
        let reader_url = env::var("USEE_TEST_READER_URL").expect("synthetic fixture reader URL");
        let (admin, connection) = tokio_postgres::connect(&admin_url, tokio_postgres::NoTls)
            .await
            .unwrap();
        let admin_task = tokio::spawn(async move {
            connection.await.unwrap();
        });
        let reader = ReaderConfig {
            db: Some(reader_url.parse().unwrap()),
            api: None,
            slots: Arc::new(Semaphore::new(2)),
        };
        let boxes = reader.read(A, Operation::Mailboxes).await.unwrap();
        assert_eq!(boxes["mailboxes"].as_array().unwrap().len(), 1);
        assert_eq!(boxes["mailboxes"][0]["mailbox"], "a@example.invalid");
        assert!(matches!(
            reader.read(A, listing("b@example.invalid", "")).await,
            Err(ReadError::NotFound)
        ));
        assert!(matches!(
            reader.read(A, listing("pending@example.invalid", "")).await,
            Err(ReadError::NotFound)
        ));
        let a = reader
            .read(A, listing("a@example.invalid", ""))
            .await
            .unwrap();
        assert_eq!(a["messages"].as_array().unwrap().len(), 2);
        assert!(
            a["messages"]
                .as_array()
                .unwrap()
                .iter()
                .all(|m| m["mailbox"] == "a@example.invalid")
        );
        let search = reader
            .read(A, listing("a@example.invalid", "Sample B"))
            .await
            .unwrap();
        assert!(search["messages"].as_array().unwrap().is_empty());
        let conversation = reader
            .read(
                A,
                Operation::Conversation(ConversationQuery {
                    mailbox: "a@example.invalid".into(),
                    conversation: Some("shared-conversation".into()),
                    message_id: None,
                }),
            )
            .await
            .unwrap();
        assert_eq!(conversation["messages"].as_array().unwrap().len(), 2);
        assert_eq!(
            conversation["messages"][0]["preview"],
            "Synthetic preview A"
        );
        assert_eq!(conversation["messages"][1]["outlookLink"], Value::Null);

        // Exercise the HTTP boundary with a real encrypted synthetic session.
        let entra = auth::EntraConfig::new(
            "11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",
            "synthetic",
            &"01".repeat(64),
            "https://outreach.example.invalid",
        )
        .unwrap();
        let app = crate::app(crate::config::Config {
            graph: None,
            entra: Some(entra.clone()),
            usee_reader: Some(reader.clone()),
            supabase_url: None,
            supabase_anon_key: String::new(),
            monitor_url: None,
            read_only: true,
            dist_dir: "missing-test-assets".into(),
        })
        .unwrap();
        let cookie = auth::synthetic_session_cookie(A, &entra);
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/company/mailboxes")
                    .header(header::COOKIE, cookie.clone())
                    .header("x-outreach-identity", B)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 100000).await.unwrap()).unwrap();
        assert_eq!(body["mailboxes"][0]["mailbox"], "a@example.invalid");
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/company/messages?mailbox=b%40example.invalid")
                    .header(header::COOKIE, cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/company/mailboxes")
                    .header("x-outreach-identity", A)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        // Missing RLS identity fails closed, and writes cannot run as reader.
        let (mut raw, connection) = tokio_postgres::connect(&reader_url, tokio_postgres::NoTls)
            .await
            .unwrap();
        let raw_task = tokio::spawn(async move {
            connection.await.unwrap();
        });
        assert!(
            raw.query("SELECT mailbox FROM usee_workspace.ew_mailboxes", &[])
                .await
                .unwrap()
                .is_empty()
        );
        let tx = raw
            .build_transaction()
            .read_only(true)
            .start()
            .await
            .unwrap();
        tx.query_one("SELECT set_config('app.outreach_identity',$1,true)", &[&A])
            .await
            .unwrap();
        assert_eq!(
            tx.query("SELECT mailbox FROM usee_workspace.ew_mailboxes", &[])
                .await
                .unwrap()
                .len(),
            1
        );
        assert!(
            tx.execute(
                "UPDATE usee_workspace.ew_messages SET preview='forbidden'",
                &[]
            )
            .await
            .is_err()
        );
        tx.rollback().await.unwrap();

        admin
            .execute(
                "UPDATE usee_workspace.members SET status='disabled' WHERE id='a'",
                &[],
            )
            .await
            .unwrap();
        assert!(matches!(
            reader.read(A, Operation::Mailboxes).await,
            Err(ReadError::NoAccess)
        ));
        admin
            .execute(
                "UPDATE usee_workspace.members SET status='active' WHERE id='a'",
                &[],
            )
            .await
            .unwrap();
        admin.execute("UPDATE usee_workspace.ew_mailboxes SET owner='b' WHERE mailbox='a@example.invalid'",&[]).await.unwrap();
        assert!(matches!(
            reader.read(A, listing("a@example.invalid", "")).await,
            Err(ReadError::NotFound)
        ));
        assert_eq!(
            reader
                .read(B, listing("a@example.invalid", ""))
                .await
                .unwrap()["messages"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        let state: String = admin
            .query_one(
                "SELECT state FROM usee_workspace.ew_deliveries WHERE id='queued-before-test'",
                &[],
            )
            .await
            .unwrap()
            .get(0);
        assert_eq!(state, "queued");
        drop(raw);
        raw_task.abort();
        drop(admin);
        admin_task.abort();
    }
}
