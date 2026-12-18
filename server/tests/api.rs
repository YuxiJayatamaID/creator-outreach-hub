use axum::{
    Json, Router,
    body::{Body, to_bytes},
    extract::Request,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::any,
};
use creator_outreach_server::{app, config::Config};
use serde_json::{Value, json};
use tower::ServiceExt;

struct Upstream {
    url: reqwest::Url,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for Upstream {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn upstream() -> Upstream {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap())
        .parse()
        .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, Router::new().fallback(any(echo)))
            .await
            .unwrap();
    });
    Upstream { url, task }
}

async fn echo(request: Request) -> Response {
    if request.uri().path() == "/auth/v1/user" {
        if request
            .headers()
            .get(header::AUTHORIZATION)
            .is_some_and(|v| v == "Bearer valid-session")
        {
            return Json(json!({"id": "test-user"})).into_response();
        }
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"message": "invalid"})),
        )
            .into_response();
    }
    if request.uri().query() == Some("redirect=1") {
        return (
            StatusCode::TEMPORARY_REDIRECT,
            [(header::LOCATION, "https://example.invalid/steal")],
        )
            .into_response();
    }
    if request.uri().query() == Some("error=1") {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"code": "validation_failed"})),
        )
            .into_response();
    }
    let (parts, body) = request.into_parts();
    let body = to_bytes(body, 16 * 1024 * 1024).await.unwrap();
    let payload = json!({
        "path": parts.uri.path(), "query": parts.uri.query(), "method": parts.method.as_str(),
        "authorization": parts.headers.get("authorization").and_then(|v| v.to_str().ok()),
        "apikey": parts.headers.get("apikey").and_then(|v| v.to_str().ok()),
        "prefer": parts.headers.get("prefer").and_then(|v| v.to_str().ok()),
        "profile": parts.headers.get("accept-profile").and_then(|v| v.to_str().ok()),
        "cookie": parts.headers.get("cookie").and_then(|v| v.to_str().ok()),
        "body": body.as_ref(),
    });
    (StatusCode::OK, [("content-range", "0-9/23")], Json(payload)).into_response()
}

fn config(upstream: &Upstream, read_only: bool) -> Config {
    Config {
        graph: None,
        entra: None,
        usee_reader: None,
        supabase_url: Some(upstream.url.clone()),
        supabase_anon_key: "configured-public-key".into(),
        monitor_url: Some(upstream.url.clone()),
        read_only,
        dist_dir: "missing-test-assets".into(),
    }
}

fn request(method: &str, path: &str, token: &str, body: impl Into<Body>) -> Request {
    Request::builder()
        .method(method)
        .uri(path)
        .header("authorization", token)
        .header("apikey", "untrusted-client-key")
        .header("prefer", "return=representation")
        .header("accept-profile", "private")
        .header("cookie", "do-not-forward=1")
        .body(body.into())
        .unwrap()
}

async fn payload(response: Response) -> Value {
    serde_json::from_slice(&to_bytes(response.into_body(), 1024 * 1024).await.unwrap()).unwrap()
}

#[tokio::test]
async fn team_routes_reject_legacy_bearer_without_approved_microsoft_pilot() {
    let source = upstream().await;
    for read_only in [true, false] {
        let router = app(config(&source, read_only)).unwrap();
        let response = router
            .oneshot(request("GET", "/api/team/profile", "valid-session", ""))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        assert_eq!(payload(response).await["error"], "read_only_pilot_required");
    }
}

