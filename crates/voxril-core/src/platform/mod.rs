//! 平台适配层
//!
//! 正式支持：macOS (Apple Silicon) 与 Windows x64。
//! 平台差异点集中在这里，避免散落在业务代码中。
//!
//! 扩展指引：
//! - 新增平台二进制：放到 `src-tauri/bin/<platform>-<arch>/`
//! - 新增平台打包配置：`src-tauri/tauri.<platform>.conf.json`
//! - 新增平台 CI：`.github/workflows/release-<platform>.yml`

use std::path::{Path, PathBuf};
use std::process::Command;

/// Windows 下创建子进程时隐藏控制台窗口（GUI 程序必需）
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 伴生 ffmpeg 可执行文件名
pub fn ffmpeg_filename() -> &'static str {
    if cfg!(target_os = "windows") {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    }
}

/// 平台专用二进制目录名（相对 `bin/`）。macOS 直接用 `bin/`，返回 None。
pub fn platform_bin_dir() -> Option<&'static str> {
    if cfg!(target_os = "windows") {
        Some("windows-x64")
    } else {
        None
    }
}

/// venv 内 Python 可执行文件的相对路径
pub fn venv_python_rel() -> &'static str {
    if cfg!(target_os = "windows") {
        "Scripts/python.exe"
    } else {
        "bin/python"
    }
}

/// 内置 Python 运行时相对 `bin/` 的路径
pub fn bundled_python_rel() -> &'static str {
    if cfg!(target_os = "windows") {
        "python/python.exe"
    } else {
        "python/bin/python3"
    }
}

/// 内置 Python 运行时候选路径（随包分发的 python-build-standalone）
pub fn bundled_python_candidates(project_root: Option<&Path>) -> Vec<PathBuf> {
    let rel = bundled_python_rel();
    let mut paths = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if let Some(bin_dir) = platform_bin_dir() {
                paths.push(dir.join("bin").join(bin_dir).join(rel));
            }
            paths.push(dir.join("bin").join(rel));
            if let Some(res) = dir.parent().map(|p| p.join("Resources")) {
                if let Some(bin_dir) = platform_bin_dir() {
                    paths.push(res.join("bin").join(bin_dir).join(rel));
                }
                paths.push(res.join("bin").join(rel));
                if let Some(res_bin_dir) = platform_bin_dir() {
                    paths.push(res.join("_up_").join("bin").join(res_bin_dir).join(rel));
                }
                paths.push(res.join("_up_").join("bin").join(rel));
            }
        }
    }

    if let Some(root) = project_root {
        if let Some(bin_dir) = platform_bin_dir() {
            paths.push(root.join("src-tauri").join("bin").join(bin_dir).join(rel));
        }
        paths.push(root.join("src-tauri").join("bin").join(rel));
        if let Some(bin_dir) = platform_bin_dir() {
            paths.push(root.join("bin").join(bin_dir).join(rel));
        }
        paths.push(root.join("bin").join(rel));
    }

    paths
}

/// 查找内置 Python 运行时
pub fn find_bundled_python(project_root: Option<&Path>) -> Option<PathBuf> {
    bundled_python_candidates(project_root)
        .into_iter()
        .find(|p| p.exists())
}

/// 找不到 venv 时使用的 Python 命令
pub fn default_python_cmd() -> &'static str {
    if cfg!(target_os = "windows") {
        "python"
    } else {
        "python3"
    }
}

/// PATH 环境变量的路径分隔符
pub fn path_list_separator() -> char {
    if cfg!(target_os = "windows") {
        ';'
    } else {
        ':'
    }
}

