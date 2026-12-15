use std::{env, net::SocketAddr};

use creator_outreach_server::{app, config::Config};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Run from repository root; process environment always takes precedence.
    dotenvy::from_path("server/.env").ok();
    let config = Config::from_env().map_err(std::io::Error::other)?;
    let bind: SocketAddr = env::var("BIND_ADDRESS")
        .unwrap_or_else(|_| "127.0.0.1:3001".into())
        .parse()?;
    let listener = tokio::net::TcpListener::bind(bind).await?;
    println!(
        "Creator Outreach Rust backend listening on {}",
        listener.local_addr()?
    );
    axum::serve(listener, app(config)?)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}
