//! 任务调度：按资源类别互斥，取代原来「单一日志令牌 + 直接报错」的做法。
//!
//! ## 为什么是类别互斥，而不是内存账本
//! - 账本需要「每类任务的峰值内存」，而这些常量还没按真机标定（见 resources.rs
//!   里的 CONVERT_MB_PER_SEC 等）。估不准的账本会产生两类比现在更糟的故障：
//!   误拒（明明跑得下却不给跑）和泄漏（进程崩了不还额度，之后永久阻塞）。
//! - 参数已经由 `resources.rs` 按**实时可用内存**下发：前一个任务在吃内存时，
//!   后启动的任务自然拿到更小的分段。任务之间已有软退让，缺的是「谁和谁不能
//!   同时跑」这条硬约束，而不是精确的 MB 核算。
//!
//! ## 三个槽位
//! - `Accelerator`：MPS / CUDA 大户（训练、歌声分离、声音转换、一键翻唱）。
//!   同时只允许 1 个——它们都要独占显存/统一内存预算。
//! - `CpuHeavy`：多进程 CPU 与磁盘 IO 阶段（预处理、F0 提取、特征提取、索引训练、
//!   索引缓存、ONNX 导出）。同时只允许 1 个，但**可以与 Accelerator 并行**：
//!   一个吃核与 IO，一个吃算力，且都在启动时按当时的可用内存取值。
//! - `Realtime`：直播。硬实时链路（100ms 级 hop 预算 + 最高线程 QoS），
//!   与上面两类完全互斥。
//!
//! ## 有意不纳入的任务
//! `merge_audio`、`import_model`、模型下载属于轻量或已有自己的串行机制（下载走
//! `ModelDownloader::gate`）。把它们塞进 `CpuHeavy` 只会在训练预处理期间误拒
//! 用户的正常操作，拿不到任何保护收益。

use std::sync::Arc;
use tokio::sync::{Mutex, RwLock};

/// 直播引擎生命周期阶段。
///
/// 配合 `live_singing_stop` 确保 start/stop 在任意阶段都能收敛：
/// `Idle → Starting → Running → Stopping → Idle`
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LivePhase {
    Idle,
    Starting,
    Running,
    Stopping,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskKind {
    Train,
    Uvr,
    Infer,
    Cover,
    Preprocess,
    ExtractF0,
    ExtractFeature,
    TrainIndex,
    IndexCache,
    OnnxExport,
    Live,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskClass {
    Accelerator,
    CpuHeavy,
    Realtime,
}

impl TaskKind {
    pub fn class(self) -> TaskClass {
        match self {
            TaskKind::Train | TaskKind::Uvr | TaskKind::Infer | TaskKind::Cover => TaskClass::Accelerator,
            TaskKind::Preprocess
            | TaskKind::ExtractF0
            | TaskKind::ExtractFeature
            | TaskKind::TrainIndex
            | TaskKind::IndexCache
            | TaskKind::OnnxExport => TaskClass::CpuHeavy,
            TaskKind::Live => TaskClass::Realtime,
        }
    }

    /// 占用者的展示名，直接拼进给用户的冲突提示。
    pub fn label(self) -> &'static str {
        match self {
            TaskKind::Train => "模型训练",
            TaskKind::Uvr => "歌声分离",
            TaskKind::Infer => "声音转换",
            TaskKind::Cover => "一键翻唱",
            TaskKind::Preprocess => "数据预处理",
            TaskKind::ExtractF0 => "音高提取",
            TaskKind::ExtractFeature => "特征提取",
            TaskKind::TrainIndex => "索引训练",
            TaskKind::IndexCache => "索引缓存",
            TaskKind::OnnxExport => "ONNX 导出",
            TaskKind::Live => "实时直播",
        }
    }

    /// 发起同类操作时的动作文案，用于「做 X 前先等 Y」。
    fn action(self) -> &'static str {
        match self {
            TaskKind::Train => "开始训练",
            TaskKind::Uvr => "进行歌声分离",
            TaskKind::Infer => "进行声音转换",
            TaskKind::Cover => "生成翻唱",
            TaskKind::Preprocess => "开始数据预处理",
            TaskKind::ExtractF0 => "开始音高提取",
            TaskKind::ExtractFeature => "开始特征提取",
            TaskKind::TrainIndex => "开始索引训练",
            TaskKind::IndexCache => "重建索引缓存",
            TaskKind::OnnxExport => "导出 ONNX",
            TaskKind::Live => "开始直播",
        }
    }

    /// 僵尸槽位自愈用的进程特征。
    ///
    /// 训练与三个 CPU 阶段都是脱管子进程（`run_detached*` + 前端轮询），命令本身
    /// 几秒就返回，槽位却必须活到进程结束。这类槽位无法靠代码路径释放，只能靠
    /// 「进程还在不在」判定：进程已退出就视为过期，由下一次抢占或 `busy_task`
    /// 回收。用脚本名匹配足够——同一阶段本身已被互斥，不会有两个同名进程并存。
    fn stale_probe(self) -> Option<&'static str> {
        match self {
            TaskKind::Train => Some("train.py"),
            TaskKind::Preprocess => Some("preprocess_optimized.py"),
            TaskKind::ExtractF0 => Some("extract_f0_print.py"),
            TaskKind::ExtractFeature => Some("extract_feature_print.py"),
            _ => None,
        }
    }
}