/// 系统 Python 候选路径（按优先级）
pub fn system_python_candidates() -> Vec<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let mut candidates = Vec::new();
        for ver in ["3.12", "3.11", "3.10"] {
            for base in ["/opt/homebrew/bin", "/usr/local/bin"] {
                candidates.push(PathBuf::from(base).join(format!("python{}", ver)));
            }
        }
        candidates
    }
    #[cfg(target_os = "windows")]
    {
        let mut candidates = Vec::new();
        // py launcher 与常见安装目录（优先 3.12 / 3.11 / 3.10）
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            for ver in ["312", "311", "310"] {
                candidates.push(
                    PathBuf::from(&local)
                        .join("Programs")
                        .join("Python")
                        .join(format!("Python{}", ver))
                        .join("python.exe"),
                );
            }
        }
        for ver in ["312", "311", "310"] {
            candidates.push(PathBuf::from(format!("C:\\Python{}\\python.exe", ver)));
        }
        // 最后回退到 PATH 中的 python
        candidates.push(PathBuf::from("python"));
        candidates
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        vec![PathBuf::from("python3")]
    }
}

/// 虚拟声卡提示名（macOS: BlackHole，Windows: VB-Cable）
#[allow(dead_code)] // 预留给后续平台/UI 提示使用
pub fn virtual_audio_hint() -> &'static str {
    if cfg!(target_os = "windows") {
        "VB-Audio Virtual Cable"
    } else {
        "BlackHole 2ch"
    }
}

/// 构造一个不弹出控制台窗口的普通命令（Windows 有效）
pub fn quiet_command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// 构造一个不弹出控制台窗口的 tokio 命令（Windows 有效）
pub fn quiet_tokio_command(program: &str) -> tokio::process::Command {
    #[allow(unused_mut)]
    let mut cmd = tokio::process::Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// 构造 Python 解释器命令：
/// - macOS：通过 `nice` 降低后台任务优先级，保持前台应用流畅
/// - Windows：无 `nice`，直接调用并隐藏控制台窗口
pub fn python_command(python: &str, nice_level: i32) -> Command {
    #[cfg(target_os = "windows")]
    {
        let _ = nice_level;
        quiet_command(python)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let n = if nice_level > 0 { nice_level } else { 5 };
        let mut cmd = Command::new("nice");
        cmd.arg(format!("-n{}", n)).arg(python);
        cmd
    }
}

/// tokio 版本的 Python 解释器命令
pub fn tokio_python_command(python: &str, nice_level: i32) -> tokio::process::Command {
    #[cfg(target_os = "windows")]
    {
        let _ = nice_level;
        quiet_tokio_command(python)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let n = if nice_level > 0 { nice_level } else { 5 };
        let mut cmd = tokio::process::Command::new("nice");
        cmd.arg(format!("-n{}", n)).arg(python);
        cmd
    }
}

/// ffmpeg 候选路径（按优先级排列）
pub fn ffmpeg_candidates(project_root: Option<&Path>) -> Vec<PathBuf> {
    let name = ffmpeg_filename();
    let mut paths = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if let Some(bin_dir) = platform_bin_dir() {
                paths.push(dir.join("bin").join(bin_dir).join(name));
            }
            paths.push(dir.join("bin").join(name));
            if let Some(res) = dir.parent().map(|p| p.join("Resources")) {
                if let Some(bin_dir) = platform_bin_dir() {
                    paths.push(res.join("bin").join(bin_dir).join(name));
                }
                paths.push(res.join("bin").join(name));
                if let Some(res_bin_dir) = platform_bin_dir() {
                    paths.push(res.join("_up_").join("bin").join(res_bin_dir).join(name));
                }
                paths.push(res.join("_up_").join("bin").join(name));
            }
        }
    }

    if let Some(root) = project_root {
        if let Some(bin_dir) = platform_bin_dir() {
            paths.push(root.join("src-tauri").join("bin").join(bin_dir).join(name));
        }
        paths.push(root.join("src-tauri").join("bin").join(name));
        if let Some(bin_dir) = platform_bin_dir() {
            paths.push(root.join("bin").join(bin_dir).join(name));
        }
        paths.push(root.join("bin").join(name));
    }

    paths
}

