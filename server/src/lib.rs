pub mod auth;
pub mod config;
pub mod graph;
mod policy;
mod team;
pub mod usee;

use std::{sync::Arc, time::Duration};

use axum::{
    Json, Router,
    body::{Body, to_bytes},
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{any, get, post},
};
use config::Config;
use reqwest::Client;
use serde_json::{Value, json};
use tower_http::{
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};

const MAX_REQUEST_BYTES: usize = 12 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone)]
struct AppState {
    config: Arc<Config>,
    client: Client,
}

pub fn app(config: Config) -> Result<Router, reqwest::Error> {
    let files = ServeDir::new(&config.dist_dir)
        .fallback(ServeFile::new(config.dist_dir.join("index.html")));
    let state = AppState {
        config: Arc::new(config),
        client: Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(60))
            .build()?,
    };
    let api = Router::new()
        .route("/api/health", get(health))
        .route("/api/team/profile", get(team::profile).post(team::save))
        .route("/api/team/suggest", post(team::suggest))
        .route("/api/auth/config", get(auth::configuration))
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/microsoft", get(auth::start))
        .route("/api/auth/callback", get(auth::callback))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/company/mailboxes", get(usee::mailboxes))
        .route("/api/company/messages", get(usee::messages))
        .route("/api/company/conversation", get(usee::conversation))
        .route("/api/outlook/messages", get(graph::messages))
        .route("/api/outlook/conversation", get(graph::conversation))
        .route(
            "/api/outlook/drafts",
            get(graph::drafts).post(graph::create_draft),
        )
        .route("/api/outlook/drafts/{id}/send", post(graph::send_draft))
        .route("/api/supabase/{*path}", any(supabase))
        .route("/api/v1/sample-requests", any(monitor))
        .route("/api", any(not_found))
        .route("/api/{*path}", any(not_found))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .with_state(state);
    Ok(api.fallback_service(files))
}

async fn health(State(state): State<AppState>) -> Json<Value> {
    Json(
        json!({ "ok": true, "backend": "rust", "supabaseConfigured": state.config.supabase_url.is_some(), "entraConfigured": state.config.entra.is_some(), "companyReaderConfigured": state.config.usee_reader.is_some(), "outlookGraphConfigured":state.config.graph.is_some(),"outlookSendEnabled":state.config.graph.as_ref().is_some_and(|g|g.send_enabled),"legacyReadOnly":state.config.read_only,"readOnly": state.config.read_only&&!state.config.graph.as_ref().is_some_and(|g|g.send_enabled) }),
    )
}

async fn not_found() -> Response {
    error(StatusCode::NOT_FOUND, "endpoint_not_found")
}

fn error(status: StatusCode, message: &str) -> Response {
    (
        status,
        Json(json!({ "error": message, "message": message })),
    )
        .into_response()
}

/// Validate the actual session with Supabase Auth. Never trust decoded JWT
/// claims alone, never replace the caller token with a service-role key.
async fn authenticate(state: &AppState, headers: &HeaderMap) -> Result<HeaderValue, Response> {
    // Entra sign-in establishes identity only. Company data needs a separately
    // reviewed PIC-scoped adapter; never fall through to the legacy gateway.
    if state.config.entra.is_some() {
        return Err(error(StatusCode::FORBIDDEN, "company_data_not_connected"));
    }
    let Some(base) = &state.config.supabase_url else {
        return Err(error(
            StatusCode::SERVICE_UNAVAILABLE,
            "supabase_not_configured",
        ));
    };
    let Some(auth) = headers.get(header::AUTHORIZATION) else {
        return Err(error(StatusCode::UNAUTHORIZED, "session_required"));
    };
    let valid_format = auth
        .to_str()
        .ok()
        .and_then(|v| v.split_once(' '))
        .is_some_and(|(scheme, token)| {
            scheme.eq_ignore_ascii_case("bearer")
                && !token.is_empty()
                && !token.contains(char::is_whitespace)
        });
    if !valid_format {
        return Err(error(StatusCode::UNAUTHORIZED, "invalid_session"));
    }
    let response = state
        .client
        .get(base.join("auth/v1/user").expect("constant path"))
        .header(header::AUTHORIZATION, auth)
        .header("apikey", &state.config.supabase_anon_key)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "auth_unavailable"))?;
    if matches!(
        response.status(),
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN
    ) {
        return Err(error(StatusCode::UNAUTHORIZED, "invalid_session"));
    }
    if !response.status().is_success() {
        return Err(error(StatusCode::BAD_GATEWAY, "auth_unavailable"));
    }
    // Auth endpoint only: do not log or retain the user profile.
    let user = response
        .json::<Value>()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid_auth_response"))?;
    if user
        .get("id")
        .and_then(Value::as_str)
        .is_none_or(str::is_empty)
    {
        return Err(error(StatusCode::UNAUTHORIZED, "invalid_session"));
    }
    Ok(auth.clone())
}

