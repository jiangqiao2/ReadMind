/// 桌面应用二进制入口。
/// 实际窗口创建和 command 注册都委托给 lib.rs，保持入口文件只负责启动。
fn main() {
    readmind_lib::run()
}
