//! Single-tenant Microsoft sign-in. Graph is opt-in and delegated to the user.
//! Browser cookies carry identity and an opaque reference, never Microsoft tokens.
use std::{
    env,
    time::{SystemTime, UNIX_EPOCH},
};

use crate::{AppState, error};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
};
use cookie::{Cookie, CookieJar, Key, SameSite, time::Duration};
use openidconnect::core::{
    CoreAuthenticationFlow, CoreClient, CoreGenderClaim, CoreJsonWebKey,
    CoreJweContentEncryptionAlgorithm, CoreJwsSigningAlgorithm, CoreProviderMetadata,
};
use openidconnect::{
    AccessTokenHash, AuthType, AuthorizationCode, ClientId, ClientSecret, CsrfToken, IdToken,
    IdTokenVerifier, IssuerUrl, Nonce, OAuth2TokenResponse, PkceCodeChallenge, PkceCodeVerifier,
    RedirectUrl, Scope, TokenResponse,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::json;

const LOGIN_COOKIE: &str = "__Host-outreach_login";
const SESSION_COOKIE: &str = "__Host-outreach_session";
const LOGIN_SECONDS: i64 = 600;
const SESSION_SECONDS: i64 = 3600;

#[derive(Clone)]
pub struct EntraConfig {
    pub tenant_id: String,
    pub client_id: String,
    client_secret: String,
    cookie_key: Key,
    pub origin: reqwest::Url,
}

impl EntraConfig {
    pub(crate) fn seal_data<T: Serialize>(&self, name: &'static str, value: &T) -> String {
        let mut jar = CookieJar::new();
        jar.private_mut(&self.cookie_key).add(Cookie::new(
            name,
            serde_json::to_string(value).expect("serializable record"),
        ));
        jar.get(name).expect("encrypted record").value().to_owned()
    }

    pub(crate) fn open_data<T: DeserializeOwned>(
        &self,
        name: &'static str,
        value: &str,
    ) -> Option<T> {
        let mut jar = CookieJar::new();
        jar.add_original(Cookie::new(name, value.to_owned()));
        serde_json::from_str(jar.private(&self.cookie_key).get(name)?.value()).ok()
    }
    pub fn from_env() -> Result<Option<Self>, String> {
        let names = [
            "ENTRA_TENANT_ID",
            "ENTRA_CLIENT_ID",
            "ENTRA_CLIENT_SECRET",
            "AUTH_COOKIE_KEY",
            "APP_ORIGIN",
        ];
        let values: Vec<String> = names
            .iter()
            .map(|name| env::var(name).unwrap_or_default())
            .collect();
        if values.iter().all(|v| v.is_empty()) {
            return Ok(None);
        }
        for (name, value) in names.iter().zip(&values) {
            if value.trim().is_empty() {
                return Err(format!("{name} is required for Microsoft sign-in"));
            }
        }
        Self::new(&values[0], &values[1], &values[2], &values[3], &values[4]).map(Some)
    }

    pub fn new(
        tenant: &str,
        client: &str,
        secret: &str,
        key: &str,
        origin: &str,
    ) -> Result<Self, String> {
        if !guid(tenant) || !guid(client) {
            return Err("Entra tenant and client IDs must be UUIDs".into());
        }
        if secret.trim().is_empty() {
            return Err("ENTRA_CLIENT_SECRET is required".into());
        }
        if key.len() != 128 || !key.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err("AUTH_COOKIE_KEY must contain 128 random hexadecimal characters".into());
        }
        let bytes: Vec<u8> = (0..key.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&key[i..i + 2], 16).expect("validated hex"))
            .collect();
        let origin =
            reqwest::Url::parse(origin).map_err(|_| "APP_ORIGIN must be an HTTPS origin")?;
        if origin.scheme() != "https"
            || origin.host_str().is_none()
            || !origin.username().is_empty()
            || origin.password().is_some()
            || origin.query().is_some()
            || origin.fragment().is_some()
            || origin.path() != "/"
        {
            return Err("APP_ORIGIN must be an HTTPS origin without a path".into());
        }
        Ok(Self {
            tenant_id: tenant.to_ascii_lowercase(),
            client_id: client.to_ascii_lowercase(),
            client_secret: secret.into(),
            cookie_key: Key::from(&bytes),
            origin,
        })
    }

    fn issuer(&self) -> IssuerUrl {
        IssuerUrl::new(format!(
            "https://login.microsoftonline.com/{}/v2.0",
            self.tenant_id
        ))
        .expect("validated tenant")
    }
    fn redirect(&self) -> RedirectUrl {
        RedirectUrl::new(
            self.origin
                .join("api/auth/callback")
                .expect("constant path")
                .to_string(),
        )
        .expect("validated origin")
    }
}

