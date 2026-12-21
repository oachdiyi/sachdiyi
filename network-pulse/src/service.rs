use crate::model::{
    AppEvent, DiagnosticSample, DiagnosticSummary, LatencyMethod, NetworkInfo, ServerEndpoint,
    SpeedPhase, SpeedSample, SpeedSummary, TestConfig,
};
use crate::net::{check_cancelled, Backend, NetError};
use crate::plan::TestPlan;
use crate::stats::{latency_stats, mbps};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc::Sender, Arc};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone)]
pub struct Service {
    backend: Arc<dyn Backend>,
}

impl Service {
    pub fn new(backend: Arc<dyn Backend>) -> Self {
        Self { backend }
    }

    pub fn spawn_discovery(
        &self,
        events: Sender<AppEvent>,
        cancel: Arc<AtomicBool>,
    ) -> thread::JoinHandle<()> {
        let backend = self.backend.clone();
        thread::spawn(move || {
            let result = discover(&*backend, &cancel);
            let _ = events.send(AppEvent::NetworkInfo(result.map_err(|error| error.message)));
        })
    }

    pub fn spawn_diagnostics(
        &self,
        config: TestConfig,
        events: Sender<AppEvent>,
        cancel: Arc<AtomicBool>,
    ) -> thread::JoinHandle<()> {
        let backend = self.backend.clone();
        thread::spawn(move || {
            let result = run_diagnostics(&*backend, &config.sanitized(), &events, &cancel);
            let _ = events.send(AppEvent::DiagnosticFinished(
                result.map_err(|error| error.message),
            ));
        })
    }

    pub fn spawn_speed_test(
        &self,
        config: TestConfig,
        events: Sender<AppEvent>,
        cancel: Arc<AtomicBool>,
    ) -> thread::JoinHandle<()> {
        let backend = self.backend.clone();
        thread::spawn(move || {
            let result = run_speed_test(&*backend, &config.sanitized(), &events, &cancel);
            match result {
                Ok(summary) => {
                    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::Complete));
                    let _ = events.send(AppEvent::SpeedFinished(Ok(summary)));
                }
                Err(error) if error.message == NetError::cancelled().message => {
                    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::Cancelled));
                    let _ = events.send(AppEvent::SpeedFinished(Err(error.message)));
                }
                Err(error) => {
                    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::Failed));
                    let _ = events.send(AppEvent::SpeedFinished(Err(error.message)));
                }
            }
        })
    }
}

#[derive(Clone, Debug)]
struct Target {
    endpoint: ServerEndpoint,
    host: Option<String>,
    method: LatencyMethod,
}

fn discover(backend: &dyn Backend, cancel: &AtomicBool) -> Result<NetworkInfo, NetError> {
    check_cancelled(cancel)?;
    let mut info = backend.network_info()?;
    info.public_ip = backend.public_ip(Duration::from_secs(5), cancel).ok();
    Ok(info)
}

fn run_diagnostics(
    backend: &dyn Backend,
    config: &TestConfig,
    events: &Sender<AppEvent>,
    cancel: &AtomicBool,
) -> Result<DiagnosticSummary, NetError> {
    let target = select_target(backend, config, cancel)?;
    let _ = events.send(AppEvent::Status(format!(
        "Measuring {} via {}",
        target.host.as_deref().unwrap_or(&target.endpoint.name),
        target.method.label()
    )));
    let started = Instant::now();
    let mut raw_samples = Vec::new();
    let mut samples = Vec::new();
    let mut next_probe = Instant::now();

    while started.elapsed() < config.diagnostic_duration {
        check_cancelled(cancel)?;
        let now = Instant::now();
        if now < next_probe {
            sleep_interruptible(now, next_probe, cancel)?;
            continue;
        }
        let probe_started = Instant::now();
        let rtt = probe_target(
            backend,
            &target,
            config.timeout.min(Duration::from_secs(3)),
            cancel,
        )
        .ok();
        raw_samples.push(rtt);
        let elapsed = started.elapsed();
        let stats = latency_stats(&raw_samples);
        let sample = DiagnosticSample {
            elapsed,
            rtt_ms: rtt,
            stats,
        };
        samples.push(sample.clone());
        let _ = events.send(AppEvent::DiagnosticSample(sample));
        next_probe = probe_started + config.diagnostic_interval;
        if next_probe <= Instant::now() {
            next_probe = Instant::now() + config.diagnostic_interval;
        }
    }

    Ok(DiagnosticSummary {
        target: target.host.unwrap_or(target.endpoint.name),
        method: target.method,
        stats: latency_stats(&raw_samples),
        samples,
        duration: started.elapsed(),
    })
}

