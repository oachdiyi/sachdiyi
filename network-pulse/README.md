# Netpulse

Netpulse is a native Windows 10/11 network diagnostic and internet speed-test application written in Rust. It uses Win32, GDI, IP Helper, and WinHTTP directly. The interface is a native desktop application, not an embedded browser, and the release executable has no third-party runtime dependency.

## Deliverables

- `src/` — organized application, networking, statistics, planning, and UI source.
- `dist/network-pulse.exe` — optimized x86-64 Windows GUI executable.
- `dist/SHA256SUMS.txt` — SHA-256 integrity hash for the executable.
- `scripts/build-windows.ps1` — native Windows/MSVC build.
- `scripts/build-windows.sh` — Linux/MinGW cross-build.
- `Cargo.lock` — reproducible dependency resolution.

The checked-in executable is built with the release profile: size optimization, link-time optimization, one codegen unit, stripped symbols, and the Windows GUI subsystem.

## Features

### Diagnostics

- Real ICMP echo latency with timeout and error handling.
- Automatic lowest-latency target selection across Cloudflare anycast addresses.
- HTTPS round-trip fallback when ICMP is blocked or unavailable.
- Minimum, maximum, average latency, jitter, packet loss, and successful/total probe counts.
- Configurable 5–60 second diagnostic duration and live latency graph.
- Local IP, public IP, active interface, interface type, and link-speed discovery.

### Speed test

- Streaming HTTPS download and upload measurements in decimal Mbps.
- Idle, download-loaded, and upload-loaded latency, jitter, and packet loss.
- A real 1.5-second download pilot calibrates concurrency, phase duration, and request size.
- Bounded adaptive concurrency for Ethernet, Wi-Fi, cellular, VPN, high-latency, and low-bandwidth connections.
- Live numerical readings, throughput graph, phase indicator, progress track, cancellation, and final summary.
- Constant-memory 64 KiB transfer buffers; payloads are never accumulated in RAM.

### Interface

