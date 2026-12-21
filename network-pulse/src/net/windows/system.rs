#![allow(non_snake_case)]

use crate::model::{ConnectionKind, NetworkInfo};
use crate::net::{check_cancelled, NetError};
use std::ffi::c_void;
use std::mem::size_of;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, UdpSocket};
use std::ptr::{null, null_mut};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{GetLastError, ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS, HANDLE};
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, IcmpCloseHandle, IcmpCreateFile, IcmpSendEcho, GAA_FLAG_INCLUDE_GATEWAYS,
    ICMP_ECHO_REPLY, IF_TYPE_ETHERNET_CSMACD, IF_TYPE_GIGABITETHERNET, IF_TYPE_IEEE80211,
    IF_TYPE_PPP, IF_TYPE_SOFTWARE_LOOPBACK, IF_TYPE_TUNNEL, IF_TYPE_WWANPP, IF_TYPE_WWANPP2,
    IP_ADAPTER_ADDRESSES_LH, IP_ADAPTER_UNICAST_ADDRESS_LH, IP_SUCCESS,
};
use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows_sys::Win32::Networking::WinSock::{
    AF_INET, AF_INET6, AF_UNSPEC, SOCKADDR_IN, SOCKADDR_IN6, SOCKET_ADDRESS,
};

pub fn ping(target: &str, timeout: Duration, cancel: &AtomicBool) -> Result<f64, NetError> {
    check_cancelled(cancel)?;
    let address = resolve_ipv4(target)?;
    let handle = unsafe { IcmpCreateFile() };
    if handle.is_null() || handle as isize == -1 {
        return Err(last_error("IcmpCreateFile failed"));
    }
    let handle = IcmpHandle(handle);
    let payload = [0x50u8; 32];
    let reply_bytes = size_of::<ICMP_ECHO_REPLY>() + payload.len() + 8;
    let mut reply_storage = vec![0u64; reply_bytes.div_ceil(8)];
    let started = Instant::now();
    let replies = unsafe {
        IcmpSendEcho(
            handle.0,
            u32::from_ne_bytes(address.octets()),
            payload.as_ptr() as *const c_void,
            payload.len() as u16,
            null(),
            reply_storage.as_mut_ptr() as *mut c_void,
            reply_bytes as u32,
            duration_ms(timeout),
        )
    };
    if replies == 0 {
        return Err(last_error("ICMP echo failed or timed out"));
    }
    check_cancelled(cancel)?;
    let reply = unsafe { &*(reply_storage.as_ptr() as *const ICMP_ECHO_REPLY) };
    if reply.Status != IP_SUCCESS {
        return Err(NetError::new(format!(
            "ICMP echo returned status {}",
            reply.Status
        )));
    }
    let reported = reply.RoundTripTime as f64;
    Ok(if reported > 0.0 {
        reported
    } else {
        started.elapsed().as_secs_f64() * 1000.0
    })
}

pub fn network_info() -> Result<NetworkInfo, NetError> {
    match adapter_info() {
        Ok(info) => Ok(info),
        Err(adapter_error) => {
            let local_ip = local_ip_via_route().ok_or(adapter_error)?;
            Ok(NetworkInfo {
                local_ip: local_ip.to_string(),
                interface_name: "Active interface unavailable".into(),
                ..NetworkInfo::default()
            })
        }
    }
}

struct IcmpHandle(HANDLE);

impl Drop for IcmpHandle {
    fn drop(&mut self) {
        unsafe {
            IcmpCloseHandle(self.0);
        }
    }
}

fn resolve_ipv4(target: &str) -> Result<Ipv4Addr, NetError> {
    if let Ok(address) = target.parse::<Ipv4Addr>() {
        return Ok(address);
    }
    if target.parse::<Ipv6Addr>().is_ok() {
        return Err(NetError::new(
            "IPv6 ICMP is unavailable; HTTPS latency fallback will be used",
        ));
    }
    use std::net::ToSocketAddrs;
    (target, 0)
        .to_socket_addrs()
        .map_err(|error| NetError::new(format!("Could not resolve {target}: {error}")))?
        .find_map(|address| match address.ip() {
            IpAddr::V4(address) => Some(address),
            IpAddr::V6(_) => None,
        })
        .ok_or_else(|| NetError::new("The host has no IPv4 address"))
}

