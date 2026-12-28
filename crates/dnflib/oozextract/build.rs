use std::path::Path;

#[path = "../source_dir.rs"]
mod source_dir;

fn main() {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let root = source_dir::root(manifest.parent().expect("dnflib manifest"));
    let src = root.join("codec/oozextract/src");
    println!("cargo:rerun-if-changed={}", src.display());
    println!("cargo:rustc-env=OOZEXTRACT_SRC={}", src.display());
}