/// 槽位持有者：除了任务类型还带一个代次标识。
///
/// 代次是必需的——训练进程是脱管的，负责收尾的后台监视器会在很久之后才释放槽位。
/// 若只按 TaskKind 匹配，用户「取消训练 → 立刻重开训练」时，上一轮的监视器就会
/// 把新一轮的槽位误清掉，导致两个训练同时跑。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Holder {
    kind: TaskKind,
    token: u64,
}

fn next_token() -> u64 {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}

/// 三类槽位的持有者表。可 Clone（内部全是 Arc），便于交给后台监视任务释放。
#[derive(Clone)]
pub struct TaskScheduler {
    accelerator: Arc<Mutex<Option<Holder>>>,
    cpu_heavy: Arc<Mutex<Option<Holder>>>,
    live: Arc<RwLock<LivePhase>>,
}

impl TaskScheduler {
    /// `live` 复用 AppState 里已有的直播阶段状态，避免出现第二个真相源。
    pub fn new(live: Arc<RwLock<LivePhase>>) -> Self {
        Self {
            accelerator: Arc::new(Mutex::new(None)),
            cpu_heavy: Arc::new(Mutex::new(None)),
            live,
        }
    }

    fn slot(&self, class: TaskClass) -> Option<&Arc<Mutex<Option<Holder>>>> {
        match class {
            TaskClass::Accelerator => Some(&self.accelerator),
            TaskClass::CpuHeavy => Some(&self.cpu_heavy),
            TaskClass::Realtime => None,
        }
    }

    /// 抢占槽位并返回本次占用的代次（token）。
    pub async fn try_acquire(&self, kind: TaskKind) -> Result<u64, String> {
        // 直播独占：任何重任务都不能在直播期间启动
        if kind != TaskKind::Live && *self.live.read().await != LivePhase::Idle {
            return Err(format!(
                "实时直播正在进行中，请先停止直播再{}。",
                kind.action()
            ));
        }

        let class = kind.class();

        // 启动直播要求其它两类都空闲
        if kind == TaskKind::Live {
            if let Some(busy) = self.busy_task().await {
                return Err(format!(
                    "系统当前有任务正在运行: [{}]，请等待其完成或先停止该任务再开始直播。\
                     （训练/分离等任务可以之后开启，但直播需要保证实时链路的稳定）",
                    busy.label()
                ));
            }
            return Ok(0);
        }

        let slot = self.slot(class).expect("非 Realtime 任务必有对应槽位");
        let mut guard = slot.lock().await;
        if let Some(current) = *guard {
            // 脱管进程留下的过期锁：进程已经不在就直接回收，不要把用户永久挡在门外
            if Self::is_stale(current.kind) {
                log::warn!("[调度] {} 的进程已退出，回收过期槽位", current.kind.label());
                *guard = None;
            } else {
                return Err(format!(
                    "系统当前有任务正在运行: [{}]，请等待其完成再{}。",
                    current.kind.label(),
                    kind.action()
                ));
            }
        }
        let token = next_token();
        *guard = Some(Holder { kind, token });
        Ok(token)
    }

