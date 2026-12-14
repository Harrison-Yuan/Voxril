use anyhow::{Context, Result};
use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as TokioCommand;

/// 返回包含伴生 ffmpeg 目录的 PATH 环境变量值。
/// Python 子进程（如 UVR）直接 subprocess.call("ffmpeg")，
/// 必须把 ffmpeg 所在目录注入 PATH 才能找到。
fn build_path_with_ffmpeg(project_root: &Path) -> String {
    let mut paths: Vec<String> = Vec::new();
    // 当前进程的 PATH
    if let Ok(existing) = std::env::var("PATH") {
        paths.push(existing);
    }
    // 伴生 ffmpeg 所在目录（平台差异由 platform 层处理）
    let ffmpeg = crate::platform::find_ffmpeg(Some(project_root));
    if let Some(dir) = ffmpeg.parent() {
        if !dir.as_os_str().is_empty() {
            let s = dir.to_string_lossy().to_string();
            if !paths.contains(&s) {
                paths.push(s);
            }
        }
    }
    paths.join(&crate::platform::path_list_separator().to_string())
}

/// 返回当前可执行文件的路径。
/// 用于 Python 子进程调用本程序的子命令（如 decode-audio）。
fn voxril_bin() -> String {
    std::env::current_exe()
        .unwrap_or_else(|_| PathBuf::from("voxril"))
        .to_string_lossy()
        .to_string()
}

/// 所有 Python 子进程共用的环境变量。
///
/// 历史上 OMP/MKL/VECLIB 线程数在三处分别硬编码为 2 和 1，与机器实际核数无关：
/// 小机器上抢核、大机器上跑不满。现在统一按 `resources::probe()` 的实时结果下发，
/// 并把「资源 → 参数」的决策（分段、重叠、线程）一并注入子进程。
///
/// `foreground=true` 对应用户正在等的流式任务（分离/转换），
/// `false` 对应 nice 提权让路的后台任务（训练、特征提取、索引）。
fn common_env(project_root: &Path, data_dir: &Path, foreground: bool) -> Vec<(String, String)> {
    let stats = crate::resources::probe();
    let threads = stats.native_threads(foreground).to_string();
    let hubert_model_path = format!("{}/assets/hubert/vec-768-layer-12.onnx", data_dir.display());
    let mut vars = vec![
        ("PYTHONPATH".to_string(), project_root.to_string_lossy().to_string()),
        ("PYTHONUNBUFFERED".to_string(), "1".to_string()),
        // 强制 stdout/stderr 走 UTF-8：中文 Windows 默认按 GBK(cp936) 编码管道输出，
        // Rust 侧按 UTF-8 读行会直接解码失败中断读取，把后面的 JSON 结果一起丢掉
        // （issue：一键翻唱报"分离完成但未获取到结果"）
        ("PYTHONIOENCODING".to_string(), "utf-8".to_string()),
        // 不生成 .pyc：内置运行时装在 src-tauri/bin 下，属于 `tauri dev` 的文件监听范围，
        // 运行期往里写 __pycache__ 会触发「重建 → 重启 → 再写」的死循环。
        ("PYTHONDONTWRITEBYTECODE".to_string(), "1".to_string()),
        ("KMP_DUPLICATE_LIB_OK".to_string(), "TRUE".to_string()),
        ("OMP_NUM_THREADS".to_string(), threads.clone()),
        ("MKL_NUM_THREADS".to_string(), threads.clone()),
        ("OPENBLAS_NUM_THREADS".to_string(), threads.clone()),
        ("NUMEXPR_NUM_THREADS".to_string(), threads.clone()),
        ("VECLIB_MAXIMUM_THREADS".to_string(), threads.clone()),
        ("RVC_DATA_DIR".to_string(), data_dir.to_string_lossy().to_string()),
        (
            "RVC_CONFIG_DIR".to_string(),
            data_dir.join("configs").to_string_lossy().to_string(),
        ),
        ("HUBERT_MODEL_PATH".to_string(), hubert_model_path),
        ("VOXRIL_BIN".to_string(), voxril_bin()),
        ("PATH".to_string(), build_path_with_ffmpeg(project_root)),
    ];
    vars.extend(stats.to_env(stats.native_threads(foreground)));
    vars
}

fn check_python_version(path: &PathBuf) -> bool {
    let output = crate::platform::quiet_command(&path.to_string_lossy())
        .arg("--version")
        .output()
        .ok();
    match output {
        Some(out) if out.status.success() => {
            let v_str = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let v_str = v_str.trim_start_matches("Python ");
            let parts: Vec<&str> = v_str.split('.').collect();
            if parts.len() >= 2 {
                if let (Ok(major), Ok(minor)) = (parts[0].parse::<i32>(), parts[1].parse::<i32>()) {
                    let ok = (major, minor) >= (3, 10);
                    if !ok {
                        eprintln!("Python version too old at {}: {}.{} < 3.10", path.display(), major, minor);
                    }
                    return ok;
                }
            }
            false
        }
        _ => false,
    }
}