#[tokio::test]
async fn data_transport_keeps_user_scope_queries_and_response_headers() {
    let upstream = upstream().await;
    let response = app(config(&upstream, false))
        .unwrap()
        .oneshot(request(
            "PATCH",
            "/api/supabase/rest/v1/outreach_threads?id=eq.4",
            "Bearer valid-session",
            r#"{"goal":"sample"}"#,
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-range"], "0-9/23");
    assert_eq!(response.headers()["cache-control"], "no-store");
    let json = payload(response).await;
    assert_eq!(json["path"], "/rest/v1/outreach_threads");
    assert_eq!(json["query"], "id=eq.4");
    assert_eq!(json["method"], "PATCH");
    assert_eq!(json["authorization"], "Bearer valid-session");
    assert_eq!(json["apikey"], "configured-public-key");
    assert_eq!(json["prefer"], "return=representation");
    assert!(json["profile"].is_null());
    assert!(json["cookie"].is_null());
    assert_eq!(json["body"], json!(br#"{"goal":"sample"}"#.as_slice()));
}

#[tokio::test]
async fn missing_invalid_and_anon_sessions_are_rejected() {
    let upstream = upstream().await;
    let router = app(config(&upstream, false)).unwrap();
    for token in [
        "",
        "Basic abc",
        "Bearer configured-public-key",
        "Bearer expired",
        "Bearer two tokens",
    ] {
        let response = router
            .clone()
            .oneshot(request(
                "GET",
                "/api/supabase/rest/v1/outreach_threads",
                token,
                "",
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{token}");
    }
}

#[tokio::test]
async fn preview_blocks_all_mutations_but_permits_read_rpcs() {
    let upstream = upstream().await;
    let router = app(config(&upstream, true)).unwrap();
    for (method, path) in [
        ("POST", "rest/v1/outreach_outbox"),
        ("DELETE", "rest/v1/outreach_threads"),
        ("POST", "rest/v1/rpc/retry_failed_outbox"),
        ("POST", "functions/v1/reply-draft"),
        (
            "POST",
            "storage/v1/object/outreach-attachments/test/file.png",
        ),
    ] {
        let response = router
            .clone()
            .oneshot(request(
                method,
                &format!("/api/supabase/{path}"),
                "Bearer valid-session",
                "{}",
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN, "{path}");
    }
    let response = router
        .oneshot(request(
            "POST",
            "/api/supabase/rest/v1/rpc/get_inbox_view",
            "Bearer valid-session",
            "{}",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn unknown_resources_and_api_paths_return_json_without_spa_fallback() {
    let upstream = upstream().await;
    let router = app(config(&upstream, false)).unwrap();
    for path in [
        "/api/unknown",
        "/api",
        "/api/supabase/rest/v1/private_table",
        "/api/supabase/functions/v1/admin",
        "/api/supabase/rest/v1/%2e%2e/auth",
    ] {
        let response = router
            .clone()
            .oneshot(request("GET", path, "Bearer valid-session", ""))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert!(payload(response).await["error"].is_string());
    }
}

#[tokio::test]
async fn uploads_remain_binary_and_body_limits_are_enforced() {
    let upstream = upstream().await;
    let router = app(config(&upstream, false)).unwrap();
    let path = "/api/supabase/storage/v1/object/outreach-attachments/test/file.png";
    let response = router
        .clone()
        .oneshot(request(
            "POST",
            path,
            "Bearer valid-session",
            vec![0_u8, 128, 255],
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(payload(response).await["body"], json!([0, 128, 255]));
    let response = router
        .oneshot(request(
            "POST",
            path,
            "Bearer valid-session",
            vec![0_u8; 12 * 1024 * 1024 + 1],
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn upstream_errors_survive_and_redirects_are_blocked() {
    let upstream = upstream().await;
    let router = app(config(&upstream, false)).unwrap();
    let response = router
        .clone()
        .oneshot(request(
            "GET",
            "/api/supabase/rest/v1/outreach_threads?error=1",
            "Bearer valid-session",
            "",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(payload(response).await["code"], "validation_failed");
    let response = router
        .oneshot(request(
            "GET",
            "/api/supabase/rest/v1/outreach_threads?redirect=1",
            "Bearer valid-session",
            "",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
    assert_eq!(
        payload(response).await["error"],
        "upstream_redirect_blocked"
    );
}

#[tokio::test]
async fn monitor_is_read_only_and_configuration_errors_are_explicit() {
    let upstream = upstream().await;
    let mut settings = config(&upstream, false);
    let response = app(settings.clone())
        .unwrap()
        .oneshot(request(
            "GET",
            "/api/v1/sample-requests?limit=20",
            "Bearer valid-session",
            "",
        ))
        .await
        .unwrap();
    let json = payload(response).await;
    assert_eq!(json["path"], "/api/v1/sample-requests");
    assert_eq!(json["query"], "limit=20");
    assert!(json["apikey"].is_null());
    let response = app(settings.clone())
        .unwrap()
        .oneshot(request(
            "POST",
            "/api/v1/sample-requests",
            "Bearer valid-session",
            "{}",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    settings.monitor_url = None;
    let response = app(settings.clone())
        .unwrap()
        .oneshot(request(
            "GET",
            "/api/v1/sample-requests",
            "Bearer valid-session",
            "",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    settings.supabase_url = None;
    let router = app(settings).unwrap();
    let response = router
        .clone()
        .oneshot(request(
            "GET",
            "/api/supabase/rest/v1/outreach_threads",
            "Bearer valid-session",
            "",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let response = router
        .oneshot(request("GET", "/api/health", "", ""))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(payload(response).await["backend"], "rust");
}

#[tokio::test]
async fn spa_deep_links_return_index_but_unknown_api_never_does() {
    let upstream = upstream().await;
    let mut settings = config(&upstream, true);
    let directory = std::env::temp_dir().join(format!(
        "creator-hub-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&directory).unwrap();
    std::fs::write(
        directory.join("index.html"),
        "<!doctype html><title>Creator Hub</title>",
    )
    .unwrap();
    settings.dist_dir = directory.clone();
    let router = app(settings).unwrap();
    let response = router
        .clone()
        .oneshot(request("GET", "/inbox", "", ""))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(
        response.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/html")
    );
    let response = router
        .oneshot(request("GET", "/api/not-a-route", "", ""))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(payload(response).await["error"], "endpoint_not_found");
    std::fs::remove_file(directory.join("index.html")).unwrap();
    std::fs::remove_dir(directory).unwrap();
}

#[tokio::test]
async fn unreachable_auth_returns_json_gateway_error() {
    let mut upstream = upstream().await;
    let settings = config(&upstream, false);
    upstream.task.abort();
    let _ = (&mut upstream.task).await;
    let response = app(settings)
        .unwrap()
        .oneshot(request(
            "GET",
            "/api/supabase/rest/v1/outreach_threads",
            "Bearer valid-session",
            "",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
    assert_eq!(payload(response).await["error"], "auth_unavailable");
}