    /// 抢占槽位并返回守卫。
    ///
    /// 占位发生在函数入口，因此调用方中途任何 `return Err` 都必须能自动归还——
    /// 交给 `TaskSlot` 的 Drop，而不是靠人肉在每个错误分支里补 release。
    /// （旧实现是"先检查、准备工作完再设令牌"，两步之间没有持锁，连点两次能同时起两个训练。）
    pub async fn acquire(&self, kind: TaskKind) -> Result<TaskSlot, String> {
        let token = self.try_acquire(kind).await?;
        Ok(TaskSlot {
            scheduler: self.clone(),
            kind,
            token,
        })
    }

    /// 按代次精确归还：只有槽位里的持有者与 (kind, token) 完全一致时才清。
    pub async fn release(&self, kind: TaskKind, token: u64) {
        if kind.class() == TaskClass::Realtime {
            return; // 直播的占用状态由 live_singing_phase 表示
        }
        if let Some(slot) = self.slot(kind.class()) {
            let mut guard = slot.lock().await;
            if matches!(*guard, Some(h) if h.kind == kind && h.token == token) {
                *guard = None;
            }
        }
    }

    /// 无条件归还某个类型的槽位。
    ///
    /// 仅供「用户主动取消」这类确定要终止该任务的入口使用；正常结束路径请用
    /// `release(kind, token)` 或守卫，以免误清后来者的槽位。
    pub async fn release_kind(&self, kind: TaskKind) {
        if let Some(slot) = self.slot(kind.class()) {
            let mut guard = slot.lock().await;
            if guard.map(|h| h.kind) == Some(kind) {
                *guard = None;
            }
        }
    }

    /// 只读：当前是否有重任务在跑（供删除模型、迁移目录、回收产物等门禁使用）。
    pub async fn is_busy(&self) -> bool {
        self.busy_task().await.is_some()
    }

    /// 只读：占用者的展示名；空闲时 None。
    pub async fn busy_label(&self) -> Option<String> {
        self.busy_task().await.map(|k| k.label().to_string())
    }

    /// 只读：第一个仍然存活的占用者（已退出的过期锁不算占用）。
    pub async fn busy_task(&self) -> Option<TaskKind> {
        if *self.live.read().await != LivePhase::Idle {
            return Some(TaskKind::Live);
        }
        for slot in [&self.accelerator, &self.cpu_heavy] {
            let guard = slot.lock().await;
            if let Some(holder) = *guard {
                if !Self::is_stale(holder.kind) {
                    return Some(holder.kind);
                }
            }
        }
        None
    }

    fn is_stale(kind: TaskKind) -> bool {
        match kind.stale_probe() {
            Some(pattern) => !crate::process_killer::is_process_running(pattern),
            None => false,
        }
    }
}

/// 槽位守卫：离开作用域自动归还，除非显式 `detach` 把责任交给后台监视任务。
pub struct TaskSlot {
    scheduler: TaskScheduler,
    kind: TaskKind,
    token: u64,
}

impl TaskSlot {
    /// 显式归还（用于命令内部就能判定结束的任务）。
    pub async fn release(self) {
        self.scheduler.release(self.kind, self.token).await;
    }

    /// 交给后台监视器归还。训练是脱管子进程，命令本身会先返回，
    /// 槽位必须活到进程真正结束；此后若监视器异常退出，靠 `is_stale` 在下次
    /// 抢占时回收（Train 带了进程特征，不会永久卡死调度）。
    pub fn detach(self) -> DetachedSlot {
        let detached = DetachedSlot {
            scheduler: self.scheduler.clone(),
            kind: self.kind,
            token: self.token,
        };
        std::mem::forget(self);
        detached
    }
}

/// 已移交的槽位：由后台任务负责归还，同样带代次，不会误清新一轮的占用。
pub struct DetachedSlot {
    scheduler: TaskScheduler,
    kind: TaskKind,
    token: u64,
}

impl DetachedSlot {
    pub async fn release(self) {
        self.scheduler.release(self.kind, self.token).await;
    }
}