fn find_venv_python(project_root: &PathBuf, data_dir: &PathBuf) -> Option<PathBuf> {
    let venv_python = crate::platform::venv_python_rel();
    let mut candidates = vec![
        // Development mode: project-local .venv takes priority
        project_root.join(".venv").join(venv_python),
        project_root.join("venv").join(venv_python),
        // Production/DMG mode: app data directory
        data_dir.join("venv").join(venv_python),
    ];

    // 随包分发的内置 Python（用户无需自行安装 Python）
    if let Some(bundled) = crate::platform::find_bundled_python(Some(project_root.as_path())) {
        candidates.push(bundled);
    }

    // 系统 Python（macOS: Homebrew；Windows: 预留 PATH 查找）
    for p in crate::platform::system_python_candidates() {
        if p.exists() {
            candidates.push(p);
        }
    }

    for candidate in candidates {
        if candidate.exists() && check_python_version(&candidate) {
            return Some(candidate);
        }
    }

    None
}

pub struct PythonExecutor {
    python_cmd: String,
    venv_path: Option<PathBuf>,
    project_root: PathBuf,
    data_dir: PathBuf,
}

impl PythonExecutor {
    pub fn new(project_root: PathBuf, data_dir: PathBuf) -> Self {
        let (python_cmd, venv_path) = match find_venv_python(&project_root, &data_dir) {
            Some(p) => {
                let v = p.parent().and_then(|p| p.parent()).map(|p| p.to_path_buf());
                (p.to_string_lossy().to_string(), v)
            }
            None => (crate::platform::default_python_cmd().to_string(), None),
        };

        // ⚠️ DMG 修复：确保 configs/（含子目录）在可写数据目录中存在。
        // Python config.py 需要读写 configs/v2/40k.json 等文件，
        // 而 .app 内 Resources/ 是只读的。递归复制整个目录树。
        fn copy_dir_recursive(src: &Path, dst: &Path) {
            if !src.exists() { return; }
            let _ = std::fs::create_dir_all(dst);
            if let Ok(entries) = std::fs::read_dir(src) {
                for entry in entries.flatten() {
                    let ft = match entry.file_type() {
                        Ok(t) => t,
                        _ => continue,
                    };
                    let name = entry.file_name();
                    if ft.is_dir() {
                        copy_dir_recursive(&entry.path(), &dst.join(&name));
                    } else if ft.is_file() {
                        let _ = std::fs::copy(entry.path(), dst.join(&name));
                    }
                }
            }
        }
        let src_cfg = project_root.join("configs");
        let dst_cfg = data_dir.join("configs");
        // ⚠️ 检查关键文件 v2/40k.json 是否存在，而非检查目录是否为空。
        // 旧版 flat copy 只复制了顶层文件（config.json/config.py），
        // 但遗漏了 v2/ 子目录。dst 非空但缺少关键文件→递归复制被跳过。
        let key_file = dst_cfg.join("v2").join("40k.json");
        if src_cfg.exists() && !key_file.exists() {
            copy_dir_recursive(&src_cfg, &dst_cfg);
            eprintln!("[Python] configs/ 已递归复制到 {}", dst_cfg.display());
        }

        Self {
            python_cmd,
            venv_path,
            project_root,
            data_dir,
        }
    }

    pub fn venv_exists(&self) -> bool {
        self.venv_path.is_some()
    }

    pub fn python_cmd(&self) -> &str {
        &self.python_cmd
    }

    /// Build a pre-configured tokio Command with all required env vars set.
    /// All processes get nice=5 so other apps (browser, music, etc.) stay responsive.
    /// nice_level: override if needed (0=normal, 5=politely yield, 10=very polite)
    pub fn build_command(&self, script_path: &str, args: Vec<String>, nice_level: i32) -> TokioCommand {
        let mut cmd = crate::platform::tokio_python_command(&self.python_cmd, nice_level);
        cmd.arg(script_path)
            .args(args)
            .current_dir(&self.project_root)
            .envs(common_env(&self.project_root, &self.data_dir, true));
        cmd
    }

    fn build_native_command(&self, script_path: &str, args: Vec<String>) -> Command {
        let mut cmd = crate::platform::python_command(&self.python_cmd, 5);
        cmd.arg(script_path)
            .args(args)
            .current_dir(&self.project_root)
            .envs(common_env(&self.project_root, &self.data_dir, true));
        cmd
    }