/// 查找 ffmpeg，找不到时回退到 PATH
pub fn find_ffmpeg(project_root: Option<&Path>) -> PathBuf {
    for p in ffmpeg_candidates(project_root) {
        if p.exists() {
            return p;
        }
    }
    PathBuf::from(ffmpeg_filename())
}

/// 在文件管理器中打开路径
pub fn open_path(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("explorer")
            .arg(path)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new("open").arg(path).spawn().map(|_| ())
    }
}

/// 在文件管理器中定位并选中某个文件；传入目录时等价于 `open_path`。
/// 直接对文件调用 `open` 会用默认播放器打开它，用户想「找到这个文件」时反而找不到。
pub fn reveal_path(path: &str) -> std::io::Result<()> {
    if Path::new(path).is_dir() {
        return open_path(path);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("explorer")
            .arg(format!("/select,{}", path))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new("open").arg("-R").arg(path).spawn().map(|_| ())
    }
}

/// 应用数据目录名，沿用历史标识以兼容旧版本数据。
const DATA_DIR_NAME: &str = "com.rvc.webui";

/// 数据目录标记文件；由本程序写入，用于识别「这确实是 Voxril 的数据目录」。
pub const DATA_DIR_MARKER: &str = ".voxril-data";

/// 建议为数据目录预留的空间（内置环境 + 基础模型 + 训练缓存）。
pub const DATA_DIR_RECOMMENDED_BYTES: u64 = 20 * 1024 * 1024 * 1024;

/// Voxril 自己创建的数据目录条目。清理旧目录时只删这些，绝不整棵递归删用户目录。
pub const DATA_DIR_OWNED_ENTRIES: &[&str] =
    &["venv", "assets", "configs", "window_state.json", DATA_DIR_MARKER];

/// 是否为 Voxril 数据目录：有标记，或存在我们创建的特征文件。
pub fn looks_like_data_dir(dir: &Path) -> bool {
    dir.join(DATA_DIR_MARKER).exists() || data_dir_has_payload(dir)
}

/// 目录里是否已有真实数据（环境或基础模型）。
///
/// 与 [`looks_like_data_dir`] 的区别：不算标记文件。首启判定要在
/// 我们主动创建目录、写标记之前问用户，算上标记就会漏掉引导。
pub fn data_dir_has_payload(dir: &Path) -> bool {
    if dir.join("venv").join("pyvenv.cfg").exists() {
        return true;
    }
    ["hubert", "uvr_models", "pretrained_v2", "rmvpe", "fcpe"]
        .iter()
        .any(|name| dir.join("assets").join(name).exists())
}

/// 在数据目录里补写标记文件（幂等，失败忽略）。
pub fn mark_data_dir(dir: &Path) {
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    let marker = dir.join(DATA_DIR_MARKER);
    if !marker.exists() {
        let _ = std::fs::write(marker, b"voxril-data-dir");
    }
}

/// 只删除 Voxril 自己创建的条目（venv / assets / configs / 标记文件）。
///
/// 返回删除失败的文件数（Windows 上被占用的 dll 等）。两道保险：
/// 只删已知条目、且目标必须已被识别为数据目录，绝不整棵递归删用户目录。
pub fn purge_data_dir(dir: &Path) -> u64 {
    if !looks_like_data_dir(dir) {
        return 0;
    }
    let mut failures = 0u64;
    for name in DATA_DIR_OWNED_ENTRIES {
        let path = dir.join(name);
        match std::fs::symlink_metadata(&path) {
            Err(_) => continue, // 不存在，跳过
            Ok(meta) if meta.is_dir() => failures += remove_tree(&path),
            Ok(_) => {
                if std::fs::remove_file(&path).is_err() {
                    failures += 1;
                }
            }
        }
    }
    // 空了就顺手移除目录本身；非空（用户自己的文件）则保留
    let _ = std::fs::remove_dir(dir);
    failures
}

