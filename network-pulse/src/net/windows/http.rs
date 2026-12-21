use crate::model::ServerEndpoint;
use crate::net::{check_cancelled, endpoint_url, parse_url, HttpUrl, NetError};
use std::ffi::c_void;
use std::mem::size_of;
use std::net::IpAddr;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::GetLastError;
use windows_sys::Win32::Networking::WinHttp::*;

pub fn public_ip(timeout: Duration, cancel: &AtomicBool) -> Result<String, NetError> {
    let mut last_error = None;
    for url in [
        "https://api.ipify.org",
        "https://api64.ipify.org",
        "https://ifconfig.me/ip",
    ] {
        check_cancelled(cancel)?;
        match get_text(url, timeout.min(Duration::from_secs(5)), cancel, 256) {
            Ok(body) => {
                let candidate = body.trim();
                if candidate.parse::<IpAddr>().is_ok() {
                    return Ok(candidate.into());
                }
                last_error = Some(NetError::new(
                    "The public IP service returned an invalid response",
                ));
            }
            Err(error) if error.message == NetError::cancelled().message => return Err(error),
            Err(error) => last_error = Some(error),
        }
    }
    Err(last_error.unwrap_or_else(|| NetError::new("Public IP discovery failed")))
}

pub fn http_ping(
    endpoint: &ServerEndpoint,
    timeout: Duration,
    cancel: &AtomicBool,
) -> Result<f64, NetError> {
    let url = endpoint_url(
        endpoint,
        &endpoint.download_path,
        Some(("bytes", "0".into())),
    )?;
    let started = Instant::now();
    let parsed = parse_url(&url)?;
    let request = open_request(&parsed, "GET", timeout)?;
    send_request(&request, None)?;
    receive_response(&request)?;
    check_cancelled(cancel)?;
    Ok(started.elapsed().as_secs_f64() * 1000.0)
}

pub fn download(
    endpoint: &ServerEndpoint,
    requested_bytes: u64,
    timeout: Duration,
    cancel: &AtomicBool,
    progress: &AtomicU64,
) -> Result<u64, NetError> {
    if requested_bytes == 0 {
        return Ok(0);
    }
    let url = endpoint_url(
        endpoint,
        &endpoint.download_path,
        Some(("bytes", requested_bytes.to_string())),
    )?;
    let parsed = parse_url(&url)?;
    let request = open_request(&parsed, "GET", timeout)?;
    send_request(&request, None)?;
    receive_response(&request)?;
    read_body(&request, requested_bytes, cancel, progress)
}

pub fn upload(
    endpoint: &ServerEndpoint,
    requested_bytes: u64,
    timeout: Duration,
    cancel: &AtomicBool,
    progress: &AtomicU64,
) -> Result<u64, NetError> {
    if requested_bytes == 0 {
        return Ok(0);
    }
    if requested_bytes > u32::MAX as u64 {
        return Err(NetError::new("Upload request is too large for WinHTTP"));
    }
    let url = endpoint_url(endpoint, &endpoint.upload_path, None)?;
    let parsed = parse_url(&url)?;
    let request = open_request(&parsed, "POST", timeout)?;
    send_request(&request, Some(requested_bytes))?;
    write_body(&request, requested_bytes, cancel, progress)?;
    receive_response(&request)?;
    discard_response(&request, cancel)?;
    Ok(requested_bytes)
}

struct Handle(*mut c_void);

impl Drop for Handle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                WinHttpCloseHandle(self.0);
            }
        }
    }
}

struct Request {
    request: Handle,
    _connection: Handle,
    _session: Handle,
}

