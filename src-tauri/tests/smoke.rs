use std::path::Path;

use dnf_avatar_workbench_app_lib::{smoke_test, wardrobe_path_from_executable};

#[test]
fn smoke_test_reports_empty_startup_and_single_img_exports() {
    let smoke = smoke_test().expect("smoke test");
    assert!(smoke.empty_startup);
    assert!(smoke.capabilities.contains(&"standalone-img".to_string()));
    assert!(smoke.capabilities.contains(&"single-img-npk".to_string()));
    assert!(smoke.capabilities.contains(&"plain-json-wardrobe".to_string()));
}

#[test]
fn packaged_executable_uses_root_data_directory() {
    let path = wardrobe_path_from_executable(Path::new(
        r"E:\Tools\dnf_avatar_workbench\bin\app\DnfAvatarWorkbench.exe",
    ));
    assert_eq!(
        path,
        Path::new(r"E:\Tools\dnf_avatar_workbench\data\wardrobe.json")
    );
}

