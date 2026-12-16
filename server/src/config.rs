use std::{env, path::PathBuf};

use reqwest::Url;

#[derive(Clone)]
pub struct Config {
    pub entra: Option<crate::auth::EntraConfig>,
    pub usee_reader: Option<crate::usee::ReaderConfig>,
    pub graph: Option<crate::graph::GraphConfig>,
    pub supabase_url: Option<Url>,
    pub supabase_anon_key: String,
    pub monitor_url: Option<Url>,
    pub read_only: bool,
    pub dist_dir: PathBuf,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let supabase_url = optional_origin("SUPABASE_URL")?;
        let supabase_anon_key = env::var("SUPABASE_ANON_KEY").unwrap_or_default();
        if supabase_url.is_some() && supabase_anon_key.trim().is_empty() {
            return Err("SUPABASE_ANON_KEY is required when SUPABASE_URL is set".into());
        }
        let read_only = match env::var("HUB_READ_ONLY").as_deref().unwrap_or("true") {
            "true" => true,
            "false" => false,
            _ => return Err("HUB_READ_ONLY must be true or false".into()),
        };
        let entra = crate::auth::EntraConfig::from_env()?;
        let graph = crate::graph::GraphConfig::from_env(entra.as_ref())?;
        let usee_reader = crate::usee::ReaderConfig::from_env()?;
        if graph.is_some() && usee_reader.is_none() {
            return Err("A PIC-scoped company reader is required for Outlook Graph".into());
        }
        Ok(Self {
            entra,
            graph,
            usee_reader,
            supabase_url,
            supabase_anon_key,
            monitor_url: optional_origin("MONITOR_API_URL")?,
            read_only,
            dist_dir: env::var("DIST_DIR")
                .unwrap_or_else(|_| "dist".into())
                .into(),
        })
    }
}

fn optional_origin(name: &str) -> Result<Option<Url>, String> {
    let value = env::var(name).unwrap_or_default();
    if value.trim().is_empty() {
        return Ok(None);
    }
    let url = Url::parse(&value).map_err(|_| format!("{name} must be an absolute URL"))?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || url.scheme() == "http" && loopback)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err(format!(
            "{name} must be an HTTPS origin (HTTP allowed only on loopback)"
        ));
    }
    Ok(Some(url))
}
