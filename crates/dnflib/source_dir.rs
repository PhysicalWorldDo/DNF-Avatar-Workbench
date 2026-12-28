use std::path::PathBuf;

#[cfg(windows)]
fn compiler_compatible_path(path: PathBuf) -> PathBuf {
    let display = path.to_string_lossy();
    if let Some(rest) = display.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = display.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

#[cfg(not(windows))]
fn compiler_compatible_path(path: PathBuf) -> PathBuf {
    path
}

pub fn root(manifest: &std::path::Path) -> PathBuf {
    println!("cargo:rerun-if-env-changed=DNFLIB_SOURCE_DIR");
    let configured = std::env::var_os("DNFLIB_SOURCE_DIR").map(PathBuf::from);
    let default = manifest.join("../../../../../DNFlibrary/dnflib");
    let root = configured.map(|dir| manifest.join(dir)).unwrap_or(default);
    let root = root.canonicalize().unwrap_or_else(|error| {
        panic!(
            "cannot resolve latest dnflib source at '{}': {error}; set DNFLIB_SOURCE_DIR to the dnflib source directory",
            root.display()
        )
    });
    let root = compiler_compatible_path(root);
    if !root.join("include/dnflib.h").is_file() {
        panic!(
            "dnflib source '{}' does not contain include/dnflib.h",
            root.display()
        );
    }
    root
}
