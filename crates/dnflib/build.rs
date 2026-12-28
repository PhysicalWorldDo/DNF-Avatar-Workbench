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
    println!("cargo:rerun-if-changed=src/frame_decode.c");
    build
        .include(root.join("include"))
        .include(root.join("src"))
        .file("src/frame_decode.c")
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
    for header in [
        "include/dnflib.h",
        "src/img.h",
        "src/pixel.h",
        "src/palette.h",
        "src/io_helper.h",
    ] {
        println!("cargo:rerun-if-changed={}", root.join(header).display());
    }
    println!(
        "cargo:rustc-env=DNFLIB_COMPILED_SOURCE_DIR={}",
        root.display()
    );
    build.compile("dnflib");

    for file in [
        "src/bc7.cpp",
        "codec/Bc7Prep.h",
        "codec/bcdec/bcdec.h",
        "codec/CODEC_THIRD_PARTY_NOTICES.txt",
    ] {
        println!("cargo:rerun-if-changed={}", root.join(file).display());
    }
    let mut bc7 = cc::Build::new();
    bc7.cpp(true)
        .include(root.join("include"))
        .file(root.join("src/bc7.cpp"))
        .warnings(false)
        .std("c++14");
    let target = std::env::var("TARGET").expect("Cargo target");
    if target.ends_with("windows-msvc") {
        bc7.flag("/EHsc");
    } else if target.ends_with("windows-gnu") {
        // Do not require a MinGW installation on the user's machine.
        let output = bc7
            .get_compiler()
            .to_command()
            .arg("-print-file-name=libstdc++.a")
            .output()
            .expect("locate static C++ runtime");
        let runtime = PathBuf::from(String::from_utf8(output.stdout).unwrap().trim());
        assert!(
            output.status.success() && runtime.is_file(),
            "static C++ runtime not found"
        );
        println!(
            "cargo:rustc-link-search=native={}",
            runtime.parent().unwrap().display()
        );
        bc7.cpp_link_stdlib_static(true);
    }
    bc7.compile("dnflib_bc7");
}