pub(crate) fn guid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
pub(crate) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock")
        .as_secs() as i64
}

#[derive(Serialize, Deserialize)]
struct Login {
    state: String,
    nonce: String,
    verifier: String,
    issued_at: i64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
struct MicrosoftClaims {
    tid: String,
    oid: String,
    nbf: Option<i64>,
}
impl openidconnect::AdditionalClaims for MicrosoftClaims {}
type MicrosoftToken = IdToken<
    MicrosoftClaims,
    CoreGenderClaim,
    CoreJweContentEncryptionAlgorithm,
    CoreJwsSigningAlgorithm,
>;
#[derive(Serialize, Deserialize)]
pub(crate) struct Session {
    pub(crate) identity: String,
    tenant: String,
    client: String,
    name: String,
    email: Option<String>,
    pub(crate) expires_at: i64,
    pub(crate) csrf: String,
    #[serde(default)]
    pub(crate) graph_session: Option<String>,
}
#[derive(Deserialize)]
pub(crate) struct Callback {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

fn read_cookie<T: DeserializeOwned>(
    headers: &HeaderMap,
    name: &str,
    config: &EntraConfig,
) -> Option<T> {
    let mut jar = CookieJar::new();
    for header in headers.get_all(header::COOKIE) {
        for part in header.to_str().ok()?.split(';') {
            if let Ok(cookie) = Cookie::parse(part.trim().to_owned()) {
                jar.add_original(cookie);
            }
        }
    }
    let cookie = jar.private(&config.cookie_key).get(name)?;
    serde_json::from_str(cookie.value()).ok()
}
fn cookie(name: &'static str, value: String, seconds: i64) -> Cookie<'static> {
    Cookie::build((name, value))
        .path("/")
        .secure(true)
        .http_only(true)
        .same_site(SameSite::Lax)
        .max_age(Duration::seconds(seconds))
        .build()
}
fn set_cookie<T: Serialize>(
    response: &mut Response,
    name: &'static str,
    value: &T,
    seconds: i64,
    config: &EntraConfig,
) {
    let mut jar = CookieJar::new();
    jar.private_mut(&config.cookie_key).add(cookie(
        name,
        serde_json::to_string(value).expect("serializable session"),
        seconds,
    ));
    for c in jar.delta() {
        response.headers_mut().append(
            header::SET_COOKIE,
            HeaderValue::from_str(&c.to_string()).expect("valid cookie"),
        );
    }
}
fn clear_cookie(response: &mut Response, name: &'static str) {
    response.headers_mut().append(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie(name, String::new(), 0).to_string())
            .expect("constant cookie"),
    );
}
fn failure(code: &str) -> Response {
    let mut response = Redirect::to(&format!("/?login_error={code}")).into_response();
    clear_cookie(&mut response, LOGIN_COOKIE);
    response
}
fn session(headers: &HeaderMap, config: &EntraConfig) -> Option<Session> {
    let session: Session = read_cookie(headers, SESSION_COOKIE, config)?;
    if session.expires_at <= now()
        || session.tenant != config.tenant_id
        || session.client != config.client_id
    {
        return None;
    }
    Some(session)
}

pub(crate) fn verified_identity(state: &AppState, headers: &HeaderMap) -> Result<String, Response> {
    verified_session(state, headers).map(|s| s.identity)
}

pub(crate) fn verified_session(state: &AppState, headers: &HeaderMap) -> Result<Session, Response> {
    let config = state
        .config
        .entra
        .as_ref()
        .ok_or_else(|| error(StatusCode::SERVICE_UNAVAILABLE, "entra_not_configured"))?;
    session(headers, config).ok_or_else(|| error(StatusCode::UNAUTHORIZED, "session_required"))
}

pub(crate) fn verify_csrf(config: &EntraConfig, session: &Session, headers: &HeaderMap) -> bool {
    headers.get(header::ORIGIN).and_then(|h| h.to_str().ok())
        == Some(config.origin.origin().ascii_serialization().as_str())
        && headers
            .get("x-csrf-token")
            .and_then(|h| h.to_str().ok())
            .is_some_and(|v| CsrfToken::new(v.into()) == CsrfToken::new(session.csrf.clone()))
}

#[cfg(test)]
pub(crate) fn synthetic_session_cookie(identity: &str, config: &EntraConfig) -> HeaderValue {
    synthetic_graph_session_cookie(identity, None, config)
}

#[cfg(test)]
pub(crate) fn synthetic_graph_session_cookie(
    identity: &str,
    graph_session: Option<&str>,
    config: &EntraConfig,
) -> HeaderValue {
    let session = Session {
        identity: identity.into(),
        tenant: config.tenant_id.clone(),
        client: config.client_id.clone(),
        name: "Synthetic test user".into(),
        email: Some("test@example.invalid".into()),
        expires_at: now() + 600,
        csrf: "synthetic-csrf".into(),
        graph_session: graph_session.map(str::to_owned),
    };
    let mut response = StatusCode::OK.into_response();
    set_cookie(&mut response, SESSION_COOKIE, &session, 600, config);
    HeaderValue::from_str(
        response.headers()[header::SET_COOKIE]
            .to_str()
            .expect("test cookie")
            .split(';')
            .next()
            .expect("cookie pair"),
    )
    .expect("valid cookie")
}

pub(crate) async fn configuration(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(
        json!({"provider":"microsoft-entra","configured":state.config.entra.is_some(),"dataConnected":false}),
    )
}
pub(crate) async fn me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(config) = &state.config.entra else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "entra_not_configured");
    };
    let Some(session) = session(&headers, config) else {
        return error(StatusCode::UNAUTHORIZED, "session_required");
    };
    Json(json!({"user":{"id":session.identity,"name":session.name,"email":session.email},"csrfToken":session.csrf,"dataConnected":false,"companyReaderConfigured":state.config.usee_reader.is_some(),"graphConfigured":state.config.graph.is_some(),"graphConnected":session.graph_session.is_some(),"graphSendEnabled":state.config.graph.as_ref().is_some_and(|g|g.send_enabled),"access":"pic_check_required"})).into_response()
}

