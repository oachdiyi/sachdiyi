mod http;
mod system;

use crate::model::{NetworkInfo, ServerEndpoint};
use crate::net::{Backend, NetError};
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::time::Duration;

#[derive(Default)]
pub struct WindowsBackend;

impl WindowsBackend {
    pub fn new() -> Self {
        Self
    }
}

impl Backend for WindowsBackend {
    fn network_info(&self) -> Result<NetworkInfo, NetError> {
        system::network_info()
    }

    fn public_ip(&self, timeout: Duration, cancel: &AtomicBool) -> Result<String, NetError> {
        http::public_ip(timeout, cancel)
    }

    fn ping(&self, target: &str, timeout: Duration, cancel: &AtomicBool) -> Result<f64, NetError> {
        system::ping(target, timeout, cancel)
    }

    fn http_ping(
        &self,
        endpoint: &ServerEndpoint,
        timeout: Duration,
        cancel: &AtomicBool,
    ) -> Result<f64, NetError> {
        http::http_ping(endpoint, timeout, cancel)
    }

    fn download(
        &self,
        endpoint: &ServerEndpoint,
        requested_bytes: u64,
        timeout: Duration,
        cancel: &AtomicBool,
        progress: &AtomicU64,
    ) -> Result<u64, NetError> {
        http::download(endpoint, requested_bytes, timeout, cancel, progress)
    }

    fn upload(
        &self,
        endpoint: &ServerEndpoint,
        requested_bytes: u64,
        timeout: Duration,
        cancel: &AtomicBool,
        progress: &AtomicU64,
    ) -> Result<u64, NetError> {
        http::upload(endpoint, requested_bytes, timeout, cancel, progress)
    }
}
