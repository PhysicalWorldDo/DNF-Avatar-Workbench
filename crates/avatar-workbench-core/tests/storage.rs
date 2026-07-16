use std::fs;

use avatar_workbench_core::{load_project_file, save_project_file, Project};

#[test]
fn project_file_is_readable_unencrypted_json() {
    let directory = tempfile::tempdir().expect("temp directory");
    let path = directory.path().join("look.dnfavatar");
    let project = Project::new("普通 JSON 项目");

    save_project_file(&path, &project, false).expect("save project");

    let bytes = fs::read(&path).expect("read raw project");
    assert_eq!(bytes.first(), Some(&b'{'));
    let text = String::from_utf8(bytes).expect("UTF-8 JSON");
    assert!(text.contains("普通 JSON 项目"));
    assert_eq!(load_project_file(&path).expect("load project"), project);
}

#[test]
fn project_save_refuses_unapproved_overwrite() {
    let directory = tempfile::tempdir().expect("temp directory");
    let path = directory.path().join("look.dnfavatar");
    let project = Project::new("first");
    save_project_file(&path, &project, false).expect("first save");

    let error = save_project_file(&path, &Project::new("second"), false)
        .expect_err("existing output must be protected");
    assert!(error.to_string().contains("already exists"));
}