impl Drop for TaskSlot {
    fn drop(&mut self) {
        let Some(slot) = self.scheduler.slot(self.kind.class()) else {
            return;
        };
        // Drop 里不能阻塞 runtime：try_lock 拿不到就放弃，残留槽位由 is_stale 兜底
        if let Ok(mut guard) = slot.try_lock() {
            if matches!(*guard, Some(h) if h.kind == self.kind && h.token == self.token) {
                *guard = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scheduler() -> TaskScheduler {
        TaskScheduler::new(Arc::new(RwLock::new(LivePhase::Idle)))
    }

    #[tokio::test]
    async fn accelerator_tasks_are_mutually_exclusive() {
        let s = scheduler();
        s.try_acquire(TaskKind::Uvr).await.unwrap();
        let err = s.try_acquire(TaskKind::Infer).await.unwrap_err();
        assert!(err.contains("歌声分离"), "提示里要带上占用者: {}", err);
    }

    #[tokio::test]
    async fn cpu_stage_can_run_alongside_accelerator() {
        let s = scheduler();
        s.try_acquire(TaskKind::Infer).await.unwrap();
        // 预处理是 CPU/IO 阶段，应该允许与加速器任务并行（这正是「别浪费机器」的部分）。
        // 这里用不带进程特征的 CPU 任务，否则本机没跑那些脚本时会被 `is_stale`
        // 当成过期槽位回收，测不到并行关系。
        s.try_acquire(TaskKind::OnnxExport).await.unwrap();
        // 但两个 CPU 重活不能叠加
        assert!(s.try_acquire(TaskKind::IndexCache).await.is_err());
    }

    #[tokio::test]
    async fn live_is_exclusive_both_ways() {
        let live = Arc::new(RwLock::new(LivePhase::Idle));
        let s = TaskScheduler::new(live.clone());
        s.try_acquire(TaskKind::Live).await.unwrap();
        *live.write().await = LivePhase::Running;
        // 直播期间不能起转换
        let err = s.try_acquire(TaskKind::Infer).await.unwrap_err();
        assert!(err.contains("直播"), "提示要指向直播: {}", err);

        // 反向：有加速器任务在跑时不能起直播
        let live2 = Arc::new(RwLock::new(LivePhase::Idle));
        let s2 = TaskScheduler::new(live2);
        s2.try_acquire(TaskKind::Cover).await.unwrap();
        assert!(s2.try_acquire(TaskKind::Live).await.is_err());
    }

    #[tokio::test]
    async fn wrong_generation_release_does_not_free_slot() {
        let s = scheduler();
        let slot = s.acquire(TaskKind::Uvr).await.unwrap();
        // 另一轮（例如上一遍训练的后台监视器）拿着过期代次来释放，不能生效
        s.release(TaskKind::Uvr, 999_999).await;
        assert!(s.is_busy().await);
        // 但用户主动取消可以强制回收
        s.release_kind(TaskKind::Uvr).await;
        assert!(!s.is_busy().await);
        drop(slot);
    }

    #[tokio::test]
    async fn guard_releases_on_drop_and_detach_keeps_slot() {
        let s = scheduler();
        {
            let slot = s.acquire(TaskKind::Cover).await.unwrap();
            slot.release().await;
        }
        assert!(!s.is_busy().await);

        // 未显式释放的守卫在离开作用域时自动归还（错误返回路径靠这个兜底）
        {
            let _slot = s.acquire(TaskKind::OnnxExport).await.unwrap();
        }
        assert!(!s.is_busy().await);

        // detach 之后守卫不再自动释放，必须等 DetachedSlot 自己 release。
        // 用不带进程特征的任务：预处理 / F0 这类脱管阶段会被 `is_stale` 按
        // 「本机是否有对应进程」判定，测试机没在跑这些脚本时槽位会被直接回收，
        // 断言就跟着机器状态摇摆，测不到 detach 语义本身。
        let detached = s.acquire(TaskKind::Infer).await.unwrap().detach();
        assert!(s.try_acquire(TaskKind::Cover).await.is_err());
        detached.release().await;
        assert!(s.try_acquire(TaskKind::Cover).await.is_ok());
    }

    #[tokio::test]
    async fn dead_training_process_lock_is_reclaimed() {
        // 训练是脱管任务：进程已经不在了（测试机上必然没有 train.py），
        // 遗留槽位必须能被下一个任务回收，否则一次崩溃就会永久锁死调度
        let s = scheduler();
        s.try_acquire(TaskKind::Train).await.unwrap();
        assert!(s.try_acquire(TaskKind::Uvr).await.is_ok());
    }

    #[tokio::test]
    async fn busy_label_reports_holder() {
        let s = scheduler();
        assert_eq!(s.busy_label().await, None);
        s.try_acquire(TaskKind::Cover).await.unwrap();
        assert_eq!(s.busy_label().await.as_deref(), Some("一键翻唱"));
    }
}