/// 数据目录清理后仍残留的非本程序条目数（目录已删则返回 0）。
/// 用于如实告知用户旧目录里还剩多少自己的文件，不会谎报「已清空」。
pub fn data_dir_leftovers(dir: &Path) -> u64 {
    match std::fs::read_dir(dir) {
        Ok(entries) => entries
            .flatten()
            .filter(|e| e.file_name() != ".DS_Store")
            .count() as u64,
        Err(_) => 0,
    }
}

/// 递归删除一棵目录树，返回失败文件数。遇到符号链接只删链接本身，不跟随。
fn remove_tree(dir: &Path) -> u64 {
    let mut failures = 0u64;
    let Ok(entries) = std::fs::read_dir(dir) else {
        return if dir.is_dir() && !dir.exists() { 0 } else { 1 };
    };
    for entry in entries.flatten() {
        let path = entry.path();
        // file_type 不跟随符号链接：链接一律按文件删，避免越界删到链接指向的内容
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir {
            failures += remove_tree(&path);
        } else if std::fs::remove_file(&path).is_err() {
            failures += 1;
        }
    }
    if std::fs::remove_dir(dir).is_err() && dir.exists() {
        failures += 1;
    }
    failures
}

/// 解析应用数据目录（Python 环境、基础模型、运行配置）。
///
/// 优先级：
/// 1. 环境变量 `VOXRIL_DATA_DIR`（测试与高级用法）
/// 2. 用户显式选择过的目录（含迁移后的目标）——只要选过就一直沿用它
/// 3. 旧版数据目录（Windows 上是 `%APPDATA%\com.rvc.webui`，已有 venv/assets）
///    —— 原地沿用，升级后不会重新下载数 GB
/// 4. Windows 正式版：安装目录下的 `data/`，让「装到哪，数据就放哪」
///    （是否可写由 [`data_dir_writable`] 判断，不可写时由界面引导用户另选目录，
///     不再静默回退到系统盘用户目录）
/// 5. 平台标准目录：macOS `~/Library/Application Support`
///
/// macOS 的 `.app` 位于 /Applications 且只读，因此不参与第 4 步。
pub fn resolve_data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("VOXRIL_DATA_DIR") {
        let path = PathBuf::from(dir);
        if !path.as_os_str().is_empty() {
            return path;
        }
    }

    if let Some(path) = saved_data_dir() {
        return path;
    }

    // 旧版目录：macOS 上即标准目录；Windows 上为 Roaming AppData
    let legacy = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(DATA_DIR_NAME);
    if legacy.join("venv").exists() || legacy.join("assets").exists() {
        return legacy;
    }

    if cfg!(target_os = "windows") {
        // 开发构建（target/debug）沿用系统目录，避免清理 target 时丢模型
        if !cfg!(debug_assertions) {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(dir) = exe.parent() {
                    return dir.join("data");
                }
            }
        }
        return legacy;
    }

    legacy
}

/// 所在卷的剩余可用字节数（普通用户可用的空间）。
/// 目标目录可能尚未创建，因此向上找最近的已存在祖先；取不到返回 None。
pub fn volume_available_bytes(path: &Path) -> Option<u64> {
    let mut probe = path;
    loop {
        if probe.exists() {
            break;
        }
        match probe.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => probe = parent,
            _ => return None,
        }
    }

    #[cfg(target_os = "macos")]
    {
        use std::os::unix::ffi::OsStrExt;
        let c_path = std::ffi::CString::new(probe.as_os_str().as_bytes()).ok()?;
        let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
        if unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) } != 0 {
            return None;
        }
        let block = if stat.f_frsize > 0 { stat.f_frsize } else { stat.f_bsize };
        Some(stat.f_bavail as u64).and_then(|n| n.checked_mul(block as u64))
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = probe.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let mut available = 0u64;
        let mut total = 0u64;
        let ok = unsafe {
            windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
                wide.as_ptr(),
                &mut available,
                &mut total,
                std::ptr::null_mut(),
            )
        };
        if ok == 0 {
            None
        } else {
            Some(available)
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = probe;
        None
    }
}

