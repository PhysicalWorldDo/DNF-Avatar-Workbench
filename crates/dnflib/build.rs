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

fn main() {
    println!("cargo:rerun-if-env-changed=DNFLIB_SOURCE_DIR");
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let configured = std::env::var_os("DNFLIB_SOURCE_DIR").map(PathBuf::from);
    let default = manifest.join("../../../../../DNFlibrary/dnflib");
    let root = configured.unwrap_or(default);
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

    let sources = [
        "src/miniz.c",
        "src/io_helper.c",
        "src/pixel.c",
        "src/dxt.c",
        "src/palette.c",
        "src/img.c",
        "src/npk.c",
        "src/dnflib.c",
    ];
    let mut build = cc::Build::new();
    build
        .include(root.join("include"))
        .include(root.join("src"))
        .std("c99")
        .warnings(true);
    for source in sources {
        let path = root.join(source);
        if !path.is_file() {
            panic!("latest dnflib source is missing '{}'", path.display());
        }
        println!("cargo:rerun-if-changed={}", path.display());
        build.file(path);
    }
    println!(
        "cargo:rerun-if-changed={}",
        root.join("include/dnflib.h").display()
    );
    println!(
        "cargo:rustc-env=DNFLIB_COMPILED_SOURCE_DIR={}",
        root.display()
    );
    build.compile("dnflib");
}
