#[tauri::command]
/// 提供给前端调用的最小连通性命令。
/// 当前仅用于验证 Tauri command 管道，后续文件选择、PDF 本地路径处理会注册为新的 command。
fn ping() -> &'static str {
    "pong"
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// 启动 ReadMind 桌面应用。
/// 这里集中注册前端可调用的原生命令，并把 Tauri 运行时交给系统 WebView。
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![ping])
        .run(tauri::generate_context!())
        .expect("error while running ReadMind");
}
