use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// 로그인 시 자동 실행으로 켜졌는지 — 이때는 창을 띄우지 않고 트레이에만 상주한다.
fn launched_by_autostart() -> bool {
    std::env::args().any(|a| a == "--autostart")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build());

    // 자동 실행은 배포 빌드에서만 등록한다 — 개발 중엔 dev 바이너리 경로가 로그인 항목에 박힌다.
    #[cfg(not(debug_assertions))]
    {
        builder = builder.plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ));
    }

    builder
        .setup(|app| {
            // 창은 conf 에서 visible:false 로 시작한다.
            // 자동 실행이 아니면 여기서 띄운다(자동 실행이면 트레이에만 상주).
            if !launched_by_autostart() {
                show_main(app.handle());
            }

            // 트레이 메뉴: 열기 / 종료
            let show_i = MenuItem::with_id(app, "show", "열기", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            // 트레이 아이콘 요구가 OS 마다 다르다.
            //
            // macOS — 메뉴바는 22pt 짜리 '템플릿 이미지'를 기대한다. 배경 없는 단색 마크를 주면
            //   OS 가 알파만 읽어 메뉴바 밝기에 맞춰 칠한다. 그래서 라이트/다크 양쪽에서 보인다.
            // Windows — 템플릿이라는 개념이 없다. 같은 검은 마크를 주면 어두운 작업 표시줄에서
            //   그냥 사라진다. 그래서 판이 있는 앱 아이콘을 그대로 쓴다 (윈도우 앱들의 관행).
            #[cfg(target_os = "macos")]
            let tray = TrayIconBuilder::with_id("main")
                .icon(tauri::include_image!("icons/tray.png"))
                .icon_as_template(true);
            #[cfg(not(target_os = "macos"))]
            let tray = TrayIconBuilder::with_id("main")
                .icon(tauri::include_image!("icons/32x32.png"));

            tray.tooltip("Javelin")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "show" => show_main(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    // 트레이 아이콘 좌클릭 → 창 열기
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        // 메인 창 닫기(X) → 종료 대신 숨김 (트레이에 상주).
        // 알람 팝업 등 다른 창까지 가로채면 close() 가 먹히지 않고 숨은 창이 쌓이므로 라벨을 구분한다.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app, _event| {
            // macOS Dock 아이콘 클릭 → 창 열기
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = &_event {
                show_main(_app);
            }
        });
}
