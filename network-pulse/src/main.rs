#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() {
    #[cfg(windows)]
    network_pulse::ui::run();

    #[cfg(not(windows))]
    eprintln!(
        "Network Pulse is a native Windows application. Run cargo test for portable core tests."
    );
}
