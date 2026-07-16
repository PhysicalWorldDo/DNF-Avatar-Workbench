#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|argument| argument == "--smoke-test") {
        std::process::exit(
            if dnf_avatar_workbench_app_lib::smoke_test().is_ok() {
                0
            } else {
                1
            },
        );
    }
    dnf_avatar_workbench_app_lib::run();
}