async fn metadata(
    state: &AppState,
    config: &EntraConfig,
) -> Result<CoreProviderMetadata, Response> {
    CoreProviderMetadata::discover_async(config.issuer(), &state.client)
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "microsoft_unavailable"))
}

pub(crate) async fn start(State(state): State<AppState>) -> Response {
    let Some(config) = &state.config.entra else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "entra_not_configured");
    };
    let metadata = match metadata(&state, config).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let client = CoreClient::from_provider_metadata(
        metadata,
        ClientId::new(config.client_id.clone()),
        Some(ClientSecret::new(config.client_secret.clone())),
    )
    .set_redirect_uri(config.redirect())
    .set_auth_type(AuthType::RequestBody);
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let mut authorization = client
        .authorize_url(
            CoreAuthenticationFlow::AuthorizationCode,
            CsrfToken::new_random,
            Nonce::new_random,
        )
        .add_scope(Scope::new("profile".into()))
        .add_scope(Scope::new("email".into()))
        .add_extra_param("prompt", "select_account")
        .set_pkce_challenge(challenge);
    if let Some(graph) = &state.config.graph {
        authorization =
            authorization.add_scope(Scope::new("https://graph.microsoft.com/Mail.Read".into()));
        if graph.send_enabled {
            authorization =
                authorization.add_scope(Scope::new("https://graph.microsoft.com/Mail.Send".into()));
        }
    }
    // No application permissions, shared-mailbox scope or offline refresh grant.
    let (url, csrf, nonce) = authorization.url();
    let login = Login {
        state: csrf.secret().clone(),
        nonce: nonce.secret().clone(),
        verifier: verifier.secret().clone(),
        issued_at: now(),
    };
    let mut response = Redirect::to(url.as_str()).into_response();
    set_cookie(&mut response, LOGIN_COOKIE, &login, LOGIN_SECONDS, config);
    response
}