/// 数据目录写入探测的结果。
///
/// 只返回 `bool` 会把成因完全不同的故障压成同一句「请换一个目录」：
/// 系统策略拦截（macOS 外置卷授权）时，目录里的 venv 与基础模型**完好无损**，
/// 正确动作是放行后重试；只有权限位不足或只读卷才真的需要换目录。
/// 混为一谈会把用户推去一个空目录重下几 GB 环境，同时让他以为数据丢了。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DirAccess {
    /// 可读写
    Writable,
    /// 权限位/属主确实不足（POSIX 判定）：改权限或换目录
    Denied,
    /// 系统策略拦截（macOS TCC 授权、外部沙箱）：POSIX 明明可写却被拒。
    /// 放行即可继续，别换目录
    Unauthorized,
    /// 卷只读（EROFS）：例如 NTFS 移动盘在 macOS 上默认不支持写入
    ReadOnly,
    /// 路径不存在且建不出来（ENOENT）：磁盘未挂载或被拔掉
    Missing,
    /// 磁盘满（ENOSPC）
    Full,
    /// 其它错误
    Other,
}

impl DirAccess {
    /// 是否属于「目录本身没问题，放行后重试就能继续」
    pub fn needs_authorization(self) -> bool {
        matches!(self, DirAccess::Unauthorized)
    }

    /// 序列化给前端的稳定标识
    pub fn as_str(self) -> &'static str {
        match self {
            DirAccess::Writable => "writable",
            DirAccess::Denied => "denied",
            DirAccess::Unauthorized => "unauthorized",
            DirAccess::ReadOnly => "read_only",
            DirAccess::Missing => "missing",
            DirAccess::Full => "full",
            DirAccess::Other => "other",
        }
    }

    /// 面向用户的成因描述，替代生硬的 errno
    pub fn message(self) -> &'static str {
        match self {
            DirAccess::Writable => "",
            DirAccess::Denied => "该目录没有写入权限，请修改权限或换一个目录",
            DirAccess::Unauthorized => "系统还没有允许 Voxril 访问这个位置",
            DirAccess::ReadOnly => "该磁盘是只读的（macOS 无法写入 NTFS 格式磁盘）",
            DirAccess::Missing => "找不到该目录，可能磁盘未挂载或已被拔掉",
            DirAccess::Full => "该磁盘空间已满，请清理后重试",
            DirAccess::Other => "该目录不可写",
        }
    }
}

/// 建目录 + 写探针 + 删探针，判定可用性并保留失败成因。
/// 成功后补写标记文件，方便日后识别「这是我们自己的数据目录」。
pub fn probe_dir_access(dir: &Path) -> DirAccess {
    if let Err(e) = std::fs::create_dir_all(dir) {
        return classify_io_error(dir, &e);
    }
    let probe = dir.join(".write-test");
    match std::fs::write(&probe, b"voxril") {
        Ok(()) => {
            let _ = std::fs::remove_file(&probe);
            mark_data_dir(dir);
            DirAccess::Writable
        }
        Err(e) => classify_io_error(dir, &e),
    }
}

/// 权限类错误必须再分一层，光看 errno 会误判：
/// macOS 的 TCC 拦截通常报 EPERM(1)，但部分系统版本与沙箱环境报的是 EACCES(13)——
/// 和真正的「权限位不足」撞在同一个码上。可靠的判别法是拿目录自身的 POSIX
/// 权限对照当前进程：属主可写却仍被拒，说明拦下来的是外部策略（授权/沙箱），
/// 告诉用户「修改权限或换目录」就是把人往错的方向引。
/// Windows 没有对应的策略拦截，权限位不足就是最终结论。
fn classify_io_error(dir: &Path, e: &std::io::Error) -> DirAccess {
    match e.raw_os_error() {
        Some(2) => return DirAccess::Missing,
        Some(28) => return DirAccess::Full,
        Some(30) => return DirAccess::ReadOnly,
        Some(1) => return DirAccess::Unauthorized,
        _ => {}
    }
    if e.raw_os_error() == Some(13) || e.kind() == std::io::ErrorKind::PermissionDenied {
        return if posix_allows_write(dir) {
            DirAccess::Unauthorized
        } else {
            DirAccess::Denied
        };
    }
    match e.kind() {
        std::io::ErrorKind::NotFound => DirAccess::Missing,
        _ => DirAccess::Other,
    }
}