fn run_speed_test(
    backend: &dyn Backend,
    config: &TestConfig,
    events: &Sender<AppEvent>,
    cancel: &AtomicBool,
) -> Result<SpeedSummary, NetError> {
    let started = Instant::now();
    let info = backend.network_info().unwrap_or_default();
    let target = select_target(backend, config, cancel)?;
    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::Preparing));
    let _ = events.send(AppEvent::Status(format!(
        "Selected {}",
        target.endpoint.name
    )));

    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::IdleLatency));
    let idle_samples = measure_latency_series(
        backend,
        &target,
        config,
        cancel,
        8,
        Duration::from_millis(180),
        events,
    )?;

    let initial = TestPlan::initial(config);
    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::Download));
    let pilot = run_transfer_phase(
        backend,
        &target,
        TransferSettings {
            kind: TransferKind::Download,
            duration: initial.pilot_duration,
            connections: 1,
            request_bytes: initial.request_bytes,
        },
        config,
        cancel,
        events,
    )?;
    let pilot_mbps = mbps(pilot.bytes, pilot.elapsed);
    let plan = TestPlan::adaptive(
        config,
        info.connection,
        pilot_mbps,
        latency_stats(&idle_samples).avg_ms,
    );
    let _ = events.send(AppEvent::Status(format!(
        "Adapted to {} download / {} upload connections",
        plan.download_connections, plan.upload_connections
    )));

    let download = run_transfer_phase(
        backend,
        &target,
        TransferSettings {
            kind: TransferKind::Download,
            duration: plan.download_duration,
            connections: plan.download_connections,
            request_bytes: plan.request_bytes,
        },
        config,
        cancel,
        events,
    )?;
    let _ = events.send(AppEvent::SpeedPhase(SpeedPhase::Upload));
    let upload = run_transfer_phase(
        backend,
        &target,
        TransferSettings {
            kind: TransferKind::Upload,
            duration: plan.upload_duration,
            connections: plan.upload_connections,
            request_bytes: plan.request_bytes,
        },
        config,
        cancel,
        events,
    )?;

    Ok(SpeedSummary {
        download_mbps: Some(mbps(download.bytes, download.elapsed)),
        upload_mbps: Some(mbps(upload.bytes, upload.elapsed)),
        idle_latency: latency_stats(&idle_samples),
        download_latency: latency_stats(&download.latency_samples),
        upload_latency: latency_stats(&upload.latency_samples),
        server: format!(
            "{} · {}",
            target.endpoint.name,
            target.host.as_deref().unwrap_or("HTTPS")
        ),
        duration: started.elapsed(),
        bytes_downloaded: pilot.bytes.saturating_add(download.bytes),
        bytes_uploaded: upload.bytes,
    })
}

fn select_target(
    backend: &dyn Backend,
    config: &TestConfig,
    cancel: &AtomicBool,
) -> Result<Target, NetError> {
    let mut best: Option<(f64, Target)> = None;
    let mut last_error = None;
    for endpoint in ServerEndpoint::default_servers() {
        for host in &endpoint.probe_hosts {
            check_cancelled(cancel)?;
            match backend.ping(host, config.timeout.min(Duration::from_secs(2)), cancel) {
                Ok(rtt) => {
                    let target = Target {
                        endpoint: endpoint.clone(),
                        host: Some(host.clone()),
                        method: LatencyMethod::Icmp,
                    };
                    if best.as_ref().is_none_or(|(best_rtt, _)| rtt < *best_rtt) {
                        best = Some((rtt, target));
                    }
                }
                Err(error) if error.message == NetError::cancelled().message => return Err(error),
                Err(error) => last_error = Some(error),
            }
        }
        if best.is_none() {
            check_cancelled(cancel)?;
            match backend.http_ping(
                &endpoint,
                config.timeout.min(Duration::from_secs(3)),
                cancel,
            ) {
                Ok(rtt) => {
                    best = Some((
                        rtt,
                        Target {
                            endpoint,
                            host: None,
                            method: LatencyMethod::Http,
                        },
                    ));
                }
                Err(error) if error.message == NetError::cancelled().message => return Err(error),
                Err(error) => last_error = Some(error),
            }
        }
    }
    best.map(|(_, target)| target).ok_or_else(|| {
        last_error.unwrap_or_else(|| NetError::new("No reachable latency or speed-test endpoint"))
    })
}