fn adapter_info() -> Result<NetworkInfo, NetError> {
    unsafe {
        let mut size = 0u32;
        let first = GetAdaptersAddresses(
            AF_UNSPEC as u32,
            GAA_FLAG_INCLUDE_GATEWAYS,
            null(),
            null_mut(),
            &mut size,
        );
        if first != ERROR_BUFFER_OVERFLOW && first != ERROR_SUCCESS {
            return Err(NetError::new(format!(
                "GetAdaptersAddresses failed with error {first}"
            )));
        }
        if size == 0 {
            return Err(NetError::new("No network adapters were reported"));
        }
        let mut storage = vec![0u64; (size as usize).div_ceil(8)];
        let result = GetAdaptersAddresses(
            AF_UNSPEC as u32,
            GAA_FLAG_INCLUDE_GATEWAYS,
            null(),
            storage.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH,
            &mut size,
        );
        if result != ERROR_SUCCESS {
            return Err(NetError::new(format!(
                "GetAdaptersAddresses failed with error {result}"
            )));
        }

        let mut current = storage.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH;
        let mut best: Option<(i32, NetworkInfo)> = None;
        while !current.is_null() {
            let adapter = &*current;
            if adapter.OperStatus == IfOperStatusUp && adapter.IfType != IF_TYPE_SOFTWARE_LOOPBACK {
                if let Some(ip) = adapter_ip(adapter) {
                    let connection = connection_kind(adapter.IfType);
                    let has_gateway = !adapter.FirstGatewayAddress.is_null();
                    let physical = matches!(
                        connection,
                        ConnectionKind::Ethernet | ConnectionKind::WiFi | ConnectionKind::Cellular
                    );
                    let mut score =
                        if has_gateway { 100 } else { 0 } + if physical { 30 } else { 5 };
                    score -= (adapter.Ipv4Metric / 100).min(20) as i32;
                    let speed = if adapter.ReceiveLinkSpeed > 0 {
                        adapter.ReceiveLinkSpeed
                    } else {
                        adapter.TransmitLinkSpeed
                    };
                    let info = NetworkInfo {
                        local_ip: ip.to_string(),
                        public_ip: None,
                        interface_name: wide_string(adapter.FriendlyName),
                        connection,
                        link_speed_mbps: (speed > 0).then_some(speed / 1_000_000),
                    };
                    if best
                        .as_ref()
                        .is_none_or(|(best_score, _)| score > *best_score)
                    {
                        best = Some((score, info));
                    }
                }
            }
            current = adapter.Next;
        }
        best.map(|(_, info)| info)
            .ok_or_else(|| NetError::new("No connected adapter with an IP address was found"))
    }
}

unsafe fn adapter_ip(adapter: &IP_ADAPTER_ADDRESSES_LH) -> Option<IpAddr> {
    let mut current = adapter.FirstUnicastAddress;
    let mut ipv6_fallback = None;
    while !current.is_null() {
        let unicast: &IP_ADAPTER_UNICAST_ADDRESS_LH = &*current;
        if let Some(ip) = socket_address_ip(unicast.Address) {
            if !ip.is_loopback() && !ip.is_unspecified() {
                match ip {
                    IpAddr::V4(address) if !address.is_link_local() => return Some(ip),
                    IpAddr::V4(_) => {}
                    IpAddr::V6(address) => {
                        let segments = address.segments();
                        let link_local = segments[0] & 0xffc0 == 0xfe80;
                        if !link_local && ipv6_fallback.is_none() {
                            ipv6_fallback = Some(ip);
                        }
                    }
                }
            }
        }
        current = unicast.Next;
    }
    ipv6_fallback
}

unsafe fn socket_address_ip(address: SOCKET_ADDRESS) -> Option<IpAddr> {
    if address.lpSockaddr.is_null() {
        return None;
    }
    let socket = &*address.lpSockaddr;
    match socket.sa_family {
        AF_INET => {
            let ipv4 = &*(address.lpSockaddr as *const SOCKADDR_IN);
            let bytes = ipv4.sin_addr.S_un.S_un_b;
            Some(IpAddr::V4(Ipv4Addr::new(
                bytes.s_b1, bytes.s_b2, bytes.s_b3, bytes.s_b4,
            )))
        }
        AF_INET6 => {
            let ipv6 = &*(address.lpSockaddr as *const SOCKADDR_IN6);
            Some(IpAddr::V6(Ipv6Addr::from(ipv6.sin6_addr.u.Byte)))
        }
        _ => None,
    }
}

fn connection_kind(if_type: u32) -> ConnectionKind {
    match if_type {
        IF_TYPE_IEEE80211 => ConnectionKind::WiFi,
        IF_TYPE_ETHERNET_CSMACD | IF_TYPE_GIGABITETHERNET => ConnectionKind::Ethernet,
        IF_TYPE_WWANPP | IF_TYPE_WWANPP2 => ConnectionKind::Cellular,
        IF_TYPE_PPP | IF_TYPE_TUNNEL => ConnectionKind::Vpn,
        _ => ConnectionKind::Unknown,
    }
}

fn local_ip_via_route() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("1.1.1.1:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(address) if !address.is_unspecified() => Some(IpAddr::V4(address)),
        _ => None,
    }
}

unsafe fn wide_string(value: *mut u16) -> String {
    if value.is_null() {
        return "Network adapter".into();
    }
    let mut length = 0usize;
    while length < 512 && *value.add(length) != 0 {
        length += 1;
    }
    let value = String::from_utf16_lossy(std::slice::from_raw_parts(value, length));
    if value.is_empty() {
        "Network adapter".into()
    } else {
        value
    }
}

fn duration_ms(duration: Duration) -> u32 {
    duration.as_millis().clamp(1, u32::MAX as u128) as u32
}

fn last_error(context: &str) -> NetError {
    let code = unsafe { GetLastError() };
    NetError::new(format!("{context} (Windows error {code})"))
}