async fn supabase(State(state): State<AppState>, request: Request) -> Response {
    let path = request
        .uri()
        .path()
        .strip_prefix("/api/supabase/")
        .unwrap_or("");
    let Some(is_write) = policy::route_policy(path, request.method()) else {
        return error(StatusCode::NOT_FOUND, "resource_not_allowed");
    };
    let auth = match authenticate(&state, request.headers()).await {
        Ok(auth) => auth,
        Err(response) => return response,
    };
    if state.config.read_only && is_write {
        return error(StatusCode::FORBIDDEN, "read_only");
    }
    let mut target = state
        .config
        .supabase_url
        .as_ref()
        .expect("authenticated config")
        .join(path)
        .expect("validated path");
    target.set_query(request.uri().query());
    forward(&state, request, target, auth, true).await
}

async fn monitor(State(state): State<AppState>, request: Request) -> Response {
    if request.method() != Method::GET {
        return error(StatusCode::METHOD_NOT_ALLOWED, "method_not_allowed");
    }
    let Some(base) = &state.config.monitor_url else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "monitor_not_configured");
    };
    let auth = match authenticate(&state, request.headers()).await {
        Ok(auth) => auth,
        Err(response) => return response,
    };
    let mut target = base.join("api/v1/sample-requests").expect("constant path");
    target.set_query(request.uri().query());
    forward(&state, request, target, auth, false).await
}

async fn forward(
    state: &AppState,
    request: Request,
    target: reqwest::Url,
    auth: HeaderValue,
    supabase: bool,
) -> Response {
    let (parts, body) = request.into_parts();
    let bytes = match to_bytes(body, MAX_REQUEST_BYTES).await {
        Ok(bytes) => bytes,
        Err(_) => return error(StatusCode::PAYLOAD_TOO_LARGE, "request_too_large"),
    };
    let mut upstream = state
        .client
        .request(parts.method, target)
        .header(header::AUTHORIZATION, auth)
        .body(bytes);
    if supabase {
        upstream = upstream.header("apikey", &state.config.supabase_anon_key);
    }
    // Do not forward cookies, caller API keys, schema overrides, Host or proxy headers.
    for name in [
        "accept",
        "content-type",
        "prefer",
        "range",
        "range-unit",
        "x-upsert",
        "x-client-info",
    ] {
        if let Some(value) = parts.headers.get(name) {
            upstream = upstream.header(name, value);
        }
    }
    let mut response = match upstream.send().await {
        Ok(response) => response,
        Err(err) if err.is_timeout() => {
            return error(StatusCode::GATEWAY_TIMEOUT, "upstream_timeout");
        }
        Err(_) => return error(StatusCode::BAD_GATEWAY, "upstream_unavailable"),
    };
    // Redirects could move credentials to a different host. Return a JSON error.
    if response.status().is_redirection() {
        return error(StatusCode::BAD_GATEWAY, "upstream_redirect_blocked");
    }
    let status = response.status();
    let mut headers = HeaderMap::new();
    for name in [
        "content-type",
        "content-range",
        "range-unit",
        "preference-applied",
        "www-authenticate",
        "x-total-count",
    ] {
        if let Some(value) = response.headers().get(name) {
            headers.insert(axum::http::HeaderName::from_static(name), value.clone());
        }
    }
    let mut body = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) if body.len() + chunk.len() <= MAX_RESPONSE_BYTES => {
                body.extend_from_slice(&chunk)
            }
            Ok(Some(_)) => return error(StatusCode::BAD_GATEWAY, "upstream_response_too_large"),
            Ok(None) => break,
            Err(_) => return error(StatusCode::BAD_GATEWAY, "upstream_body_unavailable"),
        }
    }
    (status, headers, Body::from(body)).into_response()
}
