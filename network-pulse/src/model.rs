use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConnectionKind {
    Ethernet,
    WiFi,
    Cellular,
    Vpn,
    Unknown,
}

impl ConnectionKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Ethernet => "Ethernet",
            Self::WiFi => "Wi-Fi",
            Self::Cellular => "Cellular",
            Self::Vpn => "VPN / tunnel",
            Self::Unknown => "Detecting…",
        }
    }
}

#[derive(Clone, Debug)]
pub struct NetworkInfo {
    pub local_ip: String,
    pub public_ip: Option<String>,
    pub interface_name: String,
    pub connection: ConnectionKind,
    pub link_speed_mbps: Option<u64>,
}

impl Default for NetworkInfo {
    fn default() -> Self {
        Self {
            local_ip: "Detecting…".into(),
            public_ip: None,
            interface_name: "Detecting active interface…".into(),
            connection: ConnectionKind::Unknown,
            link_speed_mbps: None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LatencyMethod {
    Icmp,
    Http,
}

impl LatencyMethod {
    pub fn label(self) -> &'static str {
        match self {
            Self::Icmp => "ICMP echo",
            Self::Http => "HTTPS round trip",
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct LatencyStats {
    pub min_ms: Option<f64>,
    pub max_ms: Option<f64>,
    pub avg_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub loss_percent: f64,
    pub received: u32,
    pub sent: u32,
}

impl LatencyStats {
    pub fn average_or_zero(self) -> f64 {
        self.avg_ms.unwrap_or(0.0)
    }
}

#[derive(Clone, Debug)]
pub struct DiagnosticSample {
    pub elapsed: Duration,
    pub rtt_ms: Option<f64>,
    pub stats: LatencyStats,
}

#[derive(Clone, Debug)]
pub struct DiagnosticSummary {
    pub target: String,
    pub method: LatencyMethod,
    pub stats: LatencyStats,
    pub samples: Vec<DiagnosticSample>,
    pub duration: Duration,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SpeedPhase {
    Preparing,
    IdleLatency,
    Download,
    Upload,
    Complete,
    Cancelled,
    Failed,
}

impl SpeedPhase {
    pub fn label(self) -> &'static str {
        match self {
            Self::Preparing => "Preparing",
            Self::IdleLatency => "Idle latency",
            Self::Download => "Download",
            Self::Upload => "Upload",
            Self::Complete => "Complete",
            Self::Cancelled => "Cancelled",
            Self::Failed => "Needs attention",
        }
    }

    pub fn is_active(self) -> bool {
        matches!(
            self,
            Self::Preparing | Self::IdleLatency | Self::Download | Self::Upload
        )
    }
}

#[derive(Clone, Debug)]
pub struct SpeedSample {
    pub phase: SpeedPhase,
    pub elapsed: Duration,
    pub mbps: f64,
    pub latency: LatencyStats,
}

#[derive(Clone, Debug, Default)]
pub struct SpeedSummary {
    pub download_mbps: Option<f64>,
    pub upload_mbps: Option<f64>,
    pub idle_latency: LatencyStats,
    pub download_latency: LatencyStats,
    pub upload_latency: LatencyStats,
    pub server: String,
    pub duration: Duration,
    pub bytes_downloaded: u64,
    pub bytes_uploaded: u64,
}

#[derive(Clone, Debug)]
pub struct TestConfig {
    pub diagnostic_duration: Duration,
    pub diagnostic_interval: Duration,
    pub speed_duration: Duration,
    pub max_connections: usize,
    pub timeout: Duration,
}

impl Default for TestConfig {
    fn default() -> Self {
        Self {
            diagnostic_duration: Duration::from_secs(10),
            diagnostic_interval: Duration::from_millis(500),
            speed_duration: Duration::from_secs(8),
            max_connections: 6,
            timeout: Duration::from_secs(8),
        }
    }
}

impl TestConfig {
    pub fn sanitized(&self) -> Self {
        Self {
            diagnostic_duration: self
                .diagnostic_duration
                .clamp(Duration::from_secs(3), Duration::from_secs(120)),
            diagnostic_interval: self
                .diagnostic_interval
                .clamp(Duration::from_millis(100), Duration::from_secs(5)),
            speed_duration: self
                .speed_duration
                .clamp(Duration::from_secs(4), Duration::from_secs(30)),
            max_connections: self.max_connections.clamp(1, 12),
            timeout: self
                .timeout
                .clamp(Duration::from_secs(2), Duration::from_secs(20)),
        }
    }
}

#[derive(Clone, Debug)]
pub struct ServerEndpoint {
    pub name: String,
    pub base_url: String,
    pub download_path: String,
    pub upload_path: String,
    pub probe_hosts: Vec<String>,
}

impl ServerEndpoint {
    pub fn cloudflare() -> Self {
        Self {
            name: "Cloudflare Anycast".into(),
            base_url: "https://speed.cloudflare.com".into(),
            download_path: "/__down".into(),
            upload_path: "/__up".into(),
            probe_hosts: vec!["1.1.1.1".into(), "1.0.0.1".into()],
        }
    }

    pub fn default_servers() -> Vec<Self> {
        vec![Self::cloudflare()]
    }
}

#[derive(Clone, Debug)]
pub enum AppEvent {
    NetworkInfo(Result<NetworkInfo, String>),
    DiagnosticSample(DiagnosticSample),
    DiagnosticFinished(Result<DiagnosticSummary, String>),
    SpeedPhase(SpeedPhase),
    SpeedSample(SpeedSample),
    SpeedFinished(Result<SpeedSummary, String>),
    Status(String),
}