fn open_request(url: &HttpUrl, verb: &str, timeout: Duration) -> Result<Request, NetError> {
    let session = open_session(timeout)?;
    let host = wide(&url.host);
    let connection = Handle(unsafe { WinHttpConnect(session.0, host.as_ptr(), url.port, 0) });
    if connection.0.is_null() {
        return Err(last_error("WinHttpConnect failed"));
    }
    let verb = wide(verb);
    let path = wide(&url.path);
    let flags = WINHTTP_FLAG_REFRESH | if url.secure { WINHTTP_FLAG_SECURE } else { 0 };
    let request = Handle(unsafe {
        WinHttpOpenRequest(
            connection.0,
            verb.as_ptr(),
            path.as_ptr(),
            null(),
            null(),
            null(),
            flags,
        )
    });
    if request.0.is_null() {
        return Err(last_error("WinHttpOpenRequest failed"));
    }
    set_timeouts(request.0, timeout)?;
    Ok(Request {
        request,
        _connection: connection,
        _session: session,
    })
}

fn open_session(timeout: Duration) -> Result<Handle, NetError> {
    let agent = wide("NetworkPulse/1.0");
    let mut session = Handle(unsafe {
        WinHttpOpen(
            agent.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        )
    });
    if session.0.is_null() {
        session = Handle(unsafe {
            WinHttpOpen(
                agent.as_ptr(),
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                null(),
                null(),
                0,
            )
        });
    }
    if session.0.is_null() {
        return Err(last_error("WinHttpOpen failed"));
    }
    set_timeouts(session.0, timeout)?;
    let protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3;
    unsafe {
        WinHttpSetOption(
            session.0,
            WINHTTP_OPTION_SECURE_PROTOCOLS,
            &protocols as *const u32 as *const c_void,
            size_of::<u32>() as u32,
        );
    }
    Ok(session)
}

fn set_timeouts(handle: *mut c_void, timeout: Duration) -> Result<(), NetError> {
    let milliseconds = timeout.as_millis().clamp(1, i32::MAX as u128) as i32;
    let receive = timeout
        .min(Duration::from_secs(5))
        .as_millis()
        .clamp(1, i32::MAX as u128) as i32;
    if unsafe { WinHttpSetTimeouts(handle, milliseconds, milliseconds, milliseconds, receive) } == 0
    {
        return Err(last_error("WinHttpSetTimeouts failed"));
    }
    Ok(())
}

fn send_request(request: &Request, body_length: Option<u64>) -> Result<(), NetError> {
    let headers = body_length.map(|length| {
        wide(&format!(
            "Content-Type: application/octet-stream\r\nContent-Length: {length}\r\n"
        ))
    });
    let (header_pointer, header_length) = match &headers {
        Some(headers) => (headers.as_ptr(), (headers.len() - 1) as u32),
        None => (null(), 0),
    };
    let total_length = body_length.unwrap_or(0) as u32;
    if unsafe {
        WinHttpSendRequest(
            request.request.0,
            header_pointer,
            header_length,
            null(),
            0,
            total_length,
            0,
        )
    } == 0
    {
        return Err(last_error("WinHttpSendRequest failed"));
    }
    Ok(())
}

fn receive_response(request: &Request) -> Result<(), NetError> {
    if unsafe { WinHttpReceiveResponse(request.request.0, null_mut()) } == 0 {
        return Err(last_error("WinHttpReceiveResponse failed"));
    }
    let mut status = 0u32;
    let mut status_size = size_of::<u32>() as u32;
    let mut index = 0u32;
    if unsafe {
        WinHttpQueryHeaders(
            request.request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            &mut status as *mut u32 as *mut c_void,
            &mut status_size,
            &mut index,
        )
    } == 0
    {
        return Err(last_error("WinHttpQueryHeaders failed"));
    }
    match status {
        200..=299 => Ok(()),
        429 => Err(NetError::new(
            "Test endpoint rate limit reached (HTTP 429). Wait 60 seconds before retrying.",
        )),
        401 | 403 => Err(NetError::new(
            "Test endpoint access was denied (HTTP 401/403). Check the proxy or firewall.",
        )),
        _ => Err(NetError::new(format!(
            "Test endpoint returned HTTP {status}"
        ))),
    }
}

