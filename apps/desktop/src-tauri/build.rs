/// Tauri 构建脚本入口。
/// Cargo 构建桌面壳时会先运行这里，让 Tauri 生成窗口、权限和资源相关的编译上下文。
fn main() {
    tauri_build::build()
}