The visual design follows the [Material 3 Expressive reference](https://m3.material.io/blog/building-with-m3-expressive): editorial type hierarchy, large readings, dynamic tonal color, distinctive container shapes, pill controls, and spring-like micro-interactions.

- Overview, Latency Lab, and Speed Test workspaces.
- System accent color with generated light/dark tonal palettes.
- Automatic Windows light/dark theme detection and manual System/Light/Dark cycling.
- Per-monitor DPI awareness and responsive minimum-size layout.
- Native vector graphs and progress indicators with bounded history.
- Keyboard shortcuts: `1` Overview, `2` Latency Lab, `3` Speed Test, `Enter` start the current test, `F5` start Speed Test, and `Esc` cancel.

## Measurement methodology

### Latency and loss

The Windows backend calls `IcmpSendEcho` with a 32-byte payload and a bounded timeout. The reported ICMP round-trip time is used when available; the wall-clock measurement handles sub-millisecond replies. Failed or timed-out probes are retained as lost samples rather than discarded.

If all ICMP targets fail during selection, Netpulse uses a real HTTPS request to the speed endpoint and labels the method as `HTTPS round trip`. HTTPS fallback includes connection establishment and therefore is not directly comparable with ICMP latency.

Jitter is the mean absolute difference between successive valid RTT samples. Packet loss is `100 × (sent − received) / sent`. Empty sample sets display an unavailable value, not a fabricated zero-latency result.

### Throughput

Download uses `GET https://speed.cloudflare.com/__down?bytes=<size>`. Upload uses `POST https://speed.cloudflare.com/__up` with a generated binary body and an explicit content length. Cloudflare anycast routing selects the edge location; Netpulse separately selects the lowest-latency probe target.

Mbps is calculated as:

```text
bytes transferred × 8 / elapsed seconds / 1,000,000
```

The elapsed interval includes worker startup and connection establishment. Concurrent workers share an atomic byte counter, and loaded-latency probes run during the transfer. A phase with zero transferred bytes returns an error instead of a speed result. Partial worker failures are surfaced in the status area. HTTP 429 is always treated as a failed phase, with a 60-second retry instruction, so a rate-limited worker cannot be hidden by partial success or trigger an automatic retry storm.

The pilot and adaptive planner cap request sizes at 64 MiB, normalize phase durations to 4–30 seconds, and limit concurrency according to the measured pilot, interface, configured cap, and latency. Speed tests consume real network data; use them on an appropriate connection.

### Address discovery and privacy

Active adapter information comes from `GetAdaptersAddresses`. Connected adapters with a gateway and a usable unicast address are ranked ahead of inactive, loopback, and tunnel-only choices. A UDP route query is used only as a fallback to determine the local address; it does not send an application payload.

Public IP discovery tries `api.ipify.org`, `api64.ipify.org`, and `ifconfig.me/ip`, and accepts only valid IP address responses. These services necessarily see the public address used for the request. Public-IP failure does not prevent local diagnostics or speed testing.

## Build on Windows

Install Rust 1.82 or newer and the Visual Studio Build Tools with the Desktop development with C++ workload. The build tools are needed only at build time, not on the user's computer.

```powershell
cd network-pulse
.\scripts\build-windows.ps1
```

The script targets `x86_64-pc-windows-msvc`, creates `dist/network-pulse.exe`, and writes its SHA-256 hash. To invoke Cargo directly:

```powershell
rustup target add x86_64-pc-windows-msvc
cargo build --release --target x86_64-pc-windows-msvc
```

## Cross-build from Linux

Install Rust, the MinGW-w64 linker, and the Windows Rust standard library. On Debian/Ubuntu, the linker package is `gcc-mingw-w64-x86-64`.

```bash
cd network-pulse
rustup target add x86_64-pc-windows-gnu
./scripts/build-windows.sh
```

The resulting PE32+ executable imports only Windows system libraries and the system C runtime. It does not require Python, Node.js, a browser, .NET, or a separate Rust installation on the destination PC.

## Verification

Run the portable test suite and strict Windows-target checks:

```bash
cargo test
cargo clippy --target x86_64-pc-windows-gnu --all-targets -- -D warnings
cargo build --release --target x86_64-pc-windows-gnu
```

The suite covers statistics, loss and invalid samples, URL validation, adaptive planning, configuration limits, ICMP-to-HTTPS fallback, streamed byte accounting, loaded-latency sampling, cancellation, and total transfer failure.

The release artifact was also launched under Wine with a virtual display. Real ICMP diagnostics completed with live graphs and statistics, and one complete adaptive download/upload workflow completed with real endpoint data. A later repeat encountered Cloudflare HTTP 429; the application displayed the actionable rate-limit error and withheld a result, confirming the failure path. Wine validation is useful smoke coverage but is not a substitute for final validation on physical Windows 10 and Windows 11 machines, different firewall configurations, and real consumer links.

## Source map

```text
src/
├── main.rs                 # Windows GUI entry point
├── model.rs                # Shared results, events, configuration, endpoints
├── plan.rs                 # Pilot-based adaptive test policy
├── service.rs              # Cancellable diagnostic and speed-test workflows
├── stats.rs                # Latency, loss, jitter, percentile, Mbps calculations
├── net/
│   ├── mod.rs              # Backend contract and validated URL handling
│   └── windows/
│       ├── mod.rs          # Windows backend implementation
│       ├── http.rs         # WinHTTP streaming transport and public IP
│       └── system.rs       # ICMP and active-adapter discovery
└── ui/
    ├── mod.rs              # Win32 window lifecycle and input
    ├── app.rs              # Application state and workspaces
    ├── draw.rs             # Native GDI components and graphs
    └── theme.rs            # Dynamic Material tonal palettes
```

Networking runs on scoped background workers and communicates through an event channel, keeping the UI responsive. Cancellation is cooperative between probes and transfer chunks; blocking system calls have finite timeouts. Closing the window signals all workers before shutdown.

ICMP selection currently uses IPv4 targets. IPv6 local/public addresses can be displayed, and HTTPS latency remains available when IPv6 ICMP is unavailable. Firewall, proxy, captive-portal, and endpoint failures are reported in the interface.

## License

MIT