fn probe_target(
    backend: &dyn Backend,
    target: &Target,
    timeout: Duration,
    cancel: &AtomicBool,
) -> Result<f64, NetError> {
    match target.method {
        LatencyMethod::Icmp => {
            backend.ping(target.host.as_deref().unwrap_or("1.1.1.1"), timeout, cancel)
        }
        LatencyMethod::Http => backend.http_ping(&target.endpoint, timeout, cancel),
    }
}

fn measure_latency_series(
    backend: &dyn Backend,
    target: &Target,
    config: &TestConfig,
    cancel: &AtomicBool,
    count: usize,
    interval: Duration,
    events: &Sender<AppEvent>,
) -> Result<Vec<Option<f64>>, NetError> {
    let mut samples = Vec::with_capacity(count);
    for index in 0..count {
        check_cancelled(cancel)?;
        let rtt = probe_target(
            backend,
            target,
            config.timeout.min(Duration::from_secs(3)),
            cancel,
        )
        .ok();
        samples.push(rtt);
        let stats = latency_stats(&samples);
        let _ = events.send(AppEvent::SpeedSample(SpeedSample {
            phase: SpeedPhase::IdleLatency,
            elapsed: Duration::from_millis(index as u64 * interval.as_millis() as u64),
            mbps: 0.0,
            latency: stats,
        }));
        if index + 1 < count {
            sleep_interruptible(Instant::now(), Instant::now() + interval, cancel)?;
        }
    }
    Ok(samples)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TransferKind {
    Download,
    Upload,
}

#[derive(Clone, Copy)]
struct TransferSettings {
    kind: TransferKind,
    duration: Duration,
    connections: usize,
    request_bytes: u64,
}

#[derive(Debug)]
struct PhaseResult {
    bytes: u64,
    elapsed: Duration,
    latency_samples: Vec<Option<f64>>,
}

fn run_transfer_phase(
    backend: &dyn Backend,
    target: &Target,
    settings: TransferSettings,
    config: &TestConfig,
    cancel: &AtomicBool,
    events: &Sender<AppEvent>,
) -> Result<PhaseResult, NetError> {
    let TransferSettings {
        kind,
        duration,
        connections,
        request_bytes,
    } = settings;
    check_cancelled(cancel)?;
    let phase = match kind {
        TransferKind::Download => SpeedPhase::Download,
        TransferKind::Upload => SpeedPhase::Upload,
    };
    let _ = events.send(AppEvent::SpeedPhase(phase));
    let started = Instant::now();
    let progress = Arc::new(AtomicU64::new(0));
    let phase_cancel = Arc::new(AtomicBool::new(false));
    let mut latency_samples = Vec::new();
    let mut last_probe = Instant::now() - Duration::from_secs(1);
    let mut last_emit = Instant::now() - Duration::from_millis(250);
    let mut worker_errors = Vec::new();

    thread::scope(|scope| {
        let mut workers = Vec::with_capacity(connections);
        for _ in 0..connections {
            let endpoint = &target.endpoint;
            let phase_cancel = phase_cancel.clone();
            let progress = progress.clone();
            workers.push(scope.spawn(move || {
                transfer_worker(
                    backend,
                    endpoint,
                    kind,
                    request_bytes,
                    config.timeout,
                    &phase_cancel,
                    &progress,
                )
            }));
        }

        while started.elapsed() < duration {
            if cancel.load(Ordering::Relaxed) {
                phase_cancel.store(true, Ordering::Relaxed);
                break;
            }
            if last_probe.elapsed() >= Duration::from_millis(650) && latency_samples.len() < 24 {
                let rtt = probe_target(
                    backend,
                    target,
                    config.timeout.min(Duration::from_millis(1_500)),
                    cancel,
                )
                .ok();
                latency_samples.push(rtt);
                last_probe = Instant::now();
            }
            if last_emit.elapsed() >= Duration::from_millis(200) {
                let elapsed = started.elapsed();
                let _ = events.send(AppEvent::SpeedSample(SpeedSample {
                    phase,
                    elapsed,
                    mbps: mbps(progress.load(Ordering::Relaxed), elapsed),
                    latency: latency_stats(&latency_samples),
                }));
                last_emit = Instant::now();
            }
            thread::sleep(Duration::from_millis(40));
        }
        phase_cancel.store(true, Ordering::Relaxed);
        for worker in workers {
            match worker.join() {
                Ok(Ok(())) => {}
                Ok(Err(error)) if error.message == NetError::cancelled().message => {}
                Ok(Err(error)) => worker_errors.push(error.message),
                Err(_) => worker_errors.push("A transfer worker stopped unexpectedly".into()),
            }
        }
    });

    if cancel.load(Ordering::Relaxed) {
        return Err(NetError::cancelled());
    }
    let elapsed = started.elapsed();
    let bytes = progress.load(Ordering::Relaxed);
    let _ = events.send(AppEvent::SpeedSample(SpeedSample {
        phase,
        elapsed,
        mbps: mbps(bytes, elapsed),
        latency: latency_stats(&latency_samples),
    }));
    if let Some(error) = worker_errors
        .iter()
        .find(|error| error.contains("HTTP 429"))
    {
        return Err(NetError::new(error.to_string()));
    }
    if bytes == 0 {
        return Err(NetError::new(
            worker_errors
                .into_iter()
                .next()
                .unwrap_or_else(|| "The endpoint returned no transfer data".into()),
        ));
    }
    if let Some(error) = worker_errors.first() {
        let _ = events.send(AppEvent::Status(format!(
            "Partial transfer result: {error}"
        )));
    }
    Ok(PhaseResult {
        bytes,
        elapsed,
        latency_samples,
    })
}

fn transfer_worker(
    backend: &dyn Backend,
    endpoint: &ServerEndpoint,
    kind: TransferKind,
    request_bytes: u64,
    timeout: Duration,
    cancel: &AtomicBool,
    progress: &AtomicU64,
) -> Result<(), NetError> {
    let mut empty_responses = 0;
    loop {
        check_cancelled(cancel)?;
        let result = match kind {
            TransferKind::Download => {
                backend.download(endpoint, request_bytes, timeout, cancel, progress)
            }
            TransferKind::Upload => {
                backend.upload(endpoint, request_bytes, timeout, cancel, progress)
            }
        };
        match result {
            Ok(0) => {
                empty_responses += 1;
                if empty_responses >= 3 {
                    return Err(NetError::new("The endpoint returned an empty response"));
                }
                thread::sleep(Duration::from_millis(30));
            }
            Ok(_) => empty_responses = 0,
            Err(error) if error.message == NetError::cancelled().message => return Err(error),
            Err(error) => return Err(error),
        }
        if cancel.load(Ordering::Relaxed) {
            return Err(NetError::cancelled());
        }
    }
}

fn sleep_interruptible(start: Instant, end: Instant, cancel: &AtomicBool) -> Result<(), NetError> {
    loop {
        check_cancelled(cancel)?;
        let now = Instant::now();
        if now >= end || now.duration_since(start) > Duration::from_secs(120) {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(25).min(end.saturating_duration_since(now)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ConnectionKind;
    use std::sync::Mutex;

    struct FakeBackend {
        ping_result: Mutex<Option<Result<f64, NetError>>>,
        fail_transfers: AtomicBool,
    }

    impl FakeBackend {
        fn new() -> Self {
            Self {
                ping_result: Mutex::new(Some(Ok(12.0))),
                fail_transfers: AtomicBool::new(false),
            }
        }
    }

    impl Backend for FakeBackend {
        fn network_info(&self) -> Result<NetworkInfo, NetError> {
            Ok(NetworkInfo {
                connection: ConnectionKind::Ethernet,
                ..NetworkInfo::default()
            })
        }

        fn public_ip(&self, _timeout: Duration, _cancel: &AtomicBool) -> Result<String, NetError> {
            Ok("203.0.113.10".into())
        }

        fn ping(
            &self,
            _target: &str,
            _timeout: Duration,
            cancel: &AtomicBool,
        ) -> Result<f64, NetError> {
            check_cancelled(cancel)?;
            self.ping_result.lock().unwrap().clone().unwrap()
        }

        fn http_ping(
            &self,
            _endpoint: &ServerEndpoint,
            _timeout: Duration,
            cancel: &AtomicBool,
        ) -> Result<f64, NetError> {
            check_cancelled(cancel)?;
            Ok(20.0)
        }

        fn download(
            &self,
            _endpoint: &ServerEndpoint,
            requested_bytes: u64,
            _timeout: Duration,
            cancel: &AtomicBool,
            progress: &AtomicU64,
        ) -> Result<u64, NetError> {
            check_cancelled(cancel)?;
            if self.fail_transfers.load(Ordering::Relaxed) {
                return Err(NetError::new("simulated transport failure"));
            }
            thread::sleep(Duration::from_millis(2));
            progress.fetch_add(requested_bytes, Ordering::Relaxed);
            Ok(requested_bytes)
        }

        fn upload(
            &self,
            _endpoint: &ServerEndpoint,
            requested_bytes: u64,
            _timeout: Duration,
            cancel: &AtomicBool,
            progress: &AtomicU64,
        ) -> Result<u64, NetError> {
            self.download(_endpoint, requested_bytes, _timeout, cancel, progress)
        }
    }

    #[test]
    fn diagnostics_report_real_sample_statistics() {
        let backend = FakeBackend::new();
        let config = TestConfig {
            diagnostic_duration: Duration::from_millis(220),
            diagnostic_interval: Duration::from_millis(100),
            timeout: Duration::from_millis(100),
            ..TestConfig::default()
        };
        let (sender, receiver) = std::sync::mpsc::channel();
        let cancel = AtomicBool::new(false);
        let summary = run_diagnostics(&backend, &config, &sender, &cancel).unwrap();
        assert_eq!(summary.stats.received, summary.stats.sent);
        assert!(summary.stats.received >= 2);
        assert!(summary
            .samples
            .iter()
            .all(|sample| sample.rtt_ms == Some(12.0)));
        drop(sender);
        assert!(receiver
            .try_iter()
            .any(|event| matches!(event, AppEvent::DiagnosticSample(_))));
    }

    #[test]
    fn cancellation_stops_diagnostics() {
        let backend = FakeBackend::new();
        let config = TestConfig {
            diagnostic_duration: Duration::from_secs(10),
            diagnostic_interval: Duration::from_millis(100),
            ..TestConfig::default()
        };
        let (sender, _receiver) = std::sync::mpsc::channel();
        let cancel = AtomicBool::new(true);
        assert_eq!(
            run_diagnostics(&backend, &config, &sender, &cancel)
                .unwrap_err()
                .message,
            "Test cancelled"
        );
    }

    #[test]
    fn selects_https_when_icmp_is_blocked() {
        let backend = FakeBackend::new();
        *backend.ping_result.lock().unwrap() = Some(Err(NetError::new("ICMP blocked")));
        let cancel = AtomicBool::new(false);
        let target = select_target(&backend, &TestConfig::default(), &cancel).unwrap();
        assert_eq!(target.method, LatencyMethod::Http);
        assert_eq!(target.host, None);
    }

    #[test]
    fn transfer_phase_counts_bytes_and_loaded_latency() {
        let backend = FakeBackend::new();
        let target = Target {
            endpoint: ServerEndpoint::cloudflare(),
            host: Some("1.1.1.1".into()),
            method: LatencyMethod::Icmp,
        };
        let (sender, _receiver) = std::sync::mpsc::channel();
        let cancel = AtomicBool::new(false);
        let result = run_transfer_phase(
            &backend,
            &target,
            TransferSettings {
                kind: TransferKind::Download,
                duration: Duration::from_millis(120),
                connections: 2,
                request_bytes: 1024,
            },
            &TestConfig::default(),
            &cancel,
            &sender,
        )
        .unwrap();
        assert!(result.bytes > 0);
        assert!(result.elapsed >= Duration::from_millis(100));
        assert!(!result.latency_samples.is_empty());
    }

    #[test]
    fn failed_transfer_never_returns_a_speed() {
        let backend = FakeBackend::new();
        backend.fail_transfers.store(true, Ordering::Relaxed);
        let target = Target {
            endpoint: ServerEndpoint::cloudflare(),
            host: Some("1.1.1.1".into()),
            method: LatencyMethod::Icmp,
        };
        let (sender, _receiver) = std::sync::mpsc::channel();
        let cancel = AtomicBool::new(false);
        let result = run_transfer_phase(
            &backend,
            &target,
            TransferSettings {
                kind: TransferKind::Upload,
                duration: Duration::from_millis(80),
                connections: 1,
                request_bytes: 1024,
            },
            &TestConfig::default(),
            &cancel,
            &sender,
        );
        assert!(result.is_err());
    }

    #[test]
    fn cancelled_transfer_stops_before_measuring() {
        let backend = FakeBackend::new();
        let target = Target {
            endpoint: ServerEndpoint::cloudflare(),
            host: Some("1.1.1.1".into()),
            method: LatencyMethod::Icmp,
        };
        let (sender, _receiver) = std::sync::mpsc::channel();
        let cancel = AtomicBool::new(true);
        let result = run_transfer_phase(
            &backend,
            &target,
            TransferSettings {
                kind: TransferKind::Download,
                duration: Duration::from_secs(1),
                connections: 1,
                request_bytes: 1024,
            },
            &TestConfig::default(),
            &cancel,
            &sender,
        );
        assert_eq!(result.unwrap_err().message, "Test cancelled");
    }
}
