use crate::model::{ConnectionKind, TestConfig};
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct TestPlan {
    pub pilot_duration: Duration,
    pub download_duration: Duration,
    pub upload_duration: Duration,
    pub download_connections: usize,
    pub upload_connections: usize,
    pub request_bytes: u64,
}

impl TestPlan {
    pub fn initial(config: &TestConfig) -> Self {
        Self {
            pilot_duration: Duration::from_millis(1_500),
            download_duration: config.speed_duration,
            upload_duration: config.speed_duration,
            download_connections: 1,
            upload_connections: 1,
            request_bytes: 8 * 1024 * 1024,
        }
    }

    pub fn adaptive(
        config: &TestConfig,
        connection: ConnectionKind,
        pilot_mbps: f64,
        latency_ms: Option<f64>,
    ) -> Self {
        let config = config.sanitized();
        let bandwidth = if pilot_mbps.is_finite() {
            pilot_mbps.max(0.0)
        } else {
            0.0
        };
        let latency_penalty = match latency_ms {
            Some(value) if value > 150.0 => 0.55,
            Some(value) if value > 80.0 => 0.75,
            _ => 1.0,
        };
        let interface_cap = match connection {
            ConnectionKind::Cellular => 2,
            ConnectionKind::WiFi => 4,
            ConnectionKind::Vpn => 3,
            ConnectionKind::Ethernet | ConnectionKind::Unknown => config.max_connections,
        };
        let bandwidth_connections = if bandwidth < 2.0 {
            1
        } else if bandwidth < 10.0 {
            2
        } else if bandwidth < 40.0 {
            3
        } else if bandwidth < 120.0 {
            4
        } else {
            6
        };
        let download_connections = ((bandwidth_connections as f64 * latency_penalty).round()
            as usize)
            .clamp(1, interface_cap.min(config.max_connections));
        let upload_connections = (download_connections / 2)
            .max(1)
            .min(interface_cap.min(config.max_connections));
        let duration_factor = if bandwidth < 5.0 {
            0.75
        } else if bandwidth > 150.0 {
            1.25
        } else {
            1.0
        };
        let download_duration = mul_duration(config.speed_duration, duration_factor)
            .clamp(Duration::from_secs(4), Duration::from_secs(30));
        let upload_duration = mul_duration(
            config.speed_duration,
            if bandwidth < 5.0 { 0.8 } else { 1.0 },
        )
        .clamp(Duration::from_secs(4), Duration::from_secs(30));
        let desired_bytes = (bandwidth * 1_000_000.0 / 8.0 * download_duration.as_secs_f64()
            / download_connections.max(1) as f64
            * 1.35) as u64;
        let request_bytes = desired_bytes.clamp(4 * 1024 * 1024, 64 * 1024 * 1024);

        Self {
            pilot_duration: Duration::from_millis(1_500),
            download_duration,
            upload_duration,
            download_connections,
            upload_connections,
            request_bytes,
        }
    }
}

fn mul_duration(duration: Duration, factor: f64) -> Duration {
    Duration::from_secs_f64(duration.as_secs_f64() * factor)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slow_links_use_less_concurrency() {
        let plan = TestPlan::adaptive(
            &TestConfig::default(),
            ConnectionKind::WiFi,
            1.0,
            Some(20.0),
        );
        assert_eq!(plan.download_connections, 1);
        assert_eq!(plan.upload_connections, 1);
        assert!(plan.request_bytes >= 4 * 1024 * 1024);
    }

    #[test]
    fn fast_ethernet_scales_up_within_cap() {
        let config = TestConfig {
            max_connections: 6,
            ..TestConfig::default()
        };
        let plan = TestPlan::adaptive(&config, ConnectionKind::Ethernet, 500.0, Some(12.0));
        assert_eq!(plan.download_connections, 6);
        assert!(plan.upload_connections >= 1);
        assert!(plan.request_bytes <= 64 * 1024 * 1024);
    }

    #[test]
    fn high_latency_reduces_parallelism() {
        let config = TestConfig {
            max_connections: 8,
            ..TestConfig::default()
        };
        let plan = TestPlan::adaptive(&config, ConnectionKind::Ethernet, 100.0, Some(200.0));
        assert!(plan.download_connections <= 3);
    }

    #[test]
    fn config_limits_are_enforced() {
        let config = TestConfig {
            diagnostic_duration: Duration::from_secs(1),
            diagnostic_interval: Duration::from_millis(1),
            speed_duration: Duration::from_secs(100),
            max_connections: 99,
            timeout: Duration::from_secs(1),
        };
        let clean = config.sanitized();
        assert_eq!(clean.diagnostic_duration, Duration::from_secs(3));
        assert_eq!(clean.diagnostic_interval, Duration::from_millis(100));
        assert_eq!(clean.speed_duration, Duration::from_secs(30));
        assert_eq!(clean.max_connections, 12);
        assert_eq!(clean.timeout, Duration::from_secs(2));
    }
}
