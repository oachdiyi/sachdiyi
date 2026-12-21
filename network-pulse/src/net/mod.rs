use crate::model::{NetworkInfo, ServerEndpoint};
use std::fmt;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::AtomicU64;
use std::time::Duration;

#[cfg(windows)]
pub mod windows;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NetError {
    pub message: String,
}

impl NetError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }

    pub fn cancelled() -> Self {
        Self::new("Test cancelled")
    }
}

impl fmt::Display for NetError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for NetError {}

pub trait Backend: Send + Sync + 'static {
    fn network_info(&self) -> Result<NetworkInfo, NetError>;
    fn public_ip(&self, timeout: Duration, cancel: &AtomicBool) -> Result<String, NetError>;
    fn ping(&self, target: &str, timeout: Duration, cancel: &AtomicBool) -> Result<f64, NetError>;
    fn http_ping(
        &self,
        endpoint: &ServerEndpoint,
        timeout: Duration,
        cancel: &AtomicBool,
    ) -> Result<f64, NetError>;
    fn download(
        &self,
        endpoint: &ServerEndpoint,
        requested_bytes: u64,
        timeout: Duration,
        cancel: &AtomicBool,
        progress: &AtomicU64,
    ) -> Result<u64, NetError>;
    fn upload(
        &self,
        endpoint: &ServerEndpoint,
        requested_bytes: u64,
        timeout: Duration,
        cancel: &AtomicBool,
        progress: &AtomicU64,
    ) -> Result<u64, NetError>;
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HttpUrl {
    pub host: String,
    pub port: u16,
    pub path: String,
    pub secure: bool,
}

pub fn parse_url(url: &str) -> Result<HttpUrl, NetError> {
    let (secure, remainder) = if let Some(value) = url.strip_prefix("https://") {
        (true, value)
    } else if let Some(value) = url.strip_prefix("http://") {
        (false, value)
    } else {
        return Err(NetError::new("Only HTTP and HTTPS endpoints are supported"));
    };
    if remainder.is_empty() || remainder.contains('@') || remainder.contains('#') {
        return Err(NetError::new("Invalid endpoint URL"));
    }
    let (authority, path) = match remainder.find('/') {
        Some(index) => (&remainder[..index], &remainder[index..]),
        None => (remainder, "/"),
    };
    if authority.is_empty() || authority.contains(char::is_whitespace) {
        return Err(NetError::new("Invalid endpoint host"));
    }
    let (host, port) = if let Some(bracketed) = authority.strip_prefix('[') {
        let end = bracketed
            .find(']')
            .ok_or_else(|| NetError::new("Invalid IPv6 endpoint"))?;
        let host = &bracketed[..end];
        let suffix = &bracketed[end + 1..];
        let port = if suffix.is_empty() {
            None
        } else {
            Some(
                suffix
                    .strip_prefix(':')
                    .ok_or_else(|| NetError::new("Invalid endpoint port"))?,
            )
        };
        (host, port)
    } else if let Some((host, port)) = authority.rsplit_once(':') {
        if host.contains(':') {
            return Err(NetError::new("IPv6 endpoints must use brackets"));
        }
        (host, Some(port))
    } else {
        (authority, None)
    };
    if host.is_empty() {
        return Err(NetError::new("Invalid endpoint host"));
    }
    let port = match port {
        Some(value) => value
            .parse::<u16>()
            .map_err(|_| NetError::new("Invalid endpoint port"))?,
        None if secure => 443,
        None => 80,
    };
    if port == 0 {
        return Err(NetError::new("Invalid endpoint port"));
    }
    Ok(HttpUrl {
        host: host.into(),
        port,
        path: if path.is_empty() {
            "/".into()
        } else {
            path.into()
        },
        secure,
    })
}

pub fn endpoint_url(
    endpoint: &ServerEndpoint,
    path: &str,
    query: Option<(&str, String)>,
) -> Result<String, NetError> {
    let base = endpoint.base_url.trim_end_matches('/');
    let path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    let mut url = format!("{base}{path}");
    if let Some((key, value)) = query {
        url.push(if url.contains('?') { '&' } else { '?' });
        url.push_str(key);
        url.push('=');
        url.push_str(&value);
    }
    parse_url(&url)?;
    Ok(url)
}

pub fn check_cancelled(cancel: &AtomicBool) -> Result<(), NetError> {
    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        Err(NetError::cancelled())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_secure_urls_and_default_ports() {
        assert_eq!(
            parse_url("https://speed.cloudflare.com/__down?bytes=10").unwrap(),
            HttpUrl {
                host: "speed.cloudflare.com".into(),
                port: 443,
                path: "/__down?bytes=10".into(),
                secure: true,
            }
        );
        assert_eq!(parse_url("http://localhost:8080").unwrap().port, 8080);
        assert_eq!(parse_url("https://[::1]:444/a").unwrap().host, "::1");
    }

    #[test]
    fn rejects_ambiguous_or_unsafe_urls() {
        assert!(parse_url("ftp://example.com").is_err());
        assert!(parse_url("https://user@example.com").is_err());
        assert!(parse_url("https://example.com:0").is_err());
        assert!(parse_url("https://::1/").is_err());
    }

    #[test]
    fn builds_download_query_without_losing_existing_query() {
        let endpoint = ServerEndpoint {
            name: "test".into(),
            base_url: "https://example.com".into(),
            download_path: "/__down?token=a".into(),
            upload_path: "/__up".into(),
            probe_hosts: vec![],
        };
        assert_eq!(
            endpoint_url(
                &endpoint,
                &endpoint.download_path,
                Some(("bytes", "42".into()))
            )
            .unwrap(),
            "https://example.com/__down?token=a&bytes=42"
        );
    }
}