/// POSIX 属主/模式位是否允许当前进程写该目录。取不到元数据时按「不允许」处理。
#[cfg(target_os = "macos")]
fn posix_allows_write(dir: &Path) -> bool {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    match std::fs::metadata(dir) {
        Ok(md) => {
            let mode = md.permissions().mode();
            let uid = unsafe { libc::getuid() };
            let gid = unsafe { libc::getgid() };
            if md.uid() == uid {
                mode & 0o200 != 0
            } else if md.gid() == gid {
                mode & 0o020 != 0
            } else {
                mode & 0o002 != 0
            }
        }
        Err(_) => false,
    }
}

#[cfg(not(target_os = "macos"))]
fn posix_allows_write(_dir: &Path) -> bool {
    false
}

/// 数据目录是否可读写：只关心结果的调用方用它。
pub fn data_dir_writable(dir: &Path) -> bool {
    probe_dir_access(dir) == DirAccess::Writable
}

/// 用户自定义数据目录的指针文件。
/// 只有程序装在不可写目录、或迁移过数据目录后才会写入；只有几十字节。
fn data_dir_pointer_file() -> Option<PathBuf> {
    dirs::data_local_dir().map(|d| d.join("com.voxril").join("data-dir.txt"))
}

/// 读取用户保存的数据目录。
///
/// 即使该目录此刻不可用（移动硬盘没插、盘符变了）也照常返回：
/// 用户既然选过位置，就不能静默退回安装目录重新下载数 GB，
/// 而是由界面守卫提示「目录不可写」让用户显式改选。
pub fn saved_data_dir() -> Option<PathBuf> {
    let text = std::fs::read_to_string(data_dir_pointer_file()?).ok()?;
    let path = PathBuf::from(text.trim());
    // 指针文件只有几十字节，被改写或损坏成相对路径时会在当前目录建出垃圾目录
    if path.as_os_str().is_empty() || !path.is_absolute() {
        return None;
    }
    Some(path)
}

/// 保存用户选择的数据目录，下次启动生效。
pub fn save_data_dir(path: &Path) -> std::io::Result<()> {
    write_local_config(data_dir_pointer_file(), &path.to_string_lossy())
}

/// 「待清理的旧数据目录」列表文件；一行一个路径。
fn pending_cleanup_file() -> Option<PathBuf> {
    dirs::data_local_dir().map(|d| d.join("com.voxril").join("cleanup-after-migrate.txt"))
}

/// 待清理的旧数据目录列表。
pub fn pending_cleanup_list() -> Vec<PathBuf> {
    let Ok(text) = std::fs::read_to_string(pending_cleanup_file().unwrap_or_default()) else {
        return Vec::new();
    };
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(PathBuf::from)
        .collect()
}

/// 覆盖写入待清理列表（空列表时删除文件）。
pub fn save_pending_cleanup_list(list: &[PathBuf]) -> std::io::Result<()> {
    let text = list
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("\n");
    if list.is_empty() {
        if let Some(file) = pending_cleanup_file() {
            let _ = std::fs::remove_file(file);
        }
        return Ok(());
    }
    write_local_config(pending_cleanup_file(), &text)
}

/// 追加一条待清理记录（去重）。
pub fn add_pending_cleanup(old: &Path) -> std::io::Result<()> {
    let mut list = pending_cleanup_list();
    if !list.iter().any(|p| paths_equal(p, old)) {
        list.push(old.to_path_buf());
    }
    save_pending_cleanup_list(&list)
}