fn read_body(
    request: &Request,
    requested_bytes: u64,
    cancel: &AtomicBool,
    progress: &AtomicU64,
) -> Result<u64, NetError> {
    let mut buffer = vec![0u8; 64 * 1024];
    let mut total = 0u64;
    while total < requested_bytes {
        check_cancelled(cancel)?;
        let remaining = requested_bytes - total;
        let read_size = remaining.min(buffer.len() as u64) as u32;
        let mut read = 0u32;
        if unsafe {
            WinHttpReadData(
                request.request.0,
                buffer.as_mut_ptr() as *mut c_void,
                read_size,
                &mut read,
            )
        } == 0
        {
            return Err(last_error("WinHttpReadData failed"));
        }
        if read == 0 {
            break;
        }
        total += read as u64;
        progress.fetch_add(read as u64, Ordering::Relaxed);
    }
    Ok(total)
}

fn write_body(
    request: &Request,
    requested_bytes: u64,
    cancel: &AtomicBool,
    progress: &AtomicU64,
) -> Result<(), NetError> {
    let mut buffer = vec![0u8; 64 * 1024];
    let mut total = 0u64;
    let mut random_state = 0x4e65_7457_6f72_6b50u64;
    while total < requested_bytes {
        check_cancelled(cancel)?;
        let chunk = (requested_bytes - total).min(buffer.len() as u64) as usize;
        fill_payload(&mut buffer[..chunk], &mut random_state);
        let mut written_total = 0usize;
        while written_total < chunk {
            check_cancelled(cancel)?;
            let mut written = 0u32;
            if unsafe {
                WinHttpWriteData(
                    request.request.0,
                    buffer[written_total..chunk].as_ptr() as *const c_void,
                    (chunk - written_total) as u32,
                    &mut written,
                )
            } == 0
            {
                return Err(last_error("WinHttpWriteData failed"));
            }
            if written == 0 {
                return Err(NetError::new("WinHTTP made no progress while uploading"));
            }
            written_total += written as usize;
            total += written as u64;
            progress.fetch_add(written as u64, Ordering::Relaxed);
        }
    }
    Ok(())
}

fn discard_response(request: &Request, cancel: &AtomicBool) -> Result<(), NetError> {
    let mut buffer = [0u8; 1024];
    loop {
        check_cancelled(cancel)?;
        let mut read = 0u32;
        if unsafe {
            WinHttpReadData(
                request.request.0,
                buffer.as_mut_ptr() as *mut c_void,
                buffer.len() as u32,
                &mut read,
            )
        } == 0
        {
            return Err(last_error("WinHttpReadData failed"));
        }
        if read == 0 {
            return Ok(());
        }
    }
}

fn get_text(
    url: &str,
    timeout: Duration,
    cancel: &AtomicBool,
    limit: usize,
) -> Result<String, NetError> {
    let parsed = parse_url(url)?;
    let request = open_request(&parsed, "GET", timeout)?;
    send_request(&request, None)?;
    receive_response(&request)?;
    let mut bytes = Vec::with_capacity(limit.min(1024));
    let mut buffer = [0u8; 256];
    while bytes.len() < limit {
        check_cancelled(cancel)?;
        let mut read = 0u32;
        let requested = (limit - bytes.len()).min(buffer.len()) as u32;
        if unsafe {
            WinHttpReadData(
                request.request.0,
                buffer.as_mut_ptr() as *mut c_void,
                requested,
                &mut read,
            )
        } == 0
        {
            return Err(last_error("WinHttpReadData failed"));
        }
        if read == 0 {
            break;
        }
        bytes.extend_from_slice(&buffer[..read as usize]);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn fill_payload(buffer: &mut [u8], state: &mut u64) {
    for byte in buffer {
        *state ^= *state << 13;
        *state ^= *state >> 7;
        *state ^= *state << 17;
        *byte = *state as u8;
    }
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

fn last_error(context: &str) -> NetError {
    let code = unsafe { GetLastError() };
    NetError::new(format!("{context} (Windows error {code})"))
}
