//! Fixed read RPC; its owner is a NOLOGIN reader subject to source RLS.
use super::{Mailbox, Operation, ReadError, SavedMessage, safe_outlook_link};
use reqwest::{
    Client, Url,
    header::{HeaderMap, HeaderValue},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

const MAX_RESPONSE: usize = 8 * 1024 * 1024;

#[derive(Clone)]
pub(super) struct ApiReader {
    client: Client,
    endpoint: Url,
}

impl ApiReader {
    pub(super) fn new(
        origin: &str,
        public_key: &str,
        token: &str,
        project: &str,
    ) -> Result<Self, String> {
        let mut endpoint =
            Url::parse(origin).map_err(|_| "USEE_READER_API_URL must be an HTTPS origin")?;
        if project.len() != 20
            || !project
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
            || endpoint.scheme() != "https"
            || endpoint.host_str() != Some(format!("{project}.supabase.co").as_str())
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.port().is_some()
            || endpoint.path() != "/"
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
        {
            return Err("USEE reader API requires its approved Supabase HTTPS origin".into());
        }
        if !public_key.starts_with("sb_publishable_") {
            return Err("USEE_READER_PUBLIC_KEY must be a publishable key".into());
        }
        if token.len() != 64
            || !token
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err("USEE_READER_API_TOKEN must be the dedicated random reader token".into());
        }
        let client = client(public_key, token, true)?;
        endpoint.set_path("/rest/v1/rpc/creator_outreach_read");
        Ok(Self { client, endpoint })
    }

    pub(super) async fn read(
        &self,
        identity: &str,
        operation: Operation,
    ) -> Result<Value, ReadError> {
        let (name, payload) = match operation {
            Operation::Mailboxes => ("mailboxes", json!({})),
            Operation::Messages(filter) => ("messages", json!(filter)),
            Operation::Conversation(filter) => ("conversation", json!(filter)),
        };
        let mut response = self
            .client
            .post(self.endpoint.clone())
            .json(&json!({"p_identity":identity,"p_operation":name,"p_payload":payload}))
            .send()
            .await
            .map_err(|_| ReadError::Unavailable)?;
        if response
            .content_length()
            .is_some_and(|n| n > MAX_RESPONSE as u64)
        {
            return Err(ReadError::Unavailable);
        }
        let status = response.status();
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| ReadError::Unavailable)? {
            if bytes.len() + chunk.len() > MAX_RESPONSE {
                return Err(ReadError::Unavailable);
            }
            bytes.extend_from_slice(&chunk);
        }
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| ReadError::Unavailable)?;
        if !status.is_success() {
            return Err(match value.get("code").and_then(Value::as_str) {
                Some("PT403") => ReadError::NoAccess,
                Some("PT404") => ReadError::NotFound,
                Some("PT400") => ReadError::Invalid,
                _ => ReadError::Unavailable,
            });
        }
        if name == "mailboxes" {
            let result: Mailboxes =
                serde_json::from_value(value).map_err(|_| ReadError::Unavailable)?;
            if !result.data_connected || !result.read_only {
                return Err(ReadError::Unavailable);
            }
            Ok(json!({"dataConnected":true,"readOnly":true,"mailboxes":result.mailboxes}))
        } else {
            let mut result: Messages =
                serde_json::from_value(value).map_err(|_| ReadError::Unavailable)?;
            if !result.data_connected || !result.read_only || result.messages.len() > 100 {
                return Err(ReadError::Unavailable);
            }
            for message in &mut result.messages {
                message.outlook_link = message
                    .outlook_link
                    .take()
                    .and_then(|v| safe_outlook_link(&v));
            }
            Ok(
                json!({"dataConnected":true,"readOnly":true,"messages":result.messages,"hasMore":result.has_more}),
            )
        }
    }
}

