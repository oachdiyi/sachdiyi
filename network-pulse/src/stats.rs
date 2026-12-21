use crate::model::LatencyStats;
use std::time::Duration;

pub fn latency_stats(samples: &[Option<f64>]) -> LatencyStats {
    let sent = samples.len() as u32;
    let valid: Vec<f64> = samples
        .iter()
        .filter_map(|sample| *sample)
        .filter(|value| value.is_finite() && *value >= 0.0)
        .collect();
    let received = valid.len() as u32;
    if valid.is_empty() {
        return LatencyStats {
            loss_percent: if sent == 0 { 0.0 } else { 100.0 },
            sent,
            ..LatencyStats::default()
        };
    }

    let min_ms = valid.iter().copied().fold(f64::INFINITY, f64::min);
    let max_ms = valid.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let avg_ms = valid.iter().sum::<f64>() / valid.len() as f64;
    let jitter_ms = if valid.len() > 1 {
        valid
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).abs())
            .sum::<f64>()
            / (valid.len() - 1) as f64
    } else {
        0.0
    };

    LatencyStats {
        min_ms: Some(min_ms),
        max_ms: Some(max_ms),
        avg_ms: Some(avg_ms),
        jitter_ms: Some(jitter_ms),
        loss_percent: (sent - received) as f64 * 100.0 / sent as f64,
        received,
        sent,
    }
}

pub fn mbps(bytes: u64, elapsed: Duration) -> f64 {
    let seconds = elapsed.as_secs_f64();
    if bytes == 0 || seconds <= 0.0 {
        0.0
    } else {
        bytes as f64 * 8.0 / seconds / 1_000_000.0
    }
}

pub fn percentile(samples: &[Option<f64>], percentile: f64) -> Option<f64> {
    let mut valid: Vec<f64> = samples
        .iter()
        .filter_map(|sample| *sample)
        .filter(|value| value.is_finite() && *value >= 0.0)
        .collect();
    if valid.is_empty() {
        return None;
    }
    valid.sort_by(|a, b| a.total_cmp(b));
    let rank = percentile.clamp(0.0, 1.0) * (valid.len() - 1) as f64;
    let lower = rank.floor() as usize;
    let upper = rank.ceil() as usize;
    let fraction = rank - lower as f64;
    Some(valid[lower] + (valid[upper] - valid[lower]) * fraction)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calculates_latency_and_loss() {
        let stats = latency_stats(&[Some(10.0), Some(20.0), None, Some(30.0)]);
        assert_eq!(stats.sent, 4);
        assert_eq!(stats.received, 3);
        assert_eq!(stats.min_ms, Some(10.0));
        assert_eq!(stats.max_ms, Some(30.0));
        assert_eq!(stats.avg_ms, Some(20.0));
        assert_eq!(stats.jitter_ms, Some(10.0));
        assert_eq!(stats.loss_percent, 25.0);
    }

    #[test]
    fn handles_total_loss_and_empty_samples() {
        assert_eq!(latency_stats(&[None, None]).loss_percent, 100.0);
        assert_eq!(latency_stats(&[]).loss_percent, 0.0);
        assert_eq!(latency_stats(&[]).avg_ms, None);
    }

    #[test]
    fn ignores_invalid_values() {
        let stats = latency_stats(&[Some(f64::NAN), Some(-1.0), Some(5.0)]);
        assert_eq!(stats.received, 1);
        assert_eq!(stats.avg_ms, Some(5.0));
    }

    #[test]
    fn converts_bytes_to_decimal_mbps() {
        assert_eq!(mbps(1_000_000, Duration::from_secs(1)), 8.0);
        assert_eq!(mbps(0, Duration::from_secs(1)), 0.0);
        assert_eq!(mbps(1, Duration::ZERO), 0.0);
    }

    #[test]
    fn calculates_percentile_with_interpolation() {
        assert_eq!(
            percentile(&[Some(40.0), Some(10.0), Some(20.0), Some(30.0)], 0.5),
            Some(25.0)
        );
        assert_eq!(percentile(&[None], 0.95), None);
    }
}