fn verify_identity(
    token: &MicrosoftToken,
    verifier: &IdTokenVerifier<'_, CoreJsonWebKey>,
    nonce: &Nonce,
    config: &EntraConfig,
    at: i64,
) -> Result<Session, ()> {
    // Library verifies signature, issuer, audience, expiration and nonce.
    let claims = token.claims(verifier, nonce).map_err(|_| ())?;
    let ms = claims.additional_claims();
    if !ms.tid.eq_ignore_ascii_case(&config.tenant_id)
        || !guid(&ms.oid)
        || ms.nbf.is_some_and(|n| n > at + 60)
        || claims.issue_time().timestamp() > at + 60
    {
        return Err(());
    }
    let expires_at = claims.expiration().timestamp().min(at + SESSION_SECONDS);
    if expires_at <= at {
        return Err(());
    }
    let name = claims
        .name()
        .and_then(|n| n.get(None))
        .map(|n| n.as_str())
        .unwrap_or("Akun Microsoft")
        .chars()
        .take(160)
        .collect();
    let email = claims
        .email()
        .map(|e| e.as_str().to_owned())
        .or_else(|| claims.preferred_username().map(|u| u.as_str().to_owned()))
        .filter(|e| e.len() <= 320);
    Ok(Session {
        identity: format!("ms:{}:{}", config.tenant_id, ms.oid.to_ascii_lowercase()),
        tenant: config.tenant_id.clone(),
        client: config.client_id.clone(),
        name,
        email,
        expires_at,
        csrf: CsrfToken::new_random().secret().clone(),
        graph_session: None,
    })
}

pub(crate) async fn callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(callback): Query<Callback>,
) -> Response {
    let Some(config) = &state.config.entra else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "entra_not_configured");
    };
    let Some(login): Option<Login> = read_cookie(&headers, LOGIN_COOKIE, config) else {
        return failure("expired");
    };
    if login.issued_at > now() + 60
        || now() - login.issued_at > LOGIN_SECONDS
        || callback
            .state
            .is_none_or(|s| CsrfToken::new(s) != CsrfToken::new(login.state))
    {
        return failure("invalid_session");
    }
    if callback.error.is_some() {
        return failure("cancelled");
    }
    let Some(code) = callback.code.filter(|v| !v.is_empty() && v.len() <= 8192) else {
        return failure("invalid_session");
    };
    let metadata = match metadata(&state, config).await {
        Ok(v) => v,
        Err(_) => return failure("unavailable"),
    };
    let client = CoreClient::from_provider_metadata(
        metadata,
        ClientId::new(config.client_id.clone()),
        Some(ClientSecret::new(config.client_secret.clone())),
    )
    .set_redirect_uri(config.redirect())
    .set_auth_type(AuthType::RequestBody);
    let Ok(exchange) = client.exchange_code(AuthorizationCode::new(code)) else {
        return failure("unavailable");
    };
    let response = match exchange
        .set_pkce_verifier(PkceCodeVerifier::new(login.verifier))
        .request_async(&state.client)
        .await
    {
        Ok(v) => v,
        Err(_) => return failure("failed"),
    };
    let Some(id_token) = response.id_token() else {
        return failure("failed");
    };
    // Preserve Microsoft's additional claims, then verify the signed token
    // through the OIDC library before reading ANY identity field.
    let Ok(token) = id_token.to_string().parse::<MicrosoftToken>() else {
        return failure("failed");
    };
    let verifier = client.id_token_verifier();
    let nonce = Nonce::new(login.nonce);
    let mut session = match verify_identity(&token, &verifier, &nonce, config, now()) {
        Ok(v) => v,
        Err(_) => return failure("failed"),
    };
    let Ok(claims) = token.claims(&verifier, &nonce) else {
        return failure("failed");
    };
    if let Some(expected) = claims.access_token_hash() {
        let Ok(actual) = token
            .signing_alg()
            .and_then(|alg| token.signing_key(&verifier).map(|key| (alg, key)))
            .map_err(|_| ())
            .and_then(|(alg, key)| {
                AccessTokenHash::from_token(response.access_token(), alg, key).map_err(|_| ())
            })
        else {
            return failure("failed");
        };
        if actual != *expected {
            return failure("failed");
        }
    }
    if state.config.graph.is_some() {
        let scopes: Vec<&str> = response
            .scopes()
            .map(|v| v.iter().map(|s| s.as_str()).collect())
            .unwrap_or_default();
        if let Err(code) = crate::graph::complete_login(
            &state,
            &mut session,
            response.access_token().secret(),
            response.expires_in().map(|v| v.as_secs()),
            &scopes,
        )
        .await
        {
            return failure(code);
        }
    }
    let mut result = Redirect::to("/").into_response();
    clear_cookie(&mut result, LOGIN_COOKIE);
    set_cookie(
        &mut result,
        SESSION_COOKIE,
        &session,
        session.expires_at - now(),
        config,
    );
    result
}