fn client(public_key: &str, token: &str, https: bool) -> Result<Client, String> {
    let mut headers = HeaderMap::new();
    for (name, value) in [("apikey", public_key), ("x-outreach-reader-key", token)] {
        let mut header =
            HeaderValue::from_str(value).map_err(|_| "Invalid reader API header configuration")?;
        header.set_sensitive(true);
        headers.insert(name, header);
    }
    headers.insert("accept-profile", HeaderValue::from_static("public"));
    headers.insert("content-profile", HeaderValue::from_static("public"));
    headers.insert("cache-control", HeaderValue::from_static("no-store"));
    Client::builder()
        .default_headers(headers)
        .https_only(https)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| "Unable to configure the USEE reader API client".into())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Mailboxes {
    data_connected: bool,
    read_only: bool,
    mailboxes: Vec<Mailbox>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Messages {
    data_connected: bool,
    read_only: bool,
    messages: Vec<SavedMessage>,
    has_more: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::usee::MessageQuery;
    use axum::{
        Json, Router,
        extract::State,
        http::{HeaderMap, StatusCode},
        routing::post,
    };
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    const ID: &str = "ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    #[test]
    fn api_configuration_rejects_other_hosts_credentials_and_broad_keys() {
        let project = "a".repeat(20);
        let origin = format!("https://{project}.supabase.co");
        let token = "a".repeat(64);
        assert!(ApiReader::new(&origin, "sb_publishable_synthetic", &token, &project).is_ok());
        for other in [
            origin.replace("https://", "http://"),
            format!("{origin}.attacker.invalid"),
            origin.replace("https://", "https://user:password@"),
            format!("{origin}/rest/v1"),
            format!("{origin}?redirect=x"),
        ] {
            assert!(ApiReader::new(&other, "sb_publishable_synthetic", &token, &project).is_err());
        }
        assert!(ApiReader::new(&origin, "sb_secret_forbidden", &token, &project).is_err());
        assert!(
            ApiReader::new(
                &origin,
                "sb_publishable_synthetic",
                "invalid\nheader",
                &project
            )
            .is_err()
        );
    }
    #[tokio::test]
    async fn api_protocol_errors_and_outlook_links_fail_closed() {
        let requests = Arc::new(AtomicUsize::new(0));
        async fn rpc(
            State(count): State<Arc<AtomicUsize>>,
            headers: HeaderMap,
            Json(body): Json<Value>,
        ) -> (StatusCode, Json<Value>) {
            assert_eq!(headers["apikey"], "sb_publishable_synthetic");
            assert_eq!(headers["x-outreach-reader-key"], "a".repeat(64));
            assert!(headers.get("authorization").is_none());
            assert_eq!(body["p_identity"], ID);
            count.fetch_add(1, Ordering::SeqCst);
            match body["p_payload"]["mailbox"].as_str().unwrap_or_default() {
                "foreign@example.invalid" => (StatusCode::NOT_FOUND, Json(json!({"code":"PT404"}))),
                "broken@example.invalid" => (
                    StatusCode::OK,
                    Json(
                        json!({"dataConnected":false,"readOnly":true,"messages":[],"hasMore":false}),
                    ),
                ),
                "huge@example.invalid" => (
                    StatusCode::OK,
                    Json(json!({"unexpected":"x".repeat(MAX_RESPONSE+1)})),
                ),
                _ => (
                    StatusCode::OK,
                    Json(json!({"dataConnected":true,"readOnly":true,"messages":[{
                    "mailbox":"a@example.invalid","messageId":"synthetic","conversation":null,
                    "direction":"received","at":"2026-12-01T00:00:00Z","sender":"sender@example.invalid",
                    "recipients":"[]","subject":"Synthetic","preview":"Synthetic preview","outlookLink":"javascript:alert(1)"
                }],"hasMore":false})),
                ),
            }
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/rpc", post(rpc))
            .with_state(requests.clone());
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let reader = ApiReader {
            endpoint: Url::parse(&format!("http://{address}/rpc")).unwrap(),
            client: client("sb_publishable_synthetic", &"a".repeat(64), false).unwrap(),
        };
        let operation = |mailbox: &str| {
            Operation::Messages(MessageQuery {
                mailbox: mailbox.into(),
                limit: None,
                offset: None,
                search: None,
            })
        };
        assert_eq!(
            reader
                .read(ID, operation("a@example.invalid"))
                .await
                .unwrap()["messages"][0]["outlookLink"],
            Value::Null
        );
        assert!(matches!(
            reader.read(ID, operation("foreign@example.invalid")).await,
            Err(ReadError::NotFound)
        ));
        assert!(matches!(
            reader.read(ID, operation("broken@example.invalid")).await,
            Err(ReadError::Unavailable)
        ));
        assert!(matches!(
            reader.read(ID, operation("huge@example.invalid")).await,
            Err(ReadError::Unavailable)
        ));
        assert_eq!(requests.load(Ordering::SeqCst), 4);
        task.abort();
    }
}