/// 移除一条待清理记录（清理完成后调用）。
pub fn remove_pending_cleanup(old: &Path) -> std::io::Result<()> {
    let list: Vec<PathBuf> = pending_cleanup_list()
        .into_iter()
        .filter(|p| !paths_equal(p, old))
        .collect();
    save_pending_cleanup_list(&list)
}

/// 写入 `%LOCALAPPDATA%\\com.voxril` 下的小配置文件（几十字节，不含数据）。
fn write_local_config(file: Option<PathBuf>, content: &str) -> std::io::Result<()> {
    let file = file.ok_or_else(|| std::io::Error::new(std::io::ErrorKind::Unsupported, "无法定位本地配置目录"))?;
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(file, content)
}

/// 比较两个路径是否指向同一位置：Windows 上忽略大小写。
pub fn paths_equal(a: &Path, b: &Path) -> bool {
    let left = std::path::absolute(a).unwrap_or_else(|_| a.to_path_buf());
    let right = std::path::absolute(b).unwrap_or_else(|_| b.to_path_buf());
    #[cfg(windows)]
    {
        left.to_string_lossy().to_lowercase() == right.to_string_lossy().to_lowercase()
    }
    #[cfg(not(windows))]
    {
        left == right
    }
}

/// 解析成可用于「包含关系」判断的绝对路径；尽量取真实路径。
pub fn normalize_path(path: &Path) -> PathBuf {
    let resolved = std::fs::canonicalize(path).unwrap_or_else(|_| std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf()));
    #[cfg(windows)]
    return PathBuf::from(resolved.to_string_lossy().to_lowercase());
    #[cfg(not(windows))]
    return resolved;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "voxril-diraccess-{}-{}",
            tag,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn writable_dir_reports_writable_and_leaves_no_probe() {
        let dir = temp_dir("ok").join("未挂载层级").join("voxril");
        // 深层不存在也要能建出来：首启时用户选的空目录就是这种情况
        assert_eq!(probe_dir_access(&dir), DirAccess::Writable);
        // 探针成功后要顺手补上数据目录标记
        assert!(dir.join(DATA_DIR_MARKER).exists());
        // 探针文件必须删干净，否则每次启动都在用户目录里留垃圾
        assert!(!dir.join(".write-test").exists());
        assert!(data_dir_writable(&dir));
        std::fs::remove_dir_all(temp_dir("ok")).ok();
    }

    #[test]
    fn path_pointing_at_a_file_is_not_writable() {
        let base = temp_dir("file");
        std::fs::create_dir_all(&base).unwrap();
        let file = base.join("not-a-dir.txt");
        std::fs::write(&file, b"x").unwrap();
        // 数据目录被用户误选成文件时，不能报可写
        assert_ne!(probe_dir_access(&file), DirAccess::Writable);
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn only_unauthorized_invites_a_retry() {
        // 这条断言守的是产品逻辑：只有「放行即可继续」的成因才该给重试出口，
        // 只读卷、磁盘满、路径不存在都必须换目录
        assert!(DirAccess::Unauthorized.needs_authorization());
        for access in [
            DirAccess::Writable,
            DirAccess::Denied,
            DirAccess::ReadOnly,
            DirAccess::Missing,
            DirAccess::Full,
            DirAccess::Other,
        ] {
            assert!(!access.needs_authorization(), "{access:?} 不该提示重试");
            assert!(!access.as_str().is_empty());
        }
        assert_eq!(DirAccess::ReadOnly.as_str(), "read_only");
    }

    #[cfg(unix)]
    #[test]
    fn posix_unwritable_dir_reports_denied_not_unauthorized() {
        use std::os::unix::fs::PermissionsExt;
        let base = temp_dir("ro");
        std::fs::create_dir_all(&base).unwrap();
        let dir = base.join("locked");
        std::fs::create_dir_all(&dir).unwrap();
        // 属主自己都没有写位：这是真权限问题，不能误报成「等待授权」
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o500)).unwrap();
        assert_eq!(probe_dir_access(&dir), DirAccess::Denied);
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
        std::fs::remove_dir_all(&base).ok();
    }
}
