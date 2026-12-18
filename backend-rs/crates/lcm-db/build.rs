// Re-embed sqlx migrations whenever the migrations directory changes.
fn main() {
    println!("cargo:rerun-if-changed=../../migrations");
}