    pub async fn run_script(
        &self,
        script_path: &str,
        args: Vec<String>,
    ) -> Result<String> {
        let mut cmd = self.build_command(script_path, args, 0);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        let output = cmd.output().await?;

        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).to_string())
        } else {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let stdout = String::from_utf8_lossy(&output.stdout);
            anyhow::bail!("Python script failed:\nstdout: {}\nstderr: {}", stdout, stderr)
        }
    }

    pub async fn run_script_streaming<F>(
        &self,
        script_path: &str,
        args: Vec<String>,
        mut callback: F,
    ) -> Result<()>
    where
        F: FnMut(String) + Send + 'static,
    {
        let mut cmd = self.build_command(script_path, args, 0);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        let mut child = cmd.spawn()?;

        let stdout = child.stdout.take().context("Failed to get stdout")?;
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();

        loop {
            line.clear();
            match reader.read_line(&mut line).await {
                Ok(0) => break,
                Ok(_) => {
                    let trimmed = line.trim().to_string();
                    if !trimmed.is_empty() {
                        callback(trimmed);
                    }
                }
                Err(_) => break,
            }
        }

        child.wait().await?;
        Ok(())
    }

    pub async fn run_detached_with_log(&self, script_path: &str, args: Vec<String>, log_path: PathBuf) -> Result<u32> {
        self.run_detached_with_env(script_path, args, log_path, Vec::new()).await
    }

    /// 启动后台任务，并额外下发该任务专属的资源决策变量。
    ///
    /// `extra_env` 用来传按任务类型算出的参数（如训练的数据集常驻开关、worker 数），
    /// 通用变量由 `common_env` 统一负责，避免各处重复拼接。
    pub async fn run_detached_with_env(
        &self,
        script_path: &str,
        args: Vec<String>,
        log_path: PathBuf,
        extra_env: Vec<(String, String)>,
    ) -> Result<u32> {
        let rmvpe_root = format!("{}/assets/rmvpe", self.data_dir.display());
        let mut cmd = crate::platform::python_command(&self.python_cmd, 10);
        cmd.arg(script_path)
            .args(args)
            .current_dir(&self.project_root)
            // 后台任务：线程让路，但仍下发同一套资源自适应参数
            .envs(common_env(&self.project_root, &self.data_dir, false))
            .envs(extra_env)
            .env("rmvpe_root", &rmvpe_root)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn()?;
        let pid = child.id();

        let stdout = child.stdout.take().context("Failed to get stdout")?;
        let stderr = child.stderr.take().context("Failed to get stderr")?;

        std::thread::spawn(move || {
            use std::io::{BufRead, Write};
            const MAX_LOG_BYTES: u64 = 100 * 1024 * 1024;

            let mut file = OpenOptions::new().create(true).append(true).open(&log_path).ok();
            let mut reader = std::io::BufReader::new(stdout);
            // 按字节行原样落盘：中文 Windows 上子进程可能输出 GBK，
            // 按 UTF-8 读行会解码失败截断日志；原始字节交给读取端 lossy 处理
            let mut bytes = Vec::new();
            let mut written_since_check: u64 = 0;

            loop {
                bytes.clear();
                if reader.read_until(b'\n', &mut bytes).unwrap_or(0) == 0 {
                    break;
                }
                let mut need_rotate = false;
                if let Some(ref mut handle) = file {
                    let _ = handle.write_all(&bytes);
                    let _ = handle.flush();
                    written_since_check += bytes.len() as u64;
                    if written_since_check >= 10 * 1024 * 1024 {
                        need_rotate = handle.metadata().map(|m| m.len() > MAX_LOG_BYTES).unwrap_or(false);
                        written_since_check = 0;
                    }
                }
                if need_rotate {
                    file.take();
                    let backup = log_path.with_extension("1.log");
                    let _ = std::fs::remove_file(&backup);
                    let _ = std::fs::rename(&log_path, &backup);
                    file = OpenOptions::new().create(true).append(true).open(&log_path).ok();
                }
            }
            if let Some(ref mut handle) = file {
                let _ = handle.write_all(b"\n--- STDERR ---\n");
                let _ = handle.flush();
            }
            let mut err_reader = std::io::BufReader::new(stderr);
            written_since_check = 0;
            loop {
                bytes.clear();
                if err_reader.read_until(b'\n', &mut bytes).unwrap_or(0) == 0 {
                    break;
                }
                let mut need_rotate = false;
                if let Some(ref mut handle) = file {
                    let _ = handle.write_all(&bytes);
                    let _ = handle.flush();
                    written_since_check += bytes.len() as u64;
                    if written_since_check >= 10 * 1024 * 1024 {
                        need_rotate = handle.metadata().map(|m| m.len() > MAX_LOG_BYTES).unwrap_or(false);
                        written_since_check = 0;
                    }
                }
                if need_rotate {
                    file.take();
                    let backup = log_path.with_extension("1.log");
                    let _ = std::fs::remove_file(&backup);
                    let _ = std::fs::rename(&log_path, &backup);
                    file = OpenOptions::new().create(true).append(true).open(&log_path).ok();
                }
            }
        });

        Ok(pid)
    }
}