pub(crate) async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(config) = &state.config.entra else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "entra_not_configured");
    };
    let Some(session) = session(&headers, config) else {
        return error(StatusCode::UNAUTHORIZED, "session_required");
    };
    if headers.get(header::ORIGIN).and_then(|h| h.to_str().ok())
        != Some(config.origin.origin().ascii_serialization().as_str())
        || headers
            .get("x-csrf-token")
            .and_then(|h| h.to_str().ok())
            .is_none_or(|s| CsrfToken::new(s.into()) != CsrfToken::new(session.csrf))
    {
        return error(StatusCode::FORBIDDEN, "invalid_origin");
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    if let (Some(graph), Some(id)) = (&state.config.graph, &session.graph_session) {
        if graph.remove_token(&state.client, id).await.is_err() {
            return error(StatusCode::SERVICE_UNAVAILABLE, "logout_unavailable");
        }
    }
    clear_cookie(&mut response, SESSION_COOKIE);
    clear_cookie(&mut response, LOGIN_COOKIE);
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use openidconnect::{
        IdTokenClaims, JsonWebKeySet, PrivateSigningKey, core::CoreRsaPrivateSigningKey,
    };
    use tower::ServiceExt;

    fn config() -> EntraConfig {
        EntraConfig::new(
            "11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",
            "synthetic-secret",
            &"01".repeat(64),
            "https://outreach.example.invalid",
        )
        .unwrap()
    }
    fn router(config: EntraConfig) -> axum::Router {
        crate::app(crate::config::Config {
            graph: None,
            entra: Some(config),
            usee_reader: None,
            supabase_url: None,
            supabase_anon_key: String::new(),
            monitor_url: None,
            read_only: true,
            dist_dir: "missing-test-assets".into(),
        })
        .unwrap()
    }
    fn test_session(config: &EntraConfig) -> Session {
        Session {
            identity: "synthetic-member".into(),
            tenant: config.tenant_id.clone(),
            client: config.client_id.clone(),
            name: "PIC uji".into(),
            email: Some("pic@example.invalid".into()),
            expires_at: now() + 300,
            csrf: "synthetic-csrf".into(),
            graph_session: None,
        }
    }
    fn cookie_headers<T: Serialize>(
        name: &'static str,
        value: &T,
        config: &EntraConfig,
    ) -> HeaderMap {
        let mut response = StatusCode::OK.into_response();
        set_cookie(&mut response, name, value, 600, config);
        let cookie = response.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, HeaderValue::from_str(cookie).unwrap());
        headers
    }
    fn claims(config: &EntraConfig) -> serde_json::Value {
        json!({"iss":config.issuer().as_str(),"aud":config.client_id,"sub":"synthetic-subject","iat":now(),"exp":now()+600,"nonce":"synthetic-nonce","tid":config.tenant_id,"oid":"33333333-3333-4333-8333-333333333333","name":"PIC uji","preferred_username":"pic@example.invalid"})
    }
    fn signing_key() -> CoreRsaPrivateSigningKey {
        // Generated fixture for synthetic tests. Never a production credential.
        CoreRsaPrivateSigningKey::from_pem(
            include_str!("../tests/fixtures/oidc-test-key.pem"),
            None,
        )
        .unwrap()
    }
    fn token(claims: serde_json::Value) -> MicrosoftToken {
        let claims: IdTokenClaims<MicrosoftClaims, CoreGenderClaim> =
            serde_json::from_value(claims).unwrap();
        MicrosoftToken::new(
            claims,
            &signing_key(),
            CoreJwsSigningAlgorithm::RsaSsaPkcs1V15Sha256,
            None,
            None,
        )
        .unwrap()
    }

    #[test]
    fn validates_provider_ids_origin_and_cookie_key() {
        let c = config();
        assert!(
            EntraConfig::new(
                "common",
                &c.client_id,
                "secret",
                &"01".repeat(64),
                c.origin.as_str()
            )
            .is_err()
        );
        assert!(
            EntraConfig::new(
                &c.tenant_id,
                &c.client_id,
                "secret",
                &"01".repeat(64),
                "https://outreach.example.invalid/path"
            )
            .is_err()
        );
        assert!(
            EntraConfig::new(
                &c.tenant_id,
                &c.client_id,
                "secret",
                "short",
                c.origin.as_str()
            )
            .is_err()
        );
    }
    #[test]
    fn accepts_only_a_signed_token_for_expected_tenant_client_and_nonce() {
        let c = config();
        let verifier = IdTokenVerifier::new_public_client(
            ClientId::new(c.client_id.clone()),
            c.issuer(),
            JsonWebKeySet::new(vec![signing_key().as_verification_key()]),
        );
        let nonce = Nonce::new("synthetic-nonce".into());
        let valid = token(claims(&c));
        let session = verify_identity(&valid, &verifier, &nonce, &c, now()).unwrap();
        assert_eq!(
            session.identity,
            format!("ms:{}:33333333-3333-4333-8333-333333333333", c.tenant_id)
        );
        assert_eq!(session.email.as_deref(), Some("pic@example.invalid"));
        assert!(
            verify_identity(
                &valid,
                &verifier,
                &Nonce::new("different-nonce".into()),
                &c,
                now()
            )
            .is_err()
        );
        for (field, value) in [
            ("iss", json!("https://untrusted.example.invalid")),
            ("aud", json!("another-client")),
            ("tid", json!("44444444-4444-4444-8444-444444444444")),
            ("oid", json!("forged-email@example.invalid")),
            ("exp", json!(now() - 600)),
            ("iat", json!(now() + 600)),
            ("nbf", json!(now() + 600)),
        ] {
            let mut changed = claims(&c);
            changed[field] = value;
            assert!(
                verify_identity(&token(changed), &verifier, &nonce, &c, now()).is_err(),
                "accepted invalid {field}"
            );
        }
        let no_keys = IdTokenVerifier::new_public_client(
            ClientId::new(c.client_id.clone()),
            c.issuer(),
            JsonWebKeySet::<CoreJsonWebKey>::new(vec![]),
        );
        assert!(verify_identity(&valid, &no_keys, &nonce, &c, now()).is_err());
    }
    #[test]
    fn session_is_encrypted_and_rejects_expiration_tampering_and_other_keys() {
        let c = config();
        let mut s = test_session(&c);
        let headers = cookie_headers(SESSION_COOKIE, &s, &c);
        assert!(
            !headers[header::COOKIE]
                .to_str()
                .unwrap()
                .contains("PIC uji")
        );
        assert!(session(&headers, &c).is_some());
        let mut other = c.clone();
        other.cookie_key = Key::from(&[2; 64]);
        assert!(session(&headers, &other).is_none());
        let mut tampered = headers.clone();
        tampered.insert(
            header::COOKIE,
            HeaderValue::from_static("__Host-outreach_session=forged"),
        );
        assert!(session(&tampered, &c).is_none());
        s.expires_at = now() - 1;
        assert!(session(&cookie_headers(SESSION_COOKIE, &s, &c), &c).is_none());
        s.expires_at = now() + 60;
        s.client = "other-client".into();
        assert!(session(&cookie_headers(SESSION_COOKIE, &s, &c), &c).is_none());
    }
    #[tokio::test]
    async fn callback_rejects_missing_mismatched_or_expired_state_before_network() {
        let c = config();
        for mode in ["missing", "mismatch", "expired"] {
            let mut request = Request::builder()
                .uri("/api/auth/callback?code=synthetic&state=correct")
                .body(Body::empty())
                .unwrap();
            if mode != "missing" {
                let login = Login {
                    state: if mode == "mismatch" {
                        "wrong"
                    } else {
                        "correct"
                    }
                    .into(),
                    nonce: "nonce".into(),
                    verifier: "verifier".into(),
                    issued_at: if mode == "expired" {
                        now() - 601
                    } else {
                        now()
                    },
                };
                *request.headers_mut() = cookie_headers(LOGIN_COOKIE, &login, &c);
            }
            let result = router(c.clone()).oneshot(request).await.unwrap();
            assert_eq!(result.status(), StatusCode::SEE_OTHER);
            assert!(
                result.headers()[header::LOCATION]
                    .to_str()
                    .unwrap()
                    .starts_with("/?login_error=")
            );
            assert!(
                result.headers()[header::SET_COOKIE]
                    .to_str()
                    .unwrap()
                    .contains("Max-Age=0")
            );
        }
    }
    #[tokio::test]
    async fn logout_requires_same_origin_and_csrf_then_clears_secure_cookies() {
        let c = config();
        for (origin, csrf, status) in [
            (
                "https://attacker.example.invalid",
                "synthetic-csrf",
                StatusCode::FORBIDDEN,
            ),
            (
                "https://outreach.example.invalid",
                "wrong",
                StatusCode::FORBIDDEN,
            ),
            (
                "https://outreach.example.invalid",
                "synthetic-csrf",
                StatusCode::NO_CONTENT,
            ),
        ] {
            let mut request = Request::builder()
                .method("POST")
                .uri("/api/auth/logout")
                .body(Body::empty())
                .unwrap();
            *request.headers_mut() = cookie_headers(SESSION_COOKIE, &test_session(&c), &c);
            request
                .headers_mut()
                .insert(header::ORIGIN, HeaderValue::from_str(origin).unwrap());
            request
                .headers_mut()
                .insert("x-csrf-token", HeaderValue::from_str(csrf).unwrap());
            let response = router(c.clone()).oneshot(request).await.unwrap();
            assert_eq!(response.status(), status);
            if status == StatusCode::NO_CONTENT {
                for header in response.headers().get_all(header::SET_COOKIE) {
                    let value = header.to_str().unwrap();
                    assert!(
                        value.contains("Max-Age=0")
                            && value.contains("Secure")
                            && value.contains("HttpOnly")
                            && value.contains("SameSite=Lax")
                    );
                }
            }
        }
    }
    #[tokio::test]
    async fn company_identity_does_not_unlock_legacy_database_gateway() {
        let c = config();
        let request = Request::builder()
            .uri("/api/supabase/rest/v1/outreach_threads")
            .header(header::AUTHORIZATION, "Bearer synthetic-token")
            .body(Body::empty())
            .unwrap();
        let response = router(c).oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
}
