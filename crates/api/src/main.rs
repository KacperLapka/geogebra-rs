mod routes;
mod store;

use axum::{
    Router,
    http::{HeaderValue, Method, header::CONTENT_TYPE},
    routing::{get, post},
};
use std::sync::Arc;
use tokio::net::TcpListener;
use tower_http::cors::CorsLayer;

#[tokio::main]
async fn main() {
    // load environment variables from .env file
    let _ = dotenvy::dotenv();

    //read url from env or use the fallback
    let db_url = std::env::var("DATABASE_URL").expect("failed to get DATABASE_URL");

    println!("Connecting to database...");

    //connect to PostgreSQL
    let pool = store::Store::connect(&db_url)
        .await
        .expect("Failed to connect to PostgreSQL");

    store::Store::ensure_table(&pool)
        .await
        .expect("Failed to create workspace table");

    //wrapped in Arc (atomically reference counted pointer (thats a long name, truly))
    //so that it can be safely used across threads
    let state = Arc::new(store::Store::new(pool));

    let cors = CorsLayer::new()
        .allow_origin([
            "http://localhost:5173".parse::<HeaderValue>().unwrap(),
            "http://127.0.0.1:5173".parse::<HeaderValue>().unwrap(),
        ])
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([CONTENT_TYPE]);

    //making the router and mapping http routes to handlers
    let app = Router::new()
        .route("/api/workspaces", post(routes::save))
        .route("/api/workspaces/{slug}", get(routes::load))
        .with_state(state)
        .layer(cors);

    //binding the tcp listener to localhost port: for testing
    let listener = TcpListener::bind("127.0.0.1:3000")
        .await
        .expect("Failed to bind TCP listener:");

    println!("Server running at http://127.0.0.1:3000");

    axum::serve(listener, app)
        .await
        .expect("Server failed to run");
}